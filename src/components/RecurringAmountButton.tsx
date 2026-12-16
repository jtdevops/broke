"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/Modal";
import { useMoney } from "@/components/Money";
import { toast } from "@/components/Toast";
import { getRecurringAmountForm, saveRecurringAmountIgnores, type RecurringAmountForm } from "@/app/(app)/recurring/actions";

// Lists the payments behind a recurring item's amount. The latest payment not ticked "Ignore" is the
// recurring amount going forward; ignoring it falls back to the previous one.
export function RecurringAmountButton({ recurringId }: { recurringId: string }) {
  const router = useRouter();
  const { money } = useMoney();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<RecurringAmountForm | null>(null);
  const [ignored, setIgnored] = useState<Set<string>>(new Set());
  const [loading, startLoad] = useTransition();
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  function show(f: RecurringAmountForm) {
    setForm(f);
    setIgnored(new Set(f.rows.filter((r) => r.ignored).map((r) => r.id)));
  }

  function load() {
    setOpen(true);
    setErr("");
    startLoad(async () => {
      try { show(await getRecurringAmountForm(recurringId)); }
      catch (e) { setErr(e instanceof Error ? e.message : "Couldn't load payments"); }
    });
  }

  async function save() {
    setSaving(true); setErr("");
    try {
      show(await saveRecurringAmountIgnores(recurringId, [...ignored]));
      toast("Recurring amount saved");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save that");
    } finally { setSaving(false); }
  }

  const usable = form?.rows.find((r) => !ignored.has(r.id));
  const preview = usable ? usable.amount : form?.fallback ?? 0;
  const dirty = !!form && (form.rows.some((r) => r.ignored !== ignored.has(r.id)) || [...ignored].some((id) => !form.rows.some((r) => r.id === id)));

  return (
    <>
      <button type="button" onClick={load} className="text-xs text-muted hover:text-ink underline underline-offset-2">Amount history</button>
      {open && (
        <Modal label="Recurring amount" onClose={() => setOpen(false)}>
          <div className="p-6 space-y-4 max-w-lg">
            <div className="card-title">{form?.merchantName ?? "Recurring amount"}</div>
            {loading && !form ? <p className="text-sm text-muted">Loading…</p> : form ? (
              <>
                <div className="rounded-xl border border-line p-4">
                  <div className="section-label">Recurring amount</div>
                  <div className="figure text-2xl mt-1">{money(preview)}</div>
                  <p className="text-xs text-muted mt-1">
                    {usable ? `From the ${new Date(`${usable.date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} payment.` : "No payments left on — using the average."}
                    {" "}The latest payment not marked Ignore is used going forward.
                  </p>
                </div>
                {form.rows.length ? (
                  <div className="max-h-64 overflow-y-auto text-xs">
                    {form.rows.map((r) => {
                      const off = ignored.has(r.id);
                      return (
                        <label key={r.id} className="flex items-center gap-2 py-1.5 border-b border-line last:border-0">
                          <input type="checkbox" checked={off} onChange={(e) => {
                            const next = new Set(ignored);
                            if (e.target.checked) next.add(r.id); else next.delete(r.id);
                            setIgnored(next);
                          }} aria-label={`Ignore payment on ${r.date}`} />
                          <span className="w-16 shrink-0 tabular text-muted">{r.date.slice(5)}</span>
                          <span className={`w-24 shrink-0 tabular ${off ? "line-through text-muted" : ""}`}>{money(r.amount)}</span>
                          <span className="text-muted">Ignore</span>
                        </label>
                      );
                    })}
                  </div>
                ) : <p className="text-sm text-muted">No matching payments found; the average is used.</p>}
                {err && <p className="text-sm text-bad">{err}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={save} disabled={saving || !dirty} className="btn-primary !py-1.5 text-sm">{saving ? "Saving…" : "Save amount"}</button>
                  <button type="button" onClick={() => setOpen(false)} className="btn !py-1.5 text-sm">Close</button>
                </div>
              </>
            ) : <p className="text-sm text-bad">{err || "Couldn't load payments"}</p>}
          </div>
        </Modal>
      )}
    </>
  );
}
