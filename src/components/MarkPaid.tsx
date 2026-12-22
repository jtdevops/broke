"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "@/components/Toast";
import { createClient } from "@/utils/supabase/client";

// Mark this cycle of a recurring bill as paid (early): it stays on the row as paid, leaves the forecasts,
// and still advances normally when the next payment posts.
export function MarkPaid({ id, nextDate, paidCycle, today }: { id: string; nextDate: string | null; paidCycle: string | null; today: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (!nextDate) return null;
  const paid = !!paidCycle && nextDate <= paidCycle;
  async function toggle() {
    setBusy(true);
    const patch = paid
      ? { paid_cycle: null, paid_on: null }
      : { paid_cycle: nextDate, paid_on: today, skip_from: null, skip_to: null };
    const { data, error } = await createClient().from("recurring").update(patch).eq("id", id).select("id");
    setBusy(false);
    if (error || !data?.length) return toast("Couldn't save that. Try again.");
    toast(paid ? "Bill is due again" : "Marked paid");
    router.refresh();
  }
  return (
    <button
      type="button"
      disabled={busy}
      aria-pressed={paid}
      onClick={toggle}
      title={paid ? "Undo marking this bill paid" : "Mark this bill cycle as paid so it no longer counts as due"}
      className={`text-xs underline underline-offset-2 disabled:opacity-50 ${paid ? "text-[var(--brand)]" : "text-muted hover:text-ink"}`}
    >
      {paid ? "Undo paid" : "Mark paid"}
    </button>
  );
}
