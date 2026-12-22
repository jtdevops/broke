# broke

See where your money goes, get a plan for it, and ask your own AI about it. Your bank data stays in your own database.

Next.js 15, Supabase, Plaid. Free to run. AI uses the app you already pay for, with no API keys.

## What this fork adds

This fork builds on [nextwork-projects/broke](https://github.com/nextwork-projects/broke). Every money feature is optional and off until you turn it on. Database changes are migrations 0032 to 0058, and they apply on start.

### Pay cycle and forecasting

- **Pay cycle page** (`/cycle`, first tab under Plan): your pay periods ahead, the bills and transfers in each, and the bank balance you will be left with on each date, positive or negative, with the lowest point. No advice to move money from savings.
- **Weekly checking forecast:** calendar weeks (numbered 1 to 52), with a week start, account and 2 to 8 weeks you choose. Each week shows its net change and turns red if it dipped below zero.
- **Running balances** after every row in the checking forecast and Pay to pay, with negative balances highlighted. A toggle hides them.
- **Monthly checking view** of past and coming transactions.
- Figures start from the bank's posted balance, never the available balance, so an overdraft limit never counts as money you have. Anything that already posted today is in today's balance and is not counted twice.
- **Savings reserves** (optional): set aside a savings transfer each pay, on payday, a set number of days after, or a weekday after. Safe to spend and the forecast both honour it.

### Recurring bills and income

- **Add bills yourself** for charges a feed never repeats, including money coming in. A bill can have a last payment date, or skip a stretch (a payment holiday, a promo pause) and resume by itself.
- **Mark a transaction as recurring** from Activity, and keep a bill the finder stopped seeing.
- **Amounts follow the latest payment** for vendor bills. You can ignore a month that was unusual, set a one-time amount for any of the next 8 payments, skip the next one, or mark one paid. Fixed transfers keep their own amount.
- **Smarter detection:** the expected amount is the median charge, so one big one-off does not set it for a year. Stale and duplicate streams are dropped, one-off Interac e-Transfers are left out, and two lines on one merchant (two phone plans) can be split by amount or day.
- **Edit a repeating row's category and income flag**, with Save and Discard.
- **Savings transfers** between your own accounts are found by their two legs and their rhythm, and can be tracked as a row so nothing is counted twice.
- **Refund pairing:** a refund or claim payment is matched to the charge it pays back, so neither counts as spending or income.

### Credit cards

- **Link a card bill to its card.** The payment amount comes from the card's closed statement, set by a bill cut-off day on the account.
- **Open statement estimate:** the payment after that is the open statement's charges so far plus recurring card charges due before the cut-off.
- **Enter a statement balance** by hand. broke reconciles it against the card's transactions, including ones that posted a day either side of the period.
- **Billing periods page** for each card, with every period's transactions adding up to the statement.
- Card charges are not counted as money leaving the bank. The card bill is.

### Accounts

- **SimpleFIN** bank feed, with a picker to add, attach or skip each account.
- **Disconnect keeps your data:** accounts and transactions stay as manual accounts under the bank's name.
- **Edit an account:** rename it, set checking, savings or money market, set its currency, set a bill cut-off day, and reorder accounts within a group. A subtype you choose is never overwritten by a sync.
- **Manual balances:** edit or reset a manual account's current balance.
- **Bank website shortcut** and an **Upload transactions** link on each account.
- **Import history into a synced account**, for transactions older than the bank feed. Sync skips anything the import already holds.
- Net worth now handles debts stored as negative balances.

### Activity, rules and budgets

- **Running balance** column when you filter to one account, and a **Period** column that resets on the card's cut-off day.
- **Show 50 more** adds rows in place, without a reload.
- **Regex rules:** write `/pattern/flags` to match a name. Rules can rename, recategorise, tag and ignore, with a preview of past matches.
- **Envelope budgeting** (optional), with carry-over or reset each month and starter envelopes.
- Recurring badges on Activity and card billing rows show the amount the bill now expects.

### Data, AI and layout

- **Export and import** everything from Settings, Database: all your tables, settings and bank connections in one file. Import replaces what is there.
- **Raw bank data** (optional, off by default): save each sync's raw response for debugging.
- **Cursor** as an AI provider, alongside the others. It goes through the same privacy gate.
- OpenRouter sign-in works behind Docker and reverse proxies.
- Phone layout fixes across Activity, Spending, Accounts and Pay cycle, and a collapsible desktop sidebar.

## Run it on your computer

The easiest way. Needs [Node.js](https://nodejs.org) and [git](https://git-scm.com/downloads). On Mac or Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/nextwork-projects/broke/main/install.sh | sh
```

This puts broke in `~/broke` and opens a setup page. Paste in your keys there, one step at a time:

1. **Supabase** (free): your database and sign-in.
2. **Plaid** (free for test banks): your bank connection.
3. **AI** (optional): broke finds Claude Code, Codex, Gemini CLI, opencode or a local model on your computer. Or connect OpenRouter in one click.

To start it again: open a new Terminal window and type `broke`.

On Windows: `git clone https://github.com/nextwork-projects/broke`, then `npm run app` in that folder.

## Put it online

Use it from your phone, on a site only you own.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fnextwork-projects%2Fbroke&project-name=broke&repository-name=broke&env=NEXT_PUBLIC_SUPABASE_URL%2CNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY%2CSUPABASE_SERVICE_ROLE_KEY%2CSUPABASE_DB_URL%2CPLAID_CLIENT_ID%2CPLAID_SECRET%2CPLAID_ENV&envDescription=Your+Supabase+project+and+Plaid+keys.+Only+your+copy+of+broke+sees+them.&envLink=https%3A%2F%2Fgithub.com%2Fnextwork-projects%2Fbroke%23put-it-online&envDefaults=%7B%22PLAID_ENV%22%3A%22sandbox%22%7D)

1. Create a free [Supabase](https://supabase.com/dashboard/new) project and get [Plaid keys](https://dashboard.plaid.com/developers/keys).
2. Press the button and paste them in. `SUPABASE_DB_URL` is under Supabase, Connect, Session pooler. broke creates its tables as it builds.
3. Open your new site. It shows one step to do in Supabase before your first sign-in.
4. Sign in once, then turn off "Allow new users to sign up" under Authentication, Sign In / Providers, so nobody else can use your copy.

**AI on an online copy:** connect OpenRouter in one click. Or, to use your Claude or opencode plan, press **Connect my computer** on Connect your AI and run the command it gives you. Your AI login stays on your computer. AI answers while that command is running.

## Improve it

broke is yours to change. Open the folder and tell your AI app what you want:

```bash
cd ~/broke && claude
```

`CLAUDE.md` tells it the privacy rules. Run `npm run dev` to see changes as they happen. On an online copy, `git push` publishes them.

**Get the latest broke:** it updates itself each time you start it (`broke`, or the install command), as long as you haven't changed its code. With your own changes, run `npm run update`. To turn auto-update off, start it with `BROKE_NO_AUTO_UPDATE=1`. On an online copy there's nothing to install: in your GitHub repo open Actions, Update broke, Run workflow, and Vercel rebuilds your site. Your changes stay either way.

If you make something others would want, send a pull request.

## Banks

**Banks in other countries (all optional, keys on the Setup page):** Plaid (US, Canada), Akahu (New Zealand), Enable Banking (UK, Europe), Basiq (Australia), Belvo (Brazil). Each shows only for that country. Enable Banking, Basiq and Belvo are built from their public docs and tested against stand-ins, so test against the vendor's sandbox before relying on them. Anywhere else, people import a CSV, OFX, QIF or PDF statement.

In test mode, press **Use a test bank**, or pick any bank in Plaid Link with username `user_good` and password `pass_good`.

## How AI stays private

Every AI path goes through one gate. A cloud model gets a summary: rounded amounts, names replaced by tokens. Full detail goes only to a local model. You can turn AI off in Settings. Each answer runs with no way to change your data.

## Scripts

- `npm run migrate`: apply database changes now. They also apply on start.
- `node --env-file=.env --env-file-if-exists=.env.local scripts/e2e-sandbox.mjs`: throwaway user, test bank, every page, user deleted.
- `node src/lib/format.test.ts` and `node src/lib/llm/config.test.ts`: unit checks.

## Licence

MIT.
