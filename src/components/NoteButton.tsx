"use client";

import { NotebookPen, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Note button with a small popup editor. Explicit Save / Delete (and Cancel) so an empty field
// never half-saves, and an existing note can actually be removed.
export function NoteButton({ name, note, onSave }: { name: string; note: string; onSave: (next: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(note);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);

  function show() {
    setDraft(note);
    setOpen(true);
  }
  function close() { setOpen(false); }
  function save() {
    const next = draft.trim();
    onSave(next || null);
    close();
  }
  function remove() {
    onSave(null);
    close();
  }

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    setPos({ top: Math.min(r.bottom + 8, innerHeight - 240), left: Math.max(8, Math.min(r.right - 320, innerWidth - 328)) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => !box.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (close(), button.current?.focus());
    document.addEventListener("pointerdown", out);
    addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", out);
      removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        title={note ? "Edit note" : "Add a note"}
        aria-label={note ? `Edit note for ${name}` : `Add a note to ${name}`}
        aria-expanded={open}
        onClick={() => (open ? close() : show())}
        className={`p-2.5 rounded-lg hover:bg-[var(--hover)] hover:text-ink ${note ? "text-[var(--brand)] bg-[var(--brand-soft)]" : ""}`}
      >
        <NotebookPen size={17} />
      </button>
      {open && pos && createPortal(
        <div ref={box} style={pos} className="fixed z-[60] w-80 bg-surface border border-line rounded-2xl shadow-[0_16px_40px_-12px_#00000040] p-3 text-left font-normal text-ink space-y-2">
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); }
            }}
            rows={3}
            placeholder="Add a note"
            aria-label={`Note for ${name}`}
            className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-ink resize-y"
          />
          <div className="flex items-center gap-2">
            <button type="button" onClick={save} className="text-xs rounded-full px-3 py-1.5 bg-ink text-on-ink hover:opacity-85">Save</button>
            {!!note && (
              <button type="button" onClick={remove} className="inline-flex items-center gap-1 text-xs rounded-full px-3 py-1.5 text-bad hover:bg-[var(--hover)]">
                <Trash2 size={13} /> Delete
              </button>
            )}
            <button type="button" onClick={close} className="ml-auto text-xs rounded-full px-3 py-1.5 text-muted hover:bg-[var(--hover)] hover:text-ink">Cancel</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
