-- SimpleFIN account picker: the bank accounts the user chose not to add. Sync skips them.
alter table public.plaid_items add column if not exists skip_accounts text[] not null default '{}';
