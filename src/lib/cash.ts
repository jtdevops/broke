import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cache } from "react";
import { getUser, moneyByMonth, sumOf, typicalMonthly, today as userToday } from "@/lib/data";
import { todayIn, ymd } from "@/lib/format";
import { isContribution } from "@/lib/invest";
import { activeReserve, addDays, ended, idleCash, matchCheck, paused, safeToSpend, streamAmount, type Acct, type Reserve, type Stream } from "@/lib/insights";
import { nextOccurrence } from "@/lib/cycle";
import { cardBillAmounts, cardOpenAmounts } from "@/lib/card-bills";
import { loadRecurringAmounts } from "@/lib/recurring-amount-server";
import { isStaleRecurring } from "@/lib/recurring-amount";

// Loads what the cash insights need and runs the math. Shared by the pages and the AI tools.
// Own accounts, streams and transactions only: a partner's shared accounts are not the viewer's cash.
// The AI tools may leave out userId (looked up) and today (New York date when there is no request cookie).
export async function cashInsights(supabase: SupabaseClient, profile?: { match?: string; income?: string; reserve?: Reserve }, opts: { userId?: string; today?: string } = {}) {
  const today = opts.today ?? todayIn();
  const uid = opts.userId ?? (await supabase.auth.getUser()).data.user?.id;
  if (!uid) throw new Error("Not signed in");
  const start = addDays(today, -90);
  const [{ data: accts }, { data: streams }, rows, { data: first }, typical, bills, opens] = await Promise.all([
    supabase.from("accounts").select(ACCT_COLS).eq("user_id", uid),
    // Two foreign keys point at accounts now, so each join names its constraint.
    supabase.from("recurring").select("id, merchant_name, frequency, average_amount:home_average, last_amount, last_date, next_date, ends_on, skip_from, skip_to, paid_cycle, paid_on, is_income, status, account_id, pays_account_id, account:accounts!recurring_account_id_fkey(type), pays:accounts!recurring_pays_account_id_fkey(type), next_amount, next_amount_date").eq("active", true).eq("user_id", uid).neq("status", "TOMBSTONED"),
    moneyByMonth(supabase, start),
    supabase.from("transactions").select("date").eq("user_id", uid).gte("date", start).order("date").limit(1),
    typicalMonthly(supabase, uid, today),
    cardBillAmounts(supabase, uid, today),
    // What the card owes so far this cycle, and where that lands when this statement closes.
    cardOpenAmounts(supabase, uid, today),
  ]);
  const a = toHome((accts ?? []) as (Acct & { id: string; bank_balance: number | null })[]);
  // A linked card payment carries its own statement amount, so safe to spend and the month's bills use it.
  // The account's kind comes along: a charge on a card is not money leaving the bank, the card bill is.
  // PostgREST hands a many-to-one join back as an object, but types it as an array, so accept both.
  type Joined = { account?: { type: string | null } | { type: string | null }[] | null; pays?: { type: string | null } | { type: string | null }[] | null };
  const s = ((streams ?? []) as unknown as (Stream & Joined)[]).map((x) => {
    const acc = Array.isArray(x.account) ? x.account[0] : x.account;
    const pays = Array.isArray(x.pays) ? x.pays[0] : x.pays;
    const open = opens.get(x.id ?? "");
    return {
      ...x,
      account_type: acc?.type ?? null,
      pays_type: pays?.type ?? null,
      bill: bills.get(x.id ?? "") ?? null,
      // The next payment after the one the closed statement covers: charges so far, carried to the cut-off day.
      projected: open?.projected ?? null,
      open_so_far: open?.so_far ?? null,
    };
  });

  // Recurring amounts follow the latest payment (minus anything the user ignored), falling back to the average.
  const amts = await loadRecurringAmounts(supabase, uid, s.map((x) => ({
    id: x.id!, merchant_name: x.merchant_name, frequency: x.frequency, account_id: x.account_id,
    next_date: x.next_date, paid_cycle: x.paid_cycle ?? null, paid_on: x.paid_on ?? null, is_income: x.is_income, average_amount: Number(x.average_amount), last_amount: x.last_amount == null ? null : Number(x.last_amount),
    next_amount: x.next_amount == null ? null : Number(x.next_amount), next_amount_date: x.next_amount_date ?? null,
  })), today);
  for (const x of s) {
    const d = amts.get(x.id ?? "");
    if (d) {
      x.average_amount = d.amount;
      // A one-off override applies only to its chosen occurrence date, and not once that payment has posted.
      x.next_amount = d.nextAmount;
      x.next_amount_date = d.nextAmount != null ? d.nextAmountDate : null;
      // Rename rules set custom_name on the payments; carry it to the stream name used in events/forecasts.
      if (d.displayName) x.merchant_name = d.displayName;
      // The latest matching transaction, so forecast rows can link back to real activity.
      x.ref_date = d.refDate ?? x.last_date ?? null;
      x.ref_id = d.refId ?? null;
      // A due-today occurrence already matching a posted transaction today is inside today's balance.
      x.posted_today = d.todayPosted;
      // A cycle marked paid early counts as cash out until its payment actually appears in the account.
      x.paid_posted = d.paidPosted;
    }
  }
  // Upcoming card bill estimate: what is already on the open statement plus recurring credit-card charges
  // (subscriptions, phone lines, etc.) expected to land before that statement closes.
  for (const x of s) {
    const open = opens.get(x.id ?? "");
    if (!open || x.pays_type !== "credit" || !x.pays_account_id) continue;
    let upcoming = 0;
    for (const y of s) {
      if (y.account_id !== x.pays_account_id || y.is_income || y.account_type !== "credit") continue;
      if (!y.next_date || !y.frequency) continue;
      let d: string | null = y.next_date;
      for (let i = 0; d && i < 16 && d <= open.closes; i++) {
        if (d >= today && !ended(y, d) && !paused(y, d) && !(d === today && y.posted_today)) {
          const amt = y.next_amount != null && d === y.next_amount_date ? Number(y.next_amount) : streamAmount(y);
          if (amt > 0) upcoming += amt;
        }
        d = nextOccurrence(d, y.frequency);
      }
    }
    x.open_upcoming = Math.round(upcoming * 100) / 100;
    x.open_estimate = Math.round((open.so_far + upcoming) * 100) / 100;
    // Credit-card bill exceptions to "use the latest payment": the card payment forecast comes from the
    // card's own statement/open transactions plus its recurring card charges, not the last bank payment.
    // When the next payment's statement is still open, its estimate IS that payment.
    if (open.for_next && x.open_estimate != null) x.bill = x.open_estimate;
  }

  const liveStreams = s.filter((x) => {
    if (x.status === "MANUAL" || x.status === "KEPT") return true;
    const last = amts.get(x.id ?? "")?.sourceDate ?? x.last_date;
    return !isStaleRecurring(x.frequency, last, today);
  });

  // Average monthly spend over the history we have, up to 90 days.
  const oldest = first?.[0]?.date ?? today;
  const months = Math.min(3, Math.max(1, (Date.parse(today) - Date.parse(oldest)) / 864e5 / 30));
  const monthlySpend = sumOf(rows, (r) => r.spend) / months;

  // 401(k) contributions in the last year, if investment transactions are synced (migration 0007). Missing table or no rows = unknown.
  // ponytail: counts every "contribution" row, so an employer match synced the same way inflates it; split by name if Plaid data shows both.
  let contributed: number | null = null;
  const plan = a.filter((x) => x.included && /401k|403b|457b/.test(x.subtype ?? "")).map((x) => x.id);
  if (plan.length) {
    const { data, error } = await supabase.from("investment_transactions").select("type, subtype, amount").in("account_id", plan).gte("date", addDays(today, -365));
    const rows = (data ?? []).map((x) => ({ ...x, amount: Number(x.amount) })).filter(isContribution); // same rule as the contribution tracker
    if (!error && rows.length) contributed = rows.reduce((n, x) => n + Math.abs(x.amount), 0);
  }

  return {
    today,
    monthlySpend,
    safe: safeToSpend(a, liveStreams, today, activeReserve(profile?.reserve)),
    idle: idleCash(a, monthlySpend),
    typicalIncome: typical?.income ?? null,
    typical, // income and spend of a typical month (typicalMonth), null until there's enough history
    streams: liveStreams,
    match: matchCheck(profile, liveStreams, typical?.income ?? null, contributed),
  };
}

// Balances in the home currency (migration 0015): available_balance gets the same rate as the account's balance.
// Rows selected as "current_balance:home_balance, bank_balance:balance, available_balance".
export const ACCT_COLS = "id, type, subtype, current_balance:home_balance, bank_balance:balance, available_balance, included";
export const toHome = <T extends Acct & { bank_balance: number | null }>(accts: T[]) => accts.map((x) => ({
  ...x,
  available_balance: x.available_balance != null && x.current_balance != null && x.bank_balance ? (x.available_balance * x.current_balance) / x.bank_balance : null,
}));

// The signed-in user's insights, loaded once per request however many components ask.
export const myCashInsights = cache(async () => {
  const { supabase, user } = await getUser();
  return cashInsights(supabase, user?.user_metadata?.profile, { userId: user?.id, today: ymd(await userToday()) });
});
