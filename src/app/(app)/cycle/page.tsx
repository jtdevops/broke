import Link from "next/link";
import { EmptyBank } from "@/components/EmptyBank";
import { cashInsights } from "@/lib/cash";
import { addMonths, payCycle, perPay, previousOccurrence, type Ev } from "@/lib/cycle";
import { checkingForecast, type FStream } from "@/lib/forecast";
import { WeeklyForecast } from "@/components/WeeklyForecast";
import { PayPeriods } from "@/components/PayPeriods";
import { ShowRunning } from "@/components/ShowRunning";
import { CheckingMonths, type MonthGroup } from "@/components/CheckingMonths";
import { consolidateEarlier, type PostedTxn } from "@/lib/posted-match";
import { getUser, today as userToday } from "@/lib/data";
import { dayLabel, money, money0, ymd } from "@/lib/format";
import { activeReserve, addDays, extraOn, isPaycheck, paused, streamAmount, transferDate, type Reserve } from "@/lib/insights";

// Days between charges for the frequencies that repeat by days. Monthly and up step by calendar month.
const DAY_STEP: Record<string, number> = { WEEKLY: 7, BIWEEKLY: 14, SEMI_MONTHLY: 15 };
const MONTH_STEP: Record<string, number> = { MONTHLY: 1, QUARTERLY: 3, ANNUALLY: 12 };

// Every date a repeating row lands on, from its next date to the end of the window. `from` may be earlier than
// today, so a pay period that is already under way keeps its already-dated items.
function occurrences(first: string, frequency: string, from: string, until: string, ends?: string | null) {
  const out: string[] = [];
  const days = DAY_STEP[frequency];
  const months = MONTH_STEP[frequency];
  // A row with a last day stops there, even when the window runs past it.
  const stop = ends && ends < until ? ends : until;
  let d = first;
  for (let i = 0; i < 40 && d <= stop; i++) {
    if (d >= from) out.push(d);
    if (days) d = addDays(d, days);
    else if (months) d = addMonths(d, months);
    else break;
  }
  return out;
}

export default async function Cycle() {
  const { supabase, user } = await getUser();
  const { count } = await supabase.from("accounts").select("id", { count: "exact", head: true }).eq("user_id", user!.id);
  if (!count) return <EmptyBank title="The month ahead" body="Link a bank and broke places your bills in the weeks they land, with a running total and whether the lowest point needs money from savings." />;

  const now = await userToday();
  const today = ymd(now);
  const until = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 0)).toISOString().slice(0, 10);
  const profile = (user!.user_metadata?.profile ?? {}) as { match?: string; income?: string; reserve?: Reserve; forecast?: { weekStart?: number; weeks?: number; accountId?: string; months?: number; runningBalances?: boolean } };
  const { safe: { cash }, streams } = await cashInsights(supabase, profile, { userId: user!.id, today });
  const { data: depRows } = await supabase.from("accounts")
    .select("id, name, custom_name, type, subtype, included, bal:home_balance").eq("user_id", user!.id).eq("type", "depository").order("name");
  const dep = (depRows ?? []) as { id: string; name: string; custom_name: string | null; subtype: string | null; included: boolean; bal: number | null }[];
  const checkingAccts = dep.filter((a) => a.subtype === "checking");
  const forecastAccts = (checkingAccts.length ? checkingAccts : dep).filter((a) => a.included);
  const fc = profile.forecast ?? {};
  const weekStart = Number.isInteger(fc.weekStart) && fc.weekStart! >= 0 && fc.weekStart! <= 6 ? fc.weekStart! : 0;
  const weeksCount = Number.isInteger(fc.weeks) && fc.weeks! >= 2 && fc.weeks! <= 8 ? fc.weeks! : 4;
  const showRunning = fc.runningBalances !== false;
  const fAcct = forecastAccts.find((a) => a.id === fc.accountId) ?? forecastAccts[0];
  // Start from the posted (current) balance, matching what the bank shows as the account balance.
  const fBal = Number(fAcct?.bal ?? 0);
  const fWeeks = fAcct
    ? checkingForecast(streams as unknown as FStream[], fAcct.id, fBal, today, weekStart, weeksCount)
    : [];

  const events: Ev[] = [];
  // Start one pay back, so Pay to pay also shows the period you are in now (its pay and the bills that have
  // already landed in it). The running balance below still starts from today forward.
  const prevPay = streams
    .filter((s) => s.is_income && isPaycheck(s) && s.next_date && s.frequency)
    .map((s) => previousOccurrence(s.next_date!, s.frequency!, today))
    .filter((d): d is string => !!d)
    .sort()
    .pop() ?? null;
  const eventFrom = prevPay && prevPay < today ? prevPay : today;

  // Occurrences already past (inside the current pay period) are stepped back from next_date so the list
  // shows the whole period, not only its future half.
  const earlier = (first: string, frequency: string) => {
    const out: string[] = [];
    let d = previousOccurrence(first, frequency, today);
    for (let i = 0; d && d >= eventFrom && i < 12; i++) {
      out.push(d);
      d = previousOccurrence(d, frequency, d);
    }
    return out.sort();
  };

  for (const s of streams) {
    if (!s.next_date || !s.frequency) continue;
    const dates = [...earlier(s.next_date, s.frequency), ...occurrences(s.next_date, s.frequency, eventFrom, until, s.ends_on)];
    if (s.is_income) {
      if (!isPaycheck(s)) continue;
      for (const date of dates) events.push({ name: s.merchant_name, date, amount: s.next_amount != null && date === s.next_amount_date ? Number(s.next_amount) : Number(s.average_amount), kind: "pay", account_id: s.account_id ?? null, posted: date === today && !!s.posted_today ? true : undefined, ref_date: s.ref_date ?? s.last_date ?? null });
    } else {
      // A charge on a card is not a bank outflow. The card bill carries it, and that one leaves the bank.
      if (s.account_type === "credit") continue;
      // First: the closed statement, which is final. Then the charges already on the open statement (what is
      // currently owed beyond the next payment); later ones use the usual payment amount.
      // A skipped stretch keeps its place in the week, greyed, and moves no money.
      const firstIdx = dates.findIndex((d) => d >= today);
      const fi = firstIdx < 0 ? 0 : firstIdx;
      dates.forEach((date, i) => {
        const postedToday = date === today && ((s.ref_date ?? s.last_date ?? null) === date || !!s.posted_today);
        const base = s.next_amount != null && date === s.next_amount_date ? Number(s.next_amount)
          : i === fi ? streamAmount(s)
          : i === fi + 1 ? (s.open_estimate ?? s.open_so_far ?? s.bill ?? Number(s.average_amount))
          : Number(s.average_amount);
        events.push({
          name: s.merchant_name, date,
          amount: postedToday ? Number(s.average_amount) : base,
          kind: paused(s, date) ? "skipped" : (s.paid_cycle && s.next_date && s.next_date <= s.paid_cycle && date === s.paid_cycle) ? "paid" : "bill", paid_posted: s.paid_cycle && s.next_date && s.next_date <= s.paid_cycle && date === s.paid_cycle ? !!s.paid_posted : undefined, account_id: s.account_id ?? null, posted: date === today && !!s.posted_today ? true : undefined, ref_date: s.ref_date ?? s.last_date ?? null,
        });
      });
    }
  }

  // The savings set aside on each pay, when the reserve is on. Same rule as safe to spend: an amount a standing
  // transfer row already moves is not counted again here.
  const reserve = activeReserve(profile.reserve);
  const savingsRows = streams.filter((s) => s.pays_type === "depository").map((s) => streamAmount(s));
  const covered = (amount?: number) => !!amount && savingsRows.some((a) => Math.abs(a - amount) < Math.max(1, amount * 0.02));
  const pays = [...new Set(events.filter((e) => e.kind === "pay").map((e) => e.date))].sort();
  if (reserve.on) {
    for (const pay of pays) {
      // A reserve transfer on a pay that is already past has left the bank already, so it is not added again.
      if (pay < today) continue;
      const t = reserve.transfer?.amount && !covered(reserve.transfer.amount) ? reserve.transfer : null;
      const date = t ? transferDate(pay, t) : pay;
      const extra = extraOn(date, reserve.extra) && !covered(reserve.extra?.amount) ? reserve.extra!.amount : 0;
      const amount = (t?.amount ?? 0) + extra;
      if (amount > 0) events.push({ name: t && extra ? "Savings transfer and extra" : t ? "Savings transfer" : "Extra savings", date, amount, kind: "savings" });
    }
  }

  // The elapsed half of the current pay period is checked against the bank's own posted transactions: a row
  // that already posted shows the real date, name and amount; anything unmatched stays as the forecast said.
  const evAccts = [...new Set(events.map((e) => e.account_id).filter((id): id is string => !!id))];
  let posted: PostedTxn[] = [];
  if (events.some((e) => e.date < today) && evAccts.length) {
    const { data } = await supabase.from("transactions")
      .select("id, account_id, date, amount, name, merchant_name, custom_name")
      .eq("user_id", user!.id).eq("ignored", false).in("account_id", evAccts)
      // A few days before the payday: a bill can post a day or two before the period starts and still be this
      // period's bill. Only rows inside the period are added as extras; earlier ones can only match a forecast row.
      .gte("date", addDays(eventFrom, -5)).lt("date", today);
    posted = (data ?? []) as PostedTxn[];
  }
  const allEvents = consolidateEarlier(events, posted, today, eventFrom);
  // Today's already-posted items are inside today's balance, so the month-ahead totals and next-bill line skip them.
  const futureEvents = allEvents.filter((e) => e.date > today || (e.date === today && !e.posted));
  const c = payCycle(cash, futureEvents, today, until);
  const periods = perPay(allEvents, pays, until);
  const nextBill = [...futureEvents].filter((e) => e.kind === "bill").sort((a, b) => a.date.localeCompare(b.date))[0];

  // Real checking transactions for last month and this month, grouped by calendar month, to compare with the
  // pay periods above. Includes every posted row on the checking accounts, not just the ones a bill row covers.
  const monthKey = today.slice(0, 7);
  const monthsCount = Number.isInteger(fc.months) && fc.months! >= 2 && fc.months! <= 12 ? fc.months! : 2;
  const monthKeys = Array.from({ length: monthsCount }, (_, i) => addMonths(`${monthKey}-01`, -i).slice(0, 7));
  const chkIds = (forecastAccts.length ? forecastAccts : dep.filter((a) => a.included)).map((a) => a.id);
  const monthRows: { id: string; account_id: string; date: string; amount: number; name: string; merchant_name: string | null; custom_name: string | null; category: { label: string } | { label: string }[] | null }[] = [];
  if (chkIds.length) {
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from("transactions")
        .select("id, account_id, date, amount, name, merchant_name, custom_name, category:categories(label)")
        .eq("user_id", user!.id).eq("ignored", false).in("account_id", chkIds)
        .gte("date", `${monthKeys[monthKeys.length - 1]}-01`).lte("date", today)
        .order("date").order("id").range(from, from + 999);
      const chunk = (data ?? []) as typeof monthRows;
      monthRows.push(...chunk);
      if (chunk.length < 1000) break;
    }
  }
  const byMonth = new Map<string, MonthGroup>();
  for (const m of monthKeys) {
    byMonth.set(m, {
      key: m,
      label: new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }),
      current: m === monthKey, inflow: 0, outflow: 0, txs: [],
    });
  }
  for (const t of monthRows) {
    const g = byMonth.get(t.date.slice(0, 7));
    if (!g) continue;
    const amt = Number(t.amount);
    if (amt < 0) g.inflow += Math.abs(amt); else g.outflow += amt;
    const cat = Array.isArray(t.category) ? t.category[0] : t.category;
    g.txs.push({ id: t.id, date: t.date, name: (t.custom_name || t.merchant_name || t.name).trim(), amount: amt, category: cat?.label ?? null, accountId: t.account_id });
  }
  const monthGroups = monthKeys.map((k) => byMonth.get(k)!).filter(Boolean);

  // Opening bank balance at the start of the first pay period, backed out from today's posted balance by
  // the posted items on the forecast account. Pay to pay then runs that balance forward through every item.
  const paySigned = (e: Ev) => (e.kind === "pay" ? e.amount : e.kind === "skipped" || (e.kind === "paid" && e.paid_posted) ? 0 : -e.amount);
  const payFrom = periods[0]?.pay ?? today;
  const payOpening = fAcct
    ? fBal - allEvents.filter((e) => e.date >= payFrom && e.date < today && e.posted && (!e.account_id || e.account_id === fAcct.id)).reduce((s, e) => s + paySigned(e), 0)
    : 0;

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-2 max-w-5xl">
        <p className="text-sm text-muted max-w-3xl">
          Every bill broke knows about, in the week it lands, with what is left after each week. Card payments use the card&apos;s own statement, worked out from its charges by date, so a total may differ from the official statement when charges mix transaction dates and post dates.
          To <Link href="/recurring" className="underline underline-offset-2">Recurring</Link> to add a bill that never repeats in your feed.
        </p>
        <ShowRunning on={showRunning} />
      </div>

      <section className="card grid grid-cols-2 @md:grid-cols-4 divide-y @md:divide-y-0 @md:divide-x divide-line">
        {[
          ["In the bank now", cash, ""],
          ["Bills to " + dayLabel(until), c.bills, ""],
          ["Savings set aside", c.savings, ""],
          ["Lowest point", c.low.amount, c.short > 0 ? "text-bad" : "text-good"],
        ].map(([label, v, cls]) => (
          <div key={label as string} className="px-6 py-4">
            <div className="section-label">{label}</div>
            <div className={`text-xl font-semibold tracking-[-0.02em] tabular mt-1 ${cls}`}>{money0(v as number)}</div>
          </div>
        ))}
      </section>

      {/* The balance left in the bank, nothing else. Negative is allowed and says so. */}
      {!!fAcct && !!fWeeks.length && (
        <WeeklyForecast
          weeks={fWeeks}
          accounts={forecastAccts.map((a) => ({ id: a.id, label: a.custom_name || a.name }))}
          accountId={fAcct.id}
          weekStart={weekStart}
          weeksCount={weeksCount}
          today={today}
          showRunning={showRunning}
        />
      )}

      <section className="card p-6 space-y-2">
        <div className="text-lg font-semibold">
          Your bank balance on {dayLabel(until)} will be <span className={`tabular ${c.end < 0 ? "text-bad" : ""}`}>{money(c.end)}</span>
        </div>
        <p className="text-sm text-muted">
          Lowest point {money(c.low.amount)} on {dayLabel(c.low.date)}
          {c.low.amount < 0 ? ", which is below zero." : "."}
          {nextBill ? ` The next bill is ${nextBill.name} on ${dayLabel(nextBill.date)}.` : ""}
        </p>
      </section>

      {!!periods.length && <PayPeriods periods={periods} today={today} showRunning={showRunning} openingBalance={payOpening} />}

      <CheckingMonths months={monthGroups} monthsCount={monthsCount} />

      {!events.length && (
        <p className="text-sm text-muted">
          Nothing repeats yet, so there is nothing to place. Link a bank, or add a bill yourself under{" "}
          <Link href="/recurring" className="underline underline-offset-2">Recurring</Link>.
        </p>
      )}
    </div>
  );
}
