// Calendar weeks (configurable start day, Sunday by default) and the checking forecast by week.
// Pure: `node src/lib/forecast.test.ts` runs it directly.

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const dayNum = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 864e5);
const fromDay = (n: number) => new Date(n * 864e5).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => fromDay(dayNum(iso) + n);

/** The start-of-week date on or before iso for a week starting on startDay (0 Sunday .. 6 Saturday). */
export function weekStartOf(iso: string, startDay: number) {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
  const back = (dow - startDay + 7) % 7;
  return addDays(iso, -back);
}

/** Week 1 is the week containing Jan 1. A week spanning New Year is numbered in the new year. */
export function weekNumber(iso: string, startDay: number) {
  const end = addDays(weekStartOf(iso, startDay), 6);
  const year = end.slice(0, 4);
  const first = weekStartOf(`${year}-01-01`, startDay);
  const wkStart = weekStartOf(iso, startDay);
  return Math.floor((dayNum(wkStart) - dayNum(first)) / 7) + 1;
}

export type WeekInfo = { number: number; start: string; end: string; effectiveStart: string; year: number };

export function forecastWeeks(today: string, startDay: number, count: number): WeekInfo[] {
  const out: WeekInfo[] = [];
  const current = weekStartOf(today, startDay);
  for (let i = 0; i < count; i++) {
    const start = addDays(current, i * 7);
    const end = addDays(start, 6);
    out.push({
      number: weekNumber(start, startDay),
      start,
      end,
      effectiveStart: i === 0 ? (today > start ? today : start) : start,
      year: Number(start.slice(0, 4)),
    });
  }
  return out;
}

export type FStream = {
  id?: string; merchant_name: string; frequency: string; average_amount: number;
  next_date: string | null; ends_on?: string | null; skip_from?: string | null; skip_to?: string | null; paid_cycle?: string | null; paid_posted?: boolean | null;
  is_income: boolean; account_id?: string | null; account_type?: string | null; pays_type?: string | null;
  bill?: number | null; projected?: number | null; open_so_far?: number | null; open_estimate?: number | null; ref_date?: string | null; next_amount?: number | null; next_amount_date?: string | null; posted_today?: boolean | null;
};
export type FEvent = { date: string; name: string; amount: number; kind: "pay" | "bill" | "savings" | "paid"; fromStatement?: boolean; account_id?: string | null; ref_date?: string | null; posted_today?: boolean; paid_posted?: boolean };
export type FWeek = WeekInfo & { opening: number; ending: number; low: number; lowDate: string; events: FEvent[]; net: number };

const DAY_STEP: Record<string, number> = { WEEKLY: 7, BIWEEKLY: 14, SEMI_MONTHLY: 15 };
const MONTH_STEP: Record<string, number> = { MONTHLY: 1, QUARTERLY: 3, ANNUALLY: 12 };
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function addMonths(iso: string, n: number) {
  let y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)) + n;
  while (m > 12) { m -= 12; y += 1; }
  while (m < 1) { m += 12; y -= 1; }
  const d = Math.min(Number(iso.slice(8, 10)), lastDay(y, m));
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Every occurrence of a repeating row from today through `until`, skipping inside a pause and after ends_on. */
export function occurrences(s: FStream, today: string, until: string) {
  const out: string[] = [];
  if (!s.next_date) return out;
  const stop = s.ends_on && s.ends_on < until ? s.ends_on : until;
  const days = DAY_STEP[s.frequency];
  const months = MONTH_STEP[s.frequency];
  let d = s.next_date;
  for (let i = 0; i < 200 && d <= stop; i++) {
    if (d >= today) {
      const paused = !!s.skip_from && !!s.skip_to && d >= s.skip_from && d <= s.skip_to;
      if (!paused) out.push(d);
    }
    if (days) d = addDays(d, days);
    else if (months) d = addMonths(d, months);
    else break;
  }
  return out;
}

/**
 * Every occurrence between `from` and `until` for a repeating row, including ones already past that were anchored
 * before today (next_date is always on or after today after a sync). Used so the current week shows its elapsed days.
 */
function occurrencesFrom(s: FStream, from: string, until: string) {
  const out: string[] = [];
  if (!s.next_date) return out;
  const stop = s.ends_on && s.ends_on < until ? s.ends_on : until;
  const days = DAY_STEP[s.frequency];
  const months = MONTH_STEP[s.frequency];
  if (!days && !months) return out;
  // Walk back from next_date while occurrences stay inside [from, next_date).
  let start = s.next_date;
  for (let i = 0; i < 200; i++) {
    const prev = days ? addDays(start, -days) : addMonths(start, -months);
    if (prev < from) break;
    start = prev;
  }
  let d = start;
  for (let i = 0; i < 300 && d <= stop; i++) {
    if (d >= from) {
      const paused = !!s.skip_from && !!s.skip_to && d >= s.skip_from && d <= s.skip_to;
      if (!paused) out.push(d);
    }
    if (days) d = addDays(d, days);
    else d = addMonths(d, months);
  }
  return out;
}

/**
 * The checking account's weeks: opening/ending balance and the recurring events that move it.
 * `balance` is today's checking balance. Only rows paid from that account are included; card charges are
 * not, because the card payment from checking carries them. The current week lists its whole week (past days
 * included, so they can be shown muted), but its running balance starts from today's actual balance.
 */
export function checkingForecast(streams: FStream[], acctId: string, balance: number, today: string, startDay: number, count: number): FWeek[] {
  const weeks = forecastWeeks(today, startDay, count);
  const last = weeks[weeks.length - 1].end;
  const first = weeks[0].start;
  const events: FEvent[] = [];
  for (const s of streams) {
    if (s.account_id !== acctId) continue;
    if (!s.is_income && s.account_type === "credit") continue;
    const dates = occurrencesFrom(s, first, last);
    if (!dates.length) continue;
    const kind: FEvent["kind"] = s.is_income ? "pay" : s.pays_type === "depository" ? "savings" : "bill";
    const firstFuture = dates.findIndex((d) => d >= today);
    const fi = firstFuture < 0 ? 0 : firstFuture;
    dates.forEach((date, i) => {
      // A cycle marked paid early keeps its slot for card-bill indexing and stays visible, but moves no money.
      // The paid mark only applies while the marked occurrence is still the upcoming one (not to earlier history).
      const paid = !!s.paid_cycle && !!s.next_date && s.next_date <= s.paid_cycle && date === s.paid_cycle;
      const override = s.next_amount != null && date === s.next_amount_date ? Number(s.next_amount) : null;
      // Card bills: first payment = the closed statement; the one after = charges already on the open statement;
      // later ones use the usual payment amount (not a pace-extrapolated total repeated every month).
      const cardBillAmount = i === fi
        ? (s.bill ?? Number(s.average_amount))
        : i === fi + 1
          ? (s.open_estimate ?? s.open_so_far ?? s.bill ?? Number(s.average_amount))
          : Number(s.average_amount);
      const amount = override ?? (s.is_income ? Number(s.average_amount) : cardBillAmount);
      // A charge that already posted today is the real transaction amount (e.g. the actual card payment), not
      // the next statement estimate — it is already inside today's balance.
      const finalAmount = !override && date === today && (s.ref_date === date || s.posted_today) ? Number(s.average_amount) : amount;
      events.push({ date, name: s.merchant_name, amount: Math.abs(Number(finalAmount)), kind: paid ? "paid" : kind, account_id: s.account_id ?? null, ref_date: s.ref_date ?? null, posted_today: !!s.posted_today, paid_posted: paid ? !!s.paid_posted : undefined });
    });
  }
  let running = balance;
  return weeks.map((w) => {
    const inWeek = events
      .filter((e) => e.date >= w.start && e.date <= w.end)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "pay" ? -1 : 1) - (b.kind === "pay" ? -1 : 1));
    const opening = running;
    let low = opening, lowDate = w.effectiveStart;
    for (const e of inWeek) {
      // Yesterday's bills are already in today's balance, so they show but do not move the forecast.
      if (e.date < today) continue;
      // A row whose matching transaction already posted today is in today's balance too.
      if (e.date === today && (e.ref_date === e.date || e.posted_today)) continue;
      // A paid cycle is neutral only if its payment is already in the account's transactions (and balance).
      if (e.kind === "paid" && e.paid_posted) continue;
      running += e.kind === "pay" ? e.amount : -e.amount;
      if (running < low) { low = running; lowDate = e.date; }
    }
    return { ...w, opening, ending: running, low, lowDate, events: inWeek, net: running - opening };
  });
}
