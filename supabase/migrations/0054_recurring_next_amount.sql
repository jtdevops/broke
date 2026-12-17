-- One-off override for a recurring row's next occurrence only: the amount applies on next_amount_date
-- (the row's next_date when it was saved) and stops applying once that payment posts or next_date moves on.
alter table recurring add column if not exists next_amount numeric;
alter table recurring add column if not exists next_amount_date date;
