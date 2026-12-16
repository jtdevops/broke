import assert from "node:assert/strict";
import { forecastWeeks, weekStartOf, weekNumber, checkingForecast, type FStream } from "./forecast.ts";

// Sunday start: Nov 29 2026 is a Sunday. Week containing Jan 1 2026 (Thursday) starts Dec 28 2025 and is week 1.
assert.equal(weekStartOf("2026-12-02", 0), "2026-11-29");
assert.equal(weekStartOf("2026-12-02", 1), "2026-11-30");
assert.equal(weekNumber("2026-11-29", 0), 49);
const w = forecastWeeks("2026-12-02", 0, 4);
assert.equal(w.length, 4);
assert.equal(w[0].start, "2026-11-29"); assert.equal(w[0].end, "2026-12-05"); assert.equal(w[0].effectiveStart, "2026-12-02");
assert.equal(w[1].start, "2026-12-06"); assert.equal(w[1].number, 50);

const streams: FStream[] = [
  { merchant_name: "Payroll", frequency: "BIWEEKLY", average_amount: 3000, next_date: "2026-12-04", is_income: true, account_id: "chk" },
  { merchant_name: "Rent", frequency: "MONTHLY", average_amount: 2000, next_date: "2026-12-10", is_income: false, account_id: "chk", account_type: "depository" },
  { merchant_name: "Card bill", frequency: "MONTHLY", average_amount: 500, next_date: "2026-12-15", is_income: false, account_id: "chk", pays_type: "credit", bill: 900 },
  { merchant_name: "Savings", frequency: "BIWEEKLY", average_amount: 1000, next_date: "2026-12-04", is_income: false, account_id: "chk", pays_type: "depository" },
  { merchant_name: "Other acct", frequency: "MONTHLY", average_amount: 99, next_date: "2026-12-05", is_income: false, account_id: "other" },
];
const f = checkingForecast(streams, "chk", 2500, "2026-12-02", 0, 4);
assert.equal(f[0].opening, 2500);
assert.equal(f[0].events.length, 2, "pay and savings, no other account");
assert.equal(f[0].events[0].kind, "pay");
assert.equal(f[0].ending, 2500 + 3000 - 1000);
assert.equal(f[1].opening, f[0].ending);
assert.equal(f[1].events.length, 1);
assert.equal(f[1].ending, f[0].ending - 2000);
assert.equal(f[1].net, -2000);
assert.equal(f[2].events.find((e) => e.kind === "bill")?.amount, 900, "card bill uses the statement amount");
assert.equal(f[2].events.filter((e) => e.kind === "pay").length, 1, "next paycheck two weeks on");
console.log("forecast ok");
