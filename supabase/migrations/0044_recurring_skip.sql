-- A stretch with no payment: property taxes that skip December, a promo pause, a payment holiday. The row keeps
-- landing on its dates for display, but nothing inside the window is counted, and it resumes by itself after it.
alter table public.recurring add column if not exists skip_from date;
alter table public.recurring add column if not exists skip_to date;
grant select, insert, update, delete on public.recurring to authenticated;
