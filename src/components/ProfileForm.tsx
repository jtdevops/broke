"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAssistant } from "@/components/Assistant";
import { CountryField } from "@/components/CountryPicker";
import { Dropdown } from "@/components/Dropdown";
import { GoalPicker } from "@/components/GoalPicker";
import { countryOf } from "@/lib/countries";
import { BANDS } from "@/lib/credit";
import { useMoney } from "@/components/Money";
import { createClient, updateMeta } from "@/utils/supabase/client";
import { profileFields, validGoalPlan, type GoalPlan } from "@/lib/advice";
import { extraEnded, type Extra, type Reserve, type Transfer } from "@/lib/insights";

// When the savings transfer leaves, and the weekdays it can land on (0 = Sunday).
const TIMINGS = [
  { value: "payday", label: "On payday" },
  { value: "days", label: "A set number of days after payday" },
  { value: "weekday", label: "A weekday after payday" },
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((label, i) => ({ value: String(i), label }));


export type Profile = {
  country?: string; currency?: string; // ISO codes; no country = US (countryOf)
  state?: string; // the country's region (regionLabel): a US state code, else what the user typed
  filing?: string; income?: string; age?: string; work?: string;
  match?: string; health?: string; hsaCover?: string; dependents?: string; risk?: string; goals?: string[]; notes?: string;
  goalPlans?: GoalPlan[]; // a target for each goal in TARGET_GOALS that has one
  alsoBanksIn?: string[]; // countries besides their own: only "NZ" changes anything today (wantsAkahu)
  credit?: string; creditAsOf?: string; // a credit.ts Band and a "YYYY-MM" month
  pay?: { amount: number; every: string }; // take-home pay per check; every: a Plaid frequency (WEEKLY ... MONTHLY)
  reserve?: Reserve; // savings set aside outside the app, reserved in safe to spend
  onboarding?: string; // the first-run step to resume at (Onboarding.tsx); absent or "done" = finished
};

// Stored as the 2-letter code (what the model sees), shown as the full name so search works.
const STATES = Object.entries({
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware",
  DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
}).map(([value, label]) => ({ value, label }));
export const PLAN_PROMPT =
  "Using my money profile and my last 90 days of transactions, give me my top 5 money moves to optimize taxes, tax-advantaged retirement accounts and savings under my country's rules. For each: what to do, why it fits me, and roughly how much it could save or grow.";

export function ProfileForm({ initial }: { initial: Profile }) {
  const router = useRouter();
  const { ask } = useAssistant();
  const { money0 } = useMoney();
  const [p, setP] = useState<Profile>(initial);
  const [saved, setSaved] = useState(false);
  const set = (k: keyof Profile, v: string | string[]) => {
    setP({ ...p, [k]: v });
    setSaved(false);
  };

  // Savings set aside outside the app: a transfer each pay, and an extra that runs until the reset.
  const setReserve = (patch: Partial<Reserve>) => { setP({ ...p, reserve: { ...p.reserve, ...patch } }); setSaved(false); };
  const transfer: Transfer = p.reserve?.transfer ?? { amount: 0, timing: 'payday' };
  const today = new Date().toISOString().slice(0, 10);
  const extra: Extra = p.reserve?.extra ?? { amount: 0, enabled: false };
  // Resets to 0 at the Jan 1 after it started; then it is off until the user turns it on again.
  const ended = extraEnded(extra, today);
  const extraActive = !!extra.enabled && !!extra.from && !ended;
  const reserveOn = !!p.reserve?.on; // opt-in, like envelopes: off by default
  const resetOf = (from: string) => `${Number(from.slice(0, 4)) + 1}-01-01`;

  // Only whole targets are saved, and only for goals still picked.
  async function save() {
    const goalPlans = (p.goalPlans ?? []).filter((g) => p.goals?.includes(g.goal)).map(validGoalPlan).filter((g): g is GoalPlan => !!g);
    const { error } = await updateMeta(createClient(), { data: { profile: { ...p, goalPlans } } });
    if (!error) {
      setSaved(true);
      router.refresh();
    }
    return !error;
  }

  const country = countryOf(p.country);
  const region = country.regionLabel;
  const FIELDS = profileFields(p.country); // only the questions that apply in this country
  const filled = [p.country, ...(region ? [p.state] : []), ...FIELDS.map((f) => p[f.key]), p.credit].filter(Boolean).length;
  const total = FIELDS.length + 2 + (region ? 1 : 0);

  return (
    <div className="space-y-6">
      <section id="profile" className="card p-6 space-y-5 scroll-mt-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="card-title">Your money profile</div>
            <p className="text-sm text-muted mt-1">broke AI uses this with your transactions to tailor ideas. Only you can see it.</p>
          </div>
          <span className="text-xs text-muted tabular whitespace-nowrap">{filled}/{total} answered</span>
        </div>
        <div className="h-1.5 bg-canvas rounded-full overflow-hidden">
          <div className="h-full bg-brand rounded-full transition-all" style={{ width: `${(filled / total) * 100}%` }} />
        </div>

        <div className="grid gap-4 @2xl:grid-cols-2">
          <Field label="Country">
            <CountryField
              country={p.country ?? ""}
              currency={p.currency}
              // A US state code means nothing elsewhere, so the region clears when the country changes.
              onChange={(c, currency) => { setP({ ...p, country: c, currency, state: c === p.country ? p.state : undefined }); setSaved(false); }}
            />
            {country.code !== "NZ" && (
              <label className="flex items-center gap-2.5 text-sm text-muted cursor-pointer pt-1">
                <input type="checkbox" checked={!!p.alsoBanksIn?.includes("NZ")} onChange={(e) => set("alsoBanksIn", e.target.checked ? ["NZ"] : [])} className="size-4 shrink-0 accent-[var(--color-ink)]" />
                I also have banks in New Zealand
              </label>
            )}
          </Field>
          {region && (
            <Field label={`${region} you live in`}>
              {country.code === "US" ? (
                <Dropdown label="State" value={p.state ?? ""} options={STATES} onChange={(v) => set("state", v)} placeholder="Choose a state" searchable />
              ) : (
                <input value={p.state ?? ""} onChange={(e) => set("state", e.target.value)} aria-label={region} placeholder={`Your ${region.toLowerCase()}`} className="select" />
              )}
            </Field>
          )}
          {FIELDS.map((f) => (
            <Field key={f.key} label={f.label}>
              <Dropdown label={f.label} value={(p[f.key] as string) ?? ""} options={f.options} onChange={(v) => set(f.key, v)} placeholder="Choose one" />
            </Field>
          ))}
          <Field label="Credit range">
            <Dropdown label="Credit range" value={p.credit ?? ""} options={BANDS} onChange={(v) => set("credit", v)} placeholder="Choose one" />
          </Field>
          <Field label="Last checked (optional)">
            <input type="month" value={p.creditAsOf ?? ""} max={new Date().toISOString().slice(0, 7)} onChange={(e) => set("creditAsOf", e.target.value)} aria-label="Credit range last checked" className="select" />
          </Field>
        </div>
        <p className="text-xs text-muted -mt-2">Your credit range picks which cards fit you on the Cards page.</p>

        <Field label="Goals">
          <GoalPicker goals={p.goals ?? []} plans={p.goalPlans ?? []} onChange={(goals, goalPlans) => { setP({ ...p, goals, goalPlans: goalPlans as GoalPlan[] }); setSaved(false); }} />
        </Field>

        <Field label='Savings set aside outside the app (optional)'>
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <p className='text-sm text-muted'>Money that leaves your account for savings. Off until you turn it on. Safe to spend and projections only change while it is on.</p>
            <button type='button' role='switch' aria-checked={!!p.reserve?.on} aria-label='Savings set aside' onClick={() => setReserve({ on: !p.reserve?.on })} className='btn shrink-0'>
              {p.reserve?.on ? 'On' : 'Off'}
            </button>
          </div>
        </Field>

        {reserveOn && (
          <>
            <Field label='Savings transfer each pay'>
              <div className='grid gap-3 @2xl:grid-cols-2'>
                <input type='number' min='0' value={transfer.amount || ''} onChange={(e) => setReserve({ transfer: { ...transfer, amount: Number(e.target.value) || 0 } })} aria-label='Savings transfer amount' placeholder='Amount, e.g. 1000' className='select' />
                <Dropdown label='When it leaves' value={transfer.timing} options={TIMINGS} onChange={(v) => setReserve({ transfer: { ...transfer, timing: v as Transfer['timing'] } })} placeholder='Choose one' />
                {transfer.timing === 'days' && (
                  <input type='number' min='0' value={transfer.days ?? ''} onChange={(e) => setReserve({ transfer: { ...transfer, days: Number(e.target.value) || 0 } })} aria-label='Days after payday' placeholder='Days after payday' className='select' />
                )}
                {transfer.timing === 'weekday' && (
                  <Dropdown label='Weekday' value={transfer.weekday == null ? '' : String(transfer.weekday)} options={WEEKDAYS} onChange={(v) => setReserve({ transfer: { ...transfer, weekday: Number(v) } })} placeholder='Choose a day' />
                )}
              </div>
            </Field>

            <Field label='Extra set aside each pay (optional)'>
              <div className='grid gap-3 @2xl:grid-cols-2'>
                <input type='number' min='0' value={extra.amount || ''} onChange={(e) => setReserve({ extra: { ...extra, amount: Number(e.target.value) || 0 } })} aria-label='Extra amount each pay' placeholder='Amount each pay' className='select' />
                <input type='date' value={extra.from ?? ''} onChange={(e) => setReserve({ extra: { ...extra, from: e.target.value || null } })} aria-label='Extra starts' className='select' />
                <input type='date' value={extra.until ?? ''} min={extra.from ?? undefined} onChange={(e) => setReserve({ extra: { ...extra, until: e.target.value || null } })} aria-label='Extra stops' title='Last day it is set aside (empty = Jan 1 reset)' className='select' />
              </div>
              <label className='flex items-center gap-2.5 text-sm cursor-pointer'>
                <input type='checkbox' checked={extraActive} onChange={(e) => setReserve({ extra: { ...extra, enabled: e.target.checked, from: e.target.checked ? today : extra.from } })} className='size-4 shrink-0 accent-[var(--color-ink)]' />
                Set aside on each pay
              </label>
              <p className='text-xs text-muted'>{extraActive ? `On until ${extra.until || resetOf(extra.from!)}, then it turns off.` : ended ? 'Reset to 0 on Jan 1. Turn it on again to set aside for the new year.' : 'Off. Turn on to set aside each pay.'}</p>
        </Field>
        </>
        )}


        <Field label="Anything else (optional)">
          <textarea
            value={p.notes ?? ""}
            onChange={(e) => set("notes", e.target.value)}
            rows={2}
            aria-label="Anything else"
            placeholder={`e.g. I have ${money0(8000)} in a savings account at 0.5% and freelance income on the side`}
            className="w-full bg-surface border border-line rounded-2xl px-4 py-3 text-sm outline-none focus:border-ink"
          />
        </Field>

        <div className="flex flex-wrap items-center gap-3">
          <button onClick={save} className="btn">{saved ? "Saved" : "Save profile"}</button>
          <button
            onClick={async () => {
              if (await save()) ask(PLAN_PROMPT);
            }}
            className="btn-primary"
          >
            Get my money moves
          </button>
        </div>
      </section>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      {children}
    </div>
  );
}
