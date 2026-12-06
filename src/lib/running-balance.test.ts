// Run: node src/lib/running-balance.test.ts
import assert from "node:assert/strict";
import { periodBalances, periodStart, runningBalances } from "./running-balance.ts";

// Newest first. Depository tip 100; out 30 then older out 20 → opening 150.
const bank = runningBalances(100, [
  { id: "new", amount: 30 },
  { id: "old", amount: 20 },
]);
assert.equal(bank.get("new"), 100);
assert.equal(bank.get("old"), 130);

// Income (negative amount): tip 100 after a 50 deposit.
const deposit = runningBalances(100, [{ id: "in", amount: -50 }]);
assert.equal(deposit.get("in"), 100);

// Credit: tip 500 owed; spend 50 → before that owed 450.
const card = runningBalances(500, [{ id: "spend", amount: 50 }], "credit");
assert.equal(card.get("spend"), 500);
const card2 = runningBalances(500, [
  { id: "new", amount: 50 },
  { id: "old", amount: 100 },
], "loan");
assert.equal(card2.get("new"), 500);
assert.equal(card2.get("old"), 450); // 500 - 50

// Empty tip / empty list.
assert.equal(runningBalances(0, []).size, 0);
assert.equal(runningBalances(42, [{ id: "only", amount: 0 }]).get("only"), 42);

// Live-style: tip 3526.27, one net-in txn of -80.45 → that row shows tip.
const live = runningBalances(3526.27, [{ id: "t", amount: -80.45 }]);
assert.equal(live.get("t"), 3526.27);

// Cut-off day 5: Dec 4 is still in the Nov 5 → Dec 4 period; Dec 5 starts a new one.
assert.equal(periodStart("2026-12-04", 5), "2026-11-05");
assert.equal(periodStart("2026-12-05", 5), "2026-12-05");
assert.equal(periodStart("2026-01-03", 5), "2025-12-05");
// Short month: cut-off 31 in February clamps to the last day.
assert.equal(periodStart("2026-03-01", 31), "2026-02-28");
assert.equal(periodStart("2026-02-28", 31), "2026-02-28");

// Period totals (newest first). Cut-off 5: two spends after Dec 5, one before.
const periods = periodBalances([
  { id: "a", amount: 10, date: "2026-12-10" },
  { id: "b", amount: 20, date: "2026-12-06" },
  { id: "c", amount: 100, date: "2026-12-04" },
], 5);
assert.equal(periods.get("a"), 30); // 10 + 20 in Dec 5+ period
assert.equal(periods.get("b"), 20);
assert.equal(periods.get("c"), 100); // alone in prior period

assert.equal(periodBalances([], 5).size, 0);
assert.equal(periodBalances([{ id: "x", amount: 1, date: "2026-12-01" }], 0).size, 0);

console.log("running-balance ok");
