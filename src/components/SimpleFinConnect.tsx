"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "@/components/Toast";

// Paste a SimpleFIN Setup Token once. The server claims it and keeps the Access URL. The token is cleared from the page after use.
export function SimpleFinConnect() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function go(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const res = await fetch("/api/bank/simplefin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) }).catch(() => null);
    const body = await res?.json().catch(() => ({}));
    setToken("");
    setBusy(false);
    if (res?.ok) {
      toast("SimpleFIN linked");
      router.refresh();
      return;
    }
    setErr(body?.error ?? "Couldn't link SimpleFIN.");
  }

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
