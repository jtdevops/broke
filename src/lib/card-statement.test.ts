import assert from "node:assert/strict";
import { reconcileStatement, statementSum, statementsFromPayments, type StmtTxn } from "./card-statement.ts";

const rows: StmtTxn[] = [
  { id: "a", date: "2026-11-05", amount: 129.95, name: "Car Lane" },
  { id: "b", date: "2026-11-07", amount: 47.4, name: "Pita" },
  { id: "c", date: "2026-12-04", amount: 14.01, name: "Uni" },
  { id: "d", date: "2026-12-05", amount: 2.51, name: "Simplefin" },
  { id: "p", date: "2026-11-23", amount: -1000, name: "Payment CIBC" },
];
const r = reconcileStatement(rows, "2026-11-06", "2026-12-05", 177.35 - 129.95);
assert.equal(r.exact, true);
assert.equal(r.choices.length, 2);
assert.equal(r.matchedSum, 47.4);
assert.equal(statementSum(rows, "2026-11-06", "2026-12-05", r.choices), 47.4);
assert.equal(r.candidates.length >= 3, true);
console.log("card-statement ok");

// Past payments each pay the statement closed by the cut-off day before the payment date.
const past = statementsFromPayments([
  { id: "p1", date: "2026-11-23", amount: 289.0 },
  { id: "p2", date: "2026-10-23", amount: 177.35 },
  { id: "p3", date: "2026-10-28", amount: 20.0 }, // same period as p2, later: wins
  { id: "p4", date: "2026-12-05", amount: 0 },
], 5);
assert.equal(past.length, 2);
assert.deepEqual(past.map((p) => [p.periodStart, p.periodEnd, p.txnId, p.balance]), [
  ["2026-10-06", "2026-11-05", "p1", 289],
  ["2026-09-06", "2026-10-05", "p3", 20],
]);
console.log("statements-from-payments ok");
