"use client";

import { Banknote, Ban, CreditCard, Landmark, PiggyBank, Repeat, Trash2, TrendingUp, Wand2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Dropdown } from "@/components/Dropdown";
import { CategoryIcon } from "@/components/Icons";
import { Merchant } from "@/components/Merchant";
import { Modal } from "@/components/Modal";
import { SavingsMark } from "@/components/SavingsMark";
import { categoryOptions, emptyRule, RuleDialog, type Draft } from "@/components/RuleForm";
import { TagButton, TagChip, TagEditor } from "@/components/Tags";
import { NoteButton } from "@/components/NoteButton";
import { toast } from "@/components/Toast";
import { nextOnDay } from "@/lib/cycle";
import type { Category, Txn } from "@/lib/data";
import { matchRecurring, nearAmount, sameMerchant, type Rec } from "@/lib/recurring-match";
import { displayName } from "@/lib/format";
import { createClient } from "@/utils/supabase/client";
import { useMoney } from "@/components/Money";

type Patch = Partial<Pick<Txn, "category_id" | "note" | "ignored" | "tags">> & { checked_at?: string };

export function TxnRow({ t, cats, allTags = [], recs = [], to, balance, period }: { t: Txn; cats: Category[]; allTags?: string[]; recs?: Rec[]; to?: string; balance?: number; period?: number }) {
  const { dayLabel, dateLabel, signed, money } = useMoney();
  const router = useRouter();
  const [ignored, setIgnored] = useState(t.ignored);
  const [note, setNote] = useState(t.note ?? "");
  const [catId, setCatId] = useState(t.category_id ?? "");
  const [sheet, setSheet] = useState(false);
  const [savingOpen, setSavingOpen] = useState(false);
  const [rule, setRule] = useState<Draft | null>(null);
  const [tags, setTags] = useState(t.tags ?? []);
  const actions = useRef<HTMLTableCellElement>(null);
  const name = displayName(t);
  // A partner's shared row is read-only here: RLS lets you see it, not change it.
  const mine = !t.account?.owner_label;
  const acctType = t.account?.type;
  const acctIcon = acctType === "credit" ? <CreditCard size={14} /> : acctType === "investment" ? <TrendingUp size={14} /> : acctType === "loan" ? <Banknote size={14} /> : <Landmark size={14} />;
  const canDelete = t.manual && !t.imported;
  const cat = cats.find((c) => c.id === catId);
  // A charge that repeats: the row it belongs to, matched on the merchant and how much it costs.
  const rec = matchRecurring(t, recs);
  const label = (id: string) => cats.find((c) => c.id === id)?.label ?? "Uncategorized";
  const options = [{ value: "", label: "Uncategorized", icon: <CategoryIcon size={26} /> }, ...categoryOptions(cats)];
  // A new rule starts from this merchant ("Uber", not "UBER *TRIP 8812") and the category it has now.
  const newRule = (category_id = catId) => setRule(emptyRule({ match: t.merchant_name ?? t.name, category_id: category_id || null }));
  const ruleLink = (
    <button type="button" onClick={() => newRule()} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm hover:bg-[var(--hover)]">
      <Wand2 size={16} className="text-muted" /> Create a rule for {t.merchant_name ?? name}
    </button>
  );

  // Optimistic: the screen and the toast change at once, the write runs behind it, and a failure puts it back.
  // Only edits that change totals re-render the page from the server. RLS blocks with 0 rows, not an error.
  function save(patch: Patch, rollback: () => void, refresh = false) {
    createClient().from("transactions").update(patch).eq("id", t.id).select("id").then(({ data, error }) => {
      if (error || !data?.length) {
        rollback();
        toast("Couldn't save that. Try again.");
      } else if (refresh) router.refresh();
    });
  }

  function setCategory(next: string) {
    const prev = catId;
    setCatId(next);
    // A category picked by hand is a checked one: "Is this right?" stops asking about it (checked_at, 0023).
    save({ category_id: next || null, checked_at: new Date().toISOString() }, () => setCatId(prev));
    toast(
      `${name} moved to ${label(next)}`,
      () => {
        setCatId(prev);
        save({ category_id: prev || null }, () => setCatId(next));
      },
      next ? { label: "Always", run: () => newRule(next) } : undefined,
    );
  }

  function saveTags(next: string[]) {
    const prev = tags;
    setTags(next);
    save({ tags: next }, () => setTags(prev));
    toast(next.length ? `Tags saved for ${name}` : `Tags removed from ${name}`, () => {
      setTags(prev);
      save({ tags: prev }, () => setTags(next));
    });
  }

  async function remove() {
    const { data, error } = await createClient().from("transactions").delete().eq("id", t.id).select("id");
    if (error || !data?.length) return toast("Couldn't delete that.");
    setSheet(false);
    toast(`${name} deleted`);
    router.refresh();
  }

  function toggleIgnore() {
    const next = !ignored;
    setIgnored(next);
    save({ ignored: next }, () => setIgnored(!next), true);
    toast(next ? `${name} hidden from totals` : `${name} counted again`, () => {
      setIgnored(!next);
      save({ ignored: !next }, () => setIgnored(next), true);
    });
  }


  // Mark a charge as a bill you pay again, or turn that off. A bill added this way is your own (status MANUAL),
  // so a sync never removes it. The amount and the day come from this charge.
  async function toggleRecurring() {
    const supabase = createClient();
    if (rec) {
      const { data, error } = await supabase.from("recurring").update({ active: false }).eq("id", rec.id).select("id");
      if (error || !data?.length) return toast("Couldn't save that. Try again.");
      toast(`${name} no longer counts as a recurring bill`, () => {
        supabase.from("recurring").update({ active: true }).eq("id", rec.id).select("id");
      });
      return router.refresh();
    }
    // Turning it back on: reuse this merchant's hidden row instead of creating a duplicate each toggle.
    const hidden = sameMerchant(t, recs)
      .filter((r) => !r.active && r.status !== "TOMBSTONED" && nearAmount(Math.abs(t.amount), Math.abs(Number(r.average_amount))))
      .sort((a, b) => Math.abs(Math.abs(t.amount) - Math.abs(Number(a.average_amount))) - Math.abs(Math.abs(t.amount) - Math.abs(Number(b.average_amount))))[0];
    if (hidden) {
      const { data, error } = await supabase.from("recurring").update({ active: true }).eq("id", hidden.id).select("id");
      if (error || !data?.length) return toast("Couldn't save that. Try again.");
      toast(`${name} counts as a recurring bill again`);
      return router.refresh();
    }
    const { data: me } = await supabase.auth.getUser();
    if (!me.user) return toast("Not signed in.");
    const { error } = await supabase.from("recurring").insert({
      user_id: me.user.id,
      // Fallback because crypto.randomUUID needs a secure context, and a LAN address over plain http is not one.
      plaid_stream_id: `manual:${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`}`,
      merchant_name: t.merchant_name ?? t.name,
      frequency: "MONTHLY",
      average_amount: Math.abs(t.amount),
      next_date: nextOnDay(new Date().toISOString().slice(0, 10), Number(t.date.slice(8, 10))),
      is_income: false,
      active: true,
      status: "MANUAL",
      account_id: t.account?.id ?? null,
    });
    if (error) return toast("Couldn't save that. Open Setup to run the database update.");
    toast(`${name} counts as a recurring bill now`);
    router.refresh();
  }

  // On narrow layouts the category and action columns are hidden, so tapping the row opens a sheet instead.
  const narrow = () => !!actions.current && getComputedStyle(actions.current).display === "none";

  return (
    <tr
      onClick={(e) => narrow() && !(e.target as HTMLElement).closest("input,button,select,a") && setSheet(true)}
      className={`row-hover border-b border-line last:border-0 flex flex-wrap items-center gap-x-1 @md:table-row ${ignored ? "text-muted" : ""}`}
    >
      <td className="block w-12 shrink-0 pl-4 pr-2 py-2 tabular whitespace-nowrap @md:table-cell @md:w-auto @md:py-3 @2xl:pl-6">{dateLabel(t.date, { month: "numeric", day: "numeric" })}</td>
      <td className="block flex-1 min-w-[8rem] px-2 py-2 @md:table-cell @md:py-3">
        <div className="flex items-start gap-3">
          <Merchant name={name} logo={t.logo_url} color={cat?.color} icon={cat?.icon} />
          <div className="min-w-0 flex-1">
            {/* The cell has the room; a 112px cap made every merchant look cut off on a phone. */}
            <div className="flex items-start gap-2">
              <div className="min-w-0 break-words @md:truncate @md:max-w-48 @2xl:max-w-72">{name}</div>
              {t.account && (
                // A full page load, like the Filters bar: a client-side query-only nav leaves the list on the old filter.
                <a
                  href={`/transactions?account=${t.account.id}`}
                  title={`${mine ? t.account.name : `${t.account.name} (${t.account.owner_label})`} — show only this account`}
                  aria-label={`Show only ${t.account.name}`}
                  onClick={(e) => e.stopPropagation()}
                  className="shrink-0 text-muted hover:text-ink"
                >
                  {acctIcon}
                </a>
              )}
            </div>
            {to && <div className="text-xs text-muted">To {to}</div>}
            {t.pending && <div className="text-xs text-muted">Pending</div>}
            {rec && (
              <a
                href={`/recurring?tab=all#recurring-${rec.id}`}
                onClick={(e) => e.stopPropagation()}
                title="Open this in All recurring"
                className="inline-block text-xs text-[var(--brand)] font-medium hover:underline"
              >
                Recurring · {money(Number(rec.average_amount))}
              </a>
            )}
            {!!tags.length && <div className="flex flex-wrap gap-1 mt-1">{tags.map((g) => <TagChip key={g} tag={g} />)}</div>}
            {!!note && <div className="mt-1 text-xs text-muted">{note}</div>}
          </div>
        </div>
      </td>
      <td className="px-2 py-3 hidden @2xl:table-cell">
        {mine ? <Dropdown
          variant="inline"
          label={`Category for ${name}`}
          value={catId}
          options={options.map((o) => (o.value === catId ? { ...o, icon: <CategoryIcon icon={cat?.icon} color={cat?.color} size={30} /> } : o))}
          onChange={setCategory}
          searchable
          footer={ruleLink}
        /> : <span className="inline-flex items-center gap-2.5"><CategoryIcon icon={cat?.icon} color={cat?.color} size={30} />{label(catId)}</span>}
        {savingOpen && <SavingsMark name={name} amount={t.amount} onClose={() => setSavingOpen(false)} onDone={() => { setSavingOpen(false); if (!tags.includes("Savings")) saveTags([...tags, "Savings"]); }} />}
        {rule && <RuleDialog initial={rule} cats={cats} allTags={allTags} onClose={() => setRule(null)} onDone={(msg) => { setRule(null); toast(msg); router.refresh(); }} />}
      </td>
      <td ref={actions} className="px-2 py-3 hidden @2xl:table-cell">
        {mine && <div className="flex gap-1 text-muted">
          <TagButton tags={tags} all={allTags} label={`Tags for ${name}`} onSave={saveTags} />
          <button title="Mark as savings" aria-label={`Mark ${name} as savings`} onClick={() => setSavingOpen(true)} className={`p-2.5 rounded-lg hover:bg-[var(--hover)] hover:text-ink ${tags.includes("Savings") ? "text-[var(--brand)] bg-[var(--brand-soft)]" : ""}`}><PiggyBank size={17} /></button>
          <button
            title={rec ? "Stop counting this as a recurring bill" : "Mark as a recurring bill"}
            aria-label={rec ? `Stop counting ${name} as a recurring bill` : `Mark ${name} as a recurring bill`}
            aria-pressed={!!rec}
            onClick={toggleRecurring}
            className={`p-2.5 rounded-lg hover:bg-[var(--hover)] ${rec ? "text-[var(--brand)] bg-[var(--brand-soft)]" : "hover:text-ink"}`}
          >
            <Repeat size={17} />
          </button>
          <NoteButton name={name} note={note} onSave={(next) => {
            const prev = note;
            setNote(next ?? "");
            save({ note: next }, () => setNote(prev));
            toast(next ? "Note saved" : "Note removed");
          }} />
          <button
            title={ignored ? "Count in totals again" : "Hide from totals"}
            aria-label={ignored ? `Count ${name} in totals again` : `Hide ${name} from totals`}
            aria-pressed={ignored}
            onClick={toggleIgnore}
            className={`p-2.5 rounded-lg hover:bg-[var(--hover)] ${ignored ? "text-bad bg-[color-mix(in_srgb,var(--bad)_14%,transparent)]" : "hover:text-ink"}`}
          >
            <Ban size={17} />
          </button>
          {canDelete && <button title={`Delete · ${mine ? "Added by you" : `Added by ${t.account?.owner_label}`}`} aria-label={`Delete ${name}`} onClick={remove} className="p-2.5 rounded-lg hover:bg-[var(--hover)] hover:text-bad"><Trash2 size={17} /></button>}
        </div>}
      </td>
      <td className={`block shrink-0 pl-2 ${balance == null && period == null ? "pr-4 @2xl:pr-6" : "pr-2"} py-2 text-right tabular font-medium whitespace-nowrap @md:table-cell @md:py-3 ${t.amount < 0 ? "text-good" : ""} ${ignored ? "line-through text-muted" : ""}`}>
        {signed(t.amount, t.currency)}
        {sheet && renderSheet()}
      </td>
      {balance != null && (
        <td className={`pl-2 ${period == null ? "pr-4 @2xl:pr-6" : "pr-2"} py-3 text-right tabular text-muted whitespace-nowrap hidden @md:table-cell`}>
          {money(balance, t.currency)}
        </td>
      )}
      {period != null && (
        <td className="pl-2 pr-4 @2xl:pr-6 py-3 text-right tabular text-muted whitespace-nowrap hidden @md:table-cell" title="Period-to-date (resets on bill cut-off)">
          {money(period, t.currency)}
        </td>
      )}
    </tr>
  );

  // A plain render function, not a component, so the inputs keep focus across re-renders.
  function renderSheet() {
    return (
      <Modal label={name} onClose={() => setSheet(false)} sheet className="space-y-5">
        <div className="flex items-center gap-3">
          <Merchant name={name} logo={t.logo_url} color={cat?.color} icon={cat?.icon} />
          <div className="flex-1 min-w-0">
            <div className="font-medium truncate">{name}</div>
            <div className="text-xs text-muted">{dayLabel(t.date)}{t.account ? ` · ${t.account.name}${t.account.owner_label ? ` (${t.account.owner_label})` : ""}` : ""}</div>
          </div>
          <span className={`tabular font-semibold ${t.amount < 0 ? "text-good" : ""}`}>{signed(t.amount, t.currency)}</span>
          <button type="button" aria-label="Close" onClick={() => setSheet(false)} className="p-2.5 -mr-2 rounded-full hover:bg-[var(--hover)]"><X size={18} /></button>
        </div>
        {mine ? (
          <>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">Category</span>
              <Dropdown label="Category" value={catId} options={options} onChange={setCategory} placeholder="Uncategorized" searchable footer={ruleLink} />
            </div>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">Tags</span>
              <TagEditor value={tags} onChange={saveTags} all={allTags} />
            </div>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Note</span>
              <input
                defaultValue={t.note ?? ""}
                placeholder="Add a note"
                onBlur={(e) => e.target.value !== (t.note ?? "") && (save({ note: e.target.value || null }, () => {}), toast("Note saved"))}
                className="select"
              />
            </label>
            <button onClick={toggleRecurring} className="btn w-full !py-2.5">{rec ? "Stop counting this as recurring" : "Mark as a recurring bill"}</button>
            <button onClick={toggleIgnore} className="btn w-full !py-2.5">{ignored ? "Count in totals again" : "Hide from totals"}</button>
            {canDelete && <button onClick={remove} className="btn w-full !py-2.5 text-bad">Delete transaction</button>}
          </>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2.5"><CategoryIcon icon={cat?.icon} color={cat?.color} size={26} />{label(catId)}</div>
            {!!tags.length && <div className="flex flex-wrap gap-1">{tags.map((g) => <TagChip key={g} tag={g} />)}</div>}
            {t.note && <p className="text-muted">{t.note}</p>}
            <p className="text-xs text-muted">Shared by {t.account?.owner_label}. Only they can edit it.</p>
          </div>
        )}
      </Modal>
    );
  }
}
