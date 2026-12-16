-- An actual credit card statement the user enters (period, balance, due date), and the per-transaction
-- include/exclude choices that make the card's transactions add up to that balance.
create table if not exists public.card_statements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  statement_balance numeric not null,
  due_date date,
  note text,
  created_at timestamp with time zone not null default now(),
  unique (account_id, period_start, period_end)
);
alter table public.card_statements enable row level security;
create policy "own statements" on public.card_statements
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.card_statements to authenticated;

-- statement_id + transaction_id: included true means the transaction is on this statement even though its date
-- falls outside the period; false means it is left off even though its date falls inside.
create table if not exists public.card_statement_txns (
  statement_id uuid not null references public.card_statements(id) on delete cascade,
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  included boolean not null,
  primary key (statement_id, transaction_id)
);
alter table public.card_statement_txns enable row level security;
create policy "own statement txns" on public.card_statement_txns
  for all to authenticated
  using (exists (select 1 from public.card_statements s where s.id = statement_id and s.user_id = auth.uid()))
  with check (exists (select 1 from public.card_statements s where s.id = statement_id and s.user_id = auth.uid()));
grant select, insert, update, delete on public.card_statement_txns to authenticated;
