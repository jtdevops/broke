// Run: node src/lib/refunds.test.ts
import assert from "node:assert/strict";
import { findRefunds, type RRow } from "./refunds.ts";

const r = (id: string, date: string, amount: number, name: string, kind: string | null = "spend", accountType: string | null = "depository"): RRow =>
  ({ id, account_id: "a", date, amount, name, currency: "CAD", kind, accountType });

// A chiropractor charge and the insurer's credit two days later, marked as a refund.
let p = findRefunds([r("c1", "2026-09-21", 125, "WEST END FAMILY CHIROP", null), r("i1", "2026-09-23", -125, "EFT CREDIT MANULIFE", "refund")]);
assert.deepEqual(p.map((x) => [x.out_id, x.in_id, x.amount, x.days]), [["c1", "i1", 125, 2]]);

// An unmarked credit is not paired, however well the amount fits: it might be income, and guessing hides spending.
assert.equal(findRefunds([r("c1", "2026-09-21", 125, "CHIRO", null), r("i1", "2026-09-23", -125, "EFT CREDIT", "income")]).length, 0);

// Money into a card is a payment, not a refund.
assert.equal(findRefunds([r("c1", "2026-09-21", 125, "INTERNET BILL PAYMENT", "transfer"), r("i1", "2026-09-23", -125, "Payment CIBC", "refund", "credit")]).length, 0);

// The credit has to come after the charge.
assert.equal(findRefunds([r("c1", "2026-09-21", 125, "CHIRO", null), r("i1", "2026-09-19", -125, "MANULIFE", "refund")]).length, 0);

// Not the same money.
assert.equal(findRefunds([r("c1", "2026-09-21", 125, "CHIRO", null), r("i1", "2026-09-23", -124.5, "MANULIFE", "refund")]).length, 0);

// Too old to be the same money.
assert.equal(findRefunds([r("c1", "2026-01-01", 125, "CHIRO", null), r("i1", "2026-09-23", -125, "MANULIFE", "refund")]).length, 0);

// Two charges of the same amount, one name in common: that one.
p = findRefunds([r("c1", "2026-09-10", 100, "Vitality Chiropractic", null), r("c2", "2026-09-20", 100, "Corner Store", null), r("i1", "2026-09-24", -100, "INTERAC E-TRANSFER SEND Vitality Chiropractic", "refund")]);
assert.deepEqual(p.map((x) => x.out_id), ["c1"]);

// Two charges at the same place: the latest before the credit is the one paid back.
p = findRefunds([r("c1", "2026-07-01", 125, "WEST END FAMILY CHIROP", null), r("c2", "2026-09-21", 125, "WEST END FAMILY CHIROP", null), r("i1", "2026-09-23", -125, "EFT CREDIT MANULIFE", "refund")]);
assert.deepEqual(p.map((x) => x.out_id), ["c2"]);

// Two unrelated charges of the same amount, no name in common: the latest, so one of them is still picked.
p = findRefunds([r("c1", "2026-09-10", 100, "SHOP A", null), r("c2", "2026-09-20", 100, "SHOP B", null), r("i1", "2026-09-24", -100, "EFT CREDIT", "refund")]);
assert.deepEqual(p.map((x) => x.out_id), ["c2"]);

// One charge, two credits: only one can be its refund.
p = findRefunds([r("c1", "2026-09-10", 100, "SHOP", null), r("i1", "2026-09-12", -100, "EFT", "refund"), r("i2", "2026-09-14", -100, "EFT", "refund")]);
assert.equal(p.length, 1);

// A currency is not mixed when both sides say what they are.
assert.equal(findRefunds([{ ...r("c1", "2026-09-21", 125, "CHIRO", null), currency: "CAD" }, { ...r("i1", "2026-09-23", -125, "MANULIFE", "refund"), currency: "USD" }]).length, 0);

// A row with no currency of its own is in its account's, so it can still pair with one that says CAD.
p = findRefunds([{ ...r("c1", "2026-09-21", 125, "CHIRO", null), currency: null }, r("i1", "2026-09-23", -125, "MANULIFE", "refund")]);
assert.equal(p.length, 1);
console.log("refunds ok");
