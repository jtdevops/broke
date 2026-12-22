"use client";

import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useMoney } from "@/components/Money";
import { txnHref } from "@/lib/tx-link";
import type { Period } from "@/lib/cycle";

const fmtDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

// Pay to pay: one row per pay period, collapsed by default. Opening a period lists the exact events that make
// up its income and bills (the recurring rows and savings set-aside that landed between the two pay dates).
export function PayPeriods({ periods, today, showRunning = true, openingBalance = 0 }: { periods: Period[]; today?: string; showRunning?: boolean; openingBalance?: number }) {
  const { money } = useMoney();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // Balance after each item, run forward from the balance at the start of the first pay period.
  // Past rows that never posted (forecast rows shown muted as "earlier") don't move the balance.
  const signed = (e: Period["items"][number], payStart: string) => {
    // A posted item dated before this period started is already inside the opening balance.
    if (e.posted && e.date < payStart) return 0;
    if (today && e.date < today && !e.posted) return 0;
    // Today's posted items are already inside the balance this period starts from, so don't add them a second time.
    if (today && e.date === today && e.posted) return 0;
    return e.kind === "pay" ? e.amount : e.kind === "skipped" || (e.kind === "paid" && e.paid_posted) ? 0 : -e.amount;
  };
  let running = openingBalance;
  const runs = periods.map((p) => {
    const opening = running;
    const after: number[] = [];
    let low = running;
    let lowDate = p.pay;
    let income = 0;
    let bills = 0;
    for (const e of p.items) {
      const d = signed(e, p.pay);
      if (e.kind === "pay") income += d;
      else if (e.kind !== "skipped") bills += -d;
      running += d;
      after.push(running);
      if (running < low) { low = running; lowDate = e.date; }
    }
    return { opening, after, ending: running, low, lowDate, income, bills, net: income - bills };
  });
  return (
    <section className="card overflow-hidden">
      <div className="px-6 py-4 border-b border-line">
        <div className="card-title">Pay to pay</div>
        <p className="text-xs text-muted mt-0.5">What each pay has to carry, counting bills up to the next one. Open a period to see the transactions in it.</p>
      </div>
      {periods.map((p, pi) => {
        const isOpen = !!open[p.pay];
        const isCurrent = !!today && today >= p.pay && today < p.next;
        const run = runs[pi];
        return (
          <div key={p.pay} className="border-b border-line last:border-0">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen((o) => ({ ...o, [p.pay]: !o[p.pay] }))}
              className="row-hover w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 @2xl:px-6 py-3 text-left text-sm"
            >
              <span className="flex items-center gap-2 flex-1 min-w-[10rem] @2xl:min-w-0">
                {isOpen ? <ChevronDown size={15} className="text-muted shrink-0" /> : <ChevronRight size={15} className="text-muted shrink-0" />}
                <span className="truncate">{fmtDay(p.pay)} to {fmtDay(p.next)}</span>
                {isCurrent && <span className="text-[11px] text-muted border border-line rounded-full px-2 shrink-0">this period</span>}
                <span className="text-xs text-muted shrink-0">{p.items.length} {p.items.length === 1 ? "item" : "items"}</span>
              </span>
              <span className="ml-auto grid grid-cols-[5.5rem_5.5rem_6.5rem] sm:grid-cols-[6.5rem_6.5rem_7rem] items-center gap-x-1 sm:gap-x-2 text-right whitespace-nowrap tabular text-xs sm:text-sm">
                <span className="text-good">+{money(run.income)}</span>
                <span className="text-muted">-{money(run.bills)}</span>
                <span
                  className={`font-medium ${run.ending < 0 || run.low < 0 ? "text-bad" : ""}`}
                  title={run.low < 0 ? (run.ending < 0 ? "Ended below zero; went below zero during this period" : "Went below zero during this period") : "Balance at the end of this period"}
                >{money(run.ending)}</span>
              </span>
            </button>
            {isOpen && (
              <div className="px-4 @2xl:px-6 pb-3 pl-7 @2xl:pl-9 text-sm">
                {showRunning && (
                  <div className="flex justify-between border-t border-line py-1 text-xs text-muted">
                    <span>Opening balance</span>
                    <span className={`tabular ${run.opening < 0 ? "text-bad font-medium" : ""}`}>{money(run.opening)}</span>
                  </div>
                )}
                {p.items.length ? (
                  <>
                    {showRunning && (
                      <div className="hidden @2xl:flex items-center gap-3 pt-1 pb-0.5 text-[11px] text-muted">
                        <span className="w-24 shrink-0">Date</span>
                        <span className="flex-1">Transaction</span>
                        <span className="w-24 shrink-0 text-right">Amount</span>
                        <span className="w-24 shrink-0 text-right">Balance after</span>
                      </div>
                    )}
                    {p.items.map((e, k) => {
                  const past = !!today && e.date < today;
                  const beforePeriod = !!e.posted && e.date < p.pay;
                  const href = txnHref(e.account_id, e.posted ? e.date : (e.ref_date ?? null));
                  const bal = run.after[k] ?? run.ending;
                  const inner = (
                    <>
                      <span className="w-12 shrink-0 text-xs tabular text-muted @2xl:w-24">
                        <span className="@2xl:hidden">{fmtDay(e.date).replace(/^[^,]+, /, "")}</span>
                        <span className="hidden @2xl:inline">{fmtDay(e.date)}</span>
                      </span>
                      <span className={`flex-1 min-w-[7rem] break-words @2xl:truncate ${past && !e.posted ? "text-muted" : ""}`}>
                        {e.name}
                        {past && !e.posted && <span className="text-xs"> · earlier</span>}
                        {beforePeriod ? <span className="text-xs"> · in opening balance</span> : e.posted && <span className="text-xs text-good"> · posted</span>}
                        {e.kind === "skipped" && <span className="text-xs"> · skipped</span>}
                        {e.kind === "paid" && <span className="text-xs"> · paid</span>}
                        {e.kind === "savings" && <span className="text-xs text-muted"> · set aside</span>}
                      </span>
                      <span className={`shrink-0 text-right tabular ${showRunning ? "@2xl:w-24" : ""} ${e.kind === "pay" ? "text-good" : ""} ${past && !e.posted ? "text-muted" : ""}`}>
                        {e.kind === "pay" ? "+" : "−"}{money(e.amount)}
                      </span>
                      {showRunning && (
                        <span className={`w-full pl-[3.25rem] text-right tabular text-xs @2xl:w-24 @2xl:pl-0 ${bal < 0 ? "text-bad font-medium" : "text-muted"}`} title="Balance after this transaction">
                          <span className="@2xl:hidden">Balance </span>{money(bal)}
                        </span>
                      )}
                    </>
                  );
                  return href ? (
                    <Link key={`${e.date}-${e.name}-${k}`} href={href} title={e.posted ? "Open this transaction in Activity" : "Open the latest transaction for this row in Activity"}
                      className="row-hover flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line py-1.5 hover:underline">
                      {inner}
                    </Link>
                  ) : (
                    <div key={`${e.date}-${e.name}-${k}`} className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line py-1.5 ${e.kind === "skipped" || e.kind === "paid" ? "text-muted" : ""}`}>
                      {inner}
                    </div>
                  );
                })}
                  </>
                ) : (
                  <div className="border-t border-line py-1.5 text-xs text-muted">Nothing repeats in this period.</div>
                )}
                <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-line pt-2 text-xs text-muted tabular">
                  <span>Income {money(run.income)}</span>
                  <span>Bills {money(run.bills)}</span>
                  <span>Net {money(run.net)}</span>
                  {showRunning && <span className={run.ending < 0 || run.low < 0 ? "text-bad font-medium" : ""}>Balance after {money(run.ending)}</span>}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
