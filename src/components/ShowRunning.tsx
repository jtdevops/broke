"use client";

import { useState } from "react";
import { toast } from "@/components/Toast";
import { createClient, updateMeta } from "@/utils/supabase/client";

// Show a balance-after column in the Checking forecast and Pay to pay lists. Saved on profile.forecast.runningBalances.
export function ShowRunning({ on }: { on: boolean }) {
  const [busy, setBusy] = useState(false);
  async function toggle() {
    setBusy(true);
    try {
      const sb = createClient();
      const { data } = await sb.auth.getUser();
      const profile = (data.user?.user_metadata?.profile ?? {}) as Record<string, unknown>;
      const forecast = { ...((profile.forecast as Record<string, unknown>) ?? {}), runningBalances: !on };
      const { error } = await updateMeta(sb, { data: { ...(data.user?.user_metadata ?? {}), profile: { ...profile, forecast } } });
      if (error) throw error;
      window.location.reload();
    } catch {
      toast("Couldn't save that setting. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <label className="flex items-center gap-2 text-sm text-muted cursor-pointer select-none shrink-0">
      <input type="checkbox" checked={on} disabled={busy} onChange={toggle} className="size-4 accent-[var(--color-ink)]" />
      <span>Show running balances</span>
    </label>
  );
}
