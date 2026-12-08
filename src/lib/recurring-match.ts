// Which repeating row a transaction belongs to, if any. A merchant can have more than one: two car
// insurance policies, or two accounts with the same phone company paid on different weeks. Matching on
// the amount as well as the name keeps those apart, so the list shows the right one on the right charge.
// Pure: `node src/lib/recurring-match.test.ts`.

export type Rec = { id: string; merchant_name: string; average_amount: number; active: boolean; status: string | null; next_date?: string | null };

const key = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

// Within a quarter, or five dollars: enough for a bill that drifts, too tight to catch a different line.
export const nearAmount = (a: number, b: number) => Math.abs(a - b) <= Math.max(5, Math.abs(b) * 0.25);

// How far a charge is from a row's usual day of the month, the short way round the month.
const dayGap = (date: string, next: string | null | undefined) => {
  if (!next) return 99;
  const d = Math.abs(Number(date.slice(8, 10)) - Number(next.slice(8, 10)));
  return Math.min(d, 31 - d);
};

export function matchRecurring(t: { date?: string; merchant_name: string | null; name: string; amount: number }, recs: Rec[]): Rec | null {
  const amount = Math.abs(t.amount);
  const names = [key(t.merchant_name), key(t.name)].filter(Boolean);
  const hits = recs.filter(
    (r) => r.status !== "TOMBSTONED" && r.active && names.includes(key(r.merchant_name)) && nearAmount(amount, Math.abs(Number(r.average_amount))),
  );
  if (hits.length <= 1) return hits[0] ?? null;
  // Two lines on one merchant: the one whose day of the month is nearest this charge, then the nearest amount.
  const date = t.date ?? "";
  return [...hits].sort(
    (x, y) =>
      dayGap(date, x.next_date) - dayGap(date, y.next_date) ||
      Math.abs(amount - Math.abs(Number(x.average_amount))) - Math.abs(amount - Math.abs(Number(y.average_amount))),
  )[0];
}

// Every repeating row the merchant has, matched or not, so a second line can be added on its own charge.
export const sameMerchant = (t: { merchant_name: string | null; name: string }, recs: Rec[]) => {
  const names = [key(t.merchant_name), key(t.name)].filter(Boolean);
  return recs.filter((r) => names.includes(key(r.merchant_name)));
};
