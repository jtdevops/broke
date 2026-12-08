-- A repeating row can stop on a known date: a temporary top-up, a promo, a subscription you cancelled.
-- The row stays (so its history and links survive) but nothing after `ends_on` counts.
alter table public.recurring add column if not exists ends_on date;
grant select, insert, update, delete on public.recurring to authenticated;
