"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/Modal";
import { useMoney } from "@/components/Money";
import { toast } from "@/components/Toast";
import {
  getCardStatementForm, getCardStatementPeriod, listCardStatements, reconcileCardHistory, saveCardStatement, saveStatementChoices,
  type PastStatement, type StatementForm,
} from "@/app/(app)/recurring/actions";

// Enter the actual balance from a credit card statement. broke reconciles it against the card's transactions,
// flipping the few edge transactions that make the sum match, and stores those choices for the forecast.
// Past statements are worked out automatically from the card payments already in the bank account; open one to
// check it, or enter a balance by hand.
export function CardStatementButton({ cardId, cardName, nextDate, recurringId }: { cardId: string; cardName: string; nextDate: string; recurringId: string }) {
  const router = useRouter();
  const { money } = useMoney();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<StatementForm | null>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [balance, setBalance] = useState("");
  const [due, setDue] = useState("");
  const [rows, setRows] = useState<StatementForm["rows"]>([]);
  const [past, setPast] = useState<PastStatement[]>([]);
  const [loading, startLoad] = useTransition();
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [err, setErr] = useState("");

  function show(f: StatementForm) {
    setForm(f);
    setStart(f.periodStart);
    setEnd(f.periodEnd);
    setBalance(f.balance != null ? String(f.balance) : "");
    setDue(f.dueDate ?? "");
    setRows(f.rows);
  }

  async function refreshPast() {
    setPast(await listCardStatements(cardId).catch(() => []));
  }

  function load() {
    setOpen(true);
    setErr("");
    refreshPast();
    startLoad(async () => {
      try {
        show(await getCardStatementForm(cardId, nextDate));
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Couldn't load the statement");
      }
    });
  }

  async function loadPeriod(p: PastStatement) {
    setErr("");
    startLoad(async () => {
      try {
        show(await getCardStatementPeriod(cardId, p.periodStart, p.periodEnd));
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Couldn't load the statement");
      }
    });
  }

  async function scanPast() {
    setScanning(true);
    setErr("");
    try {
      const r = await reconcileCardHistory(recurringId);
      await refreshPast();
      show(await getCardStatementForm(cardId, nextDate));
      const added = r.created + r.updated;
      toast(added ? `${added} past ${added === 1 ? "statement" : "statements"} reconciled` : r.mismatch ? `${r.mismatch} past ${r.mismatch === 1 ? "payment did" : "payments did"} not add up` : "Nothing new from past payments");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't check past payments");
    } finally {
      setScanning(false);
    }
  }

  async function saveStatement() {
    setSaving(true);
    setErr("");
    try {
      const f = await saveCardStatement({ accountId: cardId, periodStart: start, periodEnd: end, balance: Number(balance), dueDate: due || null });
      show(f);
      await refreshPast();
      toast("Statement saved");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save the statement");
    } finally {
      setSaving(false);
    }
  }

  async function saveChoices() {
    if (!form?.statementId) return;
    setSaving(true);
    setErr("");
    try {
      const f = await saveStatementChoices({ statementId: form.statementId, choices: rows.map((r) => ({ id: r.id, included: r.included })) });
      show(f);
      await refreshPast();
      toast("Adjustments saved");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save the adjustments");
    } finally {
      setSaving(false);
    }
  }

  const selected = rows.filter((r) => r.included).reduce((s, r) => s + r.amount, 0);
  const target = Number(balance);
  const diff = balance !== "" && Number.isFinite(target) ? Math.round((target - selected) * 100) / 100 : null;
  const adjusted = rows.filter((r) => r.included !== r.byDate).length;

  return (
    <>
      <button type="button" onClick={load} className="text-xs text-muted hover:text-ink underline underline-offset-2" title={`Enter the actual statement balance for ${cardName}`}>
        Statement
      </button>
      {open && (
        <Modal label={`${cardName} statement`} onClose={() => setOpen(false)} className="md:max-w-3xl! p-0!">
          <div className="p-6 space-y-4">
            <div className="card-title">{cardName} statement</div>
            {loading && !form ? (
              <p className="text-sm text-muted">Loading…</p>
            ) : form ? (
              <>
                <p className="text-xs text-muted">
                  Enter the balance from the official statement for this period. broke compares it with the card&apos;s transactions and picks the edge transactions that make the totals match.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs text-muted">Period start</span>
                    <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="select !py-1.5 text-sm w-full" />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-muted">Period end</span>
                    <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="select !py-1.5 text-sm w-full" />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-muted">Statement balance</span>
                    <input inputMode="decimal" value={balance} onChange={(e) => setBalance(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0.00" className="select !py-1.5 text-sm tabular w-full" />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-muted">Due date (optional)</span>
                    <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="select !py-1.5 text-sm w-full" />
                  </label>
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-muted tabular">
                  <span>By date: <span className="text-ink">{money(form.calculated)}</span></span>
                  <span>Selected: <span className="text-ink">{money(selected)}</span></span>
                  {diff != null && <span className={Math.abs(diff) < 0.01 ? "text-good" : "text-bad"}>Difference: {money(diff)}</span>}
                </div>
                {err && <p className="text-sm text-bad">{err}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={saveStatement} disabled={saving || !balance} className="btn-primary !py-1.5 text-sm">{saving ? "Saving…" : form.statementId ? "Update statement" : "Save statement"}</button>
                  <button type="button" onClick={() => setOpen(false)} className="btn !py-1.5 text-sm">Close</button>
                </div>
                {form.statementId && (
                  <details className="rounded-xl border border-line p-4">
                    <summary className="cursor-pointer text-sm font-medium">
                      Adjusted transactions ({adjusted || 0}) · {rows.length} in the window
                    </summary>
                    <div className="mt-3 max-h-80 overflow-y-auto text-sm mx-2 px-2">
                      {rows.map((r) => (
                        <label key={r.id} className="flex items-center gap-3 py-2 border-b border-line last:border-0">
                          <input
                            type="checkbox"
                            className="shrink-0"
                            checked={r.included}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setRows((prev) => prev.map((x) => x.id === r.id ? { ...x, included: checked } : x));
                            }}
                          />
                          <span className="w-16 shrink-0 tabular text-muted">{r.date.slice(5)}</span>
                          <span className="flex-1 min-w-0 truncate">{r.name ?? "Transaction"}</span>
                          <span className={`w-24 shrink-0 text-right tabular ${r.amount < 0 ? "text-good" : ""}`}>{money(r.amount)}</span>
                        </label>
                      ))}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-muted">Tick the transactions on the statement. Saving keeps only the changes from the date rule.</span>
                      <button type="button" onClick={saveChoices} disabled={saving} className="btn !py-1 text-xs">{saving ? "Saving…" : "Save adjustments"}</button>
                    </div>
                  </details>
                )}
                <div className="rounded-xl border border-line p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium">Past statements</span>
                    <button type="button" onClick={scanPast} disabled={scanning} className="btn !py-1 text-xs">
                      {scanning ? "Checking payments…" : "Reconcile from past payments"}
                    </button>
                  </div>
                  <p className="text-xs text-muted">
                    Each past card payment in your bank account settles the statement that closed before it. broke takes that payment amount as the statement balance and matches it to the card&apos;s transactions.
                  </p>
                  {past.length ? (
                    <div className="max-h-56 overflow-y-auto text-sm">
                      {past.map((p) => {
                        const isOpen = form.statementId != null && start === p.periodStart && end === p.periodEnd;
                        return (
                          <button
                            key={`${p.periodStart}|${p.periodEnd}`}
                            type="button"
                            onClick={() => loadPeriod(p)}
                            className={`w-full flex items-center gap-3 py-2 border-b border-line last:border-0 text-left ${isOpen ? "text-ink" : "text-muted hover:text-ink"}`}
                          >
                            <span className="w-48 shrink-0 tabular">{p.periodStart.slice(5)} – {p.periodEnd.slice(5, 10)}</span>
                            <span className="w-28 shrink-0 text-right tabular text-ink">{money(p.balance)}</span>
                            <span className="text-xs">{p.source === "payment" ? "from payment" : "entered"}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-muted">No past statements yet. They appear here after a sync, or use the button above.</p>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm text-bad">{err || "Couldn't load the statement"}</p>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
