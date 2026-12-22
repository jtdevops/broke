import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getUser, today as userToday } from "@/lib/data";
import { periodOn, statementPeriod } from "@/lib/card-bill";
import { isCardPayment, type StatementChoice } from "@/lib/card-statement";
import { addDays } from "@/lib/insights";
import { dayLabel, money, ymd } from "@/lib/format";
import { loadRecurringAmounts } from "@/lib/recurring-amount-server";
import { matchRecurring, type Rec } from "@/lib/recurring-match";

type CardTxn = { id: string; date: string; amount: number; name: string | null; merchant_name: string | null; custom_name: string | null };
type Stmt = { id: string; period_start: string; period_end: string; statement_balance: number; due_date: string | null; source: string | null; source_txn_id: string | null };
type PayTxn = { id: string; date: string; amount: number };

const fmtDay = (d: string) => dayLabel(d);

export default async function CardPeriods({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getUser();
  if (!user) notFound();
  const { data: acct } = await supabase.from("accounts")
    .select("id, name, custom_name, mask, type, current_balance:balance, currency, bill_cutoff_day")
    .eq("id", id).eq("user_id", user.id).eq("type", "credit").maybeSingle<{
      id: string; name: string; custom_name: string | null; mask: string | null; type: string;
      current_balance: number | null; currency: string | null; bill_cutoff_day: number | null;
    }>();
  if (!acct) notFound();
  const today = ymd(await userToday());
  const cutoff = acct.bill_cutoff_day ?? 0;

  const [{ data: stData }, { data: recRows }] = await Promise.all([
    supabase.from("card_statements").select("id, period_start, period_end, statement_balance, due_date, source, source_txn_id")
      .eq("user_id", user.id).eq("account_id", acct.id).order("period_start", { ascending: false }),
    supabase.from("recurring").select("id, merchant_name, frequency, account_id, pays_account_id, next_date, paid_cycle, is_income, average_amount, last_amount, active, status, next_amount, next_amount_date").eq("user_id", user.id),
  ]);
  const recRaw = (recRows ?? []) as unknown as (Rec & { frequency: string; account_id: string | null; pays_account_id: string | null; paid_cycle: string | null; is_income: boolean; last_amount: number | null; next_amount: number | null; next_amount_date: string | null })[];
  const recAmounts = await loadRecurringAmounts(supabase, user.id, recRaw.filter((r) => r.status !== "TOMBSTONED").map((r) => ({
    id: r.id, merchant_name: r.merchant_name, frequency: r.frequency, account_id: r.account_id, next_date: r.next_date ?? null,
    is_income: r.is_income, average_amount: Number(r.average_amount), last_amount: r.last_amount == null ? null : Number(r.last_amount),
    next_amount: r.next_amount == null ? null : Number(r.next_amount), next_amount_date: r.next_amount_date ?? null,
  })), today);
  const recs = recRaw.map((r): Rec => ({ ...r, average_amount: recAmounts.get(r.id)?.amount ?? Number(r.average_amount) }));
  const statements = ((stData ?? []) as Stmt[]).map((s) => ({ ...s, statement_balance: Number(s.statement_balance) }));
  // Per-statement edge adjustments chosen when the statement was reconciled: these are what make the
  // listed transactions add up to the actual statement balance (including rows just outside the dates).
  const choicesByStmt = new Map<string, StatementChoice[]>();
  if (statements.length) {
    const { data: chRows } = await supabase.from("card_statement_txns")
      .select("statement_id, transaction_id, included")
      .in("statement_id", statements.map((s) => s.id));
    for (const r of (chRows ?? []) as { statement_id: string; transaction_id: string; included: boolean }[]) {
      const list = choicesByStmt.get(r.statement_id) ?? [];
      list.push({ id: r.transaction_id, included: r.included });
      choicesByStmt.set(r.statement_id, list);
    }
  }
  const nextPaymentDate = (recRaw.filter((r) => r.pays_account_id === acct.id && r.active && !r.is_income && r.status !== "TOMBSTONED" && r.next_date && r.next_date >= today && !(r.paid_cycle && r.next_date <= r.paid_cycle)).map((r) => r.next_date as string).sort()[0]) ?? null;
  const nextPaymentPeriod = nextPaymentDate && cutoff ? statementPeriod(nextPaymentDate, cutoff) : null;

  // Card transactions: all history, oldest first so the period running total builds from zero.
  const txns: CardTxn[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("transactions")
      .select("id, date, amount, name, merchant_name, custom_name")
      .eq("user_id", user.id).eq("account_id", acct.id)
      .order("date").order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    const chunk = (data ?? []) as CardTxn[];
    txns.push(...chunk.map((t) => ({ ...t, amount: Number(t.amount) })));
    if (chunk.length < 1000) break;
  }

  // Payment dates for older statements: source 'payment' rows point at the bank transaction that settled them.
  const sourceIds = [...new Set(statements.filter((s) => s.source_txn_id).map((s) => s.source_txn_id!))];
  const paidById = new Map<string, PayTxn>();
  if (sourceIds.length) {
    const { data: pt } = await supabase.from("transactions").select("id, date, amount").in("id", sourceIds);
    for (const t of (pt ?? []) as PayTxn[]) paidById.set(t.id, { ...t, amount: Number(t.amount) });
  }

  // Billing periods from the first transaction (or statement) through the period containing today.
  const dates = [...txns.map((t) => t.date), ...statements.map((s) => s.period_start)].filter(Boolean).sort();
  const stmtByKey = new Map(statements.map((s) => [`${s.period_start}|${s.period_end}`, s]));
  const periods: { start: string; end: string; statement?: Stmt }[] = [];
  if (cutoff >= 1 && cutoff <= 31 && dates.length) {
    let p = periodOn(dates[0], cutoff);
    const currentEnd = periodOn(today, cutoff)?.end ?? p!.end;
    for (let i = 0; p && i < 80; i++) {
      periods.push({ ...p, statement: stmtByKey.get(`${p.start}|${p.end}`) });
      if (p.end >= currentEnd) break;
      const next = periodOn(addDays(p.end, 1), cutoff);
      if (!next || next.end === p.end) break;
      p = next;
    }
  }
  // Any stored statement outside the generated range (e.g. no cut-off day set) still gets its own section.
  if (!periods.length) {
    if (cutoff >= 1 && cutoff <= 31) {
      for (const s of [...statements].sort((a, b) => a.period_start.localeCompare(b.period_start))) {
        if (!periods.some((p) => p.start === s.period_start && p.end === s.period_end)) periods.push({ start: s.period_start, end: s.period_end, statement: s });
      }
    } else {
      const end = txns.at(-1)?.date ?? today;
      periods.push({ start: txns[0]?.date ?? end, end });
    }
    periods.sort((a, b) => a.start.localeCompare(b.start));
  }

  const sections = periods.map((p) => {
    const choices = p.statement ? (choicesByStmt.get(p.statement.id) ?? []) : [];
    const pick = new Map(choices.map((c) => [c.id, c.included]));
    const rows = txns
      .filter((t) => {
        const payment = isCardPayment({ id: t.id, date: t.date, amount: t.amount, name: t.name });
        if (p.statement) {
          // Use the statement's own reconciliation for what counts; payments stay as visible reference rows.
          if (payment) return t.date >= p.start && t.date <= p.end;
          const byDate = t.date >= p.start && t.date <= p.end;
          return pick.has(t.id) ? pick.get(t.id)! : byDate;
        }
        return t.date >= p.start && t.date <= p.end;
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    let running = 0;
    let charges = 0, refunds = 0, payments = 0;
    const items = rows.map((t) => {
      const payment = isCardPayment({ id: t.id, date: t.date, amount: t.amount, name: t.name });
      const rec = payment ? null : matchRecurring({ ...t, name: t.name ?? "" }, recs.filter((r) => r.account_id === acct.id));
      if (payment) {
        payments += t.amount;
        return { t, payment, rec, running: null as number | null, edge: false };
      }
      running = Math.round((running + t.amount) * 100) / 100;
      if (t.amount >= 0) charges += t.amount; else refunds += t.amount;
      const byDate = t.date >= p.start && t.date <= p.end;
      const edge = !!p.statement && pick.has(t.id) && pick.get(t.id)! !== byDate;
      return { t, payment, rec, running, edge };
    });
    const total = Math.round(running * 100) / 100;
    let status: "paid" | "next" | "open" | "closed" | "statement";
    let paidOn: string | null = null;
    if (p.statement) {
      if (p.statement.source === "payment" && p.statement.source_txn_id && paidById.has(p.statement.source_txn_id)) {
        status = "paid";
        paidOn = paidById.get(p.statement.source_txn_id)!.date;
      } else if (nextPaymentPeriod && nextPaymentPeriod.start === p.start && nextPaymentPeriod.end === p.end) {
        status = "next";
      } else if (p.end >= today) {
        status = "open";
      } else {
        status = "statement";
      }
    } else if (p.start <= today && today <= p.end) {
      status = "open";
    } else {
      status = "closed";
    }
    return { ...p, items, charges, refunds, payments, total, status, paidOn };
  });

  // Newest first: open period, then the statement being paid next, then history.
  const ordered = [...sections].reverse();
  const current = sections.find((s) => s.status === "open");
  const nextDue = sections.find((s) => s.status === "next");
  const isOpenDefault = (s: (typeof sections)[number]) => s.status === "open" || s.status === "next" || s.start === ordered[0]?.start;

  const title = `${acct.custom_name || acct.name}${acct.mask ? ` ··${acct.mask}` : ""}`;
  return (
    <div className="space-y-5 max-w-4xl">
      <div className="space-y-2">
        <Link href="/accounts" className="text-sm text-muted hover:text-ink inline-flex items-center gap-1.5"><ArrowLeft size={14} /> Accounts</Link>
        <h1 className="text-xl font-semibold tracking-[-0.01em]">{title}</h1>
        <p className="text-sm text-muted">
          Transactions by billing period{cutoff ? ` (cut-off day ${cutoff})` : ""}, with a balance starting from zero in each period.
        </p>
      </div>

      <div className="card grid grid-cols-1 @md:grid-cols-3 divide-y @md:divide-y-0 @md:divide-x divide-line">
        <div className="px-6 py-4">
          <div className="section-label">Card balance</div>
          <div className="text-xl font-semibold tabular mt-1">{money(Number(acct.current_balance ?? 0), acct.currency)}</div>
        </div>
        <div className="px-6 py-4">
          <div className="section-label">Open period so far</div>
          <div className="text-xl font-semibold tabular mt-1">{current ? money(current.total, acct.currency) : "—"}</div>
          {current && <div className="text-xs text-muted">closes {fmtDay(current.end)}</div>}
        </div>
        <div className="px-6 py-4">
          <div className="section-label">Next payment</div>
          <div className="text-xl font-semibold tabular mt-1">{nextPaymentDate ? money(nextDue?.statement?.statement_balance ?? nextDue?.total ?? 0, acct.currency) : "—"}</div>
          {nextPaymentDate && <div className="text-xs text-muted">{fmtDay(nextPaymentDate)}{nextDue ? ` · ${fmtDay(nextDue.start)} – ${fmtDay(nextDue.end)}` : ""}</div>}
        </div>
      </div>

      {!cutoff && (
        <p className="text-sm text-muted">Set a bill cut-off day on this card (Accounts → Edit) to split transactions into statement periods.</p>
      )}

      <div className="space-y-3">
        {ordered.map((s) => {
          const label = `${fmtDay(s.start)} – ${fmtDay(s.end)}`;
          const statusText = s.status === "paid" ? `Paid${s.paidOn ? ` ${fmtDay(s.paidOn)}` : ""}`
            : s.status === "next" ? `Next payment${nextPaymentDate ? ` · ${fmtDay(nextPaymentDate)}` : ""}`
            : s.status === "open" ? `Open · closes ${fmtDay(s.end)}`
            : s.status === "statement" ? "Statement entered"
            : "Closed";
          const badgeCls = s.status === "paid" ? "text-good" : s.status === "next" ? "text-ink" : s.status === "open" ? "text-ink" : "text-muted";
          const sameAsStatement = !!s.statement && Math.abs(s.statement.statement_balance - s.total) <= 0.01;
          return (
            <details key={`${s.start}|${s.end}`} open={isOpenDefault(s)} className="card overflow-hidden">
              <summary className="cursor-pointer list-none row-hover px-4 @2xl:px-6 py-3">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium tabular whitespace-nowrap">{label}</span>
                  <span className={`text-xs font-medium ${badgeCls}`}>{statusText}</span>
                  <span className="ml-auto hidden @2xl:flex flex-wrap items-center gap-x-4 gap-y-1 justify-end text-sm tabular whitespace-nowrap">
                    <span className="text-muted">{s.items.length} {s.items.length === 1 ? "transaction" : "transactions"}</span>
                    {s.statement ? (
                      <span title="Balance on the card statement for this period">
                        <span className="text-xs text-muted">Statement </span>{money(s.statement.statement_balance, acct.currency)}
                      </span>
                    ) : (
                      <span className="font-medium" title="Total of the transactions in this period (payments excluded)">
                        <span className="text-xs font-normal text-muted">Activity </span>{money(s.total, acct.currency)}
                      </span>
                    )}
                    {s.statement && !sameAsStatement && (
                      <span className="font-medium" title="Total of the transactions matched to this statement (payments excluded)">
                        <span className="text-xs font-normal text-muted">Activity </span>{money(s.total, acct.currency)}
                      </span>
                    )}
                  </span>
                </span>
                <span className="mt-2 @2xl:hidden flex items-center gap-x-4 gap-y-1 text-sm tabular">
                  <span className="text-xs text-muted shrink-0">{s.items.length} {s.items.length === 1 ? "transaction" : "transactions"}</span>
                  <span className="ml-auto text-right">
                    {s.statement ? (
                      <><span className="text-xs text-muted">Statement </span>{money(s.statement.statement_balance, acct.currency)}</>
                    ) : (
                      <span className="font-medium"><span className="text-xs font-normal text-muted">Activity </span>{money(s.total, acct.currency)}</span>
                    )}
                  </span>
                  {s.statement && !sameAsStatement && (
                    <span className="text-xs text-muted shrink-0" title="Transactions matched to this statement">
                      Activity {money(s.total, acct.currency)}
                    </span>
                  )}
                </span>
              </summary>
              <div className="border-t border-line px-4 @2xl:px-6 pb-4 pt-2">
                {s.items.length ? (
                  <>
                    <div className="hidden @2xl:flex items-center gap-3 pt-1 pb-1 text-[11px] text-muted">
                      <span className="w-12 shrink-0">Date</span>
                      <span className="flex-1">Transaction</span>
                      <span className="w-24 shrink-0 text-right">Amount</span>
                      <span className="w-28 shrink-0 text-right">Balance</span>
                    </div>
                    {s.items.map(({ t, payment, rec, running, edge }) => (
                      <div key={t.id} className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line py-2 text-sm ${payment ? "text-muted" : ""}`}>
                        <span className="w-10 shrink-0 text-xs tabular text-muted">{fmtDay(t.date).replace(/^[^,]+, /, "")}</span>
                        <span className="flex-1 min-w-[7rem] break-words @2xl:truncate">
                          {t.custom_name || t.merchant_name || t.name || "Transaction"}
                          {payment && <span className="text-xs"> · payment</span>}
                          {edge && <span className="text-xs text-muted" title="Counted on this statement outside or despite its dates to match the statement balance"> · edge match</span>}
                          {rec && (
                            <Link href={`/recurring?tab=all#recurring-${rec.id}`} className="ml-1.5 text-xs text-ink underline underline-offset-2 hover:opacity-70" title="Open this recurring charge">
                              Recurring · {money(Number(rec.average_amount), acct.currency)}
                            </Link>
                          )}
                        </span>
                        <span className={`shrink-0 @2xl:w-24 text-right tabular ${t.amount < 0 && !payment ? "text-good" : ""}`}>{money(t.amount, acct.currency)}</span>
                        <span className={`w-full pl-[3.25rem] text-right tabular text-xs @2xl:w-28 @2xl:pl-0 ${running != null && running < 0 ? "text-bad" : "text-muted"}`} title="Balance after this transaction, starting from zero at the start of the period">
                          {running != null ? <><span className="@2xl:hidden">Balance </span>{money(running, acct.currency)}</> : "—"}
                        </span>
                      </div>
                    ))}
                    <div className="border-t border-line mt-1 pt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted tabular">
                      <span>
                        {money(s.charges, acct.currency)} charges
                        {s.refunds !== 0 ? ` · ${money(s.refunds, acct.currency)} refunds` : ""}
                        {s.payments !== 0 ? ` · ${money(s.payments, acct.currency)} payments` : ""}
                      </span>
                      <span className="text-ink font-medium">Activity total {money(s.total, acct.currency)}</span>
                    </div>
                    {s.statement && Math.abs(s.statement.statement_balance - s.total) > 0.01 && (
                      <p className="text-xs text-muted mt-1">
                        Statement balance {money(s.statement.statement_balance, acct.currency)} differs from the matched transactions total {money(s.total, acct.currency)}.
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-muted py-2">No card transactions in this period.</p>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}
