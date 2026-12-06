-- Optional bill cut-off day of month (1–31). When set, Activity can show a Period
-- column that resets on that day each month. Not account-type specific.
alter table public.accounts add column if not exists bill_cutoff_day smallint
  check (bill_cutoff_day is null or (bill_cutoff_day >= 1 and bill_cutoff_day <= 31));
grant update (bill_cutoff_day) on public.accounts to authenticated;
