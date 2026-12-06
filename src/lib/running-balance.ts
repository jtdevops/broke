// Running balance after each transaction on one account, newest first.
// Tip is public.balance(accounts): linked = bank current_balance; manual = starting
// balance adjusted by every transaction (migration 0014 / 0031).
// Amount sign: positive = money out. On a bank account that lowers what you have;
// on a credit card or loan it raises what you owe.
// Optional bill_cutoff_day (1–31): periodBalances resets the period total on that
// day each month (Activity Period column). Pure: `node src/lib/running-balance.test.ts`.

type Row = { id: string; amount: number };
type Dated = Row & { date: string }; // YYYY-MM-DD

const liability = (type?: string | null) => type === "credit" || type === "loan";

/** Balance after each row. `txns` must be newest-first for this account (date desc, id). */
export function runningBalances(
  tip: number,
  txns: Row[],
  type?: string | null,
): Map<string, number> {
  const out = new Map<string, number>();
  // Undo: depository tip_before = tip + amount; credit/loan tip_before = tip - amount.
  const undo = liability(type) ? -1 : 1;
  let bal = tip;
  for (const t of txns) {
    out.set(t.id, bal);
    bal += undo * t.amount;
  }
  return out;
}

/** First day of the bill period that contains `ymd` (YYYY-MM-DD), given cut-off day 1–31. */
export function periodStart(ymd: string, cutoffDay: number): string {
  const [ys, ms, ds] = ymd.split("-");
  const y = Number(ys);
  const m = Number(ms); // 1–12
  const d = Number(ds);
  const day = Math.min(Math.max(1, cutoffDay), 31);
  // Period starts on `day` this month if we're on/after it; else previous month.
  let py = y;
  let pm = m;
  if (d < clampDay(y, m, day)) {
    pm -= 1;
    if (pm < 1) {
      pm = 12;
      py -= 1;
    }
  }
  const pd = clampDay(py, pm, day);
  return `${py.toString().padStart(4, "0")}-${pm.toString().padStart(2, "0")}-${pd.toString().padStart(2, "0")}`;
}

function clampDay(year: number, month: number, day: number): number {
  // Last day of month: day 0 of next month.
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Math.min(day, last);
}

/**
 * Cumulative amount within the bill period after each row (newest-first).
 * Resets to this row's amount when the period start changes (cut-off crossed).
 * Positive = money out in the period so far.
 */
export function periodBalances(txns: Dated[], cutoffDay: number): Map<string, number> {
  const out = new Map<string, number>();
  if (!(cutoffDay >= 1 && cutoffDay <= 31)) return out;
  // Group by period start, then cumulate oldest → newest so each row shows
  // period-to-date spend (positive = money out) through that row.
  const byPeriod = new Map<string, Dated[]>();
  for (const t of txns) {
    const start = periodStart(t.date, cutoffDay);
    const list = byPeriod.get(start) ?? [];
    list.push(t);
    byPeriod.set(start, list);
  }
  for (const list of byPeriod.values()) {
    // list is newest-first (same order as txns). Cumulate oldest → newest, then map.
    let sum = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      sum += list[i].amount;
      out.set(list[i].id, sum);
    }
  }
  return out;
}
