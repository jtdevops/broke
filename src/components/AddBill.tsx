"use client";

import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dropdown } from "@/components/Dropdown";
import { Modal } from "@/components/Modal";
import { toast } from "@/components/Toast";
import { addMonths, nextOnDay } from "@/lib/cycle";
import { addDays } from "@/lib/insights";
import { reconcileCardHistory } from "@/app/(app)/recurring/actions";
import { createClient } from "@/utils/supabase/client";

const FREQ = [
  { value: "MONTHLY", label: "Every month" },
  { value: "BIWEEKLY", label: "Every two weeks" },
  { value: "WEEKLY", label: "Every week" },
  { value: "QUARTERLY", label: "Every three months" },
  { value: "ANNUALLY", label: "Once a year" },
];
const DAYS = Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
// Enough to offer a skip of "the next two" without a calendar: how far each frequency steps.
const STEP: Record<string, { days?: number; months?: number }> = {
  WEEKLY: { days: 7 }, BIWEEKLY: { days: 14 }, SEMI_MONTHLY: { days: 15 }, MONTHLY: { months: 1 }, QUARTERLY: { months: 3 }, ANNUALLY: { months: 12 },
};
const SKIPS = [1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: n === 1 ? "Next payment" : `Next ${n} payments` }));

type Account = { id: string; name: string };
export type ManualBill = { id: string; merchant_name: string; average_amount: number; frequency: string; next_date: string | null; account_id: string | null; pays_account_id?: string | null; ends_on?: string | null; skip_from?: string | null; skip_to?: string | null };

// A bill you add yourself, for the ones that never repeat in a feed: a tax bill, a loan, a second card.
// Stored in recurring as 'manual:<uuid>' with status MANUAL, which a sync never touches.
// Also edits and deletes one, so a wrong amount is fixable without a console.
// toAccounts: the accounts a transfer can land in (savings), so a standing transfer is a row like any other bill.
export function AddBill({ accounts, toAccounts = [], bill, today, trigger = "button" }: { accounts: Account[]; toAccounts?: Account[]; bill?: ManualBill; today: string; trigger?: "button" | "row" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(bill?.merchant_name ?? "");
  const [amount, setAmount] = useState(bill ? String(bill.average_amount) : "");
  const [day, setDay] = useState(bill?.next_date ? String(Number(bill.next_date.slice(8, 10))) : "1");
  const [freq, setFreq] = useState(bill?.frequency ?? "MONTHLY");
  const [acct, setAcct] = useState(bill?.account_id ?? accounts[0]?.id ?? "");
  const [to, setTo] = useState(bill?.pays_account_id ?? "");
  const [until, setUntil] = useState(bill?.ends_on ?? "");
  const [skipFrom, setSkipFrom] = useState(bill?.skip_from ?? "");
  const [skipTo, setSkipTo] = useState(bill?.skip_to ?? "");
  const [skipN, setSkipN] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const close = () => { setOpen(false); setErr(""); };
  // "Skip the next two" turned into the two dates a row stores, on the day and rhythm chosen above.
  function skipWindow(n: number) {
    const first = nextOnDay(today, Number(day));
    const step = STEP[freq];
    let to = first;
    for (let i = 1; i < n; i++) to = step?.days ? addDays(to, step.days) : addMonths(to, step.months ?? 1);
    return { from: first, to };
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(amount);
    if (!name.trim()) return setErr("Give the bill a name.");
    if (!(value > 0)) return setErr("Enter an amount above zero.");
    setBusy(true);
    const supabase = createClient();
    const fields = {
      merchant_name: name.trim(),
      frequency: freq,
      average_amount: value,
      // The day you pick, from today forward. A paid bill you edit moves to its next month.
      next_date: nextOnDay(today, Number(day)),
      account_id: acct || null,
      pays_account_id: to || null,
      // Empty means it keeps going. A date means it stops counting after that day, without deleting the row.
      ends_on: until || null,
      // A stretch with no payment: the row keeps its dates but nothing inside the window is taken.
      skip_from: skipFrom || null,
      skip_to: skipTo || null,
    };
    let error;
    if (bill) ({ error } = await supabase.from("recurring").update(fields).eq("id", bill.id).select("id"));
    else {
      const { data: me } = await supabase.auth.getUser();
      if (!me.user) return setBusy(false), setErr("Not signed in.");
      ({ error } = await supabase.from("recurring").insert({
        ...fields,
        user_id: me.user.id,
        // Fallback because crypto.randomUUID needs a secure context, and a LAN address over plain http is not one.
        plaid_stream_id: `manual:${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`}`,
        is_income: false,
        active: true,
        status: "MANUAL",
      }).select("id"));
    }
    setBusy(false);
    if (error) return setErr(/permission|pays_account_id|manual/i.test(error.message) ? "This needs a database update. Open Setup to run it." : "Couldn't save that. Try again.");
    // A bill that pays a card can reconcile the card's past statements from the payments already imported.
    if (to) reconcileCardHistory().catch(() => undefined);
    close();
    toast(bill ? "Bill saved" : `${name.trim()} added`);
    router.refresh();
  }

  async function remove() {
    if (!bill) return;
    setBusy(true);
    const { error } = await createClient().from("recurring").delete().eq("id", bill.id).select("id");
    setBusy(false);
    if (error) return setErr("Couldn't delete it. Try again.");
    close();
    toast(`${bill.merchant_name} deleted`);
    router.refresh();
  }

  return (
    <>
      {trigger === "button" ? (
        <button onClick={() => setOpen(true)} className="btn flex items-center gap-2">
          <Plus size={15} /> Add a bill
        </button>
      ) : (
        <button onClick={() => setOpen(true)} aria-label={`Edit ${bill?.merchant_name ?? "bill"}`} title="Edit" className="text-xs text-muted hover:text-ink underline underline-offset-2">Edit</button>
      )}
      {open && (
        <Modal label={bill ? `Edit ${bill.merchant_name}` : "Add a bill"} onClose={close}>
          <form onSubmit={save} className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="card-title">{bill ? "Edit bill" : "Add a bill you know about"}</div>
              <button type="button" aria-label="Close" onClick={close} className="p-2 -mr-2 rounded-full hover:bg-[var(--hover)]"><X size={18} /></button>
            </div>
            <p className="text-sm text-muted">For the bills that never show up twice the same way. A sync leaves these alone.</p>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Name</span>
              <input data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Property taxes" className="select" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className="text-sm font-medium">Amount</span>
                <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" className="select" />
              </label>
              <div className="space-y-1.5">
                <span className="block text-sm font-medium">Day of the month</span>
                <Dropdown label="Day of the month" placeholder="1" value={day} onChange={setDay} options={DAYS} />
              </div>
            </div>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">How often</span>
              <Dropdown label="How often" placeholder="Every month" value={freq} onChange={setFreq} options={FREQ} />
              <label className="block space-y-1.5">
                <span className="text-sm font-medium">Last one (optional)</span>
                <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="select" />
              </label>
            </div>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">Skip a stretch</span>
              <Dropdown
                label="Skip a stretch" placeholder="Nothing skipped" value={skipN} options={SKIPS}
                onChange={(v) => { setSkipN(v); const w = skipWindow(Number(v)); setSkipFrom(w.from); setSkipTo(w.to); }}
              />
              {skipFrom && skipTo ? (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="block space-y-1.5">
                    <span className="text-xs text-muted">No payment from</span>
                    <input type="date" value={skipFrom} onChange={(e) => setSkipFrom(e.target.value)} className="select" />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs text-muted">Back on</span>
                    <input type="date" value={skipTo} onChange={(e) => setSkipTo(e.target.value)} className="select" />
                  </label>
                </div>
              ) : null}
              <span className="block text-xs text-muted">
                Those payments still show in the week, greyed, and are not taken from the balance. The bill comes back on its own after that date.
              </span>
            </div>
            {accounts.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-sm font-medium">Paid from</span>
                <Dropdown label="Paid from" placeholder="Choose an account" value={acct} onChange={setAcct} options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
              </div>
            )}
            {toAccounts.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-sm font-medium">Moves into</span>
                <Dropdown label="Moves into" placeholder="Nowhere, it leaves your accounts" value={to} onChange={setTo} options={toAccounts.map((a) => ({ value: a.id, label: a.name }))} />
                <p className="text-xs text-muted">For an automatic transfer to savings. It counts as money leaving the account it is paid from, and is never called a subscription or a price rise.</p>
              </div>
            )}
            {err && <p className="text-sm text-bad">{err}</p>}
            <button disabled={busy} className="btn-primary w-full !py-2.5">{busy ? "Saving..." : "Save bill"}</button>
            {bill && (
              <button type="button" onClick={remove} disabled={busy} className="btn text-bad w-full">Delete this bill</button>
            )}
          </form>
        </Modal>
      )}
    </>
  );
}
