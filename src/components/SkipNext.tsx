"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "@/components/Toast";
import { createClient } from "@/utils/supabase/client";

// Skip the next payment of a recurring row without hiding the row: stores a one-day pause over next_date in
// skip_from/skip_to, which the forecasts already honour (shown skipped, moves no money). Sync does not clear it.
export function SkipNext({ id, nextDate, skipFrom, skipTo }: { id: string; nextDate: string | null; skipFrom: string | null; skipTo: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (!nextDate) return null;
  const skipped = skipFrom === nextDate && skipTo === nextDate;
  async function toggle() {
    setBusy(true);
    const patch = skipped ? { skip_from: null, skip_to: null } : { skip_from: nextDate, skip_to: nextDate };
    const { data, error } = await createClient().from("recurring").update(patch).eq("id", id).select("id");
    setBusy(false);
    if (error || !data?.length) return toast("Couldn't save that. Try again.");
    toast(skipped ? "Next payment counted again" : "Next payment skipped");
    router.refresh();
  }
  return (
    <button
      type="button"
      disabled={busy}
      aria-pressed={skipped}
      onClick={toggle}
      title={skipped ? "Undo skipping the next payment" : "Skip the next payment only (row stays, forecast leaves it out)"}
      className={`text-xs underline underline-offset-2 disabled:opacity-50 ${skipped ? "text-[var(--brand)]" : "text-muted hover:text-ink"}`}
    >
      {skipped ? "Undo skip" : "Skip next"}
    </button>
  );
}
