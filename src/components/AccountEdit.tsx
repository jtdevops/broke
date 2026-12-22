"use client";

import { Pencil, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dropdown } from "@/components/Dropdown";
import { Modal } from "@/components/Modal";
import { toast } from "@/components/Toast";
import { createClient } from "@/utils/supabase/client";

const KINDS = [
  { value: "depository", label: "Bank account (checking or savings)" },
  { value: "credit", label: "Credit card" },
  { value: "loan", label: "Loan" },
  { value: "investment", label: "Investment" },
  { value: "other", label: "Something else (cash, a car, a home)" },
];

// Depository kinds. The Accounts page puts savings in its own tile, and only checking is money you spend from.
const SUBTYPES = [
  { value: "checking", label: "Checking" },
  { value: "savings", label: "Savings" },
  { value: "money market", label: "Money market" },
];

const CUTOFF_DAYS = [
  { value: "", label: "None (no Period column)" },
  ...Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
];

// Rename an account, say what kind it is, which currency it is in, or delete it. The kind decides where it counts: a
// credit card's balance is a debt and its purchases are spending on the card. Linked accounts come back on the next
// sync, so only accounts you added or imported can be deleted; a linked one is hidden instead, or its bank removed
// under Connections. Optional bill_cutoff_day (1–31) shows a Period column on Activity that resets on that day.
// A currency of null means the home currency, which is what a feed sends when it gives no code.
export function AccountEdit({ id, name, bankName, type, manual, billCutoffDay = null, currency = null, currencies = [], homeCurrency = "USD", subtype = null, websiteUrl = null, balance = null }: {
  id: string; name: string; bankName: string; type: string; manual: boolean;
  billCutoffDay?: number | null; currency?: string | null; currencies?: string[]; homeCurrency?: string; subtype?: string | null;
  websiteUrl?: string | null; balance?: number | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(name);
  const [kind, setKind] = useState(type);
  const [cutoff, setCutoff] = useState(billCutoffDay != null ? String(billCutoffDay) : "");
  const [cur, setCur] = useState(currency ?? "");
  const [sub, setSub] = useState(subtype ?? "checking");
  const [web, setWeb] = useState(websiteUrl ?? "");
  const origBalance = balance != null ? Number(balance).toFixed(2) : "";
  const [bal, setBal] = useState(origBalance);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState("");
  const close = () => { setOpen(false); setConfirm(false); setErr(""); };
  // A currency with no rate yet still shows, so the account's own code is never silently dropped.
  const codes = currency && !currencies.includes(currency) ? [...currencies, currency].sort() : currencies;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const rawWeb = web.trim();
    const site = rawWeb ? (/^https?:\/\//i.test(rawWeb) ? rawWeb : `https://${rawWeb}`) : null;
    if (site) {
      try { new URL(site); } catch { return setErr("That website address doesn't look right."); }
    }
    const rawBal = bal.trim().replace(/[,\s$]/g, "");
    const wanted = rawBal === "" ? NaN : Number(rawBal);
    if (manual && origBalance !== "" && bal.trim() !== origBalance && !Number.isFinite(wanted)) return setErr("Enter the balance as a number, for example 1234.56.");
    setBusy(true);
    const day = cutoff ? Number(cutoff) : null;
    const patch: Record<string, unknown> = {
      custom_name: label.trim() && label.trim() !== bankName ? label.trim() : null,
      bill_cutoff_day: day != null && day >= 1 && day <= 31 ? day : null,
      website_url: site,
    };
    if (kind !== type) patch.type_override = kind;
    if (cur !== (currency ?? "")) patch.currency = cur || null;
    // Choosing the subtype is a decision about the account, so a later sync must not undo it.
    if (sub !== (subtype ?? "")) Object.assign(patch, { subtype: sub, subtype_locked: true });
    // RLS blocks with 0 rows, not an error.
    const db = createClient();
    const { data, error } = await db.from("accounts").update(patch).eq("id", id).select("id");
    if (error || !data?.length) {
      setBusy(false);
      return setErr(/type_override|bill_cutoff|currency|subtype/.test(error?.message ?? "") ? "This needs a database update. Open Setup to run it." : "Couldn't save that. Try again.");
    }
    if (manual && origBalance !== "" && bal.trim() !== origBalance && Number.isFinite(wanted)) {
      const { error: balErr } = await db.rpc("set_manual_account_balance", { p_account: id, p_balance: Math.round(wanted * 100) / 100 });
      if (balErr) {
        setBusy(false);
        return setErr(/set_manual_account_balance|schema cache|function/i.test(balErr.message) ? "This needs a database update to reset the balance. Open Setup to run it." : "Couldn't update the balance. Try again.");
      }
    }
    setBusy(false);
    close();
    toast("Saved");
    router.refresh();
  }

  async function remove() {
    setBusy(true);
    const { data, error } = await createClient().from("accounts").delete().eq("id", id).select("id");
    setBusy(false);
    if (error || !data?.length) return setErr("Couldn't delete it. Try again.");
    close();
    toast(`Deleted ${name}`);
    router.refresh();
  }

  return (
    <>
      <button onClick={() => setOpen(true)} aria-label={`Edit ${name}`} title="Edit" className="size-8 grid place-items-center rounded-full text-muted hover:text-ink hover:bg-[var(--hover-strong)] shrink-0">
        <Pencil size={15} />
      </button>
      {open && (
        <Modal label={`Edit ${name}`} onClose={close}>
          <form onSubmit={save} className="p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="card-title">Edit account</div>
              <button type="button" aria-label="Close" onClick={close} className="p-2 -mr-2 rounded-full hover:bg-[var(--hover)]"><X size={18} /></button>
            </div>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Name</span>
              <input data-autofocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder={bankName} className="select" />
            </label>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">What kind of account is it?</span>
              <Dropdown label="Kind of account" placeholder="Choose a kind" value={kind} onChange={setKind} options={KINDS} />
              <p className="text-xs text-muted">A credit card&apos;s balance counts as money you owe. A bank account&apos;s counts as money you have.</p>
            </div>
            {kind === "depository" && (
              <div className="space-y-1.5">
                <span className="block text-sm font-medium">Checking or savings?</span>
                <Dropdown label="Checking or savings" placeholder="Checking" value={sub} onChange={setSub} options={SUBTYPES} />
                <p className="text-xs text-muted">Savings lands in its own tile, and is money you move across rather than spend from.</p>
              </div>
            )}
            {!!codes.length && (
              <div className="space-y-1.5">
                <span className="block text-sm font-medium">Currency</span>
                <Dropdown label="Currency" placeholder={`Home currency (${homeCurrency})`} value={cur} onChange={setCur} options={[{ value: "", label: `Home currency (${homeCurrency})` }, ...codes.map((c) => ({ value: c, label: c }))]} />
                <p className="text-xs text-muted">What this account&apos;s money is in. Balances and transactions convert to your home currency at today&apos;s rate. A feed that sends no code leaves it as your home currency.</p>
              </div>
            )}
            {manual && (
              <label className="block space-y-1.5">
                <span className="text-sm font-medium">Current balance</span>
                <span className="flex gap-2">
                  <input value={bal} onChange={(e) => setBal(e.target.value)} inputMode="decimal" placeholder="0.00" className="select tabular" />
                  {bal.trim() !== origBalance && origBalance !== "" && (
                    <button type="button" onClick={() => setBal(origBalance)} className="btn shrink-0">Reset</button>
                  )}
                </span>
                <span className="block text-xs text-muted">
                  What this account should show now. Broke adjusts the opening balance behind it so charges and payments move from this figure. Reset puts back the saved balance.
                </span>
              </label>
            )}
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">Bill cut-off day</span>
              <Dropdown label="Bill cut-off day" placeholder="None" value={cutoff} onChange={setCutoff} options={CUTOFF_DAYS} />
              <p className="text-xs text-muted">Optional. When set, Activity shows a Period column that resets on this day each month (for example 5 for a bill that cuts on the 5th).</p>
            </div>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Bank website (optional)</span>
              <input value={web} onChange={(e) => setWeb(e.target.value)} type="text" inputMode="url" autoComplete="url" placeholder="https://example.com" className="select" />
              <span className="block text-xs text-muted">Used for the Bank website link on this account, so you can open the bank&apos;s login and download transactions to upload here.</span>
            </label>
            {err && <p className="text-sm text-bad">{err}</p>}
            <button disabled={busy} className="btn-primary w-full !py-2.5">{busy && !confirm ? "Saving..." : "Save"}</button>
            <div className="border-t border-line pt-4 text-sm">
              {!manual ? (
                <p className="text-muted">This account comes from your bank, so it comes back on the next sync. To stop counting it, use the switch next to it. To remove the whole bank, use Remove under Connections.</p>
              ) : confirm ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted">Delete it and all its transactions? This can&apos;t be undone.</span>
                  <button type="button" className="btn text-bad" disabled={busy} onClick={remove}>{busy ? "Deleting..." : "Delete"}</button>
                  <button type="button" className="text-muted hover:text-ink" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
                </div>
              ) : (
                <button type="button" className="text-bad underline underline-offset-2" onClick={() => setConfirm(true)}>Delete this account</button>
              )}
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
