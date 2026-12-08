import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cardBill, openBill, statementPeriod, type Row } from "@/lib/card-bill";
import { addDays } from "@/lib/insights";

// The bill each linked card payment will be, in the home currency, keyed by recurring id.
// A payment settles the statement that closed on the card's cut-off day before it. Only a closed
// statement is a bill: an open one is still moving, so that stream keeps its average.
type Stream = { id: string; next_date: string | null; pays_account_id: string | null };
type Card = { id: string; currency: string | null; bill_cutoff_day: number | null };

export async function cardBillAmounts(supabase: SupabaseClient, userId: string, today: string) {
  const out = new Map<string, number>();
  const { data } = await supabase.from("recurring")
    .select("id, next_date, pays_account_id")
    .eq("user_id", userId).eq("active", true).not("pays_account_id", "is", null).neq("status", "TOMBSTONED");
  const streams = ((data ?? []) as Stream[]).filter((s) => s.next_date && s.pays_account_id);
  if (!streams.length) return out;

  const ids = [...new Set(streams.map((s) => s.pays_account_id!))];
  // Cards only: a payment that points at a bank account has no statement to read.
  const { data: accts } = await supabase.from("accounts").select("id, currency, bill_cutoff_day").in("id", ids).eq("type", "credit");
  const cards = new Map(((accts ?? []) as Card[]).map((c) => [c.id, c]));
  if (!cards.size) return out;

  // Only the statements these payments settle, so the card's whole history is not read.
  const starts = streams
    .map((s) => statementPeriod(s.next_date!, cards.get(s.pays_account_id!)?.bill_cutoff_day ?? 0)?.start)
    .filter((x): x is string => !!x)
    .sort();
  const { data: txns } = await supabase.from("transactions")
    .select("account_id, date, amount, name")
    .in("account_id", [...cards.keys()]).gte("date", starts[0] ?? addDays(today, -45));
  const byCard = new Map<string, Row[]>();
  for (const t of (txns ?? []) as (Row & { account_id: string })[]) {
    const list = byCard.get(t.account_id) ?? [];
    list.push({ date: t.date, amount: Number(t.amount), name: t.name ?? null });
    byCard.set(t.account_id, list);
  }

  // Today's rate, one per card currency. No rate: the payment is left out rather than added unconverted.
  const { data: home } = await supabase.rpc("home_currency");
  const rates = new Map<string, number | null>();
  for (const c of cards.values()) {
    const cur = c.currency ?? (home as string);
    if (rates.has(cur)) continue;
    if (cur === home) {
      rates.set(cur, 1);
      continue;
    }
    const { data: rate } = await supabase.rpc("fx", { src: cur, dst: home, d: today });
    rates.set(cur, rate == null ? null : Number(rate));
  }

  for (const s of streams) {
    const c = cards.get(s.pays_account_id!);
    if (!c?.bill_cutoff_day) continue;
    const rate = rates.get(c.currency ?? (home as string));
    if (rate == null) continue;
    const bill = cardBill(byCard.get(c.id) ?? [], { nextDate: s.next_date!, cutoffDay: c.bill_cutoff_day, today });
    if (!bill?.closed) continue;
    out.set(s.id, bill.amount * rate);
  }
  return out;
}

export type Open = { so_far: number; projected: number | null; closes: string };

// The statement still open after the one the next payment settles: what the card owes so far this cycle, and where
// that lands on the cut-off day at the pace so far. This is the payment after next, before any statement closes.
export async function cardOpenAmounts(supabase: SupabaseClient, userId: string, today: string) {
  const out = new Map<string, Open>();
  const { data } = await supabase.from("recurring")
    .select("id, next_date, pays_account_id")
    .eq("user_id", userId).eq("active", true).not("pays_account_id", "is", null).neq("status", "TOMBSTONED");
  const streams = ((data ?? []) as Stream[]).filter((s) => s.next_date && s.pays_account_id);
  if (!streams.length) return out;

  const ids = [...new Set(streams.map((s) => s.pays_account_id!))];
  const { data: accts } = await supabase.from("accounts").select("id, currency, bill_cutoff_day").in("id", ids).eq("type", "credit");
  const cards = new Map(((accts ?? []) as Card[]).map((c) => [c.id, c]));
  if (!cards.size) return out;

  // Long enough to hold the statement being paid and the one still open after it.
  const { data: txns } = await supabase.from("transactions")
    .select("account_id, date, amount, name")
    .in("account_id", [...cards.keys()]).gte("date", addDays(today, -75));
  const byCard = new Map<string, Row[]>();
  for (const t of (txns ?? []) as (Row & { account_id: string })[]) {
    const list = byCard.get(t.account_id) ?? [];
    list.push({ date: t.date, amount: Number(t.amount), name: t.name ?? null });
    byCard.set(t.account_id, list);
  }

  const { data: home } = await supabase.rpc("home_currency");
  const rates = new Map<string, number | null>();
  for (const c of cards.values()) {
    const cur = c.currency ?? (home as string);
    if (rates.has(cur)) continue;
    if (cur === home) {
      rates.set(cur, 1);
      continue;
    }
    const { data: rate } = await supabase.rpc("fx", { src: cur, dst: home as string, d: today });
    rates.set(cur, rate == null ? null : Number(rate));
  }

  for (const s of streams) {
    const c = cards.get(s.pays_account_id!);
    if (!c?.bill_cutoff_day) continue;
    const rate = rates.get(c.currency ?? (home as string));
    if (rate == null) continue;
    const rows = byCard.get(c.id) ?? [];
    const bill = cardBill(rows, { nextDate: s.next_date!, cutoffDay: c.bill_cutoff_day, today });
    if (!bill) continue;
    const open = openBill(rows, { after: bill.end, cutoffDay: c.bill_cutoff_day, today });
    if (!open) continue;
    out.set(s.id, { so_far: open.so_far * rate, projected: open.projected == null ? null : open.projected * rate, closes: open.end });
  }
  return out;
}
