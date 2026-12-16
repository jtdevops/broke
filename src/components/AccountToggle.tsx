"use client";

// The switch that includes an account in totals. State and the write live in AccountsBody, so the
// totals and the switch always agree on the same click.
export function AccountToggle({ included, name, onToggle }: { included: boolean; name: string; onToggle: () => void }) {
  return (
    <button
      role="switch"
      aria-checked={included}
      aria-label={`Include ${name} in totals`}
      title={included ? "Included in totals" : "Hidden from totals"}
      onClick={onToggle}
      className={`w-10 h-6 rounded-full p-0.5 shrink-0 transition ${included ? "bg-good" : "bg-line"}`}
    >
      <span className={`block size-5 rounded-full bg-white shadow transition ${included ? "translate-x-4" : ""}`} />
    </button>
  );
}
