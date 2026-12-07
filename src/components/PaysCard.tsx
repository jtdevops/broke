"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "@/components/Toast";
import { createClient } from "@/utils/supabase/client";

// The account a recurring payment settles. A card bill points at the card, so broke can use the card's
// own statement instead of the average. Optimistic, like RecurringToggle.
export function PaysCard({ id, value, cards }: { id: string; value: string | null; cards: { id: string; name: string }[] }) {
  const router = useRouter();
  const [v, setV] = useState(value ?? "");
  if (!cards.length) return null;
  return (
    <label className="flex items-center gap-2 text-xs text-muted">
      Pays
      <select
        aria-label="The account this payment settles"
        className="select !py-1 !text-xs"
        value={v}
        onChange={async (e) => {
          const next = e.target.value;
          const before = v;
          setV(next);
          const { data, error } = await createClient().from("recurring").update({ pays_account_id: next || null }).eq("id", id).select("id");
          if (error || !data?.length) return setV(before), toast("Couldn't save that. Try again.");
          router.refresh();
        }}
      >
        <option value="">Not a card</option>
        {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
  );
}
