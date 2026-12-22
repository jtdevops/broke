"use client";

import { useState, useTransition } from "react";
import { TxnRow } from "@/components/TxnRow";
import type { Category } from "@/lib/data";
import type { Rec } from "@/lib/recurring-match";
import { loadMoreTransactions } from "@/app/(app)/transactions/actions";
import type { RowItem, TxnFilters, TxnRows } from "@/lib/txn-rows";
import { money, plural } from "@/lib/format";

// Same cap as txn-rows MAX (server-only, so the constant is repeated here for the client bundle).
const MAX = 1000;

// The Activity table. Show more calls a server action and appends the next page in place,
// so the list never reloads or flashes; existing rows keep their state (category, tags, notes).
export function TxnTable({ initial, cats, allTags, recs, filters, pageSize, controls, out, inn, shared }: {
  initial: TxnRows; cats: Category[]; allTags: string[]; recs: Rec[]; filters: TxnFilters; pageSize: number;
  controls: React.ReactNode; out: number; inn: number; shared: boolean;
}) {
  const [rows, setRows] = useState<RowItem[]>(initial.items);
  const [loaded, setLoaded] = useState(initial.loaded);
  const [count, setCount] = useState(initial.count);
  const [hasBal, setHasBal] = useState(initial.balances);
  const [hasPer, setHasPer] = useState(initial.periods);
  const [err, setErr] = useState(false);
  const [loading, start] = useTransition();

  const more = Math.min(pageSize, count - loaded);
  const canMore = !!count && count > loaded && loaded < MAX;

  function loadMore() {
    setErr(false);
    start(async () => {
      try {
        const next = await loadMoreTransactions(filters, Math.min(loaded + pageSize, MAX));
        setRows(next.items);
        setLoaded(next.loaded);
        setCount(next.count);
        setHasBal(next.balances);
        setHasPer(next.periods);
      } catch {
        setErr(true);
      }
    });
  }

  return (
    <>
    <div className="flex flex-col gap-2 px-1 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
      <span>{plural(count, "transaction")}{count > loaded ? `, showing ${loaded}` : ""}</span>
      <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {!!rows.length && <span className="tabular whitespace-nowrap" title="Your own accounts, without transfers and hidden transactions">{shared ? "Yours: " : ""}{money(out)} out · <span className="text-good">{money(inn)} in</span></span>}
        {controls}
      </span>
    </div>
    <div className="card overflow-clip">
      <table className="w-full text-[15px]">
        <thead className="hidden @md:table-header-group sticky top-0 bg-surface z-10">
          <tr className="text-left text-xs text-muted border-b border-line">
            <th className="pl-4 @2xl:pl-6 pr-2 py-4 font-medium w-16">Date</th>
            <th className="px-2 py-4 font-medium">Name</th>
            <th className="px-2 py-4 font-medium hidden @2xl:table-cell">Category</th>
            <th className="px-2 py-4 font-medium hidden @2xl:table-cell">Actions</th>
            <th className="pl-2 pr-2 py-4 font-medium text-right">Amount</th>
            {hasBal && <th className={`pl-2 ${hasPer ? "pr-2" : "pr-4 @2xl:pr-6"} py-4 font-medium text-right hidden @md:table-cell`}>Balance</th>}
            {hasPer && <th className="pl-2 pr-4 @2xl:pr-6 py-4 font-medium text-right hidden @md:table-cell" title="Period-to-date (resets on bill cut-off)">Period</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ t, to, balance, period }) => (
            // The key carries the fields a row keeps in local state, so a rule that rewrites this row remounts it
            // with the new values instead of leaving the old ones on screen until you navigate away and back.
            <TxnRow
              key={`${t.id}:${t.category_id ?? ""}:${t.ignored ? 1 : 0}:${(t.tags ?? []).join(",")}`}
              t={t} cats={cats} allTags={allTags} recs={recs} to={to} balance={balance} period={period}
            />
          ))}
        </tbody>
      </table>
      {!rows.length && (
        <div className="p-10 text-center space-y-1">
          <div className="font-medium">No transactions match</div>
          <p className="text-sm text-muted">Try a different search or clear the filters.</p>
        </div>
      )}
      {canMore && (
        <div className="p-4 border-t border-line text-center">
          <button type="button" onClick={loadMore} disabled={loading} className="btn disabled:opacity-60">
            {loading ? "Loading…" : `${err ? "Couldn't load more. Try again" : `Show ${more} more`}`}
          </button>
        </div>
      )}
    </div>
    </>
  );
}
