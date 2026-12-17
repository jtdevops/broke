// Link a transaction-shaped row to its row in Activity: the account and the day of the reference transaction
// (a posted transaction's own date, or the latest matching transaction for a forecast row).
export function txnHref(accountId?: string | null, date?: string | null): string | null {
  if (!accountId || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return `/transactions?account=${encodeURIComponent(accountId)}&from=${date}&to=${date}`;
}
