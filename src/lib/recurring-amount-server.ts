import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { candidatesFor, clean, effectiveAmount, isFixedAmountStream, nearestOccurrence, type AmountStream, type AmountTxn } from "@/lib/recurring-amount";
import { nextOccurrence } from "@/lib/cycle";

export type AmountRow = { id: string; date: string; name: string; amount: number; ignored: boolean };
export type AmountDetail = {
  amount: number;
  sourceDate: string | null;
  sourceName: string | null;
  fromLast: boolean;
  fallback: number;
  displayName: string;
  /** The latest matching transaction, for linking a forecast row back to real activity. */
  refId: string | null;
  refDate: string | null;
  /** True when an occurrence dated today already matches a posted transaction today (already in today's balance). */
  todayPosted: boolean;
  /** For a cycle marked paid early: true once a matching payment is already in the account's transactions. */
  paidPosted: boolean;
  rows: AmountRow[];
  nextDate: string | null;
  /** One-off override for one upcoming occurrence, only while that cycle is still upcoming and not yet posted. */
  nextAmount: number | null;
  nextAmountDate: string | null;
  /** Upcoming occurrence dates this row can put the override on (first 8). */
  nextDates: string[];
  /** Whatever override is stored on the row, active or stale (so it can be cleared). */
  storedNextAmount: number | null;
};

type StreamRow = AmountStream & { average_amount: number };

/**
 * Effective recurring amounts in home currency for every stream: the latest matching payment (not ignored),
 * or the stored average when there is none / everything is ignored.
 */
export async function loadRecurringAmounts(supabase: SupabaseClient, userId: string, streams: StreamRow[], today: string): Promise<Map<string, AmountDetail>> {
  const out = new Map<string, AmountDetail>();
  if (!streams.length) return out;

  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 730 * 864e5).toISOString().slice(0, 10);
  const txns: AmountTxn[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase.from("transactions")
      .select("id, account_id, date, amount, name, merchant_name, custom_name")
      .eq("user_id", userId).eq("ignored", false).gte("date", since)
      .order("date", { ascending: false }).order("id").range(from, from + 999);
    const chunk = (data ?? []) as AmountTxn[];
    txns.push(...chunk);
    if (chunk.length < 1000) break;
  }

  const ids = streams.map((s) => s.id);
  const ignoredBy = new Map<string, Set<string>>();
  const { data: ign } = await supabase.from("recurring_amount_ignores").select("recurring_id, transaction_id").eq("user_id", userId).in("recurring_id", ids);
  for (const r of (ign ?? []) as { recurring_id: string; transaction_id: string }[]) {
    const set = ignoredBy.get(r.recurring_id) ?? new Set<string>();
    set.add(r.transaction_id);
    ignoredBy.set(r.recurring_id, set);
  }

  const { data: home } = await supabase.rpc("home_currency");
  const { data: accts } = await supabase.from("accounts").select("id, currency").eq("user_id", userId);
  const curOf = new Map(((accts ?? []) as { id: string; currency: string | null }[]).map((a) => [a.id, a.currency ?? (home as string)]));
  const rates = new Map<string, number>();
  async function rateFor(accountId: string | null | undefined) {
    const cur = (accountId && curOf.get(accountId)) || (home as string);
    if (cur === home) return 1;
    if (rates.has(cur)) return rates.get(cur)!;
    const { data: r } = await supabase.rpc("fx", { src: cur, dst: home as string, d: today });
    const n = r == null ? 1 : Number(r);
    rates.set(cur, n);
    return n;
  }

  for (const s of streams) {
    const ignored = ignoredBy.get(s.id) ?? new Set<string>();
    const rate = await rateFor(s.account_id);
    const eff = effectiveAmount({ ...s, average_amount: Number(s.average_amount) }, txns, ignored, (a) => a * rate);
    // A rename rule sets custom_name on the payments: use it for the stream's display name too.
    const named = eff.candidates.find((t) => !ignored.has(t.id)) ?? eff.candidates[0];
    const displayName = named?.custom_name?.trim() || s.merchant_name;
    const rows: AmountRow[] = candidatesFor(s, txns).slice(0, 24).map((t) => ({
      id: t.id, date: t.date, name: t.custom_name || t.merchant_name || t.name, amount: Math.abs(Number(t.amount) * rate), ignored: ignored.has(t.id),
    }));
    // The override is for one upcoming occurrence only: once a payment for that cycle is in the feed, it's spent.
    const od = s.next_amount_date ?? null;
    const postedOverrideCycle = !!od && eff.candidates.some((t) => nearestOccurrence(t.date, od, s.frequency).date >= od);
    const overrideActive = s.next_amount != null && !!od && (!s.next_date || od >= s.next_date) && !postedOverrideCycle;
    const nextDates: string[] = [];
    if (s.next_date) {
      let d: string | null = s.next_date;
      for (let i = 0; i < 12 && d; i++) {
        if (d >= today) nextDates.push(d);
        d = nextOccurrence(d, s.frequency);
        if (nextDates.length >= 8) break;
      }
      if (!nextDates.length) nextDates.push(s.next_date);
    }
    // An occurrence due today can already be in today's posted balance. Name matching catches most rows;
    // for transfers tracked by hand the bank line ("TRANSFER OUT") doesn't carry the row's label, so fall
    // back to a same-account transaction today with the same direction and a close amount.
    const expectedToday = isFixedAmountStream(s.merchant_name) ? Math.abs(Number(s.last_amount ?? s.average_amount)) : eff.amount;
    const dueToday = !!s.next_date && !!s.frequency && nearestOccurrence(today, s.next_date, s.frequency).date === today;
    let todayTxn = eff.candidates.find((t) => t.date === today) ?? null;
    if (!todayTxn && dueToday) {
      const wantIn = !!s.is_income;
      todayTxn = txns.find((t) =>
        t.date === today
        && (!s.account_id || !t.account_id || t.account_id === s.account_id)
        && (wantIn ? Number(t.amount) < 0 : Number(t.amount) > 0)
        && Math.abs(Math.abs(Number(t.amount)) * rate - expectedToday) <= Math.max(1, expectedToday * 0.02)
      ) ?? null;
    }
    const refTxn = todayTxn ?? eff.candidates[0] ?? null;
    // A bill marked paid early: check whether its payment has landed in the account's transactions yet.
    // If it has, today's balance already includes it; if not, the forecast must still take the money out.
    let paidPosted = false;
    if (s.paid_cycle && s.next_date && s.next_date <= s.paid_cycle && s.account_id) {
      const anchor = s.paid_on ?? s.paid_cycle;
      const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
      const lo = shift(anchor, -7), hi = shift(anchor, 10);
      const want = clean(s.merchant_name);
      const wantRaw = s.merchant_name.trim().toLowerCase();
      paidPosted = txns.some((t) => {
        if (t.account_id && s.account_id && t.account_id !== s.account_id) return false;
        if (t.date < lo || t.date > hi) return false;
        if (s.is_income ? Number(t.amount) >= 0 : Number(t.amount) <= 0) return false;
        const exact = [t.custom_name, t.merchant_name, t.name].some((v) => (v ?? "").trim().toLowerCase() === wantRaw);
        if (exact) return true;
        const names = [clean(t.merchant_name || t.name), clean(t.custom_name ?? "")];
        return names.some((n) => n && (n === want || n.includes(want) || want.includes(n)));
      });
    }
    out.set(s.id, {
      amount: eff.amount,
      sourceDate: eff.sourceDate,
      sourceName: eff.sourceName,
      fromLast: eff.fromLast,
      fallback: Math.abs(Number(s.average_amount)),
      displayName,
      refId: refTxn?.id ?? null,
      refDate: refTxn?.date ?? null,
      todayPosted: !!todayTxn,
      paidPosted,
      rows,
      nextDate: s.next_date ?? null,
      nextDates,
      nextAmount: overrideActive ? Math.abs(Number(s.next_amount)) : null,
      nextAmountDate: overrideActive ? od : null,
      storedNextAmount: s.next_amount == null ? null : Math.abs(Number(s.next_amount)),
    });
  }
  return out;
}
