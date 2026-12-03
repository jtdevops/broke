'use client';

import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Bar } from '@/components/BudgetEditor';
import { CategoryIcon } from '@/components/Icons';
import { useMoney } from '@/components/Money';
import { toast } from '@/components/Toast';
import { tone } from '@/lib/budget';
import { createClient, updateMeta } from '@/utils/supabase/client';

export type EnvCat = { id: string; label: string; icon: string; color: string };
export type EnvView = {
  id: string;
  name: string;
  amount: number;
  rollover: 'carry' | 'reset';
  categoryIds: string[];
  carried: number;
  spent: number;
  left: number;
};
export type EnvDefault = { name: string; amount: number; categoryIds: string[] };
type Rollover = 'carry' | 'reset';
type Draft = { id: string; name: string; amount: string; rollover: Rollover; categoryIds: string[] };

const SETUP_CODES = ['42P01', 'PGRST205'];
const failText = (code?: string) =>
  code && SETUP_CODES.includes(code) ? 'Envelopes need a database update. Open Setup to run it.' : 'Could not save that. Try again.';

// Optional envelope budgeting: one monthly amount for one or more categories. Turning it off hides them and keeps the data.
export function Envelopes({ enabled, seeded, envelopes, cats, defaults, thisMonth }: {
  enabled: boolean;
  seeded: boolean;
  envelopes: EnvView[];
  cats: EnvCat[];
  defaults: EnvDefault[];
  thisMonth: string; // YYYY-MM
}) {
  const router = useRouter();
  const { money0, symbol } = useMoney();
  const [on, setOn] = useState(enabled);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setOn(enabled), [enabled]);

  async function userId() {
    const { data } = await createClient().auth.getUser();
    return data.user?.id ?? null;
  }
  const fail = (code?: string) => {
    setBusy(false);
    setErr(failText(code));
  };

  // Writes one envelope and its categories. A category already in another envelope moves here: one envelope per category.
  async function write(uid: string, d: { id: string; name: string; amount: number; rollover: Rollover; categoryIds: string[] }) {
    const db = createClient();
    const fields = { name: d.name, amount: d.amount, rollover: d.rollover };
    let envId = d.id;
    if (envId) {
      const { error } = await db.from('envelopes').update(fields).eq('id', envId);
      if (error) return { ok: false as const, code: error.code };
    } else {
      const { data, error } = await db
        .from('envelopes')
        .insert({ user_id: uid, ...fields, start_month: `${thisMonth}-01` })
        .select('id')
        .single();
      if (error || !data) return { ok: false as const, code: error?.code };
      envId = data.id as string;
    }
    const cleared = await db.from('envelope_categories').delete().eq('envelope_id', envId);
    if (cleared.error) return { ok: false as const, code: cleared.error.code };
    if (d.categoryIds.length) {
      const { error } = await db
        .from('envelope_categories')
        .upsert(d.categoryIds.map((category_id) => ({ user_id: uid, category_id, envelope_id: envId })), { onConflict: 'user_id,category_id' });
      if (error) return { ok: false as const, code: error.code };
    }
    return { ok: true as const };
  }

  async function toggle() {
    const uid = await userId();
    if (!uid) return;
    const next = !on;
    setBusy(true);
    setErr('');
    // First time on: start with the default envelopes, so there is something to edit.
    if (next && !seeded && envelopes.length === 0) {
      for (const d of defaults) {
        const r = await write(uid, { id: '', name: d.name, amount: d.amount, rollover: 'carry', categoryIds: d.categoryIds });
        if (!r.ok) return fail(r.code);
      }
    }
    const { error } = await updateMeta(createClient(), { data: { envelopes_on: next, envelopes_seeded: seeded || next } });
    if (error) return fail();
    setBusy(false);
    setOn(next);
    router.refresh();
  }

  async function save(d: Draft) {
    const name = d.name.trim();
    const amount = Math.round(Number(d.amount));
    if (!name) return setErr('Give the envelope a name.');
    if (d.amount.trim() === '' || !Number.isFinite(amount) || amount < 0) return setErr('Add a monthly amount.');
    if (!d.categoryIds.length) return setErr('Pick at least one category.');
    const uid = await userId();
    if (!uid) return;
    setBusy(true);
    setErr('');
    const r = await write(uid, { id: d.id, name, amount, rollover: d.rollover, categoryIds: d.categoryIds });
    if (!r.ok) return fail(r.code);
    setBusy(false);
    setDraft(null);
    toast(`Saved ${name}`);
    router.refresh();
  }

  async function remove(id: string) {
    setBusy(true);
    setErr('');
    const { error } = await createClient().from('envelopes').delete().eq('id', id);
    if (error) return fail(error.code);
    setBusy(false);
    setDraft(null);
    setConfirm(false);
    toast('Envelope deleted.');
    router.refresh();
  }

  const catName = (id: string) => cats.find((c) => c.id === id)?.label ?? '';
  const owner = (catId: string) => envelopes.find((e) => e.id !== draft?.id && e.categoryIds.includes(catId))?.name;
  const toggleCat = (catId: string) =>
    setDraft((d) => d && { ...d, categoryIds: d.categoryIds.includes(catId) ? d.categoryIds.filter((x) => x !== catId) : [...d.categoryIds, catId] });
  const startEdit = (e: EnvView) => {
    setDraft({ id: e.id, name: e.name, amount: String(e.amount), rollover: e.rollover, categoryIds: e.categoryIds });
    setErr('');
    setConfirm(false);
  };
  const cancel = () => {
    setDraft(null);
    setErr('');
    setConfirm(false);
  };

  return (
    <section className='card p-5 md:p-6 space-y-4' aria-labelledby='envelope-title'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <div className='min-w-0'>
          <h2 id='envelope-title' className='card-title'>Envelopes</h2>
          <p className='text-sm text-muted'>Group categories under one monthly amount. Optional: turn it off any time and your envelopes stay saved.</p>
        </div>
        <button type='button' role='switch' aria-checked={on} aria-label='Envelope budgeting' disabled={busy} onClick={toggle} className='btn shrink-0'>
          {on ? 'On' : 'Off'}
        </button>
      </div>
      {err && !draft && <p className='text-sm text-bad'>{err}</p>}
      {!on && <p className='text-sm text-muted'>Envelopes are off. Your budgets work as before.</p>}
      {on && (
        <>
          {draft ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save(draft);
              }}
              className='rounded-2xl border border-line p-4 space-y-4'
            >
              <div className='grid gap-3 md:grid-cols-2'>
                <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder='e.g. Eating out' aria-label='Envelope name' maxLength={40} className='select' />
                <label className='flex items-center border border-line rounded-xl px-3.5 py-2.5 bg-surface focus-within:border-ink'>
                  <span className='text-sm text-muted'>{symbol}</span>
                  <input
                    inputMode='numeric'
                    value={draft.amount}
                    onChange={(e) => setDraft({ ...draft, amount: e.target.value.replace(/[^0-9.]/g, '') })}
                    placeholder='0'
                    aria-label='Monthly amount'
                    className='w-full ml-1 text-sm tabular outline-none bg-transparent'
                  />
                  <span className='text-sm text-muted'>/mo</span>
                </label>
              </div>
              <div className='flex flex-wrap gap-2' role='radiogroup' aria-label='Unspent money'>
                {([['reset', 'Reset each month'], ['carry', 'Carry over']] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type='button'
                    role='radio'
                    aria-checked={draft.rollover === value}
                    onClick={() => setDraft({ ...draft, rollover: value })}
                    className={`pill-tab !py-1 !px-3 ${draft.rollover === value ? 'pill-tab-active' : ''}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className='text-xs text-muted'>Carry over moves unspent money, or an overspend, into the next month. Reset starts each month at the full amount.</p>
              <div>
                <div className='text-sm text-muted mb-2'>Categories</div>
                <ul className='grid md:grid-cols-2 gap-x-6'>
                  {cats.map((c) => {
                    const other = owner(c.id);
                    const picked = draft.categoryIds.includes(c.id);
                    return (
                      <li key={c.id}>
                        <label className='flex items-center gap-3 py-2 border-b border-line cursor-pointer'>
                          <input type='checkbox' checked={picked} onChange={() => toggleCat(c.id)} className='size-4 shrink-0 accent-[var(--color-ink)]' />
                          <CategoryIcon icon={c.icon} color={c.color} size={26} />
                          <span className='flex-1 min-w-0 truncate text-sm'>{c.label}</span>
                          {other && !picked && <span className='text-xs text-muted truncate'>in {other}</span>}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
              {err && <p className='text-sm text-bad'>{err}</p>}
              <div className='flex flex-wrap items-center gap-2'>
                <button type='submit' disabled={busy} className='btn-primary'>
                  {busy ? 'Saving...' : 'Save envelope'}
                </button>
                <button type='button' onClick={cancel} className='btn'>
                  Cancel
                </button>
                <span className='flex-1' />
                {draft.id &&
                  (confirm ? (
                    <button type='button' disabled={busy} onClick={() => remove(draft.id)} className='btn text-bad'>
                      Confirm delete
                    </button>
                  ) : (
                    <button type='button' onClick={() => setConfirm(true)} className='btn text-muted inline-flex items-center gap-1.5'>
                      <Trash2 size={15} /> Delete
                    </button>
                  ))}
              </div>
            </form>
          ) : (
            <button type='button' onClick={() => setDraft({ id: '', name: '', amount: '', rollover: 'carry', categoryIds: [] })} className='btn inline-flex items-center gap-1.5'>
              <Plus size={15} /> New envelope
            </button>
          )}

          {envelopes.length ? (
            <ul>
              {envelopes.map((e) => {
                const budget = e.amount + e.carried;
                const t = tone(e.spent, budget);
                const names = e.categoryIds.map(catName).filter(Boolean).join(' · ');
                return (
                  <li key={e.id} className='py-4 border-b border-line last:border-0 space-y-2'>
                    <div className='flex items-center gap-3'>
                      <div className='flex-1 min-w-0'>
                        <div className='font-medium truncate'>{e.name}</div>
                        <div className='text-xs text-muted truncate'>
                          {names || 'No categories'} · {e.rollover === 'carry' ? 'Unspent carries over' : 'Resets each month'}
                        </div>
                      </div>
                      <div className='text-right tabular shrink-0'>
                        <div className='text-sm'>
                          <span className='font-medium'>{money0(e.spent)}</span>
                          <span className='text-muted'> / {money0(budget)}</span>
                        </div>
                        <div className={`text-xs ${t === 'over' ? 'text-bad' : 'text-muted'}`}>
                          {e.left >= 0 ? `${money0(e.left)} left` : `${money0(-e.left)} over`}
                        </div>
                      </div>
                      <button type='button' onClick={() => startEdit(e)} aria-label={`Edit ${e.name}`} className='size-8 grid place-items-center rounded-full text-muted hover:bg-[var(--hover-strong)] shrink-0'>
                        <Pencil size={15} />
                      </button>
                    </div>
                    <Bar used={budget > 0 ? Math.max(0, e.spent / budget) : 1} tone={t} color='var(--chart)' />
                  </li>
                );
              })}
            </ul>
          ) : (
            !draft && <p className='text-sm text-muted'>No envelopes yet. Turn envelopes on to start with the starter set, or make your own.</p>
          )}
        </>
      )}
    </section>
  );
}
