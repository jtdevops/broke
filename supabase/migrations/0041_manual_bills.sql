-- A bill you add yourself lives in recurring with plaid_stream_id 'manual:<uuid>' and status 'MANUAL'.
-- A sync only ever writes 'broke:' and bank ids, so it never touches one: no tombstone, no overwrite.
-- The browser writes these, so the columns it needs are granted. RLS still limits every row to its owner.
grant insert (user_id, plaid_stream_id, account_id, merchant_name, frequency, average_amount,
  last_amount, last_date, next_date, is_income, active, status, category_id, pays_account_id)
  on public.recurring to authenticated;
grant update (merchant_name, frequency, average_amount, last_amount, last_date, next_date, is_income, status, logo_url)
  on public.recurring to authenticated;
grant delete on public.recurring to authenticated;
