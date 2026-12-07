-- The account a recurring payment settles: a card bill paid from checking points at the card.
-- Null means the payment is not linked to another account, and its average is used as before.
-- The amount of a linked payment comes from the card's own statement, not its average.
alter table public.recurring add column if not exists pays_account_id uuid
  references public.accounts(id) on delete set null;
grant update (pays_account_id) on public.recurring to authenticated;
