// Run: node src/lib/recurring-match.test.ts
import assert from "node:assert/strict";
import { matchRecurring, nearAmount, sameMerchant, type Rec } from "./recurring-match.ts";

const r = (id: string, merchant_name: string, average_amount: number, extra: Partial<Rec> = {}): Rec =>
  ({ id, merchant_name, average_amount, active: true, status: "MATURE", ...extra });

// Two Rogers lines, one merchant, different amounts and days: each charge finds its own row.
const recs = [r("a", "Rogers Wireless", 268.93), r("b", "Rogers Wireless", 96.05)];
assert.equal(matchRecurring({ merchant_name: "Rogers Wireless", name: "ROGERS*123", amount: 271.2 }, recs)?.id, "a");
assert.equal(matchRecurring({ merchant_name: "Rogers Wireless", name: "ROGERS*123", amount: 96.05 }, recs)?.id, "b");
// Neither: a charge well above both is a different line, not one of these.
assert.equal(matchRecurring({ merchant_name: "Rogers Wireless", name: "ROGERS*123", amount: 450 }, recs), null);
// A different merchant with the same amount is not a match.
assert.equal(matchRecurring({ merchant_name: "Home Insurance", name: "HOME INS", amount: 268.93 }, recs), null);
// The raw name is used when the bank sends no merchant.
assert.equal(matchRecurring({ merchant_name: null, name: "Rogers Wireless", amount: 97 }, recs)?.id, "b");
// Money in is matched on its size, so a refund does not look like the bill.
assert.equal(matchRecurring({ merchant_name: "Rogers Wireless", name: "x", amount: -268.93 }, recs)?.id, "a");
// A hidden or stopped stream is not a bill any more.
assert.equal(matchRecurring({ merchant_name: "Rogers Wireless", name: "x", amount: 268.93 }, [r("a", "Rogers Wireless", 268.93, { active: false })]), null);
assert.equal(matchRecurring({ merchant_name: "Rogers Wireless", name: "x", amount: 268.93 }, [r("a", "Rogers Wireless", 268.93, { status: "TOMBSTONED" })]), null);
assert.equal(nearAmount(100, 125), true, "a quarter up");
assert.equal(nearAmount(100, 140), false, "past a quarter");
assert.equal(nearAmount(10, 15), true, "five dollars on a small bill");
// Same amounts on one merchant: the day of the month decides which line the charge belongs to.
const twins = [
  { id: "early", merchant_name: "Rogers Wireless", average_amount: 270, active: true, status: "MATURE", next_date: "2026-12-03" },
  { id: "late", merchant_name: "Rogers Wireless", average_amount: 271, active: true, status: "MATURE", next_date: "2026-12-17" },
];
assert.equal(matchRecurring({ date: "2026-12-03", merchant_name: "Rogers Wireless", name: "x", amount: 271.2 }, twins)?.id, "early");
assert.equal(matchRecurring({ date: "2026-12-17", merchant_name: "Rogers Wireless", name: "x", amount: 268.93 }, twins)?.id, "late");
// A charge near neither day still picks the closer one rather than nothing.
assert.equal(matchRecurring({ date: "2026-12-10", merchant_name: "Rogers Wireless", name: "x", amount: 270 }, twins)?.id, "early");
// Both lines are found by merchant, so the second can be added.
assert.deepEqual(sameMerchant({ merchant_name: "Rogers Wireless", name: "x" }, recs).map((x) => x.id), ["a", "b"]);
console.log("recurring-match ok");
