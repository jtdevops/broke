-- Mark a recurring bill's current cycle as paid early, with the date it was actually paid.
alter table recurring add column if not exists paid_cycle date;
alter table recurring add column if not exists paid_on date;
