"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export type Bank = { id: string; name: string; org: string | null; balance: number | null; currency: string | null; suggested: string };
export type Manual = { id: string; label: string };
export type Picker = { itemId: string; accounts: Bank[]; manual: Manual[] };

const JSON_HEADERS = { "content-type": "application/json" };

function money(n: number, currency: string | null) {
  try {
    return n.toLocaleString(undefined, { style: "currency", currency: currency || "USD" });
  } catch {
    return n.toFixed(2);
  }
}

// One row per bank account: add it as new, attach it to an account already in broke (its transactions stay), or skip it.
// "Later" closes the list and keeps the connection, so it can be finished from the Linked list.
export function SimpleFinPicker({ data, onDone, onLater, bare = false }: { data: Picker; onDone: () => void; onLater: () => void; bare?: boolean }) {
  const [choices, setChoices] = useState<Record<string, string>>(() => Object.fromEntries(data.accounts.map((a) => [a.id, a.suggested])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const payload = { itemId: data.itemId, choices: data.accounts.map((a) => ({ id: a.id, target: choices[a.id] ?? "new" })) };
    const res = await fetch("/api/bank/simplefin/choose", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(payload) }).catch(() => null);
    const body = await res?.json().catch(() => ({}));
    setBusy(false);
    if (res?.ok) return onDone();
    setErr(body?.error ?? "Couldn't add those accounts.");
  }

  return (
    <form onSubmit={save} className={`${bare ? "" : "card p-5"} space-y-4`}>
      <div>
        <div className="card-title">Choose the accounts to add</div>
        <p className="text-sm text-muted mt-0.5">Skipped accounts are not synced. An account attached to an existing one keeps the transactions it already has.</p>
      </div>
      {data.accounts.length === 0 && <p className="text-sm text-muted">This bank sent no accounts.</p>}
      <ul className="space-y-3">
        {data.accounts.map((a) => (
          <li key={a.id} className="grid gap-2 sm:grid-cols-2 sm:items-center">
            <span className="min-w-0">
              <span className="block font-medium truncate">{a.name}</span>
              <span className="block text-sm text-muted truncate">{[a.org, a.balance == null ? null : money(a.balance, a.currency)].filter(Boolean).join(" · ")}</span>
            </span>
            <select aria-label={`What to do with ${a.name}`} className="select" value={choices[a.id] ?? "new"} onChange={(e) => setChoices({ ...choices, [a.id]: e.target.value })}>
              <option value="new">Add as a new account</option>
              <option value="skip">Skip</option>
              {data.manual.map((m) => (
                <option key={m.id} value={m.id}>Attach to {m.label}</option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {err && <p className="text-sm text-bad">{err}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="btn-primary">{busy ? "Adding..." : "Add selected accounts"}</button>
        <button type="button" className="btn" disabled={busy} onClick={onLater}>Later</button>
      </div>
    </form>
  );
}

// A connection waiting for its account choices (linked, not yet picked): loads the picker for it.
export function SimpleFinResume({ itemId }: { itemId: string }) {
  const router = useRouter();
  const [data, setData] = useState<Picker | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function open() {
    setBusy(true);
    setErr("");
    const res = await fetch(`/api/bank/simplefin/choose?itemId=${encodeURIComponent(itemId)}`).catch(() => null);
    const body = await res?.json().catch(() => ({}));
    setBusy(false);
    if (res?.ok) return setData(body as Picker);
    setErr(body?.error ?? "Couldn't load this connection.");
  }

  if (data) return <SimpleFinPicker data={data} onDone={() => router.refresh()} onLater={() => setData(null)} />;
  return (
    <span className="flex flex-col items-start gap-1">
      <button className="btn-primary" onClick={open} disabled={busy}>{busy ? "Loading..." : "Choose accounts"}</button>
      {err && <span className="text-xs text-bad">{err}</span>}
    </span>
  );
}
