import Link from "next/link";
import { EmptyBank } from "@/components/EmptyBank";
import { Filters } from "@/components/Filters";
import { ImportStatement } from "@/components/ImportStatement";
import { CategoryCheck, type Checks } from "@/components/CategoryCheck";
import { AddTransaction } from "@/components/ManualTxn";
import { TxnRow } from "@/components/TxnRow";
import { pairTransfers } from "@/lib/transfers";
import type { Rec } from "@/lib/recurring-match";
import { periodBalances, runningBalances } from "@/lib/running-balance";
import { countryOf } from "@/lib/countries";
import { accountName, allTags, categories, getUser, today, TXN_SELECT, withAccountNames, type Txn } from "@/lib/data";
import { money, plural, ymd } from "@/lib/format";
import { fetchChecks } from "@/lib/unsure";

type Search = { q?: string; category?: string; account?: string; range?: string; from?: string; to?: string; tag?: string; limit?: string };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PAGE = 50;
const MAX = 1000; // ponytail: PostgREST returns 1000 rows per request; past that the list stops growing, page with .range() offsets if anyone scrolls that far.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Transactions({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  // Hand-edited or stale links: a bad param is dropped, never sent to the database.
  const q = sp.q?.replace(/[%,()"\\]/g, " ").trim() || undefined;
  const category = UUID.test(sp.category ?? "") ? sp.category : undefined;
  const account = UUID.test(sp.account ?? "") ? sp.account : undefined;
  const tag = sp.tag && sp.tag.length <= 100 && !/[,{}"\\]/.test(sp.tag) ? sp.tag : undefined;
  const range = /^\d{1,5}$/.test(sp.range ?? "") && Number(sp.range) > 0 ? sp.range : undefined;
  const n = Number.parseInt(sp.limit ?? "", 10);
  const limit = n > 0 ? Math.min(n, MAX) : PAGE;
  const now = await today();
  // Custom dates win over the Last 30 days style presets. Either end can be left open.
  const from = DAY.test(sp.from ?? "") ? sp.from : undefined;
  const to = DAY.test(sp.to ?? "") ? sp.to : undefined;
  const since = from ?? (range && !to ? ymd(new Date(now.getTime() - Number(range) * 864e5)) : undefined);
  const { supabase, user } = await getUser();
  const country = countryOf(user?.user_metadata?.profile?.country);

  let query = supabase.from("transactions").select(TXN_SELECT, { count: "exact" }).order("date", { ascending: false }).order("id").limit(limit);
  if (q) query = query.or(`name.ilike.%${q}%,merchant_name.ilike.%${q}%,custom_name.ilike.%${q}%`);
  if (category) query = query.eq("category_id", category);
  if (account) query = query.eq("account_id", account);
  if (tag) query = query.contains("tags", [tag]);
  if (since) query = query.gte("date", since);
  if (to) query = query.lte("date", to);

  // Running balance needs the account tip (public.balance) and every row on that account, newest first —
  // not just the filtered page — so a category or date filter still shows the right balance after each row.
  const tipQuery = account
    ? supabase.from("accounts").select("id, type, tip:balance, bill_cutoff_day").eq("id", account).maybeSingle<{ id: string; type: string | null; tip: number | null; bill_cutoff_day: number | null }>()
    : Promise.resolve({ data: null, error: null });
  const walkQuery = account
    ? supabase.from("transactions").select("id, amount, date").eq("account_id", account).order("date", { ascending: false }).order("id").limit(MAX)
    : Promise.resolve({ data: null, error: null });

  const [{ data, count, error }, cats, { data: accounts, error: acctError }, tags, totals, checks, tipRow, walkRows, { data: recRows }] = await Promise.all([
    query,
    categories(),
    supabase.from("accounts").select("id, name, custom_name, mask, owner_label, manual").order("name"),
    allTags(),
    // Out and in over the whole filter, not just the loaded page: own rows, no transfers, no ignored (migration 0014).
    supabase.rpc("txn_totals", { q: q ?? null, cat: category ?? null, acct: account ?? null, tag: tag ?? null, start_date: since ?? null, end_date: to ?? null }).single<{ money_out: number; money_in: number }>(),
    // "Is this right?" rows at the top, own rows from the last 90 days (lib/unsure.ts).
    fetchChecks(supabase, user!.id, ymd(now)),
    tipQuery,
    walkQuery,
    // The repeating rows, so a charge that is one of them says so on the list.
    supabase.from("recurring").select("id, merchant_name, average_amount, active, status, next_date").eq("user_id", user!.id),
  ]);
  const recs = (recRows ?? []) as Rec[];
  if (error || acctError || totals.error || tipRow.error || walkRows.error) throw new Error((error ?? acctError ?? totals.error ?? tipRow.error ?? walkRows.error)!.message);
  const txns = withAccountNames((data ?? []) as unknown as Txn[]);
  const pairs = pairTransfers(txns); // a card payment shows once, on the account it left
  const balances = tipRow.data && walkRows.data
    ? runningBalances(Number(tipRow.data.tip ?? 0), walkRows.data as { id: string; amount: number }[], tipRow.data.type)
    : null;
  const cutoff = tipRow.data?.bill_cutoff_day ?? null;
  const periods = tipRow.data && walkRows.data && cutoff != null && cutoff >= 1 && cutoff <= 31
    ? periodBalances(walkRows.data as { id: string; amount: number; date: string }[], cutoff)
    : null;
  const out = Number(totals.data?.money_out ?? 0);
  const inn = Number(totals.data?.money_in ?? 0);
  const shared = (accounts ?? []).some((a) => a.owner_label);
  const own = (accounts ?? []).filter((a) => !a.owner_label).map((a) => ({ id: a.id, label: `${accountName(a)}${a.mask ? ` ··${a.mask}` : ""}` }));
  // Any of your own accounts can receive a statement import, synced ones included: it adds the history before the
  // bank's own. A synced account keeps the balance the bank reports.
  const ownImport = (accounts ?? []).filter((a) => !a.owner_label).map((a) => ({ id: a.id, label: `${accountName(a)}${a.mask ? ` ··${a.mask}` : ""}`, synced: !a.manual }));
  const more = new URLSearchParams(Object.entries({ q: sp.q, category, account, range, from, to, tag, limit: String(limit + PAGE) }).filter(([, v]) => v) as [string, string][]);

  if (!count && !q && !category && !account && !range && !from && !to && !tag)
    return (
      <EmptyBank title="No transactions yet" body="Link a bank and every purchase shows up here, cleaned up and categorised.">
        <AddTransaction accounts={own} cats={cats} allTags={tags} />
        <ImportStatement link accounts={ownImport} locale={country.locale} currency={country.currency} />
      </EmptyBank>
    );

  return (
    <div className="space-y-5">
      {checks.total > 0 && <CategoryCheck initial={checks as Checks} cats={cats} closed />}
      <Filters
        today={ymd(now)}
        categories={cats.map((c) => ({ id: c.id, label: c.label, icon: c.icon, color: c.color }))}
        accounts={(accounts ?? []).map((a) => ({ id: a.id, label: `${accountName(a)}${a.mask ? ` ··${a.mask}` : ""}${a.owner_label ? ` (${a.owner_label})` : ""}` }))}
        tags={tags}
      />

      <div className="flex flex-col gap-2 px-1 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
        <span>{plural(count ?? 0, "transaction")}{count && count > txns.length ? `, showing ${txns.length}` : ""}</span>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {!!txns.length && <span className="tabular whitespace-nowrap" title="Your own accounts, without transfers and hidden transactions">{shared ? "Yours: " : ""}{money(out)} out · <span className="text-good">{money(inn)} in</span></span>}
          <AddTransaction accounts={own} cats={cats} allTags={tags} />
          <ImportStatement link accounts={ownImport} locale={country.locale} currency={country.currency} />
          <Link href="/transactions/rules" className="text-ink underline underline-offset-2 hover:opacity-70">Rules</Link>
        </span>
      </div>

      <div className="card overflow-clip">
        <table className="w-full text-[15px]">
          <thead className="sticky top-0 bg-surface z-10">
            <tr className="text-left text-xs text-muted border-b border-line">
              <th className="pl-4 @2xl:pl-6 pr-2 py-4 font-medium w-16">Date</th>
              <th className="px-2 py-4 font-medium">Name</th>
              <th className="px-2 py-4 font-medium hidden @2xl:table-cell">Category</th>
              <th className="px-2 py-4 font-medium hidden @2xl:table-cell">Actions</th>
              <th className="pl-2 pr-2 py-4 font-medium text-right">Amount</th>
              {balances && <th className={`pl-2 ${periods ? "pr-2" : "pr-4 @2xl:pr-6"} py-4 font-medium text-right hidden @md:table-cell`}>Balance</th>}
              {periods && <th className="pl-2 pr-4 @2xl:pr-6 py-4 font-medium text-right hidden @md:table-cell" title="Period-to-date (resets on bill cut-off)">Period</th>}
            </tr>
          </thead>
          <tbody>
            {txns.filter((t) => !pairs.hidden.has(t.id)).map((t) => (
              // The key carries the fields a row keeps in local state, so a rule that rewrites this row remounts it
              // with the new values instead of leaving the old ones on screen until you navigate away and back.
              <TxnRow
                key={`${t.id}:${t.category_id ?? ""}:${t.ignored ? 1 : 0}:${(t.tags ?? []).join(",")}`}
                t={t} cats={cats} allTags={tags} recs={recs} to={pairs.to.get(t.id)} balance={balances?.get(t.id)} period={periods?.get(t.id)}
              />
            ))}
          </tbody>
        </table>
        {!txns.length && (
          <div className="p-10 text-center space-y-1">
            <div className="font-medium">No transactions match</div>
            <p className="text-sm text-muted">Try a different search or clear the filters.</p>
          </div>
        )}
        {!!count && count > txns.length && limit < MAX && (
          <div className="p-4 border-t border-line text-center">
            <Link href={`/transactions?${more}`} scroll={false} className="btn">Show {Math.min(PAGE, count - txns.length)} more</Link>
          </div>
        )}
      </div>
    </div>
  );
}
