import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { reconcileStatement, isCardPayment, statementsFromPayments, type StmtTxn } from "@/lib/card-statement";
import { candidatesFor, type AmountStream, type AmountTxn } from "@/lib/recurring-amount";

// Past credit card payments already sit in the paying account as transactions. Each one settled the statement
// that closed on the card's cut-off day before it, and its amount IS that statement's balance. This walks the
// card payment history, reconciles each old period against the card's own transactions, and stores the result
// in card_statements (source 'payment') so old cycles are closed instead of re-solved every time.
// Statements the user entered by hand (source 'manual') are never touched.

export type AutoReconcileResult = { created: number; updated: number; unchanged: number; manual: number; mismatch: number };

type StreamRow = AmountStream & { average_amount: number; pays_account_id: string };
type Acct = { id: string; type: string; currency: string | null; bill_cutoff_day: number | null };
type Existing = { id: string; account_id: string; period_start: string; period_end: string; statement_balance: number; source: string | null; source_txn_id: string | null };

const round2 = (n: number) => Math.round(n * 100) / 100;
const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

export async function reconcilePastCardStatements(
  supabase: SupabaseClient,
  userId: string,
  opts: { recurringId?: string; today?: string } = {},
): Promise<AutoReconcileResult> {
  const result: AutoReconcileResult = { created: 0, updated: 0, unchanged: 0, manual: 0, mismatch: 0 };
  const today = opts.today ?? new Date().toISOString().slice(0, 10);

  let q = supabase.from("recurring")
    .select("id, merchant_name, frequency, account_id, next_date, is_income, average_amount, last_amount, pays_account_id")
    .eq("user_id", userId).eq("active", true).not("pays_account_id", "is", null)
    .neq("status", "TOMBSTONED").eq("is_income", false);
  if (opts.recurringId) q = q.eq("id", opts.recurringId);
  const { data: sr } = await q;
  const streams = ((sr ?? []) as StreamRow[]).filter((s) => s.pays_account_id && s.account_id);

  const { data: ar } = await supabase.from("accounts").select("id, type, currency, bill_cutoff_day").eq("user_id", userId);
  const accts = new Map(((ar ?? []) as Acct[]).map((a) => [a.id, a]));
  const live = streams.filter((s) => {
    const c = accts.get(s.pays_account_id);
    return c && c.type === "credit" && c.bill_cutoff_day != null && c.bill_cutoff_day >= 1 && c.bill_cutoff_day <= 31;
  });
  if (!live.length) return result;

  const { data: homeData } = await supabase.rpc("home_currency");
  const home = (homeData as string) || "USD";
  const rates = new Map<string, number | null>();
  async function rate(src: string) {
    if (src === home) return 1;
    if (rates.has(src)) return rates.get(src)!;
    const { data } = await supabase.rpc("fx", { src, dst: home, d: today });
    const n = data == null ? null : Number(data);
    rates.set(src, n && n > 0 ? n : null);
    return rates.get(src)!;
  }

  const payAcctIds = [...new Set(live.map((s) => s.account_id!))];
  const cardIds = [...new Set(live.map((s) => s.pays_account_id))];
  const since = shift(today, -400);

  const txns: AmountTxn[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase.from("transactions")
      .select("id, account_id, date, amount, name, merchant_name, custom_name")
      .eq("user_id", userId).eq("ignored", false).in("account_id", payAcctIds).gte("date", since)
      .order("date", { ascending: false }).order("id").range(from, from + 999);
    const chunk = (data ?? []) as AmountTxn[];
    txns.push(...chunk);
    if (chunk.length < 1000) break;
  }

  const { data: stData } = await supabase.from("card_statements")
    .select("id, account_id, period_start, period_end, statement_balance, source, source_txn_id")
    .eq("user_id", userId).in("account_id", cardIds);
  const existing = ((stData ?? []) as (Existing & { statement_balance: number })[]).map((s) => ({ ...s, statement_balance: Number(s.statement_balance) }));
  const byKey = new Map(existing.map((s) => [`${s.account_id}|${s.period_start}|${s.period_end}`, s]));

  // Card's own transactions per card, fetched once per card for the whole history span we can touch.
  const cardTxns = new Map<string, StmtTxn[]>();
  for (const id of cardIds) {
    const list: StmtTxn[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from("transactions")
        .select("id, date, amount, name")
        .eq("user_id", userId).eq("account_id", id).gte("date", since)
        .order("date", { ascending: false }).order("id").range(from, from + 999);
      const chunk = (data ?? []) as { id: string; date: string; amount: number; name: string | null }[];
      for (const t of chunk) {
        const row = { id: t.id, date: t.date, amount: Number(t.amount), name: t.name };
        if (!isCardPayment(row)) list.push(row);
      }
      if (chunk.length < 1000) break;
    }
    cardTxns.set(id, list);
  }

  for (const s of live) {
    const card = accts.get(s.pays_account_id)!;
    const cutoff = card.bill_cutoff_day!;
    const cardCur = card.currency ?? home;
    const payCur = accts.get(s.account_id!)?.currency ?? home;
    const cardRate = await rate(cardCur);
    const payRate = await rate(payCur);
    if (cardRate == null || payRate == null) continue;

    const cands = candidatesFor(s, txns);
    const paid = statementsFromPayments(
      cands.map((t) => ({
        id: t.id, date: t.date,
        // Payment amount in the card's currency: the statement balance is stated in the card's currency.
        amount: round2((Math.abs(Number(t.amount)) * payRate) / cardRate),
      })),
      cutoff,
    );

    for (const p of paid) {
      const key = `${card.id}|${p.periodStart}|${p.periodEnd}`;
      const prev = byKey.get(key);
      if (prev && prev.source !== "payment") { result.manual++; continue; }
      if (prev && prev.source === "payment" && prev.source_txn_id === p.txnId && Math.abs(prev.statement_balance - p.balance) < 0.005) {
        result.unchanged++;
        continue;
      }
      const rows = (cardTxns.get(card.id) ?? []).filter((r) => r.date >= shift(p.periodStart, -10) && r.date <= shift(p.periodEnd, 10));
      const rec = reconcileStatement(rows, p.periodStart, p.periodEnd, p.balance);
      // Only close a period whose transactions actually add up to the paid amount; otherwise leave it open
      // for the user to enter by hand rather than store choices that do not reconcile.
      if (!rec.exact) { result.mismatch++; continue; }

      let statementId: string;
      if (prev) {
        const { error } = await supabase.from("card_statements")
          .update({ statement_balance: p.balance, source: "payment", source_txn_id: p.txnId })
          .eq("id", prev.id).eq("user_id", userId);
        if (error) throw new Error(error.message);
        statementId = prev.id;
        result.updated++;
      } else {
        const { data: ins, error } = await supabase.from("card_statements")
          .insert({ user_id: userId, account_id: card.id, period_start: p.periodStart, period_end: p.periodEnd, statement_balance: p.balance, source: "payment", source_txn_id: p.txnId })
          .select("id").single<{ id: string }>();
        if (error || !ins) throw new Error(error?.message ?? "Couldn't save the statement");
        statementId = ins.id;
        result.created++;
      }
      await supabase.from("card_statement_txns").delete().eq("statement_id", statementId);
      if (rec.choices.length) {
        const { error } = await supabase.from("card_statement_txns")
          .insert(rec.choices.map((c) => ({ statement_id: statementId, transaction_id: c.id, included: c.included })));
        if (error) throw new Error(error.message);
      }
    }
  }
  return result;
}
