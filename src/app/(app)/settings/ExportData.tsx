"use client";

import { Check, Download, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

type Summary = { exported_at: string | null; total: number; connections: number; settings: number };

function summarize(data: unknown): { summary: Summary; bundle: unknown } {
  const o = data as { format?: string; version?: number; exported_at?: string; user?: { metadata?: Record<string, unknown> }; tables?: Record<string, unknown[]> } | null;
  if (!o || o.format !== "broke-export" || o.version !== 1 || !o.tables || typeof o.tables !== "object") throw new Error("That isn't a broke export file.");
  let total = 0;
  for (const rows of Object.values(o.tables)) if (Array.isArray(rows)) total += rows.length;
  const connections = Array.isArray(o.tables.plaid_items) ? o.tables.plaid_items.length : 0;
  const settings = o.user?.metadata && typeof o.user.metadata === "object" ? Object.keys(o.user.metadata).length : 0;
  return { summary: { exported_at: typeof o.exported_at === "string" ? o.exported_at : null, total, connections, settings }, bundle: data };
}

// Settings, Database: download everything (including bank connection tokens), or load an export into a fresh instance.
export function ExportData() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; summary: Summary; bundle: unknown } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ rows: number; connections: number } | null>(null);
  const [err, setErr] = useState("");

  async function pick(f: File | null | undefined) {
    setErr("");
    setDone(null);
    setConfirm(false);
    if (!f) return setFile(null);
    try {
      const parsed = JSON.parse(await f.text()) as unknown;
      const { summary, bundle } = summarize(parsed);
      setFile({ name: f.name, summary, bundle });
    } catch (e) {
      setFile(null);
      setErr(e instanceof Error && e.message.includes("broke export") ? e.message : "Couldn't read that file as JSON.");
    }
  }

  async function restore() {
    if (!file) return;
    setBusy(true);
    setErr("");
    const res = await fetch("/api/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: "replace", data: file.bundle }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { ok?: boolean; rows?: number; connections?: number; error?: string } | null;
    setBusy(false);
    setConfirm(false);
    if (res?.ok && body?.ok) {
      setDone({ rows: body.rows ?? 0, connections: body.connections ?? 0 });
      setFile(null);
      if (input.current) input.current.value = "";
      router.refresh();
    } else {
      setErr(body?.error ?? "Couldn't import that file.");
    }
  }

  if (done) {
    return (
      <p className="text-sm text-good inline-flex items-center gap-1.5">
        <Check size={15} /> Imported {done.rows.toLocaleString()} rows and {done.connections} bank connection{done.connections === 1 ? "" : "s"}. Reload any open page to see them.
      </p>
    );
  }

  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-2">
        <p className="text-muted">
          The export includes accounts, transactions, bills, budgets, rules, plans, chats, your profile and AI settings,
          and the tokens for your linked banks (Plaid, SimpleFIN and other feeds) so you don&apos;t have to reconnect them.
          It also includes your OpenRouter key if connected. Keep the file private.
        </p>
        <a href="/api/export" download className="btn-primary inline-flex items-center gap-2">
          <Download size={15} /> Export everything
        </a>
      </div>

      <div className="border-t border-line pt-4 space-y-2">
        <div className="font-medium">Import an export</div>
        <p className="text-muted">
          Use this on the new broke to restore everything from the file. It replaces all of this account&apos;s current data and settings.
          Set the same bank provider environment keys (for example Plaid) on the new server first.
        </p>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          aria-label="Choose a broke export file"
          onChange={(e) => pick(e.target.files?.[0])}
          className="block text-sm file:mr-3 file:rounded-full file:border-0 file:bg-[var(--hover)] file:px-3 file:py-1.5 file:text-sm file:text-ink hover:file:bg-[var(--hover)]"
        />
        {file && (
          <div className="space-y-2 rounded-xl border border-line p-3">
            <div className="font-medium truncate">{file.name}</div>
            <p className="text-xs text-muted">
              {file.summary.total.toLocaleString()} rows · {file.summary.connections} bank connection{file.summary.connections === 1 ? "" : "s"} · {file.summary.settings} settings keys
              {file.summary.exported_at ? ` · exported ${new Date(file.summary.exported_at).toLocaleString()}` : ""}
            </p>
            {confirm ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted">Replace all of this account&apos;s data and settings? This can&apos;t be undone.</span>
                <button type="button" className="btn text-bad" disabled={busy} onClick={restore}>{busy ? "Importing..." : "Replace my data"}</button>
                <button type="button" className="text-muted hover:text-ink" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
              </div>
            ) : (
              <button type="button" className="btn inline-flex items-center gap-2" onClick={() => setConfirm(true)}>
                <Upload size={15} /> Import this file
              </button>
            )}
          </div>
        )}
      </div>
      {err && <p className="text-bad">{err}</p>}
    </div>
  );
}
