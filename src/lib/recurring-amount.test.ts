import assert from "node:assert/strict";
import { candidatesFor, effectiveAmount, occurrenceDistance, type AmountStream, type AmountTxn } from "./recurring-amount.ts";

const s1: AmountStream = { id: "s1", merchant_name: "Rogers Wireless", frequency: "MONTHLY", account_id: "chk", next_date: "2027-01-05", is_income: false, average_amount: 90 };
const s2: AmountStream = { id: "s2", merchant_name: "Rogers Wireless", frequency: "MONTHLY", account_id: "chk", next_date: "2026-12-17", is_income: false, average_amount: 250 };
const txns: AmountTxn[] = [
  { id: "a", account_id: "chk", date: "2026-12-03", amount: 96.05, name: "TELEPHONE BILL PAYMENT ROGERS WIRELESS PRE-AUTH DR", merchant_name: "Rogers Wireless" },
  { id: "b", account_id: "chk", date: "2026-11-03", amount: 96.05, name: "TELEPHONE BILL PAYMENT ROGERS WIRELESS PRE-AUTH DR", merchant_name: "Rogers Wireless" },
  { id: "c", account_id: "chk", date: "2026-10-05", amount: 90.4, name: "TELEPHONE BILL PAYMENT ROGERS WIRELESS PRE-AUTH DR", merchant_name: "Rogers Wireless" },
  { id: "d", account_id: "chk", date: "2026-11-17", amount: 268.93, name: "TELEPHONE BILL PAYMENT ROGERS WIRELESS PRE-AUTH DR", merchant_name: "Rogers Wireless" },
  { id: "e", account_id: "chk", date: "2026-10-16", amount: 268.93, name: "Rogers Wireless", merchant_name: "Rogers Wireless" },
];
assert.equal(occurrenceDistance("2026-12-03", "2027-01-05", "MONTHLY"), 2);
assert.deepEqual(candidatesFor(s1, txns).map((t) => t.id), ["a", "b", "c"]);
assert.deepEqual(candidatesFor(s2, txns).map((t) => t.id), ["d", "e"]);
const eff = effectiveAmount(s1, txns, new Set());
assert.equal(eff.amount, 96.05);
assert.equal(eff.sourceDate, "2026-12-03");
const ignored = effectiveAmount(s1, txns, new Set(["a"]));
assert.equal(ignored.amount, 96.05);
assert.equal(ignored.sourceDate, "2026-11-03");
const allGone = effectiveAmount(s1, txns, new Set(["a", "b", "c"]));
assert.equal(allGone.amount, 90);
assert.equal(allGone.fromLast, false);
const income: AmountStream = { id: "p", merchant_name: "Payroll", frequency: "BIWEEKLY", account_id: "chk", next_date: "2026-12-18", is_income: true, average_amount: 2000 };
const pay: AmountTxn[] = [{ id: "z", account_id: "chk", date: "2026-12-04", amount: -2100, name: "PAYROLL DEPOSIT" }];
assert.equal(effectiveAmount(income, pay, new Set()).amount, 2100);
// Two transfer streams on the same day: each picks the amount closest to its own usual payment.
const big: AmountStream = { id: "big", merchant_name: "TRANSFER OUT", frequency: "BIWEEKLY", account_id: "chk", next_date: "2026-12-18", is_income: false, average_amount: 1000, last_amount: 1000 };
const small: AmountStream = { id: "small", merchant_name: "TRANSFER OUT", frequency: "BIWEEKLY", account_id: "chk", next_date: "2026-12-18", is_income: false, average_amount: 420, last_amount: 420 };
const both: AmountTxn[] = [
  { id: "x1", account_id: "chk", date: "2026-12-04", amount: 420, name: "TRANSFER OUT" },
  { id: "x2", account_id: "chk", date: "2026-12-04", amount: 1000, name: "TRANSFER OUT" },
];
assert.equal(effectiveAmount(big, both, new Set()).amount, 1000);
assert.equal(effectiveAmount(small, both, new Set()).amount, 420);
// A $1 monthly stream must not grab a $420 transfer a few days after its Dec 1 cycle.
const buck: AmountStream = { id: "buck", merchant_name: "TRANSFER OUT", frequency: "MONTHLY", account_id: "chk", next_date: "2027-01-01", is_income: false, average_amount: 1, last_amount: 1 };
const buckTxns: AmountTxn[] = [
  ...both,
  { id: "y1", account_id: "chk", date: "2026-12-01", amount: 1, name: "TRANSFER OUT" },
  { id: "y2", account_id: "chk", date: "2026-12-01", amount: 1, name: "TRANSFER OUT" },
];
assert.equal(effectiveAmount(buck, buckTxns, new Set()).amount, 1);
assert.equal(effectiveAmount(buck, buckTxns, new Set()).sourceDate, null);
// Fixed transfer amount: never chase a different/latest matched payment.
const fixed: AmountStream = { id: "f", merchant_name: "TRANSFER OUT", frequency: "BIWEEKLY", account_id: "chk", next_date: "2026-12-18", is_income: false, average_amount: 1000, last_amount: 1000 };
const weird: AmountTxn[] = [{ id: "w", account_id: "chk", date: "2026-12-04", amount: 420, name: "TRANSFER OUT" }];
assert.equal(effectiveAmount(fixed, weird, new Set()).amount, 1000);
const send: AmountStream = { id: "es", merchant_name: "INTERAC E-TRANSFER SEND Bob", frequency: "MONTHLY", account_id: "chk", next_date: "2027-01-05", is_income: false, average_amount: 50, last_amount: 50 };
assert.equal(effectiveAmount(send, [{ id: "s", account_id: "chk", date: "2026-12-05", amount: 75, name: "INTERAC E-TRANSFER SEND Bob" }], new Set()).amount, 50);
console.log("recurring-amount ok");
