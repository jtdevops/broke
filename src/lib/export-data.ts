import "server-only";
import type { createAdminClient } from "@/utils/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;

export const EXPORT_FORMAT = "broke-export";
export const EXPORT_VERSION = 1;

// Dependency order for inserts. Child tables come after the rows they reference.
export const EXPORT_TABLES = [
  "plaid_items",
  "categories",
  "accounts",
  "transactions",
  "recurring",
  "recurring_amount_ignores",
  "budgets",
  "rules",
  "envelopes",
  "envelope_categories",
  "holdings",
  "investment_transactions",
  "card_statements",
  "card_statement_txns",
  "plans",
  "plan_moves",
  "chat_threads",
  "chat_messages",
  "checkins",
  "bookmarks",
  "ai_jobs",
  "ai_keys",
  "raw_bank_data",
  "shares",
] as const;

export type ExportTable = (typeof EXPORT_TABLES)[number];

export type ExportBundle = {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  exported_at: string;
  user: { email: string | null; metadata: Record<string, unknown> };
  tables: Record<string, Record<string, unknown>[]>;
};

// Columns pointing at another exported row's id. Categories can also point at the global seeded categories,
// which aren't exported, so an unmapped category id is kept as-is.
type Ref = ExportTable | "users";
const FK_COLS: Partial<Record<ExportTable, Record<string, Ref>>> = {
  accounts: { item_id: "plaid_items" },
  transactions: { account_id: "accounts", category_id: "categories", refund_pair_id: "transactions" },
  recurring: { account_id: "accounts", category_id: "categories", pays_account_id: "accounts" },
  recurring_amount_ignores: { recurring_id: "recurring", transaction_id: "transactions" },
  budgets: { category_id: "categories" },
  rules: { account_id: "accounts", category_id: "categories" },
  envelopes: {},
  envelope_categories: { envelope_id: "envelopes", category_id: "categories" },
  holdings: { account_id: "accounts" },
  investment_transactions: { account_id: "accounts" },
  card_statements: { account_id: "accounts", source_txn_id: "transactions" },
  card_statement_txns: { statement_id: "card_statements", transaction_id: "transactions" },
  plans: {},
  plan_moves: { plan_id: "plans" },
  chat_threads: {},
  chat_messages: { thread_id: "chat_threads" },
  checkins: {},
  bookmarks: {},
  ai_jobs: {},
  ai_keys: {},
  raw_bank_data: { item_id: "plaid_items" },
  shares: { owner_id: "users", partner_id: "users" },
};

const ID_TABLES = new Set<ExportTable>([
  "plaid_items", "categories", "accounts", "transactions", "recurring", "rules", "envelopes",
  "holdings", "investment_transactions", "card_statements", "plans", "plan_moves", "chat_threads",
  "chat_messages", "checkins", "bookmarks", "ai_jobs", "raw_bank_data", "shares",
]);

async function fetchAll(db: Db, table: ExportTable, userId: string, statementIds: string[] = []): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  if (table === "shares") {
    const { data, error } = await db.from(table).select("*").or(`owner_id.eq.${userId},partner_id.eq.${userId}`);
    if (error) throw new Error(error.message);
    return (data ?? []) as Record<string, unknown>[];
  }
  // card_statement_txns has no user_id; it belongs to the user through its card_statements rows.
  if (table === "card_statement_txns") {
    for (let i = 0; i < statementIds.length; i += 100) {
      const { data, error } = await db.from(table).select("*").in("statement_id", statementIds.slice(i, i + 100));
      if (error) throw new Error(error.message);
      out.push(...((data ?? []) as Record<string, unknown>[]));
    }
    return out;
  }
  for (let from = 0; ; from += 1000) {
    let q = db.from(table).select("*").eq("user_id", userId).range(from, from + 999);
    if (ID_TABLES.has(table)) q = q.order("id");
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const chunk = (data ?? []) as Record<string, unknown>[];
    out.push(...chunk);
    if (chunk.length < 1000) break;
  }
  return out;
}

export async function buildExport(db: Db, userId: string): Promise<ExportBundle> {
  const { data: authUser, error: userError } = await db.auth.admin.getUserById(userId);
  if (userError) throw new Error(userError.message);
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const table of EXPORT_TABLES) {
    const statementIds = table === "card_statement_txns"
      ? (tables.card_statements ?? []).map((r) => String(r.id)).filter(Boolean)
      : [];
    tables[table] = await fetchAll(db, table, userId, statementIds);
  }
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exported_at: new Date().toISOString(),
    user: {
      email: authUser.user?.email ?? null,
      metadata: (authUser.user?.user_metadata ?? {}) as Record<string, unknown>,
    },
    tables,
  };
}

function isExportBundle(v: unknown): v is ExportBundle {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return o.format === EXPORT_FORMAT && o.version === EXPORT_VERSION && !!o.tables && typeof o.tables === "object";
}

async function deleteExisting(db: Db, userId: string) {
  const { error: shareError } = await db.from("shares").delete().or(`owner_id.eq.${userId},partner_id.eq.${userId}`);
  if (shareError) throw new Error(`Couldn't clear shares: ${shareError.message}`);
  // card_statement_txns has no user_id: remove the user's statement links before the statements themselves go.
  const { data: statements } = await db.from("card_statements").select("id").eq("user_id", userId);
  const statementIds = (statements ?? []).map((s) => String(s.id)).filter(Boolean);
  for (let i = 0; i < statementIds.length; i += 100) {
    const { error } = await db.from("card_statement_txns").delete().in("statement_id", statementIds.slice(i, i + 100));
    if (error) throw new Error(`Couldn't clear card_statement_txns: ${error.message}`);
  }
  for (const table of [...EXPORT_TABLES].reverse()) {
    if (table === "shares" || table === "card_statement_txns") continue;
    const { error } = await db.from(table).delete().eq("user_id", userId);
    if (error) throw new Error(`Couldn't clear ${table}: ${error.message}`);
  }
}

/**
 * Restore an export into this user's account. Replaces the user's rows and profile metadata.
 * Bank access tokens are copied as-is, so linked banks keep working without reconnecting.
 */
export async function importExport(db: Db, userId: string, raw: unknown): Promise<{ rows: number; tables: Record<string, number>; connections: number }> {
  if (!isExportBundle(raw)) throw new Error("That isn't a broke export file.");
  const bundle = raw;
  const idMaps = new Map<string, Map<string, string>>();
  for (const table of EXPORT_TABLES) {
    const map = new Map<string, string>();
    for (const row of bundle.tables[table] ?? []) {
      if (typeof row.id === "string" && row.id) map.set(row.id, crypto.randomUUID());
    }
    idMaps.set(table, map);
  }
  const mapId = (table: Ref, value: unknown): unknown => {
    if (value == null) return value;
    if (table === "users") return value === userId ? userId : null;
    if (ID_TABLES.has(table)) return idMaps.get(table)?.get(String(value)) ?? (table === "categories" ? value : null);
    return value;
  };

  await deleteExisting(db, userId);

  const counts: Record<string, number> = {};
  let total = 0;
  let connections = 0;
  const refundPairs: { id: string; refund: string }[] = [];

  for (const table of EXPORT_TABLES) {
    const source = bundle.tables[table] ?? [];
    const fks = FK_COLS[table] ?? {};
    const rows: Record<string, unknown>[] = [];
    for (const original of source) {
      const row: Record<string, unknown> = { ...original };
      if (typeof row.id === "string" && ID_TABLES.has(table)) row.id = mapId(table, row.id);
      if ("user_id" in row) row.user_id = userId;
      if (table === "shares") {
        // Keep shares this user owns; a share from another user can't be restored without that user.
        if (original.owner_id !== userId) continue;
        row.owner_id = userId;
        row.partner_id = original.partner_id === userId ? userId : null;
        if (!row.partner_id) row.accepted_at = null;
      }
      for (const [col, ref] of Object.entries(fks)) {
        if (table === "shares" && col !== "owner_id" && col !== "partner_id") continue;
        if (col in row && row[col] != null) row[col] = mapId(ref, row[col]);
      }
      if (table === "transactions" && row.refund_pair_id != null) {
        refundPairs.push({ id: String(row.id), refund: String(mapId("transactions", original.refund_pair_id) ?? row.refund_pair_id) });
        row.refund_pair_id = null;
      }
      rows.push(row);
    }
    if (!rows.length) continue;
    if (table === "plaid_items") {
      // plaid_item_id is globally unique. Keep the original key unless another user on this database already
      // uses it (for example a round trip on the same server); the token still works either way.
      const { data: existing } = await db.from("plaid_items").select("plaid_item_id");
      const used = new Set((existing ?? []).map((r) => String(r.plaid_item_id)));
      for (const row of rows) {
        const key = row.plaid_item_id == null ? null : String(row.plaid_item_id);
        if (key && used.has(key)) {
          const next = `${key}:imported:${crypto.randomUUID().slice(0, 8)}`;
          row.plaid_item_id = next;
          used.add(next);
        } else if (key) {
          used.add(key);
        }
      }
      connections = rows.length;
    }
    const chunkSize = table === "transactions" ? 200 : 500;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const { error } = await db.from(table).insert(rows.slice(i, i + chunkSize));
      if (error) throw new Error(`Couldn't import ${table}: ${error.message}`);
    }
    counts[table] = rows.length;
    total += rows.length;
  }

  // Self-references (refund pairs) are linked after every transaction exists.
  for (const pair of refundPairs) {
    await db.from("transactions").update({ refund_pair_id: pair.refund }).eq("id", pair.id).eq("user_id", userId);
  }

  const metadata = bundle.user?.metadata && typeof bundle.user.metadata === "object" ? bundle.user.metadata : {};
  const { error: metaError } = await db.auth.admin.updateUserById(userId, { user_metadata: metadata });
  if (metaError) throw new Error(`Data restored, but the profile settings couldn't be saved: ${metaError.message}`);

  return { rows: total, tables: counts, connections };
}
