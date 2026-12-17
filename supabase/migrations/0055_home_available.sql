-- Available-balance twin of home_balance: the bank's available balance when it gives one (in home currency),
-- else the posted/computed balance. Used so Checking forecast starts from the same spendable figure as safe-to-spend.
create or replace function public.home_available(public.accounts) returns numeric
language sql stable set search_path = '' as $$
  select coalesce($1.available_balance, public.balance($1)) * public.fx(coalesce($1.currency, public.home_currency()), public.home_currency(), current_date)
$$;

revoke execute on function public.home_available(public.accounts) from public, anon;
grant execute on function public.home_available(public.accounts) to authenticated;
