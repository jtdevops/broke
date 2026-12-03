// node src/lib/dedupe.test.ts
import assert from 'node:assert/strict';
import { skipKnown } from './dedupe.ts';

const row = (date: string, amount: number, name = 'x') => ({ date, amount, name });

// Re-importing the same rows adds nothing.
{
  const file = [row('2026-10-02', 5.5, 'COFFEE'), row('2026-10-03', 12)];
  const r = skipKnown(file, file.map(({ date, amount }) => ({ date, amount })));
  assert.equal(r.fresh.length, 0);
  assert.equal(r.skipped, 2);
}

// Two identical purchases in the file, one already stored: one is new.
{
  const file = [row('2026-10-02', 5.5, 'COFFEE'), row('2026-10-02', 5.5, 'COFFEE')];
  const r = skipKnown(file, [{ date: '2026-10-02', amount: 5.5 }]);
  assert.equal(r.fresh.length, 1);
  assert.equal(r.skipped, 1);
}

// Nothing stored yet: every row lands, including same-day repeats.
{
  const file = [row('2026-10-02', 5.5), row('2026-10-02', 5.5), row('2026-10-02', 5.5)];
  assert.equal(skipKnown(file, []).fresh.length, 3);
}

// A different amount, sign or date is a different transaction.
{
  const file = [row('2026-10-02', 5.5), row('2026-10-02', -5.5), row('2026-10-03', 5.5)];
  const r = skipKnown(file, [{ date: '2026-10-02', amount: 5.5 }]);
  assert.equal(r.fresh.length, 2);
}

// Description is ignored: the QFX and CSV names for one purchase differ, the date and amount match.
{
  const qfx = [{ date: '2026-09-04', amount: 16.95 }];
  const csv = [row('2026-09-04', 16.95, 'SQ  MILK   CO.')];
  assert.equal(skipKnown(csv, qfx).fresh.length, 0);
}

// Float noise does not split a match.
{
  const r = skipKnown([row('2026-10-02', 0.1 + 0.2)], [{ date: '2026-10-02', amount: 0.3 }]);
  assert.equal(r.fresh.length, 0);
}

console.log('dedupe ok');
