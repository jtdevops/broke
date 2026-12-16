-- A user's own order for accounts inside their group on the Accounts page. Null means not set and sorts by name.
alter table public.accounts add column if not exists sort_order integer;
grant update (sort_order) on public.accounts to authenticated;
