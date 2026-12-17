"use client";

import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useMoney } from "@/components/Money";
import { toast } from "@/components/Toast";
import { txnHref } from "@/lib/tx-link";
import { createClient, updateMeta } from "@/utils/supabase/client";

export type MonthTxn = { id: string; date: string; name: string; amount: number; category: string | null; accountId: string | null };
export type MonthGroup = { key: string; label: string; current: boolean; inflow: number; outflow: number; txs: MonthTxn[] };

const fmtDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const nameKey = (s: string) => s.toLowerCase().replace(/\d+/g, "").replace(/[^a-z]+/g, " ").trim();

type Compare = { changed: boolean; otherLabel: string | null; otherAmount: number | null };

// Same-name transactions across adjacent months: a row is "changed" when its name appears in the month before or
// after it but with a different amount, so recurring bills whose price moved stand out.
function compareMonths(months: MonthGroup[]): Map<string, Compare> {
  const names = months.map((m) => {
    const map = new Map<string, number[]>();
    for (const t of m.txs) {
      const k = nameKey(t.name);
      if (!k) continue;
      const list = map.get(k) ?? [];
      list.push(Math.abs(t.amount));
      map.set(k, list);
    }
    return map;
  });
  const out = new Map<string, Compare>();
  months.forEach((m, i) => {
    for (const t of m.txs) {
      const k = nameKey(t.name);
      const amt = Math.abs(t.amount);
      let found: Compare = { changed: false, otherLabel: null, otherAmount: null };
      for (const j of [i - 1, i + 1]) {
        if (j < 0 || j >= months.length) continue;
        const list = names[j].get(k);
        if (!list?.length) continue;
        if (list.some((a) => Math.abs(a - amt) < 0.005)) { found = { changed: false, otherLabel: null, otherAmount: null }; break; }
        const closest = list.reduce((best, a) => (Math.abs(a - amt) < Math.abs(best - amt) ? a : best), list[0]);
        if (!found.changed) found = { changed: true, otherLabel: months[j].label.split(" ")[0], otherAmount: closest };
      }
      out.set(t.id, found);
    }
  });
  return out;
}

// Real posted checking transactions grouped by calendar month, newest first. Configurable number of months
// (profile.forecast.months, default 2). A toggle narrows the list to transactions whose amount differs from
// the same merchant in the neighbouring month, for spotting price changes.
export function CheckingMonths({ months, monthsCount }: { months: MonthGroup[]; monthsCount: number }) {
  const { money } = useMoney();
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    const first = months.find((m) => m.current) ?? months[0];
    return first ? { [first.key]: true } : {};
  });
  const [changedOnly, setChangedOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  if (!months.length) return null;
  const compare = compareMonths(months);

  async function save(count: number) {
    setSaving(true);
    try {
      const sb = createClient();
      const { data } = await sb.auth.getUser();
      const profile = (data.user?.user_metadata?.profile ?? {}) as Record<string, unknown>;
      const forecast = { ...((profile.forecast as Record<string, unknown>) ?? {}), months: count };
      const { error } = await updateMeta(sb, { data: { ...(data.user?.user_metadata ?? {}), profile: { ...profile, forecast } } });
      if (error) throw error;
      window.location.reload();
    } catch {
      toast("Couldn't save the month setting. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const shownMonths = changedOnly
    ? months.map((m) => {
        const txs = m.txs.filter((t) => compare.get(t.id)?.changed);
        return {
          ...m, txs,
          inflow: txs.filter((t) => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0),
          outflow: txs.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0),
        };
      }).filter((m) => m.txs.length > 0)
    : months;

  return (
    <section className="card overflow-hidden">
      <div className="px-6 pt-5 pb-4 border-b border-line space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div>
            <div className="card-title">Checking transactions by month</div>
            <p className="text-xs text-muted mt-0.5">Real posted transactions on your checking account, 1st to end of month. Open a month to check any row against the pay periods above.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <label className="flex items-center gap-1.5">
              Months
              <select
                aria-label="Number of months"
                className="select !py-1 !text-xs"
                value={monthsCount}
                disabled={saving}
                onChange={(e) => save(Number(e.target.value))}
              >
                {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <button
              type="button"
              aria-pressed={changedOnly}
              onClick={() => {
                const next = !changedOnly;
                setChangedOnly(next);
                if (next) setOpen(Object.fromEntries(shownMonths.map((m) => [m.key, true])));
              }}
              className={`btn !py-1 !text-xs ${changedOnly ? "!bg-ink !text-inverse" : ""}`}
              title="Show only transactions whose amount differs from the same merchant in the month before or after"
            >
              {changedOnly ? "Showing changed amounts" : "Show changed amounts"}
            </button>
          </div>
        </div>
      </div>
      {!shownMonths.length ? (
        <p className="px-6 py-5 text-sm text-muted">No transactions changed amount between these months.</p>
      ) : shownMonths.map((m) => {
        const isOpen = changedOnly || !!open[m.key];
        const net = m.inflow - m.outflow;
        return (
          <div key={m.key} className="border-b border-line last:border-0">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => { if (!changedOnly) setOpen((o) => ({ ...o, [m.key]: !o[m.key] })); }}
              className="row-hover w-full flex flex-wrap items-center gap-x-6 gap-y-1 px-6 py-3 text-left text-sm"
            >
              <span className="flex items-center gap-2 flex-1 min-w-0">
                {!changedOnly && (isOpen ? <ChevronDown size={15} className="text-muted shrink-0" /> : <ChevronRight size={15} className="text-muted shrink-0" />)}
                <span className="font-medium truncate">{m.label}</span>
                {m.current && <span className="text-[11px] text-muted border border-line rounded-full px-2 shrink-0">this month</span>}
                <span className="text-xs text-muted shrink-0">{m.txs.length} {m.txs.length === 1 ? "tx" : "txs"}</span>
              </span>
              <span className="w-24 text-right tabular text-good">+{money(m.inflow)}</span>
              <span className="w-24 text-right tabular text-muted">-{money(m.outflow)}</span>
              <span className={`w-24 text-right tabular font-medium ${net < 0 ? "text-bad" : ""}`}>{money(net)}</span>
            </button>
            {isOpen && (
              <div className="px-6 pb-3 text-sm">
                <div className="hidden @2xl:flex gap-x-6 pb-1 pt-1 border-t border-line text-[11px] uppercase tracking-wide text-muted">
                  <span className="w-28 shrink-0">Date</span>
                  <span className="flex-1">Transaction</span>
                  <span className="w-24 text-right">Amount</span>
                </div>
                {m.txs.length ? m.txs.map((t) => {
                  const cmp = changedOnly ? compare.get(t.id) : undefined;
                  const href = txnHref(t.accountId, t.date);
                  const inner = (
                    <>
                      <span className="w-28 shrink-0 text-xs tabular text-muted">{fmtDay(t.date)}</span>
                      <span className="flex-1 min-w-[10rem] truncate">
                        {t.name}
                        {t.category && <span className="text-xs text-muted"> · {t.category}</span>}
                        {changedOnly && cmp?.otherAmount != null && (
                          <span className="text-xs text-bad"> · was {money(cmp.otherAmount)}{cmp.otherLabel ? ` in ${cmp.otherLabel}` : ""}</span>
                        )}
                      </span>
                      <span className={`w-24 shrink-0 text-right tabular ${t.amount < 0 ? "text-good" : ""}`}>
                        {t.amount < 0 ? "+" : "−"}{money(Math.abs(t.amount))}
                      </span>
                    </>
                  );
                  return href ? (
                    <Link key={t.id} href={href} title="Open this transaction in Activity" className="row-hover flex flex-wrap items-center gap-x-6 gap-y-0.5 border-t border-line py-2 hover:underline">
                      {inner}
                    </Link>
                  ) : (
                    <div key={t.id} className="flex flex-wrap items-center gap-x-6 gap-y-0.5 border-t border-line py-2">{inner}</div>
                  );
                }) : (
                  <div className="border-t border-line py-2 text-xs text-muted">No checking transactions in this month.</div>
                )}
                <div className="flex flex-wrap items-center gap-x-6 border-t border-line pt-2 text-xs text-muted tabular">
                  <span className="flex-1">{changedOnly ? "Shown " : ""}In {money(m.inflow)} · Out {money(m.outflow)}</span>
                  <span className={net < 0 ? "text-bad font-medium" : "font-medium"}>Net {money(net)}</span>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
