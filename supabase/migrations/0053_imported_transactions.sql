-- Statement-imported rows are stored with manual = true (the insert policy requires it) but they are not hand-added:
-- mark them so Activity can stop calling them "Added by you" and they are not deletable like a typed-in row.
alter table public.transactions add column if not exists imported boolean not null default false;
grant insert (imported) on public.transactions to authenticated;
-- Existing manual rows all came from statement imports; keep them out of reach of delete.
update public.transactions set imported = true where manual = true;
drop policy if exists "delete manual only" on public.transactions;
create policy "delete manual only" on public.transactions as restrictive for delete to authenticated
  using (manual and not imported);
