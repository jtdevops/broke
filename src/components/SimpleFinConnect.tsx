"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Modal } from "@/components/Modal";
import { SimpleFinPicker, type Picker } from "@/components/SimpleFinChoose";

// Tile opens a modal for the Setup Token, then the account picker in the same modal (so it sits beside Plaid, not a full-width form).
// The token is cleared from the page after use. "Later" keeps the connection, to finish from the Linked list.
export function SimpleFinConnect({ trigger }: { trigger: (open: () => void) => ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState<Picker | null>(null);

  function close() {
    if (busy) return;
    setOpen(false);
    setPick(null);
    setErr("");
    setToken("");
  }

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

  return (
    <>
      {trigger(() => { setErr(""); setOpen(true); })}
      {open && (
        <Modal label="Link with SimpleFIN" onClose={close} className="md:max-w-lg!">
          <div className="flex items-center justify-between mb-4">
            <div className="card-title">Link with SimpleFIN</div>
            <button type="button" aria-label="Close" onClick={close} disabled={busy} className="p-2 -mr-2 rounded-full hover:bg-[var(--hover)]"><X size={18} /></button>
          </div>
          {pick ? (
            <SimpleFinPicker
              bare
              data={pick}
              onDone={() => { setPick(null); setOpen(false); router.refresh(); }}
              onLater={() => { setPick(null); setOpen(false); router.refresh(); }}
            />
          ) : (
            <form onSubmit={go} className="space-y-4">
              <p className="text-sm text-muted">
                Make a Setup Token at bridge.simplefin.org and paste it here. It works once. broke can only read.
              </p>
              <label className="block space-y-1.5">
                <span className="text-sm font-medium">Setup Token</span>
                <input
                  data-autofocus
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  type="password"
                  autoComplete="off"
                  placeholder="Paste your Setup Token"
                  aria-label="SimpleFIN Setup Token"
                  className="select"
                />
              </label>
              {err && <p className="text-sm text-bad">{err}</p>}
              <button disabled={!token.trim() || busy} className="btn-primary w-full !py-2.5">{busy ? "Linking..." : "Link SimpleFIN"}</button>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
