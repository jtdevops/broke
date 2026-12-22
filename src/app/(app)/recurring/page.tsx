import { EmptyBank } from "@/components/EmptyBank";
import Link from "next/link";
import { AskButton } from "@/components/Assistant";
import { BillAdvice, billName, CARD_NOTE, loadBills } from "@/components/BillsOnCards";
import { Merchant } from "@/components/Merchant";
import { CancelActions } from "@/components/CancelActions";
import { AddBill } from "@/components/AddBill";
import { SavingsTransfers } from "@/components/SavingsTransfers";
import { KeepStream } from "@/components/KeepStream";
import { PaysCard } from "@/components/PaysCard";
import { SkipNext } from "@/components/SkipNext";
import { MarkPaid } from "@/components/MarkPaid";
import { CardStatementButton } from "@/components/CardStatementButton";
import { RecurringEdit } from "@/components/RecurringEdit";
import { RecurringAmountButton } from "@/components/RecurringAmountButton";
import { RecurringToggle } from "@/components/RecurringToggle";
import { loadRecurringAmounts, type AmountDetail } from "@/lib/recurring-amount-server";
import { isStaleRecurring } from "@/lib/recurring-amount";
import { cardBillAmounts, cardOpenAmounts, type Open } from "@/lib/card-bills";
import { addDays } from "@/lib/insights";
import { firstAfterSkip } from "@/lib/cycle";
import { standingTransfers, type Acct as MoveAcct, type Txn as MoveTxn } from "@/lib/standing-transfers";
import { SubscriptionAlerts } from "@/components/SubscriptionAlerts";
import { allRows, getUser, today as userToday } from "@/lib/data";
import { dayLabel, FREQ_LABEL, FREQ_PER_MONTH, money, plural, ymd } from "@/lib/format";
import { categoryOf, negotiable, subscriptionAlerts, type Charge } from "@/lib/subscriptions";

type Stream = {
  id: string;
  merchant_name: string;
  frequency: string;
  average_amount: number;
  last_amount: number | null;
  last_date: string | null;
  next_date: string | null;
  ends_on: string | null;
  skip_from: string | null;
  skip_to: string | null;
  paid_cycle: string | null;
  paid_on: string | null;
  is_income: boolean;
  active: boolean;
  status: string | null;
  pays_account_id: string | null;
  account_id: string | null;
  next_amount: number | null;
  next_amount_date: string | null;
  category: { id: string; key: string; label: string; color: string; icon: string } | null;
};

// A payment that looks like a card bill: the row offers the link. All recurring offers it on every bill.
const CARDISH = /\b(card|mastercard|visa|amex|american express)\b/i;

export default async function Recurring({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const all = tab === "all";
  const { supabase, user } = await getUser();
  const uid = user!.id;
  const now = await userToday();
  const today = ymd(now);
  // Own streams and charges only; a partner's shared recurring charges are not yours to pay or cancel.
  const { data, error } = await supabase
    .from("recurring")
    .select("id, merchant_name, frequency, average_amount:home_average, last_amount, last_date, next_date, ends_on, skip_from, skip_to, paid_cycle, paid_on, is_income, active, status, pays_account_id, account_id, next_amount, next_amount_date, category:categories(id, key, label, color, icon)")
    .eq("user_id", uid)
    // Stopped streams stay in the list so they can be kept again; the Upcoming tab filters them out.
    .order("next_date", { ascending: true, nullsFirst: false });
  if (error) throw new Error(error.message);
  const streams = (data ?? []) as unknown as Stream[];
  // Each row's amount follows its latest non-ignored payment, falling back to the stored average.
  const amounts = await loadRecurringAmounts(supabase, uid, streams.map((s) => ({ ...s, average_amount: Number(s.average_amount), last_amount: s.last_amount == null ? null : Number(s.last_amount), next_amount: s.next_amount == null ? null : Number(s.next_amount) })), today);
  const amountOf = (s: Stream) => amounts.get(s.id)?.amount ?? s.average_amount;
  // A stopped stream is not a bill any more, so only the All recurring tab shows it, and totals leave it out.
  // An automatic stream whose latest payment is far older than its rhythm (Plaid can keep a stale prediction)
  // is treated as stopped too.
  const stale = (s: Stream) => s.status !== "MANUAL" && s.status !== "KEPT" &&
    isStaleRecurring(s.frequency, amounts.get(s.id)?.sourceDate ?? s.last_date, today);
  const live = streams.filter((s) => s.status !== "TOMBSTONED" && !stale(s));
  const stopped = streams.filter((s) => s.status === "TOMBSTONED" || stale(s));
  if (!streams.length) {
    const { count } = await supabase.from("accounts").select("id", { count: "exact", head: true }).eq("user_id", uid).neq("type", "investment");
    if (!count) return <EmptyBank title="See your subscriptions and bills" body="Link a bank and broke finds charges that repeat, what they cost a month and when each is due." />;
  }
  const since = ymd(new Date(now.getTime() - 400 * 864e5));
  const [cardBills, logoRows, txns, cardRows, cardAmounts, opens, acctsRows, catRows] = await Promise.all([
    loadBills(),
    streams.length
      ? allRows<{ merchant_name: string | null; logo_url: string }>((f, t) =>
          supabase.from("transactions").select("merchant_name, logo_url").eq("user_id", uid).in("merchant_name", [...new Set(streams.map((s) => s.merchant_name))]).not("logo_url", "is", null).order("id").range(f, t))
      : [],
    allRows<Charge>((f, t) => supabase.from("transactions").select("merchant_name, name, amount, date, plaid_category").eq("user_id", uid).gt("amount", 0).gte("date", since).order("id").range(f, t)),
    supabase.from("accounts").select("id, name, custom_name, mask").eq("user_id", uid).eq("type", "credit").order("name"),
    cardBillAmounts(supabase, uid, today),
    // Charges so far in the statement that is still open: what the payment after next is building towards.
    cardOpenAmounts(supabase, uid, today),
    supabase.from("accounts").select("id, name, custom_name, mask, type, subtype").eq("user_id", uid).eq("type", "depository").order("name"),
    supabase.from("categories").select("id, label").order("label"),
  ]);
  // The accounts a bill can be paid from, named the way Accounts names them.
  const deposit = (acctsRows.data ?? []) as { id: string; name: string; custom_name: string | null; type: string; subtype: string | null }[];
  const payFrom = deposit.map((a) => ({ id: a.id, name: a.custom_name || a.name }));
  // The cards a payment can settle, named the way Accounts names them.
  const cards = ((cardRows.data ?? []) as { id: string; name: string; custom_name: string | null; mask: string | null }[])
    .map((c) => ({ id: c.id, name: c.custom_name || c.name }));
  const logos = new Map(logoRows.map((r) => [r.merchant_name, r.logo_url]));
  const alerts = subscriptionAlerts(live, txns);
  const advice = new Map(cardBills.items.map((x) => [x.r.id, x]));
  const switchable = cardBills.items.filter((x) => x.gainMine >= 1);
  const cardGain = switchable.reduce((t, x) => t + x.gainMine, 0);
  const ctx: RowCtx = { logos, txns, state: user?.user_metadata?.profile?.state, advice, money: cardBills.money, cards, bills: cardAmounts, opens, all, accounts: payFrom, today, cats: (catRows.data ?? []) as { id: string; label: string }[], amounts };

  const visible = live.filter((s) => (all ? true : s.active && !s.is_income && (!s.next_date || (s.next_date >= today && (!s.ends_on || s.next_date <= s.ends_on)))));

  // Money you move between your own accounts, on a rhythm. Only offered when it is news: a row already pointing at
  // that account for that amount means you have tracked it.
  const moveIds = deposit.map((a) => a.id);
  const { data: moves } = moveIds.length > 1
    ? await supabase.from("transactions").select("id, account_id, date, amount, name").in("account_id", moveIds).gte("date", addDays(today, -120))
    : { data: [] };
  const tracked = live.filter((s) => s.pays_account_id && moveIds.includes(s.pays_account_id));
  const found = moveIds.length > 1
    ? standingTransfers((moves ?? []) as MoveTxn[], deposit as MoveAcct[], today).filter(
        (f) => !tracked.some((s) => s.pays_account_id === f.to_id && Math.abs(Number(s.average_amount) - f.amount) < Math.max(5, f.amount * 0.05)),
      )
    : [];
  const isBill = (s: Stream) => s.category?.key === "RENT_AND_UTILITIES" || s.category?.key === "LOAN_PAYMENTS";
  const subs = visible.filter((s) => !s.is_income && !isBill(s));
  const bills = visible.filter((s) => !s.is_income && isBill(s));
  const income = visible.filter((s) => s.is_income);
  const monthly = streams.filter((s) => s.active && !s.is_income).reduce((t, b) => t + amountOf(b) * (FREQ_PER_MONTH[b.frequency] ?? 0), 0);

  return (
    <div className="grid grid-cols-1 gap-6 @5xl:grid-cols-[1.6fr_1fr] items-start">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="pill-tabs">
            <Link scroll={false} href="/recurring" className={`pill-tab !py-1 !px-3 ${all ? "" : "pill-tab-active"}`}>Upcoming</Link>
            <Link scroll={false} href="/recurring?tab=all" className={`pill-tab !py-1 !px-3 ${all ? "pill-tab-active" : ""}`}>All recurring</Link>
          </div>
          <AddBill accounts={payFrom} toAccounts={payFrom} today={today} />
        </div>
        <SavingsTransfers found={found} />
        <SubscriptionAlerts alerts={alerts} />
        <Section ctx={ctx} title="Subscriptions" rows={subs} empty="You have no subscriptions yet. broke spots them after a charge repeats a few times." />
        <Section ctx={ctx} title="Bills & Utilities" rows={bills} empty="You have no bills & utilities yet." />
        {!!cardBills.items.length && (
          <p className="px-1 text-xs text-muted">
            Statement totals come from the card&apos;s charges by date. If a card&apos;s transactions mix transaction dates and post dates, the total may differ from the official statement.
          </p>
        )}
        {all && <Section ctx={ctx} title="Income" rows={income} empty="No recurring income found yet." />}
        {all && !!stopped.length && (
          <div className="space-y-3">
            <div className="section-label px-1">Stopped</div>
            <section className="card overflow-hidden">
              {stopped.map((s) => (
                <div key={s.id} id={`recurring-${s.id}`} className="row-hover scroll-mt-24 target:bg-[var(--brand-soft)] flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4 border-b border-line last:border-0 opacity-70">
                  <Merchant name={amounts.get(s.id)?.displayName ?? s.merchant_name} logo={logos.get(s.merchant_name)} color={s.category?.color} icon={s.category?.icon} />
                  <div className="flex-1 min-w-0">
                    <div className="truncate font-medium">{billName(amounts.get(s.id)?.displayName ?? s.merchant_name)}</div>
                    <div className="text-xs text-muted">Stopped: broke has not seen this charge repeat. Keep it and it counts in your bills from now on.</div>
                  </div>
                  <span className="tabular text-muted">{money(amountOf(s))}</span>
                  <KeepStream id={s.id} />
                </div>
              ))}
            </section>
          </div>
        )}
      </div>

      <div className="space-y-6">
        <section className="card p-6">
          <div className="section-label">Per month</div>
          <div className="figure mt-2">{money(monthly)}</div>
          <p className="text-sm text-muted mt-1">across {plural(streams.filter((s) => s.active && !s.is_income).length, "recurring charge")}</p>
        </section>
        {cardBills.country.cards && !!cardBills.items.length && (
          <section className="card p-6 space-y-2">
            <div className="section-label">Earn more on these</div>
            {cardGain >= 1
              ? <p>Paying {switchable.length === 1 ? "one of these" : `${switchable.length} of these`} with a card you already have earns about <span className="font-medium tabular">{cardBills.money(cardGain)} a year</span> back.</p>
              : <p>Nothing to switch to a card you already have.</p>}
            <p className="text-xs text-muted">{CARD_NOTE}</p>
          </section>
        )}
        <section className="rounded-3xl bg-plum text-white border border-white/10 p-6 space-y-3">
          <div className="text-lg font-semibold">Looking to cancel a subscription?</div>
          <p className="text-sm text-white/75">Ask broke AI which ones you barely use and how to cancel each one.</p>
          <AskButton q="Which of my subscriptions should I cancel, and how do I cancel each one?" className="inline-block bg-white text-plum rounded-full px-5 py-2 text-sm font-medium">Ask broke AI</AskButton>
        </section>
      </div>
    </div>
  );
}

type RowCtx = {
  logos: Map<string | null, string>; txns: Charge[]; state?: string; all: boolean;
  advice: Map<string, Parameters<typeof BillAdvice>[0]["item"]>; money: (n: number) => string;
  cards: { id: string; name: string }[]; bills: Map<string, number>; // a linked card payment's statement amount
  opens: Map<string, Open>; // charges so far in the statement still open, for the payment after next
  accounts: { id: string; name: string }[]; today: string; // for a bill you added yourself
  cats: { id: string; label: string }[]; // the categories a recurring row can be filed under
  amounts: Map<string, AmountDetail>; // effective amount and matching payments for each recurring row
};

function Section({ title, rows, empty, ctx: { logos, txns, state, advice, money: money0, cards, bills, opens, all, accounts, today, cats, amounts } }: { title: string; rows: Stream[]; empty: string; ctx: RowCtx }) {
  return (
    <div className="space-y-3">
      <div className="section-label px-1">{title}</div>
      <section className="card overflow-hidden">
        {rows.length ? (
          rows.map((s) => (
            <div key={s.id} id={`recurring-${s.id}`} className={`row-hover scroll-mt-24 target:bg-[var(--brand-soft)] flex flex-wrap items-start gap-x-4 gap-y-3 px-6 py-4 border-b border-line last:border-0 ${s.active ? "" : "opacity-50"}`}>
              <Merchant name={amounts.get(s.id)?.displayName ?? s.merchant_name} logo={logos.get(s.merchant_name)} color={s.category?.color} icon={s.category?.icon} />
              <div className="flex-1 min-w-[14rem] basis-[18rem]">
                <div className="truncate font-medium">{billName(amounts.get(s.id)?.displayName ?? s.merchant_name)}</div>
                <div className="text-xs text-muted">
                  {FREQ_LABEL[s.frequency] ?? s.frequency}
                  {s.next_date ? ` · next ${dayLabel(s.next_date)}` : s.last_date ? ` · last ${dayLabel(s.last_date)}` : ""}
                  {s.ends_on ? ` · ends ${dayLabel(s.ends_on)}` : ""}
                  {s.paid_cycle && s.next_date && s.next_date <= s.paid_cycle ? ` · paid ${dayLabel(s.paid_on ?? s.paid_cycle)}` : ""}
                  {s.skip_from && s.skip_to ? ` · skipped to ${dayLabel(s.next_date && s.next_date <= s.skip_to ? firstAfterSkip(s.next_date, s.frequency, s.skip_to) : s.skip_to)}` : ""}
                  {amounts.get(s.id)?.nextAmount != null ? ` · ${amounts.get(s.id)!.nextAmountDate === s.next_date ? "next amount" : `${dayLabel(amounts.get(s.id)!.nextAmountDate!)} amount`} ${money(amounts.get(s.id)!.nextAmount!)}` : ""}
                </div>
                {(() => {
                  const to = s.pays_account_id ? accounts.find((a) => a.id === s.pays_account_id)?.name : null;
                  return to ? <div className="text-xs text-muted">Auto transfer to {to}</div> : null;
                })()}
                {advice.has(s.id) && <div className="mt-1"><BillAdvice item={advice.get(s.id)!} money={money0} /></div>}
              </div>
              <span className={`tabular font-medium ${s.is_income ? "text-good" : ""}`}>
                {money(bills.get(s.id) ?? amounts.get(s.id)?.amount ?? s.average_amount)}
                {bills.has(s.id) && <span className="block text-[11px] font-normal text-muted">this statement</span>}
                {!bills.has(s.id) && amounts.get(s.id)?.fromLast && <span className="block text-[11px] font-normal text-muted">latest payment</span>}
                {(opens.get(s.id)?.so_far ?? 0) >= 1 && (
                  <span className="block text-[11px] font-normal text-muted">≈{money(opens.get(s.id)!.so_far)} so far this cycle</span>
                )}
              </span>
              <div className="flex flex-wrap gap-2 items-center justify-end basis-full @xl:basis-auto @xl:ml-auto @xl:max-w-[58%]">
                {!s.is_income && (!!s.pays_account_id || all || CARDISH.test(s.merchant_name)) && (
                  <PaysCard id={s.id} value={s.pays_account_id} cards={cards} />
                )}
                {!s.is_income && s.pays_account_id && cards.some((c) => c.id === s.pays_account_id) && s.next_date && (
                  <CardStatementButton cardId={s.pays_account_id} cardName={cards.find((c) => c.id === s.pays_account_id)!.name} nextDate={s.next_date} recurringId={s.id} />
                )}
                {s.status === "MANUAL" && (
                  <AddBill accounts={accounts} toAccounts={accounts} today={today} trigger="row"
                    bill={{ id: s.id, merchant_name: s.merchant_name, average_amount: s.average_amount, frequency: s.frequency, next_date: s.next_date, account_id: null, pays_account_id: s.pays_account_id, ends_on: s.ends_on, skip_from: s.skip_from, skip_to: s.skip_to }} />
                )}
                {!s.is_income && <CancelActions stream={s} kind={negotiable(s.merchant_name, categoryOf(s, txns))} state={state} />}
                <RecurringEdit id={s.id} categoryId={s.category?.id ?? null} cats={cats} isIncome={s.is_income} />
                {!s.is_income && s.next_date && <MarkPaid id={s.id} nextDate={s.next_date} paidCycle={s.paid_cycle} today={today} />}
                {!s.is_income && s.next_date && <SkipNext id={s.id} nextDate={s.next_date} skipFrom={s.skip_from} skipTo={s.skip_to} />}
                {!bills.has(s.id) && <RecurringAmountButton recurringId={s.id} />}
                <RecurringToggle id={s.id} active={s.active} />
              </div>
            </div>
          ))
        ) : (
          <p className="px-6 py-5 text-sm text-muted">{empty}</p>
        )}
      </section>
    </div>
  );
}
