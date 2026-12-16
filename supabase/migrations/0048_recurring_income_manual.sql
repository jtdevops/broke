-- A repeating row's income flag can be set by hand on the Recurring page. Remember that it was set by hand so
-- the finder keeps updating the numbers without flipping the flag back on the next sync.
alter table public.recurring add column if not exists is_income_manual boolean not null default false;
grant update (is_income, is_income_manual) on public.recurring to authenticated;
