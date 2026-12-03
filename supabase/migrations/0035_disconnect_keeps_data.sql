-- Disconnect keeps a bank's accounts and transactions. The connection row goes (with its access token), and each of its
-- accounts becomes a manual account: still shown, editable, deletable, and open to file imports. Its balance is set so it
-- still reads as the bank's last balance (a manual balance is the starting figure less what went out; credit and loans add).
create or replace function public.disconnect_item(p_item uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.accounts a set
    current_balance = coalesce(a.current_balance, 0)
      + case when a.type in ('credit', 'loan') then -1 else 1 end
        * coalesce((select sum(t.amount) from public.transactions t where t.account_id = a.id), 0),
    manual = true,
    item_id = null
  where a.item_id = p_item;
  delete from public.plaid_items where id = p_item;
end;
$$;

revoke execute on function public.disconnect_item(uuid) from public, anon, authenticated;
grant execute on function public.disconnect_item(uuid) to service_role;
