import assert from "node:assert/strict";
import { consolidateEarlier, type ForecastRow, type PostedTxn } from "./posted-match.ts";

const rows: ForecastRow[] = [
  { name: "ACME PAYROLL", date: "2026-12-04", amount: 2500, kind: "pay", account_id: "chk" },
  { name: "Rogers Wireless", date: "2026-12-05", amount: 96.05, kind: "bill", account_id: "chk" },
  { name: "WEEKLY BILL", date: "2026-12-11", amount: 40, kind: "bill", account_id: "chk" },
  { name: "WEEKLY BILL", date: "2026-12-18", amount: 40, kind: "bill", account_id: "chk" },
];
const txns: PostedTxn[] = [
  // Deposits are negative in the ledger, spending positive.
  { id: "t1", account_id: "chk", date: "2026-12-04", amount: -2600.12, name: "PAYROLL DEPOSIT ACME PAYROLL" },
  // Matched by amount only (bank name differs from the stream name).
  { id: "t2", account_id: "chk", date: "2026-12-06", amount: 96.05, name: "PAYMENT - ROGERS" },
  // Other account: never matches.
  { id: "t3", account_id: "sav", date: "2026-12-11", amount: 40, name: "WEEKLY BILL" },
];
const out = consolidateEarlier(rows, txns, "2026-12-16");
assert.equal(out[0].posted, true);
assert.equal(out[0].amount, 2600.12, "posted pay amount wins over the average");
assert.equal(out[1].posted, true);
assert.equal(out[1].date, "2026-12-06", "posted date is used");
assert.equal(out[2].posted, undefined, "no posted row on the right account: forecast stays");
assert.equal(out[3].posted, undefined, "future rows are never touched");
// Unclaimed posted transactions are added as their own posted rows (money in = pay, out = bill).
const extra = out.slice(4);
assert.equal(extra.length, 1);
assert.deepEqual([extra[0].name, extra[0].amount, extra[0].kind, extra[0].posted], ["WEEKLY BILL", 40, "bill", true]);
// A posted row is used once.
const dup: ForecastRow[] = [
  { name: "TRANSFER OUT", date: "2026-12-04", amount: 420, kind: "bill", account_id: "chk" },
  { name: "TRANSFER OUT", date: "2026-12-04", amount: 420, kind: "bill", account_id: "chk" },
];
const dupOut = consolidateEarlier(dup, [{ id: "x", account_id: "chk", date: "2026-12-04", amount: 420, name: "TRANSFER OUT" }], "2026-12-16");
assert.equal(dupOut.filter((r) => r.posted).length, 1);
// A bill that posted just before payday still matches its forecast row, keeps its real date, and stays in the
// period of the forecast date; the pre-period transaction is not added again as an extra row.
const preRows: ForecastRow[] = [{ name: "Rogers Wireless", date: "2026-12-05", amount: 271.2, kind: "bill", account_id: "chk" }];
const pre = consolidateEarlier(
  preRows,
  [
    { id: "r1", account_id: "chk", date: "2026-12-03", amount: 271.2, name: "TELEPHONE BILL PAYMENT ROGERS WIRELESS PRE-AUTH DR CHEQUE", merchant_name: "Rogers Wireless", custom_name: "ROGERS WIRELESS (Abbey)" },
    { id: "o1", account_id: "chk", date: "2026-12-02", amount: 55, name: "OTHER PRE PERIOD BILL" },
  ],
  "2026-12-16", "2026-12-04",
);
assert.equal(pre.length, 1, "no duplicate extra row from before the period");
assert.equal(pre[0].posted, true);
assert.equal(pre[0].date, "2026-12-03");
assert.equal(pre[0].bucket, "2026-12-05");
assert.equal(pre[0].name, "ROGERS WIRELESS (Abbey)");
assert.equal(pre[0].amount, 271.2);
console.log("posted-match ok");
