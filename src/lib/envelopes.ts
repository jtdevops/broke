// Envelope budgeting maths. Pure: no '@/' imports, so `node src/lib/envelopes.test.ts` runs it.
// An envelope holds one or more spending categories. A category is in at most one envelope.
// Unspent money either carries over to the next month or resets each month.

export type Rollover = 'carry' | 'reset';
export type Envelope = {
  id: string;
  name: string;
  amount: number; // monthly amount
  rollover: Rollover;
  startMonth: string; // 'YYYY-MM': nothing carries in from before this month
  categoryIds: string[];
};
// Spend by month ('YYYY-MM') and category id, from money_by_month.
export type SpendByMonth = Record<string, Record<string, number>>;

// The months from `from` up to, not including, `to`. Both 'YYYY-MM'.
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const ty = Number(to.slice(0, 4));
  const tm = Number(to.slice(5, 7));
  while (y < ty || (y === ty && m < tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

const spentIn = (env: Envelope, spend: SpendByMonth, month: string) =>
  env.categoryIds.reduce((sum, c) => sum + (spend[month]?.[c] ?? 0), 0);

// One envelope in one month. carried is what came in from earlier months (negative when overspent).
// Budgets keep no history, so earlier months count at the envelope's current amount.
export function envelopeMonth(env: Envelope, spend: SpendByMonth, month: string) {
  const carried =
    env.rollover === 'carry'
      ? monthsBetween(env.startMonth, month).reduce((sum, m) => sum + env.amount - spentIn(env, spend, m), 0)
      : 0;
  const spent = spentIn(env, spend, month);
  return { carried, budget: env.amount, spent, left: carried + env.amount - spent };
}

// Categories already in an envelope other than `except`.
export function taken(envelopes: Envelope[], except?: string): Set<string> {
  return new Set(envelopes.filter((e) => e.id !== except).flatMap((e) => e.categoryIds));
}
