// Run: node src/lib/standing-transfers.test.ts
import assert from "node:assert/strict";
import { standingTransfers, type Acct, type Txn } from "./standing-transfers.ts";

const checking: Acct = { id: "chk", name: "Chequing", type: "depository", subtype: "checking" };
const savings: Acct = { id: "sav", name: "Savings", type: "depository", subtype: "savings" };
const card: Acct = { id: "card", name: "Mastercard", type: "credit", subtype: null };
const accts = [checking, savings, card];

// Seven pay periods of the same two amounts, money out of checking on the 4th and into savings the same day.
const dates = ["2026-09-11", "2026-09-25", "2026-10-09", "2026-10-23", "2026-11-06", "2026-11-20", "2026-12-04"];
const rows: Txn[] = dates.flatMap((d, i) => [
  { id: `o1${i}`, account_id: "chk", date: d, amount: 1000, name: "TRANSFER OUT" },
  { id: `o2${i}`, account_id: "chk", date: d, amount: 420, name: "TRANSFER OUT" },
  { id: `i1${i}`, account_id: "sav", date: d, amount: -1000, name: "TRANSFER IN" },
  { id: `i2${i}`, account_id: "sav", date: d, amount: -420, name: "TRANSFER IN" },
]);
const f = standingTransfers(rows, accts, "2026-12-07");
assert.equal(f.length, 2);
assert.deepEqual(f.map((x) => x.amount), [1000, 420], "biggest first");
assert.equal(f[0].to_name, "Savings");
assert.equal(f[0].gap, 14);
assert.equal(f[0].count, 7);
assert.equal(f[0].next, "2026-12-18", "the next one after today");
assert.equal(f[1].next, "2026-12-18");

// A card payment is not a transfer between your own accounts: the card is not a depository account.
const cardRows: Txn[] = dates.flatMap((d, i) => [
  { id: `co${i}`, account_id: "chk", date: d, amount: 500, name: "PC MASTERCARD" },
  { id: `ci${i}`, account_id: "card", date: d, amount: -500, name: "Payment CIBC" },
]);
assert.deepEqual(standingTransfers(cardRows, accts, "2026-12-07"), []);

// Two is not a rhythm yet.
assert.deepEqual(standingTransfers(rows.filter((r) => r.date <= "2026-09-25"), accts, "2026-12-07"), []);

// Amounts that do not match do not pair.
assert.deepEqual(standingTransfers([{ id: "x", account_id: "chk", date: "2026-12-04", amount: 1000, name: "OUT" }, { id: "y", account_id: "sav", date: "2026-12-04", amount: -999, name: "IN" }], accts, "2026-12-07"), []);

// Too far apart: the money would not be the same money.
assert.deepEqual(standingTransfers([{ id: "x", account_id: "chk", date: "2026-12-04", amount: 1000, name: "OUT" }, { id: "y", account_id: "sav", date: "2026-11-20", amount: -1000, name: "IN" }], accts, "2026-12-07"), []);

// A tiny test transfer is not a standing one.
assert.deepEqual(standingTransfers(dates.map((d, i) => ({ id: `t${i}`, account_id: "chk", date: d, amount: 1, name: "TRANSFER OUT" })), accts, "2026-12-07"), []);
console.log("standing-transfers ok");
