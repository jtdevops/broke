// Run: node src/lib/providers/simplefin.test.ts
import assert from 'node:assert/strict';
import { claimAccessUrl, claimUrlFrom, simplefinAccount, simplefinAccountList, simplefinData, simplefinTxn } from './simplefin.ts';

const day = 864e5;
const posted = 1788595200;
const token = Buffer.from('https://beta-bridge.simplefin.org/simplefin/claim/ABC').toString('base64');
assert.equal(claimUrlFrom(token), 'https://beta-bridge.simplefin.org/simplefin/claim/ABC');
assert.throws(() => claimUrlFrom(Buffer.from('https://evil.example/claim').toString('base64')), { code: 'SIMPLEFIN_TOKEN' });
assert.throws(() => claimUrlFrom('not a token!'), { code: 'SIMPLEFIN_TOKEN' });

// Money out is negative in SimpleFIN and positive in broke. Pending rows (no posted time) are skipped.
const out = simplefinTxn({ id: 't1', posted, amount: '-25.50', description: 'Fishing bait', payee: 'Shack' }, 'a1')!;
assert.deepEqual([out.amount, out.date, out.account_ref, out.plaid_transaction_id, out.name], [25.5, new Date(posted * 1000).toISOString().slice(0, 10), 'simplefin:a1', 'simplefin:a1:t1', 'Fishing bait']);
assert.equal(simplefinTxn({ id: 't2', posted: 0, amount: '-5' }, 'a1'), null);
assert.equal(simplefinTxn({ id: 't3', posted, amount: '-5', pending: true }, 'a1'), null);
assert.equal(simplefinTxn({ id: 't4', posted, amount: '12.00' }, 'a1')!.amount, -12);

// Cards owe money, so the balance is positive. Holdings mean an investment account.
const visa = simplefinAccount({ id: 'c', name: 'Visa Infinite', balance: '-250.00' }, 'Bank');
assert.deepEqual([visa.type, visa.current_balance], ['credit', 250]);
assert.equal(simplefinAccount({ id: 'i', name: 'RRSP', holdings: [{}] }, 'Bank').type, 'investment');
assert.equal(simplefinAccount({ id: 'k', name: 'Chequing', balance: '10.5' }, 'Bank').type, 'depository');

// Two 90-day windows over 100 days; the same transaction in both windows is kept once. No credentials in any URL.
{
  const calls: string[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push(String(url));
    assert.match(String((init!.headers as Record<string, string>).Authorization), /^Basic /);
    return new Response(JSON.stringify({ accounts: [{ id: 'a1', name: 'Chequing', balance: '10', transactions: [{ id: 't1', posted, amount: '-1' }] }] }));
  }) as typeof fetch;
  const r = await simplefinData('https://user:pw@bridge.simplefin.org/simplefin', new Date(Date.now() - 100 * day).toISOString(), f);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => !c.includes('user:pw') && !c.includes('@')));
  assert.equal(r.accounts.length, 1);
  assert.equal(r.txns.length, 1);
}

{
  const f = (async () => new Response('https://u:p@bridge.simplefin.org/simplefin/accounts')) as typeof fetch;
  assert.equal(await claimAccessUrl(token, f), 'https://u:p@bridge.simplefin.org/simplefin/accounts');
}

// The account list for the picker: balances-only, no transactions, credentials only in the Basic header.
{
  const seen: string[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    seen.push(String(url));
    assert.match(String((init!.headers as Record<string, string>).Authorization), /^Basic /);
    return new Response(JSON.stringify({ accounts: [{ id: 'a1', name: 'Chequing', balance: '10.5', currency: 'USD', org: { name: 'Bank' } }] }));
  }) as typeof fetch;
  const list = await simplefinAccountList('https://user:pw@bridge.simplefin.org/simplefin', f);
  assert.match(seen[0], /balances-only=1/);
  assert.ok(!seen[0].includes('user:pw') && !seen[0].includes('@'));
  assert.deepEqual(list, [{ id: 'a1', name: 'Chequing', org: 'Bank', balance: 10.5, currency: 'USD' }]);
}

console.log('simplefin: ok');
