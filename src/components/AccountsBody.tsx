"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AccountEdit } from "@/components/AccountEdit";
import { AccountToggle } from "@/components/AccountToggle";
import { CardArt } from "@/components/CardArt";
import { ImportStatement } from "@/components/ImportStatement";
import { HoldingFee } from "@/components/HoldingFee";
import { toast } from "@/components/Toast";
import { GROUPS, MANUAL_ICON, isCash, subtypeLabel } from "@/lib/account-groups";
import { ownedCards } from "@/lib/cards";
import { money, money0, plural } from "@/lib/format";
import { createClient } from "@/utils/supabase/client";

type Holding = { id: string; name: string | null; ticker: string | null; type: string | null; quantity: number | null; value: number | null; cost_basis: number | null };
type Account = {
  id: string; name: string; custom_name: string | null; mask: string | null; type: string; subtype: string | null;
  current_balance: number | null; currency: string | null; home: number | null; included: boolean;
  bill_cutoff_day?: number | null; holdings: Holding[]; sort_order?: number | null; website_url?: string | null;
  item: { id: string; institution_name: string | null };
};

// The totals and the account list. `included` is held here, so a toggle moves the group total and the
// three totals at the top at once, on the same click, instead of waiting for a server refresh that can
// arrive out of order when you toggle two accounts quickly.
// The starting order inside a group: the saved position, then name, then id so two equal rows never swap.
const byOrder = (a: Account, b: Account) =>
  (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity)
  || (a.custom_name || a.name).localeCompare(b.custom_name || b.name)
  || a.id.localeCompare(b.id);

export function AccountsBody({ accounts, currencies, homeCurrency, importAccounts = [], locale = "en-US", currency = "USD" }: {
  accounts: Account[]; currencies: string[]; homeCurrency: string;
  importAccounts?: { id: string; label: string; synced?: boolean }[]; locale?: string; currency?: string;
}) {
  const router = useRouter();
  const [inc, setInc] = useState<Record<string, boolean>>(() => Object.fromEntries(accounts.map((a) => [a.id, a.included])));
  // Row position per account, held here so a move is instant and a toggle never reorders anything.
  const [rank, setRank] = useState<Record<string, number>>(() => {
    const out: Record<string, number> = {};
    for (const g of GROUPS) accounts.filter((a) => a.type === g.type).sort(byOrder).forEach((a, i) => { out[a.id] = i; });
    return out;
  });
  const on = (a: Account) => inc[a.id] ?? a.included;
  const rowsOf = (type: string) =>
    accounts.filter((a) => a.type === type).sort((x, y) => (rank[x.id] ?? 0) - (rank[y.id] ?? 0) || byOrder(x, y));

  async function move(a: Account, dir: -1 | 1) {
    const rows = rowsOf(a.type);
    const i = rows.findIndex((r) => r.id === a.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    const before = rank;
    const updated = { ...rank };
    next.forEach((r, idx) => { updated[r.id] = idx; });
    setRank(updated);
    const db = createClient();
    const results = await Promise.all(next.map((r, idx) => db.from("accounts").update({ sort_order: idx }).eq("id", r.id).select("id")));
    if (results.some(({ data, error }) => error || !data?.length)) {
      setRank(before);
      toast("Couldn't save that order. Try again.");
      return;
    }
    router.refresh();
  }

  async function toggle(a: Account) {
    const next = !on(a);
    setInc((prev) => ({ ...prev, [a.id]: next }));
    const { data, error } = await createClient().from("accounts").update({ included: next }).eq("id", a.id).select("id");
    if (error || !data?.length) {
      setInc((prev) => ({ ...prev, [a.id]: !next }));
      toast("Couldn't save that. Try again.");
      return;
    }
    router.refresh();
  }

  const sum = (debt: boolean) =>
    accounts.filter((a) => on(a) && GROUPS.find((g) => g.type === a.type)?.debt === debt).reduce((s, a) => s + Number(a.home ?? 0), 0);
  const assets = sum(false);
  const debts = sum(true);

  return (
    <>
      {!!accounts.length && (
        <section className="card grid grid-cols-1 @md:grid-cols-3 divide-y @md:divide-y-0 @md:divide-x divide-line">
          {[
            ["Assets", assets, ""],
            ["Debts", debts, "text-bad"],
            ["Net worth", assets - Math.abs(debts), ""],
          ].map(([label, v, cls]) => (
            <div key={label as string} className="px-6 py-4 @md:py-6">
              <div className="section-label">{label}</div>
              <div className={`text-2xl font-semibold tracking-[-0.02em] tabular mt-1 ${cls}`}>{money0(v as number)}</div>
            </div>
          ))}
        </section>
      )}

      {GROUPS.map(({ type, label, icon: Icon, debt }) => {
        const rows = rowsOf(type);
        if (!rows.length) return null;
        const total = rows.filter((a) => on(a)).reduce((s, a) => s + Number(a.home ?? 0), 0);
        return (
          <div key={type} className="space-y-3">
            <div className="flex justify-between px-1">
              <span className="section-label">{label}</span>
              <span className={`text-sm tabular font-medium ${debt ? "text-bad" : ""}`}>{money(total)}</span>
            </div>
            <section className="card overflow-hidden">
              {rows.map((a, idx) => (
                <div key={a.id} className={`border-b border-line last:border-0 ${on(a) ? "" : "opacity-50"}`}>
                  <div className="row-hover flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-4 @2xl:flex-nowrap @2xl:gap-4 @2xl:px-6">
                    {(() => {
                      const card = a.type === "credit" ? ownedCards([a])[0] : undefined;
                      if (card) return <CardArt card={card} w="w-14" />;
                      const RowIcon = (a.item.id === "manual" && a.subtype && MANUAL_ICON[a.subtype]) || Icon;
                      return <span className="size-9 rounded-full bg-canvas grid place-items-center shrink-0"><RowIcon size={17} strokeWidth={1.6} aria-hidden /></span>;
                    })()}
                    <div className="flex-1 min-w-[11rem] @2xl:min-w-0">
                      <Link href={`/transactions?account=${a.id}`} className="line-clamp-2 hover:underline @2xl:block @2xl:truncate" title="View this account's transactions">{a.custom_name || a.name} <span className="text-muted">{a.mask ? `··${a.mask}` : ""}</span></Link>
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted">
                        <span>{a.item.institution_name}{a.subtype ? ` · ${subtypeLabel(a.subtype)}` : ""}</span>
                        {a.website_url && /^https?:\/\//i.test(a.website_url) && (
                          <span>· <a href={a.website_url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink" title="Open this bank's website in a new tab">Bank website ↗</a></span>
                        )}
                        {!!importAccounts.length && (
                          <span>· <ImportStatement
                            accounts={importAccounts}
                            locale={locale}
                            currency={currency}
                            initialAccount={a.id}
                            trigger={(open) => <button type="button" onClick={open} className="underline underline-offset-2 hover:text-ink" title="Upload a statement downloaded from the bank">Upload transactions</button>}
                          /></span>
                        )}
                        {a.type === "credit" && <span>· <Link href={`/cards/${a.id}`} className="underline underline-offset-2 hover:text-ink">Billing periods</Link></span>}
                      </div>
                    </div>
                    <div className="ml-auto flex items-center gap-2 shrink-0 @2xl:ml-0">
                      <span className="tabular font-medium">{money(a.current_balance, a.currency)}</span>
                      <AccountEdit id={a.id} name={a.custom_name || a.name} bankName={a.name} type={a.type} manual={a.item.id === "manual"} billCutoffDay={a.bill_cutoff_day ?? null} currency={a.currency ?? null} currencies={currencies} homeCurrency={homeCurrency} subtype={a.subtype ?? null} websiteUrl={a.website_url ?? null} balance={a.current_balance ?? null} />
                      {rows.length > 1 && (
                        <div className="flex flex-col shrink-0">
                          <button aria-label={`Move ${a.custom_name || a.name} up`} title="Move up" disabled={idx === 0} onClick={() => move(a, -1)} className="p-0.5 text-muted hover:text-ink disabled:opacity-25"><ChevronUp size={15} /></button>
                          <button aria-label={`Move ${a.custom_name || a.name} down`} title="Move down" disabled={idx === rows.length - 1} onClick={() => move(a, 1)} className="p-0.5 text-muted hover:text-ink disabled:opacity-25"><ChevronDown size={15} /></button>
                        </div>
                      )}
                      <AccountToggle included={on(a)} name={a.custom_name || a.name} onToggle={() => toggle(a)} />
                    </div>
                  </div>
                  {!!a.holdings?.length && (
                    <ul className="pl-6 @md:pl-[4.75rem] pr-6 pb-3 space-y-2.5">
                      {[...a.holdings].sort((x, y) => Number(y.value ?? 0) - Number(x.value ?? 0)).map((h) => {
                        const cash = isCash(h);
                        const gain = !cash && h.cost_basis != null && h.value != null ? Number(h.value) - Number(h.cost_basis) : null;
                        return (
                          <li key={h.id} className="text-sm">
                            <div className="flex items-baseline gap-3">
                              <span className="w-14 shrink-0 text-xs font-medium tabular text-muted truncate">{cash ? "" : h.ticker ?? ""}</span>
                              <span className="flex-1 min-w-0 truncate">{cash ? "Cash" : h.name}</span>
                              <span className="shrink-0 text-right tabular">{money(h.value, a.currency)}</span>
                            </div>
                            {!cash && (
                              <div className="pl-[4.25rem] flex flex-wrap gap-x-3 text-xs text-muted tabular">
                                {gain != null && <span className={gain < 0 ? "text-bad" : ""}>{gain < 0 ? "down " : "up "}{money0(Math.abs(gain), a.currency)}</span>}
                                <HoldingFee ticker={h.ticker} type={h.type} value={h.value} />
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ))}
            </section>
          </div>
        );
      })}
    </>
  );
}
