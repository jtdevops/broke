"use client";

import { useState } from "react";
import { Modal } from "@/components/Modal";
import { useMoney } from "@/components/Money";
import type { Profile } from "@/components/ProfileForm";
import { toast } from "@/components/Toast";
import type { Reserve } from "@/lib/insights";
import { createClient, updateMeta } from "@/utils/supabase/client";

// Marks a bank transaction as savings. The same amount is set aside each pay, either as the savings transfer
// or as an extra that stops on a date you pick. It writes profile.reserve, the same settings the profile form
// shows, so safe to spend and projections pick it up.
export function SavingsMark({ name, amount, onClose, onDone }: { name: string; amount: number; onClose: () => void; onDone: () => void }) {
  const { money0 } = useMoney();
  const today = new Date().toISOString().slice(0, 10);
  const [mode, setMode] = useState<"payday" | "extra">("payday");
  const [until, setUntil] = useState(`${today.slice(0, 4)}-12-31`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const value = Math.round(Math.abs(amount) * 100) / 100;

  async function save() {
    setError("");
    if (!(value > 0)) return setError("This transaction has no amount to save.");
    if (mode === "extra" && (!until || until < today)) return setError("Pick a stop date on or after today.");
    const sb = createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return setError("Sign in again, then try.");
    setBusy(true);
    // Keep the rest of the profile: updateMeta replaces the whole profile object.
    const profile = (user.user_metadata?.profile ?? {}) as Profile;
    const reserve: Reserve = profile.reserve ?? {};
    const next: Reserve = mode === "payday"
      ? { ...reserve, on: true, transfer: { ...reserve.transfer, amount: value, timing: reserve.transfer?.timing ?? "payday" } }
      : { ...reserve, on: true, extra: { amount: value, enabled: true, from: today, until } };
    const { error: err } = await updateMeta(sb, { data: { profile: { ...profile, reserve: next } } });
    setBusy(false);
    if (err) return setError("Couldn't save. Try again.");
    toast(`${name} set aside on each pay`);
    onDone();
  }

  return (
    <Modal label={`Mark ${name} as savings`} onClose={onClose} className="space-y-5">
      <div className="space-y-1">
        <div className="card-title">Mark as savings</div>
        <p className="text-sm text-muted">{name} moves {money0(value)} to savings. Safe to spend and projections will expect it on each pay.</p>
      </div>
      <div className="grid gap-2">
        <button type="button" data-autofocus aria-pressed={mode === "payday"} onClick={() => setMode("payday")} className={mode === "payday" ? "btn-primary w-full" : "btn w-full"}>Every pay</button>
        <button type="button" aria-pressed={mode === "extra"} onClick={() => setMode("extra")} className={mode === "extra" ? "btn-primary w-full" : "btn w-full"}>Extra, until a date</button>
      </div>
      {mode === "extra" && (
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Stops after</span>
          <input type="date" value={until} min={today} onChange={(e) => setUntil(e.target.value)} aria-label="Stops after" className="select" />
        </label>
      )}
      <p className="text-xs text-muted">
        {mode === "payday"
          ? "Sets the savings transfer on each pay to this amount. It replaces any transfer already set."
          : "Sets an extra of this amount on each pay, from today until the date you pick. It replaces any extra already set."}
        {" Turns the savings setting on if it is off."}
      </p>
      {error && <p className="text-sm text-bad">{error}</p>}
      <div className="flex gap-3">
        <button type="button" onClick={onClose} className="btn flex-1">Cancel</button>
        <button type="button" onClick={save} disabled={busy} className="btn-primary flex-1">{busy ? "Saving" : "Save"}</button>
      </div>
    </Modal>
  );
}
