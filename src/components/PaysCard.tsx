"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "@/components/Toast";
import { linkCardPayment } from "@/app/(app)/recurring/actions";

// The account a recurring payment settles. A card bill points at the card, so broke can use the card's
// own statement instead of the average. Optimistic, like RecurringToggle. Linking a card also reconciles
// the past statements from the card payments already in the bank account.
export function PaysCard({ id, value, cards }: { id: string; value: string | null; cards: { id: string; name: string }[] }) {
  const router = useRouter();
  const [v, setV] = useState(value ?? "");
  const [busy, setBusy] = useState(false);
  if (!cards.length) return null;
  return (
    <label className="flex items-center gap-2 text-xs text-muted">
      Pays
      <select
        aria-label="The account this payment settles"
        className="select !py-1 !text-xs"
        value={v}
        disabled={busy}
        onChange={async (e) => {
          const next = e.target.value;
          const before = v;
          setV(next);
          setBusy(true);
          try {
            const r = await linkCardPayment(id, next || null);
            const added = r ? r.created + r.updated : 0;
            if (added) toast(`${added} past ${added === 1 ? "statement" : "statements"} reconciled`);
          } catch {
            setV(before);
            toast("Couldn't save that. Try again.");
          } finally {
            setBusy(false);
          }
          router.refresh();
        }}
      >
        <option value="">Not a card</option>
        {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
  );
}
