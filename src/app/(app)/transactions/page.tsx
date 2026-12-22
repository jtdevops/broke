import Link from "next/link";
import { EmptyBank } from "@/components/EmptyBank";
import { Filters } from "@/components/Filters";
import { ImportStatement } from "@/components/ImportStatement";
import { CategoryCheck, type Checks } from "@/components/CategoryCheck";
import { AddTransaction } from "@/components/ManualTxn";
import { TxnTable } from "@/components/TxnTable";
import type { Rec } from "@/lib/recurring-match";
import { countryOf } from "@/lib/countries";
import { accountName, allTags, categories, getUser, today } from "@/lib/data";
import { ymd } from "@/lib/format";
import { fetchChecks } from "@/lib/unsure";
import { loadTxnRows, MAX, PAGE, type TxnFilters } from "@/lib/txn-rows";
import { loadRecurringAmounts } from "@/lib/recurring-amount-server";

type Search = { q?: string; category?: string; account?: string; range?: string; from?: string; to?: string; tag?: string; limit?: string };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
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
  const filters: TxnFilters = { q, category, account, tag, since, to };

  const [rows, cats, { data: accounts, error: acctError }, tags, totals, checks, { data: recRows }] = await Promise.all([
    loadTxnRows(supabase, filters, limit),
    categories(),
    supabase.from("accounts").select("id, name, custom_name, mask, owner_label, manual").order("name"),
    allTags(),
    // Out and in over the whole filter, not just the loaded page: own rows, no transfers, no ignored (migration 0014).
    supabase.rpc("txn_totals", { q: q ?? null, cat: category ?? null, acct: account ?? null, tag: tag ?? null, start_date: since ?? null, end_date: to ?? null }).single<{ money_out: number; money_in: number }>(),
    // "Is this right?" rows at the top, own rows from the last 90 days (lib/unsure.ts).
    fetchChecks(supabase, user!.id, ymd(now)),
    // The repeating rows, so a charge that is one of them says so on the list (with the same latest-payment amount).
    supabase.from("recurring").select("id, merchant_name, frequency, account_id, next_date, is_income, average_amount, last_amount, active, status, next_amount, next_amount_date").eq("user_id", user!.id),
  ]);
  const recRaw = (recRows ?? []) as unknown as (Rec & { frequency: string; account_id: string | null; is_income: boolean; last_amount: number | null; next_amount: number | null; next_amount_date: string | null })[];
  const recAmounts = await loadRecurringAmounts(supabase, user!.id, recRaw.map((r) => ({
    id: r.id, merchant_name: r.merchant_name, frequency: r.frequency, account_id: r.account_id, next_date: r.next_date ?? null,
    is_income: r.is_income, average_amount: Number(r.average_amount), last_amount: r.last_amount == null ? null : Number(r.last_amount),
    next_amount: r.next_amount == null ? null : Number(r.next_amount), next_amount_date: r.next_amount_date ?? null,
  })), ymd(now));
  const recs = recRaw.map((r): Rec => ({ ...r, average_amount: recAmounts.get(r.id)?.amount ?? Number(r.average_amount) }));
  if (acctError || totals.error) throw new Error((acctError ?? totals.error)!.message);
  const count = rows.count;
  const out = Number(totals.data?.money_out ?? 0);
  const inn = Number(totals.data?.money_in ?? 0);
  const shared = (accounts ?? []).some((a) => a.owner_label);
  const own = (accounts ?? []).filter((a) => !a.owner_label).map((a) => ({ id: a.id, label: `${accountName(a)}${a.mask ? ` ··${a.mask}` : ""}` }));
  // Any of your own accounts can receive a statement import, synced ones included: it adds the history before the
  // bank's own. A synced account keeps the balance the bank reports.
  const ownImport = (accounts ?? []).filter((a) => !a.owner_label).map((a) => ({ id: a.id, label: `${accountName(a)}${a.mask ? ` ··${a.mask}` : ""}`, synced: !a.manual }));
  const filterArg: TxnFilters = Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) as TxnFilters;
  // When Activity is filtered to one account, an import from here defaults to that account (still changeable).
  const importAccount = account && ownImport.some((a) => a.id === account) ? account : undefined;

  if (!count && !q && !category && !account && !range && !from && !to && !tag)
    return (
      <EmptyBank title="No transactions yet" body="Link a bank and every purchase shows up here, cleaned up and categorised.">
        <AddTransaction accounts={own} cats={cats} allTags={tags} />
        <ImportStatement link accounts={ownImport} locale={country.locale} currency={country.currency} initialAccount={importAccount} />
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

      <TxnTable
        initial={rows} cats={cats} allTags={tags} recs={recs} filters={filterArg} pageSize={PAGE}
        out={out} inn={inn} shared={shared}
        controls={<>
          <AddTransaction accounts={own} cats={cats} allTags={tags} />
          <ImportStatement link accounts={ownImport} locale={country.locale} currency={country.currency} initialAccount={importAccount} />
          <Link href="/transactions/rules" className="text-ink underline underline-offset-2 hover:opacity-70">Rules</Link>
        </>}
      />
    </div>
  );
}
