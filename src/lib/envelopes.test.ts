// Run: node src/lib/envelopes.test.ts
import assert from 'node:assert/strict';
import { envelopeMonth, monthsBetween, taken, type Envelope, type SpendByMonth } from './envelopes.ts';

const food: Envelope = { id: 'e1', name: 'Eating out', amount: 300, rollover: 'carry', startMonth: '2026-10', categoryIds: ['g', 'd'] };
const spend: SpendByMonth = {
  '2026-10': { g: 120, d: 80 }, // 200 of 300: 100 left
  '2026-11': { g: 150, d: 100 }, // 250 of 300
};

assert.deepEqual(monthsBetween('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01']);
assert.deepEqual(monthsBetween('2026-12', '2026-12'), []);
assert.deepEqual(monthsBetween('2027-01', '2026-12'), []);

// Carry: October's 100 left rolls into November.
assert.deepEqual(envelopeMonth(food, spend, '2026-10'), { carried: 0, budget: 300, spent: 200, left: 100 });
assert.deepEqual(envelopeMonth(food, spend, '2026-11'), { carried: 100, budget: 300, spent: 250, left: 150 });
// December: 100 from October and 50 from November, plus 300 new.
assert.deepEqual(envelopeMonth(food, spend, '2026-12'), { carried: 150, budget: 300, spent: 0, left: 450 });

// Overspend carries as a deficit: October's 50 over takes 50 off November.
const over: Envelope = { ...food, id: 'e2' };
assert.deepEqual(envelopeMonth(over, { '2026-10': { g: 350 } }, '2026-11'), { carried: -50, budget: 300, spent: 0, left: 250 });

// Reset: nothing carries.
assert.deepEqual(envelopeMonth({ ...food, rollover: 'reset' }, spend, '2026-11'), { carried: 0, budget: 300, spent: 250, left: 50 });

// Before the envelope's start month nothing carries in.
assert.equal(envelopeMonth(food, spend, '2026-09').carried, 0);

// A category can be in only one envelope.
const all: Envelope[] = [food, { ...food, id: 'e3', categoryIds: ['r'] }];
assert.deepEqual([...taken(all)].sort(), ['d', 'g', 'r']);
assert.deepEqual([...taken(all, 'e1')], ['r']);
console.log('envelopes: ok');
