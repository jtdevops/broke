-- Per-recurring-stream payments the user ignores when deciding the recurring amount. The current amount is
-- the latest payment that is not ignored; ignoring the latest falls back to the previous one.
create table if not exists public.recurring_amount_ignores (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  recurring_id uuid not null references public.recurring(id) on delete cascade,
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  primary key (recurring_id, transaction_id)
);
alter table public.recurring_amount_ignores enable row level security;
create policy "own recurring amount ignores" on public.recurring_amount_ignores
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.recurring_amount_ignores to authenticated;
