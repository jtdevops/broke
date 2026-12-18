// Consolidate the elapsed part of the current pay period: where a real posted transaction exists for a forecast
// row, show the posted transaction's own date, name and amount instead of the recurring estimate.
// Pure: `node src/lib/posted-match.test.ts` runs it directly.

export type ForecastRow = {
  name: string; date: string; amount: number; kind: string;
  account_id?: string | null; posted?: boolean; bucket?: string;
};
export type PostedTxn = {
  id: string; account_id: string; date: string; amount: number;
  name: string; merchant_name?: string | null; custom_name?: string | null;
};

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 864e5;
const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const WINDOW = 5; // days either side of the forecast date a posted row can land
const AMOUNT_WINDOW = 21; // a near-exact amount can drift further; the date is rarely consistent month to month

/**
 * The elapsed part of a period comes from the bank when it is there. Rows dated before `today` are matched
 * against posted transactions on the same account: same direction (income is money in, everything else money
 * out), within 5 days, and a similar name, a close amount, or a near date with a loosely similar amount.
 * A match replaces the row's date, name and amount with the posted ones and marks it posted. Any posted
 * transaction in the window that no forecast row claimed is added as its own posted row (money in is 'pay',
 * money out is 'bill'). Unmatched forecast rows stay as forecast; future rows are never touched.
 */
export function consolidateEarlier<T extends ForecastRow>(rows: T[], txns: PostedTxn[], today: string, from?: string): T[] {
  const used = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    if (row.date >= today || row.kind === "skipped" || !(row.amount > 0)) { out.push(row); continue; }
    const wantIn = row.kind === "pay";
    const want = clean(row.name);
    let best: { t: PostedTxn; nameMatch: boolean; amtDiff: number; dayDiff: number } | null = null;
    for (const t of txns) {
      if (used.has(t.id) || t.date >= today) continue;
      if (row.account_id && t.account_id !== row.account_id) continue;
      const amt = Math.abs(Number(t.amount));
      if (wantIn ? Number(t.amount) >= 0 : Number(t.amount) <= 0) continue;
      const amtDiff = Math.abs(amt - row.amount);
      const exactAmt = amtDiff <= Math.max(1, row.amount * 0.01);
      const dayDiff = Math.abs(day(t.date) - day(row.date));
      if (dayDiff > (exactAmt ? AMOUNT_WINDOW : WINDOW)) continue;
      const got = clean(`${t.merchant_name || ""} ${t.name}`.trim());
      const nameMatch = !!want && !!got && (got === want || got.includes(want) || want.includes(got));
      const close = amtDiff <= Math.max(2, row.amount * 0.02);
      const loose = dayDiff <= 2 && amtDiff <= Math.max(10, row.amount * 0.35);
      if (!exactAmt && !nameMatch && !close && !loose) continue;
      const better = !best || (nameMatch && !best.nameMatch)
        || (nameMatch === best.nameMatch && amtDiff < best.amtDiff - 0.005)
        || (nameMatch === best.nameMatch && Math.abs(amtDiff - best.amtDiff) <= 0.005 && dayDiff < best.dayDiff);
      if (better) best = { t, nameMatch, amtDiff, dayDiff };
    }
    if (!best) { out.push(row); continue; }
    used.add(best.t.id);
    out.push({
      ...row,
      date: best.t.date,
      // A bill posted just before payday keeps the period of its forecast date.
      ...(from && best.t.date < from ? { bucket: row.date } : {}),
      name: (best.t.custom_name || best.t.merchant_name || best.t.name || row.name).trim(),
      amount: Math.abs(Number(best.t.amount)),
      posted: true,
    });
  }
  // Posted transactions in the window no forecast row claimed: show them as they are, not left out.
  const leftovers = txns
    .filter((t) => !used.has(t.id) && t.date < today && (!from || t.date >= from))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const t of leftovers) {
    const amt = Number(t.amount);
    out.push({
      name: (t.custom_name || t.merchant_name || t.name).trim(),
      date: t.date,
      amount: Math.abs(amt),
      kind: amt < 0 ? "pay" : "bill",
      account_id: t.account_id,
      posted: true,
    } as T);
  }
  return out;
}
