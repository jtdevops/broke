"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/Modal";
import { useMoney } from "@/components/Money";
import { toast } from "@/components/Toast";
import { getRecurringAmountForm, saveRecurringAmountIgnores, saveRecurringNextAmount, type RecurringAmountForm } from "@/app/(app)/recurring/actions";

// Lists the payments behind a recurring item's amount. The latest payment not ticked "Ignore" is the
// recurring amount going forward; ignoring it falls back to the previous one.
export function RecurringAmountButton({ recurringId }: { recurringId: string }) {
  const router = useRouter();
  const { money } = useMoney();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<RecurringAmountForm | null>(null);
  const [ignored, setIgnored] = useState<Set<string>>(new Set());
  const [nextDraft, setNextDraft] = useState("");
  const [nextDateChoice, setNextDateChoice] = useState("");
  const [loading, startLoad] = useTransition();
  const [saving, setSaving] = useState(false);
  const [savingNext, setSavingNext] = useState(false);
  const [err, setErr] = useState("");

  function show(f: RecurringAmountForm) {
    setForm(f);
    setIgnored(new Set(f.rows.filter((r) => r.ignored).map((r) => r.id)));
    setNextDraft(f.nextAmount != null ? String(f.nextAmount) : "");
    setNextDateChoice(f.nextAmountDate ?? f.nextDates[0] ?? f.nextDate ?? "");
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

  async function saveNext(amount: number | null, date: string | null) {
    setSavingNext(true); setErr("");
    try {
      const f = await saveRecurringNextAmount(recurringId, amount, date);
      show(f);
      toast(amount == null ? "One-time amount cleared" : "One-time amount saved");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save that");
    } finally { setSavingNext(false); }
  }

  const usable = form?.rows.find((r) => !ignored.has(r.id));
  const preview = usable ? usable.amount : form?.fallback ?? 0;
  const dirty = !!form && (form.rows.some((r) => r.ignored !== ignored.has(r.id)) || [...ignored].some((id) => !form.rows.some((r) => r.id === id)));

  return (
    <>
      <button type="button" onClick={load} className="text-xs text-muted hover:text-ink underline underline-offset-2">Amount history</button>
      {open && (
        <Modal label="Recurring amount" onClose={() => setOpen(false)} className="md:max-w-2xl!">
          <div className="space-y-4">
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
                  <div className="max-h-96 overflow-y-auto text-sm px-4">
                    {form.rows.map((r) => {
                      const off = ignored.has(r.id);
                      return (
                        <div key={r.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3 py-2 border-b border-line last:border-0">
                          <span className="tabular text-muted">{r.date.slice(5)}</span>
                          <span className={`tabular text-right ${off ? "line-through text-muted" : ""}`}>{money(r.amount)}</span>
                          <button
                            type="button"
                            aria-pressed={off}
                            title={off ? "Use this payment for the recurring amount again" : "Don't use this payment for the recurring amount"}
                            onClick={() => {
                              const next = new Set(ignored);
                              if (next.has(r.id)) next.delete(r.id); else next.add(r.id);
                              setIgnored(next);
                            }}
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${off ? "border-ink bg-ink text-on-ink" : "border-line text-ink hover:border-ink hover:bg-[var(--hover)]"}`}
                          >
                            {off ? "Ignored" : "Ignore"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : <p className="text-sm text-muted">No matching payments found; the average is used.</p>}
                {form.nextDates.length > 0 && (
                  <div className="rounded-xl border border-line p-4 space-y-2">
                    <div className="section-label">One-time payment amount</div>
                    <p className="text-xs text-muted">
                      Use a different amount for one upcoming payment only (for example income after extra CPP/EI deductions).
                      Pick which payment it applies to; it stays until that payment shows up in Activity, then broke goes back to the latest posted payment.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Payment date"
                        value={nextDateChoice}
                        onChange={(e) => setNextDateChoice(e.target.value)}
                        className="select text-ink"
                      >
                        {form.nextDates.map((d) => (
                          <option key={d} value={d}>
                            {new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number" min={0} step="0.01" inputMode="decimal"
                        value={nextDraft}
                        onChange={(e) => setNextDraft(e.target.value)}
                        placeholder={money(preview)}
                        aria-label="One-time payment amount"
                        className="select text-ink w-40"
                      />
                      <button
                        type="button"
                        onClick={() => saveNext(Number(nextDraft), nextDateChoice || null)}
                        disabled={savingNext || !(Number(nextDraft) > 0) || !nextDateChoice}
                        className="btn-primary !py-1.5 text-sm"
                      >
                        {savingNext ? "Saving…" : "Save one-time amount"}
                      </button>
                      {form.storedNextAmount != null && (
                        <button
                          type="button"
                          onClick={() => saveNext(null, null)}
                          disabled={savingNext}
                          className="btn !py-1.5 text-sm"
                        >
                          Clear override
                        </button>
                      )}
                    </div>
                  </div>
                )}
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
