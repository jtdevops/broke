// Run: node src/lib/cycle.test.ts
import assert from "node:assert/strict";
import { addMonths, bands, monthBands, nextOnDay, payCycle, perPay, previousOccurrence, type Ev } from "./cycle.ts";

// The four weeks of a month, with the last one running to the end of the month.
let b = monthBands("2026-12");
assert.deepEqual(b.map((x) => [x.start, x.end]), [["2026-12-01", "2026-12-07"], ["2026-12-08", "2026-12-14"], ["2026-12-15", "2026-12-21"], ["2026-12-22", "2026-12-31"]]);
assert.equal(monthBands("2026-02")[3].end, "2026-02-28");
assert.equal(monthBands("2028-02")[3].end, "2028-02-29", "a leap year");
// January to March: three months of bands, in order.
b = bands("2026-12-10", "2027-02-01");
assert.equal(b.length, 12);
assert.equal(b[0].month, "2026-12");
assert.equal(b[11].month, "2027-02");
console.log("bands ok");

// A skipped payment keeps its place in the week and moves no money.
const skips: Ev[] = [
  { name: "Property tax", date: "2026-12-30", amount: 200, kind: "skipped" },
  { name: "Insurance", date: "2026-12-10", amount: 100, kind: "bill" },
];
const sk = payCycle(1000, skips, "2026-12-01", "2026-12-31");
assert.equal(sk.end, 900, "only the real bill leaves");
assert.equal(sk.bills, 100);
assert.equal(sk.bands[3].rows.length, 1, "the skipped one still shows in week 4");
assert.equal(sk.bands[3].out, 0, "and adds nothing to the week");

// A bill you add yourself: the next time its day comes round.
assert.equal(nextOnDay("2026-12-07", 15), "2026-12-15", "later this month");
assert.equal(nextOnDay("2026-12-07", 5), "2027-01-05", "already passed, so next month");
assert.equal(nextOnDay("2026-12-06", 7), "2026-12-07", "today counts as next if the day is today");
assert.equal(nextOnDay("2026-02-01", 31), "2026-02-28", "a 31st folds into a short month");
assert.equal(nextOnDay("2026-03-31", 31), "2026-03-31");
assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
assert.equal(addMonths("2026-12-15", 1), "2027-01-15");
assert.equal(addMonths("2026-01-15", -1), "2025-12-15");
console.log("nextOnDay ok");

// A card bill mid-month against one pay: the week before it holds less than the week after.
const events: Ev[] = [
  { name: "Rent", date: "2026-12-01", amount: 1000, kind: "bill" },
  { name: "Card", date: "2026-12-26", amount: 2000, kind: "bill" },
  { name: "Pay", date: "2026-12-18", amount: 2500, kind: "pay" },
  { name: "Savings", date: "2026-12-18", amount: 100, kind: "savings" },
];
const c = payCycle(1500, events, "2026-12-01", "2026-12-31");
assert.equal(c.bills, 3000, "savings is counted on its own line, not as a bill");
assert.equal(c.income, 2500);
assert.equal(c.savings, 100);
// 1500 - 1000 = 500, then + 2500 - 100 = 2900, then 900 after the card.
assert.deepEqual(c.bands.map((x) => x.after), [500, 500, 2900, 900]);
assert.deepEqual(c.low, { date: "2026-12-01", amount: 500 }, "rent leaves the least, before the pay lands");
assert.equal(c.spare, 500);
assert.equal(c.short, 0);
console.log("payCycle ok");

// Short: the card bill lands before the pay, so savings have to cover it.
const short = payCycle(1500, [
  { name: "Rent", date: "2026-12-01", amount: 1000, kind: "bill" },
  { name: "Card", date: "2026-12-10", amount: 2000, kind: "bill" },
  { name: "Pay", date: "2026-12-18", amount: 2500, kind: "pay" },
], "2026-12-01", "2026-12-31");
assert.equal(short.short, 1500, "1500 - 1000 - 2000 = -1500 before the pay");
assert.equal(short.low.date, "2026-12-10");
assert.equal(short.spare, 0);
// Events outside the window are left out.
assert.equal(payCycle(0, [{ name: "Later", date: "2027-01-02", amount: 500, kind: "bill" }], "2026-12-01", "2026-12-31").bills, 0);
console.log("payCycle short ok");

// Per pay period: what each pay has to carry.
const rows: Ev[] = [
  { name: "Pay", date: "2026-12-04", amount: 2000, kind: "pay" },
  { name: "Bill", date: "2026-12-08", amount: 300, kind: "bill" },
  { name: "Pay", date: "2026-12-18", amount: 2000, kind: "pay" },
  { name: "Card", date: "2026-12-23", amount: 1800, kind: "bill" },
];
const p = perPay(rows, ["2026-12-04", "2026-12-18"], "2026-12-31");
assert.equal(p.length, 2);
assert.deepEqual([p[0].income, p[0].bills, p[0].left], [2000, 300, 1700]);
assert.equal(p[1].bills, 1800);
assert.equal(p[1].next, "2026-12-31", "the last period runs to the end of the window");
assert.deepEqual(p[0].items.map((e) => e.name), ["Pay", "Bill"]);
assert.deepEqual(p[1].items.map((e) => e.name), ["Pay", "Card"]);
console.log("perPay ok");

// The pay you are in began on the last pay date before today.
assert.equal(previousOccurrence("2026-12-18", "BIWEEKLY", "2026-12-16"), "2026-12-04");
assert.equal(previousOccurrence("2026-12-18", "BIWEEKLY", "2026-12-05"), "2026-12-04");
assert.equal(previousOccurrence("2026-12-18", "BIWEEKLY", "2026-12-04"), "2026-11-20");
assert.equal(previousOccurrence("2027-01-05", "MONTHLY", "2026-12-16"), "2026-12-05");
assert.equal(previousOccurrence("2026-12-18", "MANUAL", "2026-12-16"), null);
console.log("previousOccurrence ok");
