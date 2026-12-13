"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMoney } from "@/components/Money";
import { toast } from "@/components/Toast";
import type { Standing } from "@/lib/standing-transfers";
import { createClient } from "@/utils/supabase/client";

const SAY_GAP: Record<number, string> = { 7: "every week", 14: "every two weeks", 15: "twice a month", 30: "every month", 91: "every three months" };

// Transfers the app can see moving between your own accounts, on a rhythm. One click turns each into a row in
// Recurring, so the money leaves on its own date instead of being guessed by the savings set-aside.
export function SavingsTransfers({ found }: { found: Standing[] }) {
  const router = useRouter();
  const { money, dayLabel } = useMoney();
  const [busy, setBusy] = useState(false);
  if (!found.length) return null;

  async function track() {
    setBusy(true);
    const supabase = createClient();
    const { data: me } = await supabase.auth.getUser();
    if (!me.user) return setBusy(false), toast("Not signed in.");
    for (const f of found) {
      const { error } = await supabase.from("recurring").insert({
        user_id: me.user.id,
        // crypto.randomUUID needs a secure context, and a LAN address over plain http is not one.
        plaid_stream_id: `manual:${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`}`,
        merchant_name: `Transfer to ${f.to_name}`,
        frequency: f.gap <= 7 ? "WEEKLY" : f.gap <= 15 ? "BIWEEKLY" : f.gap <= 30 ? "MONTHLY" : "QUARTERLY",
        average_amount: f.amount,
        next_date: f.next,
        is_income: false,
        active: true,
        status: "MANUAL",
        account_id: f.from_id,
        pays_account_id: f.to_id,
      });
      if (error) {
        setBusy(false);
        return toast("Couldn't save that. Open Setup to run the database update.");
      }
    }
    setBusy(false);
    toast(found.length === 1 ? "Transfer tracked" : `${found.length} transfers tracked`);
    router.refresh();
  }

  return (
    <section className="card p-5 space-y-3">
      <div className="text-sm text-muted">Money you move between your own accounts</div>
      <ul className="space-y-2 text-sm">
        {found.map((f) => (
          <li key={`${f.from_id}-${f.to_id}-${f.amount}`} className="space-y-0.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="tabular font-medium">{money(f.amount)}</span>
              <span className="shrink-0 text-muted">{SAY_GAP[f.gap] ?? `every ${f.gap} days`}</span>
            </div>
            <div className="truncate">to {f.to_name}</div>
            <div className="text-xs text-muted">{f.count} times, next {dayLabel(f.next)}</div>
          </li>
        ))}
      </ul>
      <button onClick={track} disabled={busy} className="btn">{busy ? "Saving..." : found.length === 1 ? "Track this transfer" : "Track these transfers"}</button>
      <p className="text-xs text-muted">
        Each becomes its own row, paid from the account it leaves and linked to the one it lands in. Your savings
        set-aside then stops counting the same money twice.
      </p>
    </section>
  );
}
