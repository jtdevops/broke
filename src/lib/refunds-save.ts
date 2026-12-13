// Marks the charges and credits that are the same money, so a claim paid back reads as net zero instead of a cost
// plus a wage. Runs after a sync or an import, next to the recurring finder. Superseded rows are left alone: once a
// pair is marked it stays, so a later sync cannot undo it.
import { allRows } from "@/lib/data";
import { findRefunds, type RRow } from "@/lib/refunds";
import { createAdminClient } from "@/utils/supabase/admin";

type Txn = {
  id: string; account_id: string; date: string; amount: number; name: string;
  currency: string | null; refund_pair_id: string | null;
  category: { kind: string | null } | null; account: { type: string | null } | null;
};

export async function saveRefunds(userId: string, today = new Date().toISOString().slice(0, 10)) {
  const db = createAdminClient();
  const since = new Date(Date.parse(today) - 400 * 864e5).toISOString().slice(0, 10);
  const rows = await allRows<Txn>((f, t) =>
    db.from("transactions")
      .select("id, account_id, date, amount, name, currency, refund_pair_id, category:categories(kind), account:accounts(type)")
      .eq("user_id", userId).eq("ignored", false).is("refund_pair_id", null)
      .gte("date", since).order("id").range(f, t),
  );
  const list = rows.filter((r) => r.amount !== 0);
  const pairs = findRefunds(
    list.map((r): RRow => ({
      id: r.id, account_id: r.account_id, date: r.date, amount: Number(r.amount), name: r.name,
      currency: r.currency, kind: r.category?.kind ?? null, accountType: r.account?.type ?? null,
    })),
  );
  let marked = 0;
  for (const p of pairs) {
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    const { error } = await db.from("transactions").update({ refund_pair_id: id }).in("id", [p.out_id, p.in_id]);
    if (!error) marked++;
  }
  return { marked };
}
