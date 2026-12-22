// The month ahead, bill by bill: the week each one lands in, a running total, and whether the lowest
// point needs money from savings. The shape of a paper bill calendar, from live rows.
// Pure: no "@/", so `node src/lib/cycle.test.ts` runs it directly.

// skipped: a bill that would have landed but is inside a skipped stretch. It shows in the week and moves nothing.
// posted: an elapsed row whose date, name and amount came from the real bank transaction instead of the forecast.
// bucket: the forecast date of a posted row (a bill can post a day or two before payday and still belongs to this
// period), so perPay places the row with its period while the row shows its real date.
export type Ev = { name: string; date: string; amount: number; kind: "bill" | "pay" | "savings" | "skipped" | "paid"; account_id?: string | null; posted?: boolean; bucket?: string; ref_date?: string | null; paid_posted?: boolean };
export type Band = { label: string; start: string; end: string; month: string };
export type Filled = Band & { rows: Ev[]; out: number; income: number; after: number };

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// The four weeks of a month, the way a bill calendar splits it: 1-7, 8-14, 15-21, 22-end.
export function monthBands(ym: string): Band[] {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const end = lastDay(y, m);
  const edges: [number, number][] = [[1, 7], [8, 14], [15, 21], [22, end]];
  return edges.map(([a, b], i) => ({ label: `Week ${i + 1}`, month: ym, start: ymd(y, m, a), end: ymd(y, m, Math.min(b, end)) }));
}

// Every week band from the month of `from` to the month of `to`, in order.
export function bands(from: string, to: string): Band[] {
  const out: Band[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  for (let guard = 0; guard < 24; guard++) {
    const ym = `${y}-${pad(m)}`;
    out.push(...monthBands(ym));
    if (ym >= to.slice(0, 7)) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

// The next date on or after `today` that falls on `day` of the month, for a bill you add yourself.
export function nextOnDay(today: string, day: number): string {
  const d = Math.min(Math.max(1, Math.round(day)), 31);
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  const on = (yy: number, mm: number) => ymd(yy, mm, Math.min(d, lastDay(yy, mm)));
  let out = on(y, m);
  if (out < today) {
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    out = on(y, m);
  }
  return out;
}

// A date `n` months on, keeping the day where the month is long enough (31 Jan + 1 = 28 Feb).
export function addMonths(iso: string, n: number): string {
  let y = Number(iso.slice(0, 4));
  let m = Number(iso.slice(5, 7)) + n;
  while (m > 12) {
    m -= 12;
    y += 1;
  }
  while (m < 1) {
    m += 12;
    y -= 1;
  }
  return ymd(y, m, Math.min(Number(iso.slice(8, 10)), lastDay(y, m)));
}

// One occurrence forward for a row's frequency (null for MANUAL / unknown).
export function nextOccurrence(iso: string, frequency: string): string | null {
  return stepDate(iso, frequency, 1);
}

// First occurrence strictly after a skipped range, following the row's own rhythm from nextDate.
export function firstAfterSkip(nextDate: string, frequency: string, skipTo: string): string {
  let d = nextDate;
  for (let i = 0; i < 400 && d <= skipTo; i++) {
    const nx = nextOccurrence(d, frequency);
    if (!nx) break;
    d = nx;
  }
  return d;
}

// One occurrence back (or forward) for a row's frequency, by days or by calendar month.
function stepDate(iso: string, frequency: string, dir: 1 | -1): string | null {
  const dayStep = frequency === "WEEKLY" ? 7 : frequency === "BIWEEKLY" || frequency === "SEMI_MONTHLY" ? 14 : 0;
  const monthStep = frequency === "MONTHLY" ? 1 : frequency === "QUARTERLY" ? 3 : frequency === "ANNUALLY" ? 12 : 0;
  if (dayStep) return new Date(Date.parse(`${iso}T00:00:00Z`) + dir * dayStep * 864e5).toISOString().slice(0, 10);
  if (monthStep) return addMonths(iso, dir * monthStep);
  return null;
}

/**
 * The latest occurrence before `today` for a repeating row anchored on `nextDate` (which is on or after today
 * after a sync). Null when the frequency does not repeat on a fixed rhythm.
 */
export function previousOccurrence(nextDate: string, frequency: string, today: string): string | null {
  const first = stepDate(nextDate, frequency, -1);
  if (first == null) return null;
  if (nextDate >= today) {
    let d = nextDate;
    let prev = first;
    for (let i = 0; i < 500 && prev >= today; i++) {
      d = prev;
      prev = stepDate(d, frequency, -1)!;
    }
    return prev;
  }
  // Anchored in the past: step forward to the last one before today.
  let d = nextDate;
  for (let i = 0; i < 500; i++) {
    const nx = stepDate(d, frequency, 1);
    if (nx == null || nx >= today) return d;
    d = nx;
  }
  return d;
}

/**
 * The month ahead: every event placed in its week band, a running balance after each week, and the
 * lowest point. `short` is money that has to come from savings; `spare` is what is left at the low point.
 */
export function payCycle(cash: number, events: Ev[], from: string, to: string) {
  const all = bands(from, to);
  const inside = events.filter((e) => e.date >= from && e.date <= to);
  let bal = cash;
  const filled: Filled[] = all.map((b) => {
    const rows = inside
      .filter((e) => e.date >= b.start && e.date <= b.end)
      .sort((x, y) => x.date.localeCompare(y.date) || (x.kind === "pay" ? -1 : 1) - (y.kind === "pay" ? -1 : 1));
    const out = rows.filter((r) => r.kind === "bill" || r.kind === "savings").reduce((s, r) => s + r.amount, 0);
    const income = rows.filter((r) => r.kind === "pay").reduce((s, r) => s + r.amount, 0);
    bal += income - out;
    return { ...b, rows, out, income, after: bal };
  });
  // The low point is after the last bill of a week, not after the week: paying early leaves less for the days after.
  let low = { date: from, amount: cash };
  let run = cash;
  // Same day: money in lands before money out, so a pay and a transfer on one day never read as a shortfall.
  for (const e of [...inside].sort((x, y) => x.date.localeCompare(y.date) || (y.kind === "pay" ? 1 : 0) - (x.kind === "pay" ? 1 : 0))) {
    if (e.kind === "skipped" || (e.kind === "paid" && e.paid_posted)) continue;
    run += e.kind === "pay" ? e.amount : -e.amount;
    if (run < low.amount) low = { date: e.date, amount: run };
  }
  return {
    bands: filled,
    bills: inside.filter((e) => e.kind === "bill").reduce((s, e) => s + e.amount, 0),
    income: inside.filter((e) => e.kind === "pay").reduce((s, e) => s + e.amount, 0),
    savings: inside.filter((e) => e.kind === "savings").reduce((s, e) => s + e.amount, 0),
    low,
    end: bal,
    short: Math.max(0, -low.amount),
    spare: Math.max(0, low.amount),
  };
}

// What each pay period has to carry: income in it, bills in it, savings put aside, and what is left.
// items are the exact events that make those totals, in date order (a pay before a bill on the same day).
export type Period = { pay: string; next: string; income: number; bills: number; savings: number; left: number; items: Ev[] };
export function perPay(events: Ev[], pays: string[], to: string): Period[] {
  const sorted = [...new Set(pays.filter((p) => p <= to))].sort();
  return sorted.map((pay, i) => {
    const next = sorted[i + 1] ?? to;
    const inside = events.filter((e) => {
      const d = e.bucket ?? e.date;
      return d >= pay && d < next;
    });
    const items = [...inside].sort((x, y) => x.date.localeCompare(y.date) || (y.kind === "pay" ? 1 : 0) - (x.kind === "pay" ? 1 : 0));
    const income = inside.filter((e) => e.kind === "pay").reduce((s, e) => s + e.amount, 0);
    // A skipped bill keeps its row but moves no money, so it is listed and left out of the total.
    const bills = inside.filter((e) => e.kind !== "pay" && e.kind !== "skipped" && !(e.kind === "paid" && e.paid_posted)).reduce((s, e) => s + e.amount, 0);
    return { pay, next, income, bills, savings: 0, left: income - bills, items };
  });
}
