// A reimbursement is money back for something already paid: an insurer paying a provider claim, a shop refunding a
// return, a warranty. The charge and the credit are the same money, so pairing them lets a claim read as net zero
// instead of one month of spending plus one month of "income".
//
// Only a credit that has been marked as a refund is paired. An amount alone is not enough: a $33.89 pharmacy charge
// and a $33.89 credit from somewhere else are a coincidence, and pairing those would hide real spending. So the user
// (or a rule) says "this is money paid back", and broke finds the charge it pays back.
// Pure: `node src/lib/refunds.test.ts` runs it.
export type RRow = {
  id: string; account_id: string; date: string; amount: number; name: string;
  currency?: string | null;
  kind?: string | null; // category kind: transfer is its own thing, refund is what pairs
  accountType?: string | null; // money into a card is a payment, never a refund
};
export type Refund = { in_id: string; out_id: string; amount: number; days: number };

const DAYS = 90;
const sameCents = (a: number, b: number) => Math.abs(Math.abs(a) - Math.abs(b)) < 0.01;
const words = (s: string) =>
  s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 5 && !/^\d+$/.test(w));

/** Any word of five letters or more in common, enough to settle which of two equal charges is being paid back. */
const alike = (a: string, b: string) => {
  const wa = new Set(words(a));
  return words(b).some((w) => wa.has(w));
};

/** A credit that is money paid back, not money arriving. */
export const isRefundCredit = (r: RRow) =>
  r.amount < 0 && r.kind === "refund" && r.accountType !== "credit" && r.accountType !== "loan";

/**
 * Pairs each marked refund with the charge it pays back: the same amount, after the charge and inside `days`.
 * Several charges of that amount: a shared name picks the merchant, and the latest one is the charge being paid back.
 */
export function findRefunds(rows: RRow[], days = DAYS): Refund[] {
  const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 864e5;
  const out: Refund[] = [];
  const used = new Set<string>();
  const charges = rows.filter((r) => r.amount > 0 && r.kind !== "transfer");
  const credits = rows.filter(isRefundCredit).sort((a, b) => a.date.localeCompare(b.date));

  for (const credit of credits) {
    if (used.has(credit.id)) continue;
    const fits = charges.filter(
      (c) =>
        !used.has(c.id) &&
        sameCents(c.amount, credit.amount) &&
        // A row without its own currency is in its account's, so only two known currencies can disagree.
        (!c.currency || !credit.currency || c.currency === credit.currency) &&
        day(credit.date) - day(c.date) >= 0 &&
        day(credit.date) - day(c.date) <= days,
    );
    if (!fits.length) continue;
    const named = fits.filter((c) => alike(c.name, credit.name));
    const pick = (named.length ? named : fits).sort((a, b) => b.date.localeCompare(a.date))[0];
    used.add(pick.id);
    out.push({ in_id: credit.id, out_id: pick.id, amount: Math.abs(credit.amount), days: Math.round(day(credit.date) - day(pick.date)) });
  }
  return out;
}
