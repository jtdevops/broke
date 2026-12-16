"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useMoney } from "@/components/Money";
import type { Period } from "@/lib/cycle";

const fmtDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

// Pay to pay: one row per pay period, collapsed by default. Opening a period lists the exact events that make
// up its income and bills (the recurring rows and savings set-aside that landed between the two pay dates).
export function PayPeriods({ periods, today }: { periods: Period[]; today?: string }) {
  const { money } = useMoney();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <section className="card overflow-hidden">
      <div className="px-6 py-4 border-b border-line">
        <div className="card-title">Pay to pay</div>
        <p className="text-xs text-muted mt-0.5">What each pay has to carry, counting bills up to the next one. Open a period to see the transactions in it.</p>
      </div>
      {periods.map((p) => {
        const isOpen = !!open[p.pay];
        const isCurrent = !!today && today >= p.pay && today < p.next;
        return (
          <div key={p.pay} className="border-b border-line last:border-0">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen((o) => ({ ...o, [p.pay]: !o[p.pay] }))}
              className="row-hover w-full flex flex-wrap items-center gap-x-6 gap-y-1 px-6 py-3 text-left text-sm"
            >
              <span className="flex items-center gap-2 flex-1 min-w-0">
                {isOpen ? <ChevronDown size={15} className="text-muted shrink-0" /> : <ChevronRight size={15} className="text-muted shrink-0" />}
                <span className="truncate">{fmtDay(p.pay)} to {fmtDay(p.next)}</span>
                {isCurrent && <span className="text-[11px] text-muted border border-line rounded-full px-2 shrink-0">this period</span>}
                <span className="text-xs text-muted shrink-0">{p.items.length} {p.items.length === 1 ? "item" : "items"}</span>
              </span>
              <span className="tabular text-good">+{money(p.income)}</span>
              <span className="tabular text-muted">-{money(p.bills)}</span>
              <span className={`tabular font-medium ${p.left < 0 ? "text-bad" : ""}`}>{money(p.left)}</span>
            </button>
            {isOpen && (
              <div className="px-6 pb-3 pl-9 text-sm">
                {p.items.length ? p.items.map((e, k) => {
                  const past = !!today && e.date < today;
                  return (
                    <div key={`${e.date}-${e.name}-${k}`} className={`flex items-center gap-3 border-t border-line py-1.5 ${e.kind === "skipped" ? "text-muted" : ""}`}>
                      <span className="w-24 shrink-0 text-xs tabular text-muted">{fmtDay(e.date)}</span>
                      <span className={`flex-1 min-w-0 truncate ${past && !e.posted ? "text-muted" : ""}`}>
                        {e.name}
                        {past && !e.posted && <span className="text-xs"> · earlier</span>}
                        {e.posted && <span className="text-xs text-good"> · posted</span>}
                        {e.kind === "skipped" && <span className="text-xs"> · skipped</span>}
                        {e.kind === "savings" && <span className="text-xs text-muted"> · set aside</span>}
                      </span>
                      <span className={`tabular ${e.kind === "pay" ? "text-good" : ""} ${past && !e.posted ? "text-muted" : ""}`}>
                        {e.kind === "pay" ? "+" : "−"}{money(e.amount)}
                      </span>
                    </div>
                  );
                }) : (
                  <div className="border-t border-line py-1.5 text-xs text-muted">Nothing repeats in this period.</div>
                )}
                <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-line pt-2 text-xs text-muted tabular">
                  <span>Income {money(p.income)}</span>
                  <span>Bills {money(p.bills)}</span>
                  <span className={p.left < 0 ? "text-bad" : ""}>Left {money(p.left)}</span>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
