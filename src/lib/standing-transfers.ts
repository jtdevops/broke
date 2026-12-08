// Money you move from one of your own accounts to another on a rhythm: the $1,000 and $420 that leave checking
// and land in savings every two weeks. A pair of legs is a transfer; several in a row is a standing transfer.
// Pure: `node src/lib/standing-transfers.test.ts`.

export type Txn = { id: string; account_id: string; date: string; amount: number; name: string };
export type Acct = { id: string; name: string; type: string; subtype: string | null };

export type Standing = {
  from_id: string; to_id: string; to_name: string;
  amount: number; gap: number; next: string; count: number; last: string;
};

const DAYS = 4; // the money can land a few days after it leaves
const RHYTHMS = [7, 14, 15, 30, 91]; // weekly, every two weeks, twice a month, monthly, quarterly
const SLACK = 3;

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 864e5;
const ymd = (n: number) => new Date(n * 864e5).toISOString().slice(0, 10);
const mid = (ns: number[]) => {
  const s = [...ns].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Standing transfers between your own depository accounts. Each money-out leg is matched to a money-in leg of the
 * same size in a different account a few days later; three or more on one rhythm is a standing transfer.
 * `minAmount` keeps a $1 test transfer out of it.
 */
export function standingTransfers(txns: Txn[], accts: Acct[], today: string, minAmount = 20): Standing[] {
  const own = new Map(accts.filter((a) => a.type === "depository").map((a) => [a.id, a]));
  const outs = txns.filter((t) => t.amount > 0 && t.amount >= minAmount && own.has(t.account_id)).sort((a, b) => a.date.localeCompare(b.date));
  const ins = txns.filter((t) => t.amount < 0 && -t.amount >= minAmount && own.has(t.account_id));
  const used = new Set<string>();
  type Group = { amount: number; from: string; to: string; toName: string; dates: string[] };
  const groups = new Map<string, Group>();

  for (const o of outs) {
    const match = ins.find(
      (i) =>
        !used.has(i.id) &&
        i.account_id !== o.account_id &&
        Math.abs(-i.amount - o.amount) < 0.01 &&
        Math.abs(day(i.date) - day(o.date)) <= DAYS,
    );
    if (!match) continue;
    used.add(match.id);
    const key = `${o.account_id}|${match.account_id}|${o.amount}`;
    const g = groups.get(key) ?? { amount: o.amount, from: o.account_id, to: match.account_id, toName: own.get(match.account_id)!.name, dates: [] };
    g.dates.push(o.date);
    groups.set(key, g);
  }

  const out: Standing[] = [];
  for (const g of groups.values()) {
    if (g.dates.length < 3) continue;
    const dates = [...new Set(g.dates)].sort();
    if (dates.length < 3) continue;
    const gaps = dates.slice(1).map((d, i) => day(d) - day(dates[i]));
    const gap = Math.round(mid(gaps));
    const rhythm = RHYTHMS.find((r) => Math.abs(gap - r) <= SLACK);
    if (!rhythm) continue;
    // Most gaps on the rhythm, not just the middle one.
    if (gaps.filter((g) => Math.abs(g - rhythm) <= SLACK).length < Math.ceil(gaps.length * 0.7)) continue;
    const last = dates[dates.length - 1];
    let next = ymd(day(last) + rhythm);
    for (let i = 0; i < 40 && next < today; i++) next = ymd(day(next) + rhythm);
    out.push({ from_id: g.from, to_id: g.to, to_name: g.toName, amount: g.amount, gap: rhythm, next, count: dates.length, last });
  }
  return out.sort((a, b) => b.amount - a.amount);
}
