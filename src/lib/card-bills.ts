import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cardBill, openBill, statementPeriod, type Row } from "@/lib/card-bill";
import { addDays } from "@/lib/insights";

// The bill each linked card payment will be, in the home currency, keyed by recurring id.
// A payment settles the statement that closed on the card's cut-off day before it. Only a closed
// statement is a bill: an open one is still moving, so that stream keeps its average.
// A statement the user entered (card_statements) wins over the date-based estimate.
type Stream = { id: string; next_date: string | null; pays_account_id: string | null };
type Card = { id: string; currency: string | null; bill_cutoff_day: number | null };
type Adj = { transaction_id: string; included: boolean; date?: string; amount?: number; name?: string | null };
type Stmt = { id: string; account_id: string; period_start: string; period_end: string; statement_balance: number; adjs: Adj[] };

// Statements with their include/exclude choices and the transaction each choice points at.
async function loadStatements(supabase: SupabaseClient, userId: string, cardIds: string[]): Promise<Map<string, Stmt[]>> {
  const out = new Map<string, Stmt[]>();
  if (!cardIds.length) return out;
  const { data: rows } = await supabase.from("card_statements")
    .select("id, account_id, period_start, period_end, statement_balance")
    .eq("user_id", userId).in("account_id", cardIds);
  const stmts = (rows ?? []) as Omit<Stmt, "adjs">[];
  if (!stmts.length) return out;
  const ids = stmts.map((s) => s.id);
  const { data: links } = await supabase.from("card_statement_txns").select("statement_id, transaction_id, included").in("statement_id", ids);
  const txnIds = [...new Set(((links ?? []) as { transaction_id: string }[]).map((l) => l.transaction_id))];
  const txns = new Map<string, { id: string; date: string; amount: number; name: string | null }>();
  if (txnIds.length) {
    const { data: tr } = await supabase.from("transactions").select("id, date, amount, name").in("id", txnIds);
    for (const t of (tr ?? []) as { id: string; date: string; amount: number; name: string | null }[]) txns.set(t.id, t);
  }
  const byStmt = new Map<string, Adj[]>();
  for (const l of (links ?? []) as { statement_id: string; transaction_id: string; included: boolean }[]) {
    const t = txns.get(l.transaction_id);
    const list = byStmt.get(l.statement_id) ?? [];
    list.push({ transaction_id: l.transaction_id, included: l.included, date: t?.date, amount: t ? Number(t.amount) : undefined, name: t?.name ?? null });
    byStmt.set(l.statement_id, list);
  }
  for (const s of stmts) {
    const list = out.get(s.account_id) ?? [];
    list.push({ ...s, statement_balance: Number(s.statement_balance), adjs: byStmt.get(s.id) ?? [] });
    out.set(s.account_id, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.period_start.localeCompare(b.period_start));
  return out;
}

// Rows a period [start, end] should bill, carrying the latest earlier statement's adjustments forward:
// a transaction included in the earlier statement is not billed twice, and one left off it is billed next.
function carriedRows(rows: (Row & { id?: string })[], stmts: Stmt[] | undefined, start: string, end: string): Row[] {
  const prior = (stmts ?? []).filter((s) => s.period_end < start && s.adjs.length).sort((a, b) => b.period_end.localeCompare(a.period_end))[0];
  if (!prior) return rows;
  const pulled = new Set(prior.adjs.filter((a) => a.included).map((a) => a.transaction_id));
  const heldBack = prior.adjs.filter((a) => !a.included && a.amount != null);
  const base = rows.filter((r) => !(r.id && pulled.has(r.id)) && r.date >= start && r.date <= end);
  const extra: Row[] = heldBack
    .filter((a) => a.date != null && (a.date < start || a.date > end))
    .map((a) => ({ date: start, amount: Number(a.amount), name: a.name ?? null }));
  return [...base, ...extra];
}

export async function cardBillAmounts(supabase: SupabaseClient, userId: string, today: string) {
  const out = new Map<string, number>();
  const { data } = await supabase.from("recurring")
    .select("id, next_date, pays_account_id")
    .eq("user_id", userId).eq("active", true).not("pays_account_id", "is", null).neq("status", "TOMBSTONED");
  const streams = ((data ?? []) as Stream[]).filter((s) => s.next_date && s.pays_account_id);
  if (!streams.length) return out;

  const ids = [...new Set(streams.map((s) => s.pays_account_id!))];
  // Cards only: a payment that points at a bank account has no statement to read.
  const { data: accts } = await supabase.from("accounts").select("id, currency, bill_cutoff_day").in("id", ids).eq("type", "credit");
  const cards = new Map(((accts ?? []) as Card[]).map((c) => [c.id, c]));
  if (!cards.size) return out;

  // Only the statements these payments settle, so the card's whole history is not read.
  const starts = streams
    .map((s) => statementPeriod(s.next_date!, cards.get(s.pays_account_id!)?.bill_cutoff_day ?? 0)?.start)
    .filter((x): x is string => !!x)
    .sort();
  const { data: txns } = await supabase.from("transactions")
    .select("id, account_id, date, amount, name")
    .in("account_id", [...cards.keys()]).gte("date", starts[0] ?? addDays(today, -45));
  const byCard = new Map<string, (Row & { id?: string })[]>();
  for (const t of (txns ?? []) as (Row & { id: string; account_id: string })[]) {
    const list = byCard.get(t.account_id) ?? [];
    list.push({ id: t.id, date: t.date, amount: Number(t.amount), name: t.name ?? null });
    byCard.set(t.account_id, list);
  }
  const statements = await loadStatements(supabase, userId, [...cards.keys()]);

  // Today's rate, one per card currency. No rate: the payment is left out rather than added unconverted.
  const { data: home } = await supabase.rpc("home_currency");
  const rates = new Map<string, number | null>();
  for (const c of cards.values()) {
    const cur = c.currency ?? (home as string);
    if (rates.has(cur)) continue;
    if (cur === home) {
      rates.set(cur, 1);
      continue;
    }
    const { data: rate } = await supabase.rpc("fx", { src: cur, dst: home, d: today });
    rates.set(cur, rate == null ? null : Number(rate));
  }

  for (const s of streams) {
    const c = cards.get(s.pays_account_id!);
    if (!c?.bill_cutoff_day) continue;
    const rate = rates.get(c.currency ?? (home as string));
    if (rate == null) continue;
    const period = statementPeriod(s.next_date!, c.bill_cutoff_day);
    const entered = period
      ? (statements.get(c.id) ?? []).find((st) => st.period_start === period.start && st.period_end === period.end)
      : undefined;
    if (entered) {
      out.set(s.id, Number(entered.statement_balance) * rate);
      continue;
    }
    const rows = period
      ? carriedRows(byCard.get(c.id) ?? [], statements.get(c.id), period.start, period.end)
      : (byCard.get(c.id) ?? []);
    const bill = cardBill(rows, { nextDate: s.next_date!, cutoffDay: c.bill_cutoff_day, today });
    if (!bill?.closed) continue;
    out.set(s.id, bill.amount * rate);
  }
  return out;
}

export type Open = { so_far: number; projected: number | null; closes: string; for_next?: boolean };

// The statement still open after the one the next payment settles: what the card owes so far this cycle, and where
// that lands on the cut-off day at the pace so far. This is the payment after next, before any statement closes.
export async function cardOpenAmounts(supabase: SupabaseClient, userId: string, today: string) {
  const out = new Map<string, Open>();
  const { data } = await supabase.from("recurring")
    .select("id, next_date, pays_account_id")
    .eq("user_id", userId).eq("active", true).not("pays_account_id", "is", null).neq("status", "TOMBSTONED");
  const streams = ((data ?? []) as Stream[]).filter((s) => s.next_date && s.pays_account_id);
  if (!streams.length) return out;

  const ids = [...new Set(streams.map((s) => s.pays_account_id!))];
  const { data: accts } = await supabase.from("accounts").select("id, currency, bill_cutoff_day").in("id", ids).eq("type", "credit");
  const cards = new Map(((accts ?? []) as Card[]).map((c) => [c.id, c]));
  if (!cards.size) return out;

  // Long enough to hold the statement being paid and the one still open after it.
  const { data: txns } = await supabase.from("transactions")
    .select("id, account_id, date, amount, name")
    .in("account_id", [...cards.keys()]).gte("date", addDays(today, -75));
  const byCard = new Map<string, (Row & { id?: string })[]>();
  for (const t of (txns ?? []) as (Row & { id: string; account_id: string })[]) {
    const list = byCard.get(t.account_id) ?? [];
    list.push({ id: t.id, date: t.date, amount: Number(t.amount), name: t.name ?? null });
    byCard.set(t.account_id, list);
  }
  const statements = await loadStatements(supabase, userId, [...cards.keys()]);

  const { data: home } = await supabase.rpc("home_currency");
  const rates = new Map<string, number | null>();
  for (const c of cards.values()) {
    const cur = c.currency ?? (home as string);
    if (rates.has(cur)) continue;
    if (cur === home) {
      rates.set(cur, 1);
      continue;
    }
    const { data: rate } = await supabase.rpc("fx", { src: cur, dst: home as string, d: today });
    rates.set(cur, rate == null ? null : Number(rate));
  }

  for (const s of streams) {
    const c = cards.get(s.pays_account_id!);
    if (!c?.bill_cutoff_day) continue;
    const rate = rates.get(c.currency ?? (home as string));
    if (rate == null) continue;
    const rows = byCard.get(c.id) ?? [];
    const bill = cardBill(rows, { nextDate: s.next_date!, cutoffDay: c.bill_cutoff_day, today });
    if (!bill) continue;
    if (!bill.closed) {
      // The next payment settles a statement that is still open right now: estimate that open period itself
      // (its charges so far + earlier carried adjustments), not the cycle after it.
      const periodRows = carriedRows(rows, statements.get(c.id), bill.start, bill.end);
      const open = openBill(periodRows, { after: addDays(bill.start, -1), cutoffDay: c.bill_cutoff_day, today });
      if (!open) continue;
      out.set(s.id, { so_far: open.so_far * rate, projected: open.projected == null ? null : open.projected * rate, closes: open.end, for_next: true });
      continue;
    }
    const openStart = addDays(bill.end, 1);
    const carried = carriedRows(rows, statements.get(c.id), openStart, "9999-12-31");
    const open = openBill(carried, { after: bill.end, cutoffDay: c.bill_cutoff_day, today });
    if (!open) continue;
    out.set(s.id, { so_far: open.so_far * rate, projected: open.projected == null ? null : open.projected * rate, closes: open.end, for_next: false });
  }
  return out;
}
