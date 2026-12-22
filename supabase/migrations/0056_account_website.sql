-- Optional bank/broker website for each account, so the account row can open the bank login to download a statement.
alter table accounts add column if not exists website_url text;
