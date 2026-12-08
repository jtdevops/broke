// The month ahead, bill by bill: the week each one lands in, a running total, and whether the lowest
// point needs money from savings. The shape of a paper bill calendar, from live rows.
// Pure: no "@/", so `node src/lib/cycle.test.ts` runs it directly.

// skipped: a bill that would have landed but is inside a skipped stretch. It shows in the week and moves nothing.
export type Ev = { name: string; date: string; amount: number; kind: "bill" | "pay" | "savings" | "skipped" };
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
    if (e.kind === "skipped") continue;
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
export type Period = { pay: string; next: string; income: number; bills: number; savings: number; left: number };
export function perPay(events: Ev[], pays: string[], to: string): Period[] {
  const sorted = [...new Set(pays.filter((p) => p <= to))].sort();
  return sorted.map((pay, i) => {
    const next = sorted[i + 1] ?? to;
    const inside = events.filter((e) => e.date >= pay && e.date < next);
    const income = inside.filter((e) => e.kind === "pay").reduce((s, e) => s + e.amount, 0);
    const bills = inside.filter((e) => e.kind !== "pay").reduce((s, e) => s + e.amount, 0);
    return { pay, next, income, bills, savings: 0, left: income - bills };
  });
}
