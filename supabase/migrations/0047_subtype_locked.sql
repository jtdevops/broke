-- A subtype you choose yourself (this is my savings account) must survive a sync: banks report a savings account as
-- checking often enough that the classification would drift back on its own. Locked subtypes are left alone by syncs.
alter table public.accounts add column if not exists subtype_locked boolean not null default false;
grant select, insert, update, delete on public.accounts to authenticated;
