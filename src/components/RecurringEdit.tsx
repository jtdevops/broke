"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "@/components/Toast";
import { createClient } from "@/utils/supabase/client";

// The two fields a repeating row keeps that the user sets: its category (which section it belongs to and how
// the plan treats it) and whether it counts as income. Changes stay local until Save, so a stray click can be
// cancelled before the row moves sections. Saving the income flag marks it manual so a later sync keeps the
// user's choice instead of recomputing it from the amount sign.
export function RecurringEdit({ id, categoryId, cats, isIncome }: {
  id: string; categoryId: string | null; cats: { id: string; label: string }[]; isIncome: boolean;
}) {
  const router = useRouter();
  const [cat, setCat] = useState(categoryId ?? "");
  const [income, setIncome] = useState(isIncome);
  const [savedCat, setSavedCat] = useState(categoryId ?? "");
  const [savedIncome, setSavedIncome] = useState(isIncome);
  const [busy, setBusy] = useState(false);
  const dirty = cat !== savedCat || income !== savedIncome;

  function cancel() {
    setCat(savedCat);
    setIncome(savedIncome);
  }

  async function save() {
    const patch: { category_id?: string | null; is_income?: boolean; is_income_manual?: boolean } = {};
    if (cat !== savedCat) patch.category_id = cat || null;
    if (income !== savedIncome) {
      patch.is_income = income;
      patch.is_income_manual = true;
    }
    if (!Object.keys(patch).length) return;
    setBusy(true);
    const { data, error } = await createClient().from("recurring").update(patch).eq("id", id).select("id");
    setBusy(false);
    if (error || !data?.length) return toast("Couldn't save that. Try again.");
    setSavedCat(cat);
    setSavedIncome(income);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {!!cats.length && (
        <label className="flex items-center gap-2 text-xs text-muted">
          Category
          <select
            aria-label="Category for this repeating payment"
            className="select !py-1 !text-xs"
            value={cat}
            disabled={busy}
            onChange={(e) => setCat(e.target.value)}
          >
            <option value="">No category</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
      )}
      <label className="flex items-center gap-1.5 text-xs text-muted" title="Moves this item to the Income section once saved">
        <input
          type="checkbox"
          checked={income}
          disabled={busy}
          aria-label="Counts as income"
          onChange={(e) => setIncome(e.target.checked)}
        />
        Income
      </label>
      {dirty && (
        <span className="flex items-center gap-1.5">
          <button type="button" onClick={save} disabled={busy} className="btn-primary !py-1 !px-2.5 text-xs">{busy ? "Saving…" : "Save"}</button>
          <button type="button" onClick={cancel} disabled={busy} className="btn !py-1 !px-2.5 text-xs">Discard</button>
        </span>
      )}
    </div>
  );
}
