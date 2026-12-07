-- An account's currency, set from the Accounts page. Null means the home currency, which is what a
-- bank feed leaves when it sends no code, and what a hand-added account uses. It decides how that
-- account's balances and transactions convert into the home currency.
grant update (currency) on public.accounts to authenticated;
