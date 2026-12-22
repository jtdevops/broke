"use client";

import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useMoney } from "@/components/Money";
import { toast } from "@/components/Toast";
import { txnHref } from "@/lib/tx-link";
import { WEEKDAYS, type FWeek } from "@/lib/forecast";
import { createClient, updateMeta } from "@/utils/supabase/client";

const fmtDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// Checking forecast by calendar week: opening/ending balance and the recurring checking events in each week.
// Shows the current week and the next ones; the current week starts open, later weeks can be opened.
export function WeeklyForecast({ weeks, accounts, accountId, weekStart, weeksCount, today, showRunning = true }: {
  weeks: FWeek[]; accounts: { id: string; label: string }[]; accountId: string; weekStart: number; weeksCount: number; today: string; showRunning?: boolean;
}) {
  const { money } = useMoney();
  const [open, setOpen] = useState<Record<number, boolean>>({ 0: true });
  const [saving, setSaving] = useState(false);

  async function save(patch: { weekStart?: number; weeks?: number; accountId?: string }) {
    setSaving(true);
    try {
      const sb = createClient();
      const { data } = await sb.auth.getUser();
      const profile = (data.user?.user_metadata?.profile ?? {}) as Record<string, unknown>;
      const forecast = { ...((profile.forecast as Record<string, unknown>) ?? {}), ...patch };
      const { error } = await updateMeta(sb, { data: { ...(data.user?.user_metadata ?? {}), profile: { ...profile, forecast } } });
      if (error) throw error;
      window.location.reload();
    } catch {
      toast("Couldn't save the forecast settings. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const low = weeks.reduce((best, w) => (w.low < best.low ? { low: w.low, date: w.lowDate } : best), { low: weeks[0]?.opening ?? 0, date: today });

  return (
    <section className="card overflow-hidden">
      <div className="px-6 pt-5 pb-4 border-b border-line space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div>
            <div className="card-title">Checking forecast</div>
            <p className="text-xs text-muted mt-0.5">Calendar weeks with opening and ending balances for your checking account, starting from today&apos;s posted balance.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <label className="flex items-center gap-1.5">
              Account
              <select aria-label="Checking account" className="select !py-1 !text-xs" value={accountId} disabled={saving} onChange={(e) => save({ accountId: e.target.value })}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              Week starts
              <select aria-label="Week starts on" className="select !py-1 !text-xs" value={weekStart} disabled={saving} onChange={(e) => save({ weekStart: Number(e.target.value) })}>
                {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              Weeks
              <select aria-label="Number of weeks" className="select !py-1 !text-xs" value={weeksCount} disabled={saving} onChange={(e) => save({ weeks: Number(e.target.value) })}>
                {[2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span>Balance today <span className="font-medium tabular">{money(weeks[0]?.opening ?? 0)}</span></span>
          <span>Lowest in {weeks.length} weeks <span className={`font-medium tabular ${low.low < 0 ? "text-bad" : ""}`}>{money(low.low)}</span> <span className="text-muted">on {fmtDay(low.date)}</span></span>
        </div>
      </div>
      {weeks.map((w, i) => {
        const isOpen = !!open[i];
        // Balance after each event. For the current week the opening figure is today's balance, so past rows
        // run backwards from it; today and later rows run forward.
        const delta = (e: FWeek["events"][number]) => (e.kind === "paid" ? (e.paid_posted ? 0 : -e.amount) : e.kind === "pay" ? e.amount : -e.amount);
        const balances: number[] = [];
        {
          let bal = w.opening;
          for (let k = 0; k < w.events.length; k++) {
            const e = w.events[k];
            // Past days are already inside today's balance, so they show today's balance and don't move the forecast.
            if (e.date < today) { balances[k] = w.opening; continue; }
            // Today's payment that already posted is inside the opening balance too.
            if (e.date === today && (e.ref_date === e.date || e.posted_today)) { balances[k] = bal; continue; }
            bal += delta(e);
            balances[k] = bal;
          }
        }
        const dipped = w.low < 0 || balances.some((b) => b < 0);
        return (
          <div key={w.start} className="border-b border-line last:border-0">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen((o) => ({ ...o, [i]: !o[i] }))}
              className="row-hover w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 @2xl:px-6 py-3 text-left"
            >
              {isOpen ? <ChevronDown size={15} className="text-muted shrink-0" /> : <ChevronRight size={15} className="text-muted shrink-0" />}
              <span className="font-medium whitespace-nowrap">
                {i === 0 ? "This week" : `Week ${w.number}`}
                <span className="font-normal text-muted"> · {fmtDay(w.start)} – {fmtDay(w.end)}</span>
              </span>
              <span className="ml-auto grid grid-cols-[4.6rem_0.75rem_5.25rem_4.5rem] sm:grid-cols-[6.75rem_1rem_7rem_5rem] items-center gap-x-1 sm:gap-x-1.5 whitespace-nowrap tabular text-xs sm:text-sm">
                <span className="text-right text-muted">{money(w.opening)}</span>
                <span className="text-center text-muted">→</span>
                <span
                  className={`text-right font-medium ${w.ending < 0 || dipped ? "text-bad" : ""}`}
                  title={dipped ? (w.ending < 0 ? "Ended below zero; went below zero during this week" : "Went below zero during this week") : "Balance at the end of this week"}
                >{money(w.ending)}</span>
                <span className={`text-right text-xs ${w.net < 0 ? "text-muted" : "text-good"}`} title="Net change this week">
                  ({w.net > 0 ? "+" : w.net < 0 ? "−" : ""}{money(Math.abs(w.net))})
                </span>
              </span>
            </button>
            {isOpen && (
              <div className="px-4 @2xl:px-6 pb-3 pl-10 @2xl:pl-14 text-sm">
                <div className="flex justify-between py-1 text-muted">
                  <span>Opening balance</span>
                  <span className={`tabular ${w.opening < 0 ? "text-bad font-medium" : ""}`}>{money(w.opening)}</span>
                </div>
                {w.events.length ? (
                  <>
                    {showRunning && (
                      <div className="hidden @2xl:flex items-center gap-3 pt-1 pb-0.5 text-[11px] text-muted">
                        <span className="w-12 shrink-0">Date</span>
                        <span className="flex-1">Transaction</span>
                        <span className="w-24 shrink-0 text-right">Amount</span>
                        <span className="w-24 shrink-0 text-right">Balance after</span>
                      </div>
                    )}
                    {w.events.map((e, k) => {
                  const past = e.date < today;
                  const inBalanceToday = e.date === today && (e.ref_date === e.date || !!e.posted_today);
                  const paid = e.kind === "paid";
                  const muted = past || inBalanceToday || paid;
                  const href = txnHref(e.account_id, e.ref_date ?? null);
                  const bal = balances[k] ?? w.ending;
                  const inner = (
                    <>
                      <span className="w-12 shrink-0 text-xs tabular text-muted">{fmtDay(e.date).replace(/^[^,]+, /, "")}</span>
                      <span className="flex-1 min-w-[7rem] break-words @2xl:truncate">
                        {e.name}
                        {muted && !paid && <span className="text-xs"> · in today&apos;s balance</span>}
                        {paid && <span className="text-xs"> · paid</span>}
                      </span>
                      <span className={`shrink-0 text-right tabular ${showRunning ? "@2xl:w-24" : ""} ${e.kind === "pay" ? "text-good" : ""} ${muted ? "text-muted" : ""}`}>
                        {e.kind === "pay" ? "+" : "−"}{money(e.amount)}
                      </span>
                      {showRunning && (
                        <span className={`w-full pl-[3.25rem] text-right tabular text-xs @2xl:w-24 @2xl:pl-0 ${bal < 0 ? "text-bad font-medium" : "text-muted"} ${muted ? "opacity-75" : ""}`} title="Balance after this transaction">
                          <span className="@2xl:hidden">Balance </span>{money(bal)}
                        </span>
                      )}
                    </>
                  );
                  return href ? (
                    <Link key={`${e.date}-${e.name}-${k}`} href={href} title="Open the latest transaction for this row in Activity"
                      className={`row-hover flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line py-1.5 hover:underline ${muted ? "text-muted" : ""}`}>
                      {inner}
                    </Link>
                  ) : (
                    <div key={`${e.date}-${e.name}-${k}`} className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line py-1.5 ${muted ? "text-muted" : ""}`}>
                      {inner}
                    </div>
                  );
                })}
                  </>
                ) : (
                  <div className="border-t border-line py-1.5 text-xs text-muted">No recurring checking transactions this week.</div>
                )}
                <div className="flex justify-between border-t border-line mt-1 pt-1.5 font-medium">
                  <span>Ending balance</span>
                  <span
                    className={`tabular ${w.ending < 0 || dipped ? "text-bad" : ""}`}
                    title={dipped ? (w.ending < 0 ? "Ended below zero; went below zero during this week" : "Went below zero during this week") : "Balance at the end of this week"}
                  >{money(w.ending)}</span>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
