-- A fourth kind of category: money paid back for something already spent. Like a transfer it counts as neither
-- spending nor income, but unlike a transfer it can be paired with the charge it repays (see 0045).
alter table public.categories drop constraint if exists categories_kind_check;
alter table public.categories add constraint categories_kind_check
  check (kind = any (array['spend'::text, 'income'::text, 'transfer'::text, 'refund'::text]));

insert into public.categories (user_id, key, label, kind, color, icon)
select null, 'REFUND', 'Refunds & reimbursements', 'refund', '#34C759', 'refund'
where not exists (select 1 from public.categories where user_id is null and key = 'REFUND');
