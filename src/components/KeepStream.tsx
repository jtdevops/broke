"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "@/components/Toast";
import { createClient } from "@/utils/supabase/client";

// Keep a stopped stream: broke's finder marks a stream TOMBSTONED once the charge stops repeating,
// and a bill you still pay must not vanish. KEPT is never overwritten and never re-stopped.
export function KeepStream({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn text-xs"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const { data, error } = await createClient().from("recurring").update({ status: "KEPT", active: true }).eq("id", id).select("id");
        setBusy(false);
        if (error || !data?.length) return toast("Couldn't save that. Try again.");
        toast("Kept as a bill");
        router.refresh();
      }}
    >
      Keep it
    </button>
  );
}
