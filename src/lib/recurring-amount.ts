// Recurring amount from the latest payment instead of an average, with the option to ignore outlier months.
// Pure: `node src/lib/recurring-amount.test.ts` runs it directly.

export type AmountStream = {
  id: string;
  merchant_name: string;
  frequency: string;
  account_id?: string | null;
  next_date?: string | null;
  paid_cycle?: string | null;
  paid_on?: string | null;
  is_income: boolean;
  average_amount: number;
  last_amount?: number | null;
  next_amount?: number | null;
  next_amount_date?: string | null;
};
export type AmountTxn = { id: string; account_id: string | null; date: string; amount: number; name: string; merchant_name?: string | null; custom_name?: string | null };

const DAY = 864e5;
const dn = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);
const ymd = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Lower-case merchant key, close to recurring-find's cleanName but tolerant of long bank descriptions. */
export const clean = (s: string) => s.toLowerCase().replace(/[#*]\s*\w*\d\w*/g, " ").replace(/\d{3,}/g, " ").replace(/[^a-z&' ]+/g, " ").replace(/\s+/g, " ").trim();

function stepMonths(iso: string, months: number) {
  let y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)) + months;
  while (m > 12) { m -= 12; y += 1; }
  while (m < 1) { m += 12; y -= 1; }
  const d = Math.min(Number(iso.slice(8, 10)), lastDay(y, m));
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Nearest predicted occurrence date of a stream for `date`, plus how many days away it is. */
export function nearestOccurrence(date: string, nextDate: string, frequency: string) {
  const target = dn(date);
  const dayStep = frequency === "WEEKLY" ? 7 : frequency === "BIWEEKLY" || frequency === "SEMI_MONTHLY" ? 14 : 0;
  const monthStep = frequency === "MONTHLY" ? 1 : frequency === "QUARTERLY" ? 3 : frequency === "ANNUALLY" ? 12 : 0;
  if (!dayStep && !monthStep) return { date, dist: 0 };
  let best = Infinity, bestDate = nextDate;
  const span = dayStep ? 120 : 48;
  for (let k = -span; k <= span; k++) {
    const d = dayStep ? ymd(dn(nextDate) + k * dayStep) : stepMonths(nextDate, k * monthStep);
    const diff = Math.abs(dn(d) - target);
    if (diff < best) { best = diff; bestDate = d; }
  }
  return { date: bestDate, dist: best };
}

/** Distance in days from `date` to the nearest predicted occurrence of a stream. */
export function occurrenceDistance(date: string, nextDate: string, frequency: string) {
  return nearestOccurrence(date, nextDate, frequency).dist;
}

// Charge dates drift month to month (a bill forecast for the 5th can post on the 3rd or the 2nd of the next month),
// so a payment whose amount matches the usual one gets up to about half a cycle of drift. The amount is the
// stable identifier; a same-merchant charge with a different amount stays on the tight date window so two
// lines (for example two Rogers bills) don't swap.
const slackFor = (frequency: string) =>
  frequency === "WEEKLY" ? 4 : frequency === "BIWEEKLY" || frequency === "SEMI_MONTHLY" ? 7 : frequency === "MONTHLY" ? 14 : frequency === "QUARTERLY" ? 30 : 60;
const tightSlackFor = (frequency: string) =>
  frequency === "WEEKLY" ? 2 : frequency === "BIWEEKLY" || frequency === "SEMI_MONTHLY" ? 3 : frequency === "MONTHLY" ? 4 : 10;

/** Transactions that look like this stream's payments: same merchant, account and direction, on its rhythm. */
export function candidatesFor(s: AmountStream, txns: AmountTxn[]): AmountTxn[] {
  const want = clean(s.merchant_name);
  const wantRaw = s.merchant_name.trim().toLowerCase();
  if (want.length < 3) return [];
  const typical = Math.abs(Number(s.last_amount ?? s.average_amount));
  const wide = slackFor(s.frequency);
  const tight = tightSlackFor(s.frequency);
  // Exact custom/label matches (e.g. YMCA ($26.84) vs YMCA ($32.74)) keep lines separate even though the
  // fuzzy clean name collapses both to "ymca"; fall back to fuzzy matching only when there is no exact match.
  const exactOf = (t: AmountTxn) => [t.custom_name, t.merchant_name, t.name].some((v) => (v ?? "").trim().toLowerCase() === wantRaw);
  const hasExact = txns.some((t) => (!s.account_id || !t.account_id || t.account_id === s.account_id) && exactOf(t));
  const out: AmountTxn[] = [];
  for (const t of txns) {
    if (s.account_id && t.account_id && t.account_id !== s.account_id) continue;
    const exact = exactOf(t);
    const names = [clean(t.merchant_name || t.name), clean(t.custom_name ?? "")];
    const cleanHit = names.some((name) => name && (name === want || name.includes(want) || want.includes(name)));
    if (hasExact ? !exact : !cleanHit) continue;
    // Spending is positive, income is negative in the ledger.
    if (s.is_income ? t.amount >= 0 : t.amount <= 0) continue;
    const amt = Math.abs(Number(t.amount));
    const nearTypical = Math.abs(amt - typical) <= Math.max(5, typical * 0.25);
    if (s.next_date && occurrenceDistance(t.date, s.next_date, s.frequency) > (nearTypical ? wide : tight)) continue;
    out.push(t);
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

export type Effective = {
  amount: number; // home currency (the caller converts candidates)
  sourceDate: string | null;
  sourceName: string | null;
  fromLast: boolean;
  candidates: AmountTxn[];
};
// An Interac e-Transfer you send to a person: fixed-amount, only recurring if repeated on schedule.
export const isTransferSend = (name?: string | null) => /\bINTERAC\s+E[- ]?TRANSFER\s+SEND\b/i.test(name ?? "");

// Fixed-amount streams (bank transfers and Interac e-Transfer sends) keep their own amount instead of
// chasing the latest matching payment; vendor charges do follow the latest payment.
export const isFixedAmountStream = (name?: string | null) => /\btransfer\b/i.test(name ?? "") || isTransferSend(name);

// How long after its last payment an automatic (Plaid/finder) stream is considered dead rather than due.
// Monthly gets extra room for bills that pause for a couple of months (property taxes) and resume.
const STALE_AFTER: Record<string, number> = { WEEKLY: 21, BIWEEKLY: 35, SEMI_MONTHLY: 45, MONTHLY: 140, QUARTERLY: 220, ANNUALLY: 500 };
export function isStaleRecurring(frequency: string, lastPaymentDate: string | null | undefined, today: string) {
  const limit = STALE_AFTER[frequency];
  if (!limit || !lastPaymentDate) return false;
  return (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${lastPaymentDate}T00:00:00Z`)) / 864e5 > limit;
}

/**
 * The latest payment that is not ignored; if the user ignored the latest, this naturally falls back to the
 * previous one. If everything is ignored or nothing matches, fall back to the stream's stored average.
 */
export function effectiveAmount(s: AmountStream, txns: AmountTxn[], ignored: Set<string>, toHome: (amount: number) => number = (a) => a): Effective {
  const candidates = candidatesFor(s, txns);
  // Transfers and e-Transfer sends are fixed amounts: use the stream's own amount, not whatever matched latest.
  if (isFixedAmountStream(s.merchant_name)) {
    return { amount: Math.abs(Number(s.last_amount ?? s.average_amount)), sourceDate: null, sourceName: null, fromLast: false, candidates };
  }
  const usable = candidates.filter((t) => !ignored.has(t.id));
  if (usable.length) {
    // Several different payments can share a merchant and a day (e.g. two TRANSFER OUT rows). Pick the
    // latest billing cycle they belong to, then the payment closest to this stream's own usual amount;
    // rows near a cycle boundary stay with their own cycle (Dec 4 does not become the Jan 1 payment).
    const occ = (t: AmountTxn) => s.next_date ? nearestOccurrence(t.date, s.next_date, s.frequency) : { date: t.date, dist: 0 };
    const cycleOf = (t: AmountTxn) => occ(t).date;
    const latestCycle = usable.reduce((best, t) => (cycleOf(t) > best ? cycleOf(t) : best), "");
    const inCycle = usable.filter((t) => cycleOf(t) === latestCycle);
    const minDist = inCycle.reduce((m, t) => Math.min(m, occ(t).dist), Infinity);
    const nearest = inCycle.filter((t) => occ(t).dist === minDist);
    const typical = Math.abs(Number(s.last_amount ?? s.average_amount));
    const pick = nearest.reduce((best, t) =>
      Math.abs(Math.abs(t.amount) - typical) < Math.abs(Math.abs(best.amount) - typical) ? t : best, nearest[0]);
    return { amount: Math.abs(toHome(pick.amount)), sourceDate: pick.date, sourceName: pick.merchant_name || pick.name, fromLast: true, candidates };
  }
  return { amount: Math.abs(s.average_amount), sourceDate: null, sourceName: null, fromLast: false, candidates };
}
