// Runs broke's own recurring finder over a user's transactions (every account: Plaid, feeds, imported statements,
// hand-added) and saves what it finds next to Plaid's streams. Plaid's own stream wins for the same merchant.
// Also moves a stream's next date forward once it has passed, so bills don't drop off "Coming up".
import { allRows } from "@/lib/data";
import { cleanName, findRecurring, nextAfter, type Found } from "@/lib/recurring-find";
import { createAdminClient } from "@/utils/supabase/admin";

const OURS = "broke:";
const FREQ: Record<string, Found["frequency"]> = { WEEKLY: "WEEKLY", BIWEEKLY: "BIWEEKLY", SEMI_MONTHLY: "BIWEEKLY", MONTHLY: "MONTHLY", QUARTERLY: "QUARTERLY", ANNUALLY: "ANNUALLY" };

type Txn = { name: string; merchant_name: string | null; amount: number; date: string; account_id: string; category: { key: string; id: string } | null };
type Stream = { id: string; plaid_stream_id: string; merchant_name: string; is_income: boolean; is_income_manual?: boolean; frequency: string; next_date: string | null; status: string | null };

export async function saveFoundRecurring(userId: string, today = new Date().toISOString().slice(0, 10)) {
  const db = createAdminClient();
  const since = new Date(Date.parse(today) - 400 * 864e5).toISOString().slice(0, 10);
  const [txns, { data: streams }, { data: cats }, { data: accts }] = await Promise.all([
    allRows<Txn>((f, t) => db.from("transactions").select("name, merchant_name, amount, date, account_id, category:categories(key, id)")
      .eq("user_id", userId).eq("ignored", false).gte("date", since).order("id").range(f, t)),
    db.from("recurring").select("id, plaid_stream_id, merchant_name, is_income, is_income_manual, frequency, next_date, status").eq("user_id", userId),
    db.from("categories").select("id, key").is("user_id", null),
    db.from("accounts").select("id, type").eq("user_id", userId),
  ]);
  const all = (streams ?? []) as Stream[];
  const bank = all.filter((s) => !s.plaid_stream_id.startsWith(OURS));
  const ours = new Map(all.filter((s) => s.plaid_stream_id.startsWith(OURS)).map((s) => [s.plaid_stream_id, s]));
  const keyOf = (income: boolean, name: string) => `${income ? "in" : "out"}:${cleanName(name)}`;
  const covered = new Set(bank.map((s) => keyOf(s.is_income, s.merchant_name)));
  // A bill you added yourself wins. The finder leaves that merchant alone, so one never doubles the other.
  const byHand = new Set(all.filter((s) => s.status === "MANUAL").map((s) => cleanName(s.merchant_name)));

  // Plaid's predicted date can be in the past until the next charge posts: roll it forward on its own rhythm.
  for (const s of bank) {
    const f = FREQ[s.frequency];
    if (s.next_date && s.next_date < today && f && s.status !== "TOMBSTONED")
      await db.from("recurring").update({ next_date: nextAfter(s.next_date, f, today) }).eq("id", s.id);
  }

  const lastAccount = new Map<string, string>();
  for (const t of [...txns].sort((a, b) => a.date.localeCompare(b.date))) lastAccount.set(keyOf(t.amount < 0, t.merchant_name || t.name), t.account_id);
  const catId = new Map((cats ?? []).map((c) => [c.key as string, c.id as string]));
  const typeOf = new Map((accts ?? []).map((a) => [a.id as string, a.type as string]));
  const found = findRecurring(txns.map((t) => ({ name: t.merchant_name || t.name, date: t.date, amount: Number(t.amount), category: t.category?.key ?? null })), today)
    .filter((f) => !covered.has(f.key))
    // Money in on a card is a payment from another account, not income. The paying stream is the one to keep,
    // and counting the payment as pay would put the next payday on the card's due date.
    .filter((f) => !(f.is_income && typeOf.get(lastAccount.get(f.key) ?? "") === "credit"))
    .filter((f) => !byHand.has(cleanName(f.merchant)));

  const seen = new Set<string>();
  for (const f of found) {
    const id = `${OURS}${userId}:${f.key}`;
    seen.add(id);
    const fields = { merchant_name: f.merchant, frequency: f.frequency, average_amount: f.last_amount ?? f.average, last_amount: f.last_amount, last_date: f.last_date,
      next_date: f.next_date, is_income: f.is_income, status: f.status, account_id: lastAccount.get(f.key) ?? null };
    // Existing: only the numbers change, so a category you picked or a stream you hid stays as you left it.
    // A stream you kept by hand stays KEPT: the numbers still update, the status does not.
    const prev = ours.get(id);
    const kept = prev?.status === "KEPT";
    // The user set this row's income flag by hand: the numbers still update, the flag stays as they left it.
    const next = prev?.is_income_manual ? { ...fields, is_income: prev.is_income } : fields;
    if (prev) await db.from("recurring").update(kept ? { ...next, status: "KEPT" } : next).eq("id", prev.id);
    else await db.from("recurring").insert({ user_id: userId, plaid_stream_id: id, ...fields, category_id: f.category ? catId.get(f.category) ?? null : null });
  }
  // Found before, not now (the charges stopped, or were deleted): ended, not deleted, so your choices on it stay.
  // Kept by hand: never stopped, whatever the finder sees.
  const gone = [...ours.keys()].filter((id) => !seen.has(id) && ours.get(id)!.status !== "KEPT");
  // Stopped as well as hidden: everything that reads bills asks for active rows, so a stopped one cannot leak into a total.
  if (gone.length) await db.from("recurring").update({ status: "TOMBSTONED", active: false }).in("plaid_stream_id", gone);
  return { found: found.length };
}
