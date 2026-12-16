import Link from "next/link";
import { EmptyBank } from "@/components/EmptyBank";
import { cashInsights } from "@/lib/cash";
import { addMonths, payCycle, perPay, type Ev } from "@/lib/cycle";
import { checkingForecast, type FStream } from "@/lib/forecast";
import { WeeklyForecast } from "@/components/WeeklyForecast";
import { getUser, today as userToday } from "@/lib/data";
import { dayLabel, money, money0, ymd } from "@/lib/format";
import { activeReserve, addDays, extraOn, isPaycheck, paused, streamAmount, transferDate, type Reserve } from "@/lib/insights";

// Days between charges for the frequencies that repeat by days. Monthly and up step by calendar month.
const DAY_STEP: Record<string, number> = { WEEKLY: 7, BIWEEKLY: 14, SEMI_MONTHLY: 15 };
const MONTH_STEP: Record<string, number> = { MONTHLY: 1, QUARTERLY: 3, ANNUALLY: 12 };

// Every date a repeating row lands on, from its next date to the end of the window.
function occurrences(first: string, frequency: string, today: string, until: string, ends?: string | null) {
  const out: string[] = [];
  const days = DAY_STEP[frequency];
  const months = MONTH_STEP[frequency];
  // A row with a last day stops there, even when the window runs past it.
  const stop = ends && ends < until ? ends : until;
  let d = first;
  for (let i = 0; i < 40 && d <= stop; i++) {
    if (d >= today) out.push(d);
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
  const profile = (user!.user_metadata?.profile ?? {}) as { match?: string; income?: string; reserve?: Reserve; forecast?: { weekStart?: number; weeks?: number; accountId?: string } };
  const { safe: { cash }, streams } = await cashInsights(supabase, profile, { userId: user!.id, today });
  const { data: depRows } = await supabase.from("accounts")
    .select("id, name, custom_name, type, subtype, included, bal:home_balance").eq("user_id", user!.id).eq("type", "depository").order("name");
  const dep = (depRows ?? []) as { id: string; name: string; custom_name: string | null; subtype: string | null; included: boolean; bal: number | null }[];
  const checkingAccts = dep.filter((a) => a.subtype === "checking");
  const forecastAccts = (checkingAccts.length ? checkingAccts : dep).filter((a) => a.included);
  const fc = profile.forecast ?? {};
  const weekStart = Number.isInteger(fc.weekStart) && fc.weekStart! >= 0 && fc.weekStart! <= 6 ? fc.weekStart! : 0;
  const weeksCount = Number.isInteger(fc.weeks) && fc.weeks! >= 2 && fc.weeks! <= 8 ? fc.weeks! : 4;
  const fAcct = forecastAccts.find((a) => a.id === fc.accountId) ?? forecastAccts[0];
  const fWeeks = fAcct
    ? checkingForecast(streams as unknown as FStream[], fAcct.id, Number(fAcct.bal ?? 0), today, weekStart, weeksCount)
    : [];

  const events: Ev[] = [];
  for (const s of streams) {
    if (!s.next_date || !s.frequency) continue;
    const dates = occurrences(s.next_date, s.frequency, today, until, s.ends_on);
    if (s.is_income) {
      if (!isPaycheck(s)) continue;
      for (const date of dates) events.push({ name: s.merchant_name, date, amount: Number(s.average_amount), kind: "pay" });
    } else {
      // A charge on a card is not a bank outflow. The card bill carries it, and that one leaves the bank.
      if (s.account_type === "credit") continue;
      // The first payment is the statement amount when broke worked one out; later ones fall back to the average.
      // First: the closed statement, which is final. Then the open cycle at the pace so far; too early for a pace,
      // the last statement is a far better guess than a trailing average the card has outgrown.
      // A skipped stretch keeps its place in the week, greyed, and moves no money.
      dates.forEach((date, i) =>
        events.push({ name: s.merchant_name, date, amount: i === 0 ? streamAmount(s) : s.projected ?? s.bill ?? Number(s.average_amount), kind: paused(s, date) ? "skipped" : "bill" }),
      );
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
      const t = reserve.transfer?.amount && !covered(reserve.transfer.amount) ? reserve.transfer : null;
      const date = t ? transferDate(pay, t) : pay;
      const amount = (t?.amount ?? 0) + (extraOn(date, reserve.extra) && !covered(reserve.extra?.amount) ? reserve.extra!.amount : 0);
      if (amount > 0) events.push({ name: t && reserve.extra?.enabled ? "Savings transfer and extra" : "Savings transfer", date, amount, kind: "savings" });
    }
  }

  const c = payCycle(cash, events, today, until);
  const periods = perPay(events, pays, until);
  const nextBill = [...events].filter((e) => e.kind === "bill").sort((a, b) => a.date.localeCompare(b.date))[0];

  return (
    <div className="space-y-6 max-w-5xl">
      <p className="text-sm text-muted max-w-3xl">
        Every bill broke knows about, in the week it lands, with what is left after each week. Card payments use the card&apos;s own statement, worked out from its charges by date, so a total may differ from the official statement when charges mix transaction dates and post dates.
        To <Link href="/recurring" className="underline underline-offset-2">Recurring</Link> to add a bill that never repeats in your feed.
      </p>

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

      {!!periods.length && (
        <section className="card overflow-hidden">
          <div className="px-6 py-4 border-b border-line">
            <div className="card-title">Pay to pay</div>
            <p className="text-xs text-muted mt-0.5">What each pay has to carry, counting bills up to the next one.</p>
          </div>
          {periods.map((p) => (
            <div key={p.pay} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-6 py-3 border-b border-line last:border-0 text-sm">
              <span className="flex-1 min-w-0 truncate">{dayLabel(p.pay)} to {dayLabel(p.next)}</span>
              <span className="tabular text-good">+{money(p.income)}</span>
              <span className="tabular text-muted">-{money(p.bills)}</span>
              <span className={`tabular font-medium ${p.left < 0 ? "text-bad" : ""}`}>{money(p.left)}</span>
            </div>
          ))}
        </section>
      )}

      {!events.length && (
        <p className="text-sm text-muted">
          Nothing repeats yet, so there is nothing to place. Link a bank, or add a bill yourself under{" "}
          <Link href="/recurring" className="underline underline-offset-2">Recurring</Link>.
        </p>
      )}
    </div>
  );
}
