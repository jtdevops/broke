-- Remember which bank a disconnected account came from, so Linked now can show that bank's name.
alter table public.accounts add column if not exists kept_from text;

-- Accounts kept before this migration came from SimpleFIN, the only connector with kept rows so far.
update public.accounts set kept_from = 'SimpleFIN'
  where manual = true and item_id is null and kept_from is null and plaid_account_id like 'simplefin:%';

create or replace function public.disconnect_item(p_item uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.accounts a set
    current_balance = coalesce(a.current_balance, 0)
      + case when a.type in ('credit', 'loan') then -1 else 1 end
        * coalesce((select sum(t.amount) from public.transactions t where t.account_id = a.id), 0),
    manual = true,
    item_id = null,
    kept_from = coalesce((select p.institution_name from public.plaid_items p where p.id = p_item), 'Disconnected bank')
  where a.item_id = p_item;
  delete from public.plaid_items where id = p_item;
end;
$$;

revoke execute on function public.disconnect_item(uuid) from public, anon, authenticated;
grant execute on function public.disconnect_item(uuid) to service_role;
