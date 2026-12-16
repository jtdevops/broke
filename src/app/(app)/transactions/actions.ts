"use server";

import { getUser } from "@/lib/data";
import { loadTxnRows, type TxnFilters, type TxnRows, MAX } from "@/lib/txn-rows";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Appended rows for the Activity "Show more" button. Same filters and rules as the server page; the client
// never picks the account or columns, and RLS still scopes every read to the signed-in user.
export async function loadMoreTransactions(filters: TxnFilters, limit: number): Promise<TxnRows> {
  const { supabase, user } = await getUser();
  if (!user) throw new Error("Not signed in");
  const q = filters.q?.replace(/[%,()"\\]/g, " ").trim() || undefined;
  const safe: TxnFilters = {
    q,
    category: UUID.test(filters.category ?? "") ? filters.category : undefined,
    account: UUID.test(filters.account ?? "") ? filters.account : undefined,
    tag: filters.tag && filters.tag.length <= 100 && !/[,{}"\\]/.test(filters.tag) ? filters.tag : undefined,
    since: DAY.test(filters.since ?? "") ? filters.since : undefined,
    to: DAY.test(filters.to ?? "") ? filters.to : undefined,
  };
  const n = Math.min(Math.max(Math.trunc(Number(limit)) || 0, 1), MAX);
  return loadTxnRows(supabase, safe, n);
}
