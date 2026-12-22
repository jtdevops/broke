-- Set a manual account's displayed balance directly. Manual balances are computed as opening + net transactions,
-- so store the opening balance that makes the chosen current balance come out right.
create or replace function public.set_manual_account_balance(p_account uuid, p_balance numeric)
returns numeric
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_type text;
  v_manual boolean;
  v_sum numeric;
  v_open numeric;
begin
  if v_user is null then raise exception 'Not signed in'; end if;
  select type, manual into v_type, v_manual from public.accounts where id = p_account and user_id = v_user;
  if not found then raise exception 'Account not found'; end if;
  if not coalesce(v_manual, false) then raise exception 'Only manual accounts can have their balance set here'; end if;
  select coalesce(sum(amount), 0) into v_sum from public.transactions where account_id = p_account and user_id = v_user;
  v_open := round(p_balance - (case when v_type in ('credit', 'loan') then 1 else -1 end) * v_sum, 2);
  update public.accounts set current_balance = v_open where id = p_account and user_id = v_user;
  return round(p_balance, 2);
end;
$$;
grant execute on function public.set_manual_account_balance(uuid, numeric) to authenticated;
