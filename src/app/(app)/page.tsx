import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { CategoryCheck, type Checks } from "@/components/CategoryCheck";
import { CountryBanner } from "@/components/CountryPicker";
import { EmptyBank } from "@/components/EmptyBank";
import { GoLiveCard } from "@/components/GoLiveCard";
import { Merchant } from "@/components/Merchant";
import { PayFound } from "@/components/PayFound";
import { PayQuestion } from "@/components/PayQuestion";
import { SyncButton } from "@/components/PlaidButtons";
import { TxnList } from "@/components/TxnList";
import { WeekCard } from "@/components/WeekCard";
import { categories, getUser, moneyByMonth, today, TXN_SELECT, withAccountNames, type Txn } from "@/lib/data";
import { dateLabel, money0, monthStart, ymd } from "@/lib/format";
import { deterministicMoves, ladder } from "@/lib/plan";
import { myCashInsights } from "@/lib/cash";
import { cardBillAmounts } from "@/lib/card-bills";
import { loadRecurringAmounts } from "@/lib/recurring-amount-server";
import { myPlanFacts } from "@/lib/plan-facts";
import { payGuess } from "@/lib/pay";
import { moneyPicture } from "@/lib/steps";
import { fetchChecks } from "@/lib/unsure";

// "Is this right?", collapsed to one line, only when a category waits to be checked. It streams, so it never holds the page.
async function HomeCheck({ checks }: { checks: Promise<Checks> }) {
  const c = await checks;
  return c.total > 0 ? <CategoryCheck initial={c} closed /> : null;
}

// Pay the bank filed as something else (lib/pay.ts). Streams in beside the rest.
async function PayCheck({ uid, today, notPay }: { uid: string; today: string; notPay: string[] }) {
  const { supabase } = await getUser();
  const since = ymd(new Date(Date.parse(today) - 90 * 864e5));
  const { data } = await supabase.from("transactions").select("date, amount, name, merchant_name, custom_name, category:categories(id, key, label, kind)")
    .eq("user_id", uid).eq("ignored", false).lt("amount", -200).gte("date", since).limit(500);
  type R = { date: string; amount: number; name: string; merchant_name: string | null; custom_name: string | null; category: { key: string; label: string; kind: string } | null };
  const rows = (data ?? []) as unknown as R[];
  const name = (r: R) => r.merchant_name ?? r.name;
  const pay = payGuess(rows.map((r) => ({ name: name(r), date: r.date, amount: Number(r.amount), kind: r.category?.kind ?? null })), notPay);
  if (!pay) return null;
  const { data: income } = await supabase.from("categories").select("id").eq("key", "INCOME").is("user_id", null).maybeSingle();
  if (!income) return null;
  const filedAs = rows.find((r) => name(r) === pay.name)?.category?.label ?? "something else";
  return <PayFound pay={pay} filedAs={filedAs} incomeId={income.id as string} notPay={notPay} />;
}

// Until next pay: the check the Excel sheet did. Cash, minus the bills and savings moved out before the next pay. Shown only when the savings reserve is on.
async function UntilNextPay({ profile }: { profile: Record<string, unknown> }) {
  if (!(profile.reserve as { on?: boolean } | undefined)?.on) return null;
  const { safe: s } = await myCashInsights();
  return (
    <section className="card p-5 space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-muted">After everything due by {dateLabel(s.payday, { month: "short", day: "numeric" })}</span>
      </div>
      {/* The balance you will be left with, positive or negative. No advice, just the number. */}
      <p className={`text-2xl font-semibold tabular tracking-[-0.02em] ${s.safe < 0 ? "text-bad" : ""}`}>{money0(s.safe)}</p>
      <p className="text-sm text-muted">{money0(s.cash)} in your {s.where}, minus {money0(s.due)} going out before then.</p>
      {s.onCardDue > 0 && (
        <p className="text-xs text-muted">
          Card charges due before then ({money0(s.onCardDue)}) are not counted here. They leave with your card bill.
        </p>
      )}
      {s.bills.length > 0 && (
        <ul className="space-y-2 text-sm">
          {s.bills.map((b) => (
            <li key={`${b.date}-${b.name}`} className="flex items-center gap-3">
              <span className="flex-1 min-w-0 truncate">{b.name}</span>
              <span className="text-muted shrink-0">{dateLabel(b.date, { month: "short", day: "numeric" })}</span>
              <span className="tabular shrink-0 w-16 text-right">{money0(b.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      {s.skipped.length > 0 && (
        <p className="text-xs text-muted">
          Skipped this time: {s.skipped.map((b) => `${b.name} on ${dateLabel(b.date, { month: "short", day: "numeric" })}`).join(", ")}.
        </p>
      )}
    </section>
  );
}

// One line pointing at the plan, or the one question broke needs answered. Streams in: the plan facts are the slow part.
async function NextStep({ profile }: { profile: Record<string, unknown> }) {
  const facts = await myPlanFacts();
  if (ladder(facts).spare == null) return <section className="card p-5 space-y-3"><p className="font-medium">What do you get paid?</p><PayQuestion profile={profile} /></section>;
  const next = deterministicMoves(facts, money0)[0];
  if (!next) return null;
  return (
    <Link href="/plan" className="card-link px-5 py-3.5 flex items-center gap-3">
      <span className="text-sm text-muted shrink-0">Next</span>
      <span className="flex-1 min-w-0 truncate">{next.title}</span>
      <ChevronRight size={18} className="text-muted shrink-0" />
    </Link>
  );
}

// Home is for a glance: what you have, what went out this month, what's coming up, what you spent last.
// The working pages (Spending, Budgets, Money plan) are one click away.
export default async function Dashboard() {
  const { supabase, user } = await getUser();
  const uid = user!.id;
  const profile = user?.user_metadata?.profile;
  const now = await today(); // the user's date at UTC midnight: read it with getUTC* and ymd
  const day = ymd(now), soon = ymd(new Date(now.getTime() + 14 * 864e5));
  const checks = (fetchChecks(supabase, uid, day) as Promise<Checks>).catch(() => ({ rows: [], total: 0 })); // starts now, beside the queries below

  // Own rows only: an account a partner shares is on the Accounts page, not in your totals.
  const [{ data: recent }, { data: accounts }, { data: noRate }, { data: bills }, rows, cats, cardAmounts] = await Promise.all([
    supabase.from("transactions").select(TXN_SELECT).eq("user_id", uid).order("date", { ascending: false }).order("id").limit(5),
    supabase.from("accounts").select("type, subtype, current_balance:home_balance, included").eq("user_id", uid),
    supabase.rpc("fx_missing"),
    supabase.from("recurring").select("id, merchant_name, logo_url, frequency, average_amount:home_average, last_amount, next_amount, next_amount_date, next_date, paid_cycle, account_id").eq("user_id", uid).eq("active", true).eq("is_income", false).neq("status", "TOMBSTONED").gte("next_date", day).lte("next_date", soon).order("next_date").limit(10),
    moneyByMonth(supabase, ymd(monthStart(now))),
    categories(),
    // A card payment's own statement, when it is linked to the card, beats its average.
    cardBillAmounts(supabase, uid, day),
  ]);

  if (!accounts?.length) return <EmptyBank />;

  // Upcoming bills use the latest payment (minus ignored ones), like the Recurring page.
  // An occurrence dated today that already posted is in today's balance, so it is not still coming up.
  const upcomingAmounts = bills?.length
    ? await loadRecurringAmounts(supabase, uid, bills.map((b) => ({
        id: b.id as string, merchant_name: b.merchant_name as string, frequency: b.frequency as string, account_id: (b.account_id as string | null) ?? null,
        next_date: (b.next_date as string | null) ?? null, is_income: false, average_amount: Number(b.average_amount),
        last_amount: b.last_amount == null ? null : Number(b.last_amount),
        next_amount: b.next_amount == null ? null : Number(b.next_amount), next_amount_date: (b.next_amount_date as string | null) ?? null,
      })), day)
    : new Map();
  const upcoming = (bills ?? [])
    .filter((b) => !(b.next_date === day && upcomingAmounts.get(b.id as string)?.todayPosted))
    .filter((b) => !((b as { paid_cycle?: string | null }).paid_cycle && (b.next_date as string) <= (b as { paid_cycle?: string | null }).paid_cycle!))
    .slice(0, 4);

  const txns = withAccountNames((recent ?? []) as unknown as Txn[]);
  type Acct = { type: string; subtype: string | null };
  const bal = (pred: (a: Acct) => boolean) => {
    const list = accounts.filter((a) => a.included && pred(a));
    return list.length ? list.reduce((s, a) => s + Number(a.current_balance ?? 0), 0) : null;
  };
  const owed = bal((a) => a.type === "credit" || a.type === "loan");
  const tiles = [
    { label: "In your bank", value: bal((a) => a.type === "depository" && a.subtype !== "savings"), href: "/accounts" },
    { label: "Savings", value: bal((a) => a.type === "depository" && a.subtype === "savings"), href: "/accounts" },
    { label: "Investments", value: bal((a) => a.type === "investment"), href: "/accounts" },
    { label: "You owe", value: owed == null ? null : Math.abs(owed), href: "/debt" },
  ].filter((t) => t.value != null);

  const pic = moneyPicture(rows, cats, ymd(monthStart(now)).slice(0, 7), null);
  const monthName = dateLabel(day, { month: "long" });

  return (
    <div className="space-y-4 max-w-4xl">
      <GoLiveCard country={profile?.country} userId={user?.id} />
      {!profile?.country && <CountryBanner profile={profile ?? {}} />}
      {!!noRate?.length && <p className="card px-5 py-3 text-sm text-muted">Totals leave out money in {(noRate as string[]).join(", ")}. No exchange rate is available for it.</p>}

      <section className={`card overflow-hidden grid grid-cols-2 ${tiles.length >= 4 ? "@3xl:grid-cols-4" : tiles.length === 3 ? "@3xl:grid-cols-3" : ""}`}>
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="row-hover p-5 space-y-1">
            <span className="block text-sm text-muted">{t.label}</span>
            <span className="block text-2xl font-semibold tabular tracking-[-0.02em]">{money0(t.value!)}</span>
          </Link>
        ))}
      </section>

      <Suspense fallback={null}><PayCheck uid={uid} today={day} notPay={(user?.user_metadata?.not_pay as string[] | undefined) ?? []} /></Suspense>
      <Suspense fallback={null}><NextStep profile={profile ?? {}} /></Suspense>
      <Suspense fallback={null}><UntilNextPay profile={profile ?? {}} /></Suspense>
      <Suspense fallback={null}><HomeCheck checks={checks} /></Suspense>
      <WeekCard />

      <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-2 items-start">
        <section className="card p-5 space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm text-muted">Spent in {monthName}</span>
            <Link href="/spending" className="text-sm text-muted hover:text-ink">See all</Link>
          </div>
          <p className="text-2xl font-semibold tabular tracking-[-0.02em]">{money0(pic.spent)}</p>
          {pic.spent > 0 ? (
            <>
              <div className="flex h-2 gap-0.5 rounded-full overflow-hidden" aria-hidden>
                {pic.slices.map((s) => <div key={s.label} style={{ width: `${(s.amount / pic.spent) * 100}%`, background: s.color }} />)}
              </div>
              <ul className="space-y-1.5 text-sm">
                {pic.slices.slice(0, 3).map((s) => (
                  <li key={s.label} className="flex justify-between gap-3">
                    <span className="flex items-center gap-2 min-w-0"><span className="size-2 rounded-full shrink-0" style={{ background: s.color }} /><span className="truncate">{s.label}</span></span>
                    <span className="tabular text-muted">{money0(s.amount)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="text-sm text-muted">Nothing yet this month.</p>}
        </section>

        <section className="card p-5 space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm text-muted">Coming up</span>
            <Link href="/recurring" className="text-sm text-muted hover:text-ink">See all</Link>
          </div>
          {upcoming.length ? (
            <ul className="space-y-2.5">
              {upcoming.map((b) => {
                const rawName = (b.merchant_name as string).replace(/\s*\(\s*\)\s*$/, "");
                const name = upcomingAmounts.get(b.id as string)?.displayName ?? rawName;
                // The statement amount when the card is linked, else the latest payment (or average).
                const amount = cardAmounts.get(b.id as string) ?? upcomingAmounts.get(b.id as string)?.amount ?? Number(b.average_amount);
                return (
                  <li key={b.id as string}>
                    <Link
                      href={`/transactions?q=${encodeURIComponent(rawName)}`}
                      title={`See every ${name} charge`}
                      className="flex items-center gap-3 text-sm row-hover rounded-xl -mx-2 px-2 py-1"
                    >
                      <Merchant name={rawName} logo={b.logo_url as string | null} />
                      <span className="flex-1 min-w-0 truncate">{name}</span>
                      <span className="text-muted shrink-0">{dateLabel(b.next_date as string, { month: "short", day: "numeric" })}</span>
                      <span className="tabular shrink-0 w-16 text-right">{money0(amount)}</span>
                      <ChevronRight size={15} className="text-muted shrink-0" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-sm text-muted">Nothing due in the next 2 weeks.</p>}
        </section>
      </div>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-2">
          <span className="text-sm text-muted">Latest spending</span>
          <span className="flex items-center gap-4"><SyncButton subtle /><Link href="/transactions" className="text-sm text-muted hover:text-ink">See all</Link></span>
        </div>
        {txns.length ? <TxnList txns={txns} today={day} /> : <p className="px-5 pb-5 text-sm text-muted">No transactions yet. Press sync in a minute.</p>}
      </section>
    </div>
  );
}
