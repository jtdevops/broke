-- A reimbursement is money back for something already paid: an insurer paying a claim, a shop refunding a return.
-- Both sides are marked so neither counts: the charge stops being spending and the credit stops being income, which
-- is what makes a claim read as net zero instead of a cost plus a wage.
alter table public.transactions add column if not exists refund_pair_id uuid;
create index if not exists transactions_refund_pair_idx on public.transactions (refund_pair_id) where refund_pair_id is not null;

-- Same function as 0014, with refunded rows left out of both sides. Everything else is unchanged.
create or replace function public.money_rows(start_date date, end_date date default null)
returns table (date date, category_id uuid, spend numeric, income numeric)
language sql stable
set search_path to ''
as $$
  with b as (
    select (select id from public.categories where user_id is null and key = 'OTHER') as other,
           (select id from public.categories where user_id is null and key = 'INCOME') as income,
           public.home_currency() as home
  ), r as (
    select t.date, t.amount * public.fx(coalesce(t.currency, a.currency, b.home), b.home, t.date) as amount,
      coalesce(t.category_id, case when t.amount > 0 then b.other else b.income end) as category_id,
      not t.ignored and a.included and t.refund_pair_id is null as counted,
      coalesce(c.kind, case when t.amount > 0 then 'spend' else 'income' end) as kind
    from public.transactions t
    join public.accounts a on a.id = t.account_id
    left join public.categories c on c.id = t.category_id
    cross join b
    where t.user_id = (select auth.uid()) and t.date >= start_date and (end_date is null or t.date <= end_date)
  )
  select date, category_id,
    case when counted and kind = 'spend' and amount > 0 then amount else 0 end,
    case when counted and kind = 'income' and amount is not null then -amount else 0 end
  from r
$$;
