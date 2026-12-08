// Run: node src/lib/card-bill.test.ts
import assert from "node:assert/strict";
import { cardBill, isPayment, openBill, statementPeriod } from "./card-bill.ts";

// Cut-off 5, payment on the 23rd: the statement that closed on the 5th of the same month.
assert.deepEqual(statementPeriod("2026-12-23", 5), { start: "2026-11-06", end: "2026-12-05" });
// Before the cut-off day, the statement that closed last month.
assert.deepEqual(statementPeriod("2026-12-03", 5), { start: "2026-10-06", end: "2026-11-05" });
// On the cut-off day itself, that statement.
assert.deepEqual(statementPeriod("2026-12-05", 5), { start: "2026-11-06", end: "2026-12-05" });
// A 31st cut-off folds into a short month.
assert.deepEqual(statementPeriod("2026-03-31", 31), { start: "2026-03-01", end: "2026-03-31" });
assert.deepEqual(statementPeriod("2026-03-15", 31), { start: "2026-02-01", end: "2026-02-28" });
// No cut-off day set: no statement.
assert.equal(statementPeriod("2026-12-23", 0), null);
console.log("statementPeriod ok");

const rows = [
  { date: "2026-11-02", amount: 90, name: "OLD PERIOD" },
  { date: "2026-11-10", amount: 100, name: "GROCERY" },
  { date: "2026-11-20", amount: -20, name: "REFUND" },
  { date: "2026-11-23", amount: -500, name: "Payment CIBC" },
  { date: "2026-12-04", amount: 50, name: "GAS" },
  { date: "2026-12-06", amount: 7, name: "AFTER THE CUT-OFF" },
];
let b = cardBill(rows, { nextDate: "2026-12-23", cutoffDay: 5, today: "2026-12-06" })!;
assert.equal(b.start, "2026-11-06");
assert.equal(b.end, "2026-12-05");
assert.equal(b.charges, 150, "two purchases in the period");
assert.equal(b.refunds, -20);
assert.equal(b.amount, 130, "a refund lowers the bill");
assert.equal(b.payments, -500, "the payment is reported, not taken off the bill");
assert.equal(b.rows, 4);
assert.equal(b.closed, true);
console.log("cardBill ok");

// A statement that has not closed yet: the amount is what has landed so far.
b = cardBill(rows, { nextDate: "2027-01-23", cutoffDay: 5, today: "2026-12-06" })!;
assert.equal(b.start, "2026-12-06");
assert.equal(b.end, "2027-01-05");
assert.equal(b.amount, 7);
assert.equal(b.closed, false);
// Cut-off unset: no bill, so the caller keeps the average.
assert.equal(cardBill(rows, { nextDate: "2026-12-23", cutoffDay: 0, today: "2026-12-06" }), null);
console.log("cardBill open period ok");

// A payment word finds the payment, and never a refund.
assert.equal(isPayment({ date: "2026-11-23", amount: -500, name: "Payment CIBC" }), true);
assert.equal(isPayment({ date: "2026-11-23", amount: -500, name: "REFUND" }), false);
assert.equal(isPayment({ date: "2026-11-23", amount: 500, name: "PAYMENT" }), false);
console.log("isPayment ok");

// The statement still open after the one a payment settles: 6 Dec to 5 Jan, with 400 spent by 16 Dec.
const openRows = [
  { date: "2026-12-06", amount: 300, name: "SHOP" },
  { date: "2026-12-16", amount: 100, name: "SHOP" },
  { date: "2026-12-16", amount: -50, name: "SHOP REFUND" },
];
const open = openBill(openRows, { after: "2026-12-05", cutoffDay: 5, today: "2026-12-16" });
assert.equal(open?.start, "2026-12-06");
assert.equal(open?.end, "2027-01-05");
assert.equal(open?.days, 31);
assert.equal(open?.days_done, 11);
// 350 net over 11 days of 31, so the pace lands near 986.
assert.equal(Math.round(open!.so_far), 350);
assert.equal(open?.projected, 986.36);
// A payment into the card settles an older statement, so it is not part of this cycle's charges.
const withPayment = openBill([...openRows, { date: "2026-12-10", amount: -500, name: "PAYMENT THANK YOU" }], { after: "2026-12-05", cutoffDay: 5, today: "2026-12-16" });
assert.equal(Math.round(withPayment!.so_far), 350);
// One week in, the pace is not worth quoting yet.
assert.equal(openBill([{ date: "2026-12-06", amount: 100, name: "SHOP" }], { after: "2026-12-05", cutoffDay: 5, today: "2026-12-07" })?.projected, null);
// That period has already closed: it is a statement, not a projection.
assert.equal(openBill(openRows, { after: "2026-11-05", cutoffDay: 5, today: "2026-12-16" }), null);
console.log("openBill ok");
