// Skips rows an account already has. Rows match on date and amount only, and are counted:
// if the account holds two rows for 2026-10-02 at 5.50 and the file has three, only the third is new.
// Descriptions are ignored because QFX, CSV and SimpleFIN name the same purchase differently.
// Pure, no @-alias imports, so dedupe.test.ts runs with plain node.

export type Dated = { date: string; amount: number };

const k = (r: Dated) => `${r.date}|${Math.round(r.amount * 100)}`;

export function skipKnown<T extends Dated>(incoming: T[], known: Dated[]): { fresh: T[]; skipped: number } {
  const left = new Map<string, number>();
  for (const r of known) left.set(k(r), (left.get(k(r)) ?? 0) + 1);
  const fresh: T[] = [];
  let skipped = 0;
  for (const r of incoming) {
    const n = left.get(k(r)) ?? 0;
    if (n > 0) {
      left.set(k(r), n - 1);
      skipped++;
    } else fresh.push(r);
  }
  return { fresh, skipped };
}
