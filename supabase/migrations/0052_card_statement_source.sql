-- Where a statement came from: entered by hand, or worked out from a past card payment that settled it.
-- A manual entry is never overwritten by the automatic pass; a payment-derived one is refreshed when the
-- bank adds or changes payments, so a synced history keeps reconciling itself.
alter table public.card_statements add column if not exists source text not null default 'manual';
alter table public.card_statements add column if not exists source_txn_id uuid references public.transactions(id) on delete set null;
create index if not exists card_statements_account_period on public.card_statements (account_id, period_start, period_end);
