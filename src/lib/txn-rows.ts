import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { pairTransfers } from "@/lib/transfers";
import { periodBalances, runningBalances } from "@/lib/running-balance";
import { TXN_SELECT, withAccountNames, type Txn } from "@/lib/data";

export const PAGE = 50;
// PostgREST returns 1000 rows per request; past that the list stops growing.
export const MAX = 1000;

export type TxnFilters = { q?: string; category?: string; account?: string; tag?: string; since?: string; to?: string };
export type RowItem = { t: Txn; to?: string; balance?: number; period?: number };
export type TxnRows = { items: RowItem[]; loaded: number; count: number; balances: boolean; periods: boolean };

// One page of the Activity list, with the paired-transfer info, running balance and statement period each row needs.
// Shared by the server page and the "Show more" server action so both append identical rows.
export async function loadTxnRows(supabase: SupabaseClient, f: TxnFilters, limit: number): Promise<TxnRows> {
  const { q, category, account, tag, since, to } = f;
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

  const [{ data, count, error }, tipRow, walkRows] = await Promise.all([query, tipQuery, walkQuery]);
  if (error || tipRow.error || walkRows.error) throw new Error((error ?? tipRow.error ?? walkRows.error)!.message);

  const txns = withAccountNames((data ?? []) as unknown as Txn[]);
  const pairs = pairTransfers(txns); // a card payment shows once, on the account it left
  const balances = tipRow.data && walkRows.data
    ? runningBalances(Number(tipRow.data.tip ?? 0), walkRows.data as { id: string; amount: number }[], tipRow.data.type)
    : null;
  const cutoff = tipRow.data?.bill_cutoff_day ?? null;
  const periods = tipRow.data && walkRows.data && cutoff != null && cutoff >= 1 && cutoff <= 31
    ? periodBalances(walkRows.data as { id: string; amount: number; date: string }[], cutoff)
    : null;

  const items: RowItem[] = txns.filter((t) => !pairs.hidden.has(t.id)).map((t) => ({
    t,
    to: pairs.to.get(t.id),
    balance: balances?.get(t.id),
    period: periods?.get(t.id),
  }));
  return { items, loaded: txns.length, count: count ?? 0, balances: !!balances, periods: !!periods };
}
