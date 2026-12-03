"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SimpleFinPicker, type Picker } from "@/components/SimpleFinChoose";

// Paste a SimpleFIN Setup Token once. The server claims it and keeps the Access URL, then you choose which bank accounts to add.
// The token is cleared from the page after use. "Later" keeps the connection, to finish from the Linked list.
export function SimpleFinConnect() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState<Picker | null>(null);

  async function go(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const res = await fetch("/api/bank/simplefin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) }).catch(() => null);
    const body = await res?.json().catch(() => ({}));
    setToken("");
    setBusy(false);
    if (res?.ok) return setPick(body as Picker);
    setErr(body?.error ?? "Couldn't link SimpleFIN.");
  }

  if (pick)
    return (
      <SimpleFinPicker
        data={pick}
        onDone={() => { setPick(null); router.refresh(); }}
        onLater={() => { setPick(null); router.refresh(); }}
      />
    );

  return (
    <form onSubmit={go} className="card p-5 space-y-3">
      <div>
        <div className="card-title">Link with SimpleFIN</div>
        <p className="text-sm text-muted mt-0.5">Make a Setup Token at bridge.simplefin.org and paste it here. It works once. broke can only read.</p>
      </div>
      <input value={token} onChange={(e) => setToken(e.target.value)} type="password" autoComplete="off" placeholder="Setup Token" aria-label="SimpleFIN Setup Token" className="select" />
      <button disabled={!token.trim() || busy} className="btn-primary">{busy ? "Linking..." : "Link SimpleFIN"}</button>
      {err && <p className="text-sm text-bad">{err}</p>}
    </form>
  );
}
