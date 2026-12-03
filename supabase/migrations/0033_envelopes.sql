-- Envelope budgeting (optional, switched on per user in the app). An envelope holds one or more spending categories.
-- A category is in at most one envelope (the primary key). Switching envelopes off in the app keeps these rows.
create table public.envelopes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  amount numeric not null check (amount >= 0),
  rollover text not null default 'carry' check (rollover in ('carry', 'reset')),
  start_month date not null,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.envelope_categories (
  user_id uuid not null references auth.users on delete cascade,
  category_id uuid not null references public.categories on delete cascade,
  envelope_id uuid not null,
  primary key (user_id, category_id),
  foreign key (envelope_id, user_id) references public.envelopes (id, user_id) on delete cascade
);
create index envelope_categories_envelope on public.envelope_categories (envelope_id);

alter table public.envelopes enable row level security;
alter table public.envelope_categories enable row level security;
create policy own on public.envelopes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.envelope_categories for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.envelopes, public.envelope_categories to authenticated;
grant all on public.envelopes, public.envelope_categories to service_role;
