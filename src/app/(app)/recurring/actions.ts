"use server";

import { getUser, today as userToday } from "@/lib/data";
import { nextOccurrence } from "@/lib/cycle";
import { statementPeriod } from "@/lib/card-bill";
import { reconcileStatement, isCardPayment, type StmtTxn } from "@/lib/card-statement";
import { reconcilePastCardStatements, type AutoReconcileResult } from "@/lib/card-statement-sync";
import { loadRecurringAmounts, type AmountDetail } from "@/lib/recurring-amount-server";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export type StatementRow = StmtTxn & { byDate: boolean; included: boolean };
export type StatementForm = {
  accountId: string;
  accountName: string;
  periodStart: string;
  periodEnd: string;
  statementId: string | null;
  balance: number | null;
  dueDate: string | null;
  calculated: number;
  matched: number;
  rows: StatementRow[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;

async function loadForm(accountId: string, start: string, end: string): Promise<StatementForm> {
  const { supabase, user } = await getUser();
  if (!user) throw new Error("Not signed in");
  const { data: acct } = await supabase.from("accounts").select("id, name, custom_name, type").eq("id", accountId).eq("user_id", user.id).maybeSingle<{ id: string; name: string; custom_name: string | null; type: string }>();
  if (!acct || acct.type !== "credit") throw new Error("That is not a credit card account");

  const { data: stmt } = await supabase.from("card_statements")
    .select("id, statement_balance, due_date").eq("user_id", user.id).eq("account_id", accountId)
    .eq("period_start", start).eq("period_end", end).maybeSingle<{ id: string; statement_balance: number; due_date: string | null }>();

  const winStart = new Date(Date.parse(`${start}T00:00:00Z`) - 10 * 864e5).toISOString().slice(0, 10);
  const winEnd = new Date(Date.parse(`${end}T00:00:00Z`) + 10 * 864e5).toISOString().slice(0, 10);
  const { data: tr } = await supabase.from("transactions").select("id, date, amount, name")
    .eq("account_id", accountId).gte("date", winStart).lte("date", winEnd).order("date", { ascending: false }).order("id");
  const txns: StmtTxn[] = ((tr ?? []) as { id: string; date: string; amount: number; name: string | null }[])
    .map((t) => ({ id: t.id, date: t.date, amount: Number(t.amount), name: t.name })).filter((t) => !isCardPayment(t));

  const overrides = new Map<string, boolean>();
  if (stmt) {
    const { data: ov } = await supabase.from("card_statement_txns").select("transaction_id, included").eq("statement_id", stmt.id);
    for (const o of (ov ?? []) as { transaction_id: string; included: boolean }[]) overrides.set(o.transaction_id, o.included);
  }
  const rows: StatementRow[] = txns.map((t) => {
    const byDate = t.date >= start && t.date <= end;
    return { ...t, byDate, included: overrides.has(t.id) ? overrides.get(t.id)! : byDate };
  });
  const calculated = round2(txns.filter((t) => t.date >= start && t.date <= end).reduce((s, t) => s + t.amount, 0));
  const matched = round2(rows.filter((r) => r.included).reduce((s, r) => s + r.amount, 0));
  return {
    accountId,
    accountName: acct.custom_name || acct.name,
    periodStart: start, periodEnd: end,
    statementId: stmt?.id ?? null,
    balance: stmt ? Number(stmt.statement_balance) : null,
    dueDate: stmt?.due_date ?? null,
    calculated, matched, rows,
  };
}

/** The statement form for the period a payment on nextDate settles (cut-off based). */
export async function getCardStatementForm(accountId: string, nextDate: string): Promise<StatementForm> {
  const { supabase, user } = await getUser();
  if (!user) throw new Error("Not signed in");
  const { data: acct } = await supabase.from("accounts").select("id, bill_cutoff_day").eq("id", accountId).eq("user_id", user.id).maybeSingle<{ id: string; bill_cutoff_day: number | null }>();
  if (!acct) throw new Error("Account not found");
  const period = statementPeriod(nextDate, acct.bill_cutoff_day ?? 0);
  if (!period) throw new Error("Set a bill cut-off day on this card first");
  return loadForm(accountId, period.start, period.end);
}

export type PastStatement = { periodStart: string; periodEnd: string; balance: number; source: string };

/** The statement form for one chosen period (used to open a past statement from the list). */
export async function getCardStatementPeriod(accountId: string, start: string, end: string): Promise<StatementForm> {
  if (!DAY.test(start) || !DAY.test(end) || start > end) throw new Error("Choose a valid statement period");
  return loadForm(accountId, start, end);
}

/** Statements already stored for a card, newest period first. */
export async function listCardStatements(accountId: string): Promise<PastStatement[]> {
  const { supabase, user } = await getUser();
  if (!user) throw new Error("Not signed in");
  const { data } = await supabase.from("card_statements")
    .select("period_start, period_end, statement_balance, source")
    .eq("user_id", user.id).eq("account_id", accountId)
    .order("period_start", { ascending: false }).limit(60);
  return ((data ?? []) as { period_start: string; period_end: string; statement_balance: number; source: string | null }[])
    .map((s) => ({ periodStart: s.period_start, periodEnd: s.period_end, balance: Number(s.statement_balance), source: s.source ?? "manual" }));
}

/** Work out past statements from the card payments already imported (sync, linking, or the button). */
export async function reconcileCardHistory(recurringId?: string): Promise<AutoReconcileResult> {
  const { supabase, user } = await getUser();
  if (!user) throw new Error("Not signed in");
  return reconcilePastCardStatements(supabase, user.id, { recurringId });
}

/** Link a payment row to the card it settles; a newly linked card gets its past statements reconciled at once. */
export async function linkCardPayment(recurringId: string, cardId: string | null): Promise<AutoReconcileResult | null> {
  const { supabase, user } = await getUser();
  if (!user) throw new Error("Not signed in");
  const { data, error } = await supabase.from("recurring").update({ pays_account_id: cardId || null }).eq("id", recurringId).eq("user_id", user.id).select("id");
  if (error || !data?.length) throw new Error(error?.message ?? "Couldn't save that. Try again.");
  if (!cardId) return null;
  return reconcilePastCardStatements(supabase, user.id, { recurringId });
}

/** Save the actual statement balance for a period, work out the edge transactions that make it add up, and store them. */
export async function saveCardStatement(input: { accountId: string; periodStart: string; periodEnd: string; balance: number; dueDate?: string | null }): Promise<StatementForm> {
  const { supabase, user } = await getUser();
  if (!user) throw new Error("Not signed in");
  const { accountId, periodStart, periodEnd } = input;
  const balance = Number(input.balance);
  if (!DAY.test(periodStart) || !DAY.test(periodEnd) || periodStart > periodEnd) throw new Error("Choose a valid statement period");
  if (!Number.isFinite(balance) || balance < 0) throw new Error("Enter the statement balance");
  const dueDate = input.dueDate && DAY.test(input.dueDate) ? input.dueDate : null;

  const { data: acct } = await supabase.from("accounts").select("id, type").eq("id", accountId).eq("user_id", user.id).maybeSingle<{ id: string; type: string }>();
  if (!acct || acct.type !== "credit") throw new Error("That is not a credit card account");

  const { data: saved, error } = await supabase.from("card_statements")
    .upsert({ user_id: user.id, account_id: accountId, period_start: periodStart, period_end: periodEnd, statement_balance: balance, due_date: dueDate }, { onConflict: "account_id, period_start, period_end" })
    .select("id").single<{ id: string }>();
  if (error || !saved) throw new Error(error?.message ?? "Couldn't save the statement");

  // Work out which edge transactions make the card's transactions add up to the entered balance.
  const winStart = new Date(Date.parse(`${periodStart}T00:00:00Z`) - 10 * 864e5).toISOString().slice(0, 10);
  const winEnd = new Date(Date.parse(`${periodEnd}T00:00:00Z`) + 10 * 864e5).toISOString().slice(0, 10);
  const { data: tr } = await supabase.from("transactions").select("id, date, amount, name")
    .eq("account_id", accountId).gte("date", winStart).lte("date", winEnd);
  const txns: StmtTxn[] = ((tr ?? []) as { id: string; date: string; amount: number; name: string | null }[])
    .map((t) => ({ id: t.id, date: t.date, amount: Number(t.amount), name: t.name })).filter((t) => !isCardPayment(t));
  const rec = reconcileStatement(txns, periodStart, periodEnd, balance);

  await supabase.from("card_statement_txns").delete().eq("statement_id", saved.id);
  if (rec.choices.length) {
    const { error: insErr } = await supabase.from("card_statement_txns").insert(rec.choices.map((c) => ({ statement_id: saved.id, transaction_id: c.id, included: c.included })));
    if (insErr) throw new Error(insErr.message);
  }
  return loadForm(accountId, periodStart, periodEnd);
}

/** Update the include/exclude choices for a statement's transactions (only differences from the date rule are stored). */
export async function saveStatementChoices(input: { statementId: string; choices: { id: string; included: boolean }[] }): Promise<StatementForm> {
  const { supabase, user } = await getUser();
  if (!user) throw new Error("Not signed in");
  const { data: stmt } = await supabase.from("card_statements")
    .select("id, account_id, period_start, period_end").eq("id", input.statementId).eq("user_id", user.id).maybeSingle<{ id: string; account_id: string; period_start: string; period_end: string }>();
  if (!stmt) throw new Error("Statement not found");
  const start = stmt.period_start, end = stmt.period_end;
  const winStart = new Date(Date.parse(`${start}T00:00:00Z`) - 10 * 864e5).toISOString().slice(0, 10);
  const winEnd = new Date(Date.parse(`${end}T00:00:00Z`) + 10 * 864e5).toISOString().slice(0, 10);
  const { data: tr } = await supabase.from("transactions").select("id, date, amount, name")
    .eq("account_id", stmt.account_id).gte("date", winStart).lte("date", winEnd);
  const byId = new Map(((tr ?? []) as { id: string; date: string; amount: number; name: string | null }[]).map((t) => [t.id, t]));
  const flips: { statement_id: string; transaction_id: string; included: boolean }[] = [];
  for (const c of input.choices) {
    const t = byId.get(c.id);
    if (!t) continue;
    const byDate = t.date >= start && t.date <= end;
    if (c.included !== byDate) flips.push({ statement_id: stmt.id, transaction_id: c.id, included: c.included });
  }
  await supabase.from("card_statement_txns").delete().eq("statement_id", stmt.id);
  if (flips.length) {
    const { error } = await supabase.from("card_statement_txns").insert(flips);
    if (error) throw new Error(error.message);
  }
  return loadForm(stmt.account_id, start, end);
}

export type RecurringAmountForm = AmountDetail & { recurringId: string; merchantName: string };

async function amountFormFor(recurringId: string): Promise<RecurringAmountForm> {
  const { supabase, user } = await getUser();
  if (!user) throw new Error("Not signed in");
  const { data: s } = await supabase.from("recurring")
    .select("id, merchant_name, frequency, account_id, next_date, is_income, average_amount:home_average, last_amount, next_amount, next_amount_date")
    .eq("id", recurringId).eq("user_id", user.id).maybeSingle<{ id: string; merchant_name: string; frequency: string; account_id: string | null; next_date: string | null; is_income: boolean; average_amount: number; last_amount: number | null; next_amount: number | null; next_amount_date: string | null }>();
  if (!s) throw new Error("Recurring item not found");
  const now = await userToday();
  const today = now.toISOString().slice(0, 10);
  const detail = (await loadRecurringAmounts(supabase, user.id, [{ ...s, average_amount: Number(s.average_amount), last_amount: s.last_amount == null ? null : Number(s.last_amount), next_amount: s.next_amount == null ? null : Number(s.next_amount) }], today)).get(s.id);
  if (!detail) throw new Error("Couldn't read this item's payments");
  return { recurringId: s.id, merchantName: s.merchant_name, ...detail };
}

/** Set (or clear) a one-off amount for one upcoming payment date; it stops applying once that payment posts. */
export async function saveRecurringNextAmount(recurringId: string, amount: number | null, date?: string | null): Promise<RecurringAmountForm> {
  const { supabase, user } = await getUser();
  if (!user) throw new Error("Not signed in");
  const { data: s } = await supabase.from("recurring").select("id, next_date, frequency").eq("id", recurringId).eq("user_id", user.id).maybeSingle<{ id: string; next_date: string | null; frequency: string }>();
  if (!s) throw new Error("Recurring item not found");
  if (amount == null) {
    const { error } = await supabase.from("recurring").update({ next_amount: null, next_amount_date: null }).eq("id", recurringId).eq("user_id", user.id);
    if (error) throw new Error(error.message);
  } else {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) throw new Error("Enter an amount greater than 0");
    if (!s.next_date) throw new Error("This item has no next date to override");
    // Only an actual upcoming occurrence can carry the one-off amount.
    const allowed: string[] = [];
    let d: string | null = s.next_date;
    for (let i = 0; i < 12 && d; i++) {
      allowed.push(d);
      d = nextOccurrence(d, s.frequency);
    }
    const chosen = date || s.next_date;
    if (!allowed.includes(chosen)) throw new Error("Pick one of the upcoming payment dates");
    const { error } = await supabase.from("recurring").update({ next_amount: round2(n), next_amount_date: chosen }).eq("id", recurringId).eq("user_id", user.id);
    if (error) throw new Error(error.message);
  }
  return amountFormFor(recurringId);
}

/** Payments for one recurring item and the current recurring amount (latest payment, minus ignored ones). */
export async function getRecurringAmountForm(recurringId: string): Promise<RecurringAmountForm> {
  return amountFormFor(recurringId);
}

/** Save which payments are ignored for this item's recurring amount; the latest remaining one is used. */
export async function saveRecurringAmountIgnores(recurringId: string, ignoredIds: string[]): Promise<RecurringAmountForm> {
  const { supabase, user } = await getUser();
  if (!user) throw new Error("Not signed in");
  const { data: s } = await supabase.from("recurring").select("id").eq("id", recurringId).eq("user_id", user.id).maybeSingle<{ id: string }>();
  if (!s) throw new Error("Recurring item not found");
  await supabase.from("recurring_amount_ignores").delete().eq("recurring_id", recurringId).eq("user_id", user.id);
  const ids = [...new Set(ignoredIds)];
  if (ids.length) {
    const { data: own } = await supabase.from("transactions").select("id").eq("user_id", user.id).in("id", ids);
    const valid = (own ?? []) as { id: string }[];
    if (valid.length) {
      const { error } = await supabase.from("recurring_amount_ignores").insert(valid.map((t) => ({ user_id: user.id, recurring_id: recurringId, transaction_id: t.id })));
      if (error) throw new Error(error.message);
    }
  }
  return amountFormFor(recurringId);
}
