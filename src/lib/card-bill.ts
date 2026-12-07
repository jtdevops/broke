// What a card's bill payment will be, worked out from the card's own charges instead of a guessed average.
// Pure: no "@/", so `node src/lib/card-bill.test.ts` runs it directly.
//
// Sign follows the rest of broke: a purchase on the card is positive, a refund or a payment is negative.
import { addDays } from "./insights.ts";

export type Row = { date: string; amount: number; name?: string | null };

// A payment to the card, as a bank or an issuer writes it. A refund is not a payment.
const PAYMENT = /\bpayment\b|thank you|pre-?authori[sz]ed/i;
export const isPayment = (r: Row) => r.amount < 0 && PAYMENT.test(r.name ?? "");

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

// The cut-off day in a month, or that month's last day when the day is past it.
function cutoffOf(year: number, month: number, day: number) {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate(); // month is 1-12: day 0 of the next month is the last
  return `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}-${Math.min(day, last).toString().padStart(2, "0")}`;
}

/**
 * The statement a payment on `before` settles: the one that closed on the card's cut-off day, on or before it.
 * `start` is the day after the previous cut-off. Null when the cut-off day is not set.
 */
export function statementPeriod(before: string, cutoffDay: number): { start: string; end: string } | null {
  if (!(cutoffDay >= 1 && cutoffDay <= 31)) return null;
  let y = Number(before.slice(0, 4));
  let m = Number(before.slice(5, 7));
  let end = cutoffOf(y, m, cutoffDay);
  if (end > before) {
    m -= 1;
    if (m < 1) {
      m = 12;
      y -= 1;
    }
    end = cutoffOf(y, m, cutoffDay);
  }
  const prev = m === 1 ? cutoffOf(y - 1, 12, cutoffDay) : cutoffOf(y, m - 1, cutoffDay);
  return { start: addDays(prev, 1), end };
}

export type Bill = {
  start: string; end: string;
  amount: number; // charges minus refunds. What the payment is expected to be.
  charges: number; refunds: number; payments: number; // payments settles an earlier statement, so it is left out of amount
  rows: number; closed: boolean; // closed = the statement has ended, so the amount is final
};

export function cardBill(rows: Row[], o: { nextDate: string; cutoffDay: number; today: string }): Bill | null {
  const p = statementPeriod(o.nextDate, o.cutoffDay);
  if (!p) return null;
  const inPeriod = rows.filter((r) => r.date >= p.start && r.date <= p.end);
  const charges = sum(inPeriod.filter((r) => r.amount > 0).map((r) => r.amount));
  const refunds = sum(inPeriod.filter((r) => r.amount < 0 && !isPayment(r)).map((r) => r.amount));
  const payments = sum(inPeriod.filter(isPayment).map((r) => r.amount));
  return {
    ...p,
    amount: Math.max(0, charges + refunds),
    charges, refunds, payments,
    rows: inPeriod.length,
    closed: p.end <= o.today,
  };
}
