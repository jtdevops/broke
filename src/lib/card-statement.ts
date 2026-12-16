// Reconcile a card statement's actual balance with its transactions by choosing which transactions count.
// Pure: `node src/lib/card-statement.test.ts` runs it directly.
import { statementPeriod } from "./card-bill.ts";
export type StmtTxn = { id: string; date: string; amount: number; name: string | null };
export type StatementChoice = { id: string; included: boolean };

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 864e5;
const PAYMENT = /\bpayment\b|thank you|pre-?authori[sz]ed/i;
export const isCardPayment = (t: StmtTxn) => t.amount < 0 && PAYMENT.test(t.name ?? "");

/** The rows in [start, end] that count by date: card transactions, not payments. */
export function defaultIncluded(rows: StmtTxn[], start: string, end: string): StmtTxn[] {
  return rows.filter((r) => !isCardPayment(r) && r.date >= start && r.date <= end);
}

// Statement periods run on post dates while rows are kept by transaction date, so the day before the
// start may have posted inside the period and the last days may have posted after the cut-off. Start from
// that boundary shift, then make the fewest single-row corrections to reach the statement balance.
const SHIFT_DAYS = 1;
const EDGE_DAYS = 3;

export type Reconciliation = {
  defaultSum: number;
  targetSum: number;
  difference: number;
  exact: boolean;
  /** Transactions near the period edges, with whether the date rule includes them and the final choice. */
  candidates: (StmtTxn & { byDate: boolean; included: boolean })[];
  /** Every row whose final choice differs from the plain date rule. */
  choices: StatementChoice[];
  /** Sum of the final chosen set. */
  matchedSum: number;
};

export function reconcileStatement(rows: StmtTxn[], start: string, end: string, target: number): Reconciliation {
  const txns = rows.filter((r) => !isCardPayment(r));
  const inside = txns.filter((r) => r.date >= start && r.date <= end);
  const defaultSumC = inside.reduce((s, r) => s + Math.round(r.amount * 100), 0);
  const targetC = Math.round(target * 100);
  const s0 = day(start), e0 = day(end);

  // Edge universe: rows just before the start and rows within a few days of the end (and just after it).
  const universe = txns.filter((t) => {
    const d = day(t.date);
    return (d < s0 && s0 - d <= EDGE_DAYS) || (d >= s0 && d <= e0 && e0 - d <= EDGE_DAYS) || (d > e0 && d - e0 <= EDGE_DAYS);
  });
  // Baseline: treat rows within SHIFT_DAYS of a boundary as moved by the posting lag.
  const baseline = new Map<string, boolean>();
  for (const t of universe) {
    const d = day(t.date);
    const byDate = t.date >= start && t.date <= end;
    let inc = byDate;
    if (d < s0 && s0 - d <= SHIFT_DAYS) inc = true;
    else if (d >= s0 && d <= e0 && e0 - d <= SHIFT_DAYS) inc = false;
    baseline.set(t.id, inc);
  }
  const baseSumC = txns.reduce((s, t) => {
    const byDate = t.date >= start && t.date <= end;
    const inc = baseline.has(t.id) ? baseline.get(t.id)! : byDate;
    return s + (inc ? Math.round(t.amount * 100) : 0);
  }, 0);
  const want = targetC - baseSumC;

  // Correction: toggle individual universe rows, each toggle cost 1, to hit the balance exactly.
  const deltaFor = (t: StmtTxn) => {
    const base = baseline.get(t.id) ?? (t.date >= start && t.date <= end);
    return base ? -Math.round(t.amount * 100) : Math.round(t.amount * 100);
  };
  const bound = universe.reduce((s, t) => s + Math.abs(Math.round(t.amount * 100)), 0);
  const states = new Map<number, { cost: number; picks: number[] }>([[0, { cost: 0, picks: [] }]]);
  for (let i = 0; i < universe.length; i++) {
    const delta = deltaFor(universe[i]);
    const snap = [...states.entries()];
    for (const [sum, v] of snap) {
      const ns = sum + delta;
      if (Math.abs(ns) > bound) continue;
      const cur = states.get(ns);
      if (!cur || cur.cost > v.cost + 1 || (cur.cost === v.cost + 1 && cur.picks.length < v.picks.length)) {
        states.set(ns, { cost: v.cost + 1, picks: [...v.picks, i] });
      }
    }
  }
  const exact = states.has(want);
  let bestKey: number | null = null;
  if (exact) bestKey = want;
  else {
    let bestD = Infinity, bestC = Infinity;
    for (const [sum, v] of states) {
      const d = Math.abs(sum - want);
      if (d < bestD || (d === bestD && v.cost < bestC)) { bestD = d; bestC = v.cost; bestKey = sum; }
    }
  }
  const picks = bestKey != null ? states.get(bestKey)!.picks : [];
  const toggled = new Set(picks.map((i) => universe[i].id));

  const finalInc = (t: StmtTxn) => {
    const base = baseline.get(t.id) ?? (t.date >= start && t.date <= end);
    return toggled.has(t.id) ? !base : base;
  };
  const choices: StatementChoice[] = [];
  for (const t of txns) {
    const byDate = t.date >= start && t.date <= end;
    const inc = finalInc(t);
    if (inc !== byDate) choices.push({ id: t.id, included: inc });
  }
  const matchedC = txns.reduce((s, t) => s + (finalInc(t) ? Math.round(t.amount * 100) : 0), 0);
  const universeIds = new Set(universe.map((t) => t.id));
  return {
    defaultSum: Math.round(defaultSumC) / 100,
    targetSum: targetC / 100,
    difference: Math.round(targetC - defaultSumC) / 100,
    exact,
    candidates: txns.filter((t) => universeIds.has(t.id)).map((t) => ({
      ...t,
      byDate: t.date >= start && t.date <= end,
      included: finalInc(t),
    })),
    choices,
    matchedSum: Math.round(matchedC) / 100,
  };
}

/** Sum for a stored statement from its choices. */
export function statementSum(rows: StmtTxn[], start: string, end: string, choices: StatementChoice[]): number {
  const pick = new Map(choices.map((c) => [c.id, c.included]));
  const set = rows.filter((r) => {
    if (isCardPayment(r)) return false;
    const byDate = r.date >= start && r.date <= end;
    return pick.has(r.id) ? pick.get(r.id)! : byDate;
  });
  return Math.round(set.reduce((s, r) => s + Math.round(r.amount * 100), 0)) / 100;
}

// A card payment, in the card's currency and positive. Its date decides which statement it settled.
export type CardPaymentPaid = { id: string; date: string; amount: number };
export type PaidStatement = { txnId: string; paidOn: string; periodStart: string; periodEnd: string; balance: number };

/**
 * The statements that past card payments settled: each payment on `date` pays the statement that closed on the
 * card's cut-off day on or before it, and that payment's amount is the statement balance. Two payments inside
 * one period keep the later one (a scheduled payment, or an extra one on top of it).
 */
export function statementsFromPayments(payments: CardPaymentPaid[], cutoffDay: number): PaidStatement[] {
  const byPeriod = new Map<string, PaidStatement>();
  for (const p of payments) {
    if (!(p.amount > 0)) continue;
    const period = statementPeriod(p.date, cutoffDay);
    if (!period) continue;
    const key = `${period.start}|${period.end}`;
    const prev = byPeriod.get(key);
    if (prev && p.date <= prev.paidOn) continue;
    byPeriod.set(key, {
      txnId: p.id, paidOn: p.date, periodStart: period.start, periodEnd: period.end,
      balance: Math.round(p.amount * 100) / 100,
    });
  }
  return [...byPeriod.values()].sort((a, b) => b.periodStart.localeCompare(a.periodStart));
}
