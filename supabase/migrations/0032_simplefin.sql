-- SimpleFIN Bridge (simplefin.org): a Setup Token is claimed once for an Access URL, stored in access_token like the other feeds.
alter table public.plaid_items drop constraint if exists plaid_items_provider;
alter table public.plaid_items add constraint plaid_items_provider check (provider in ('plaid', 'akahu', 'enablebanking', 'basiq', 'belvo', 'simplefin'));
