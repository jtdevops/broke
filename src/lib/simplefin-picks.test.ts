// Run: node src/lib/simplefin-picks.test.ts
import assert from 'node:assert/strict';
import { checkChoices, simplefinRawId, skipIds, suggestTargets } from './simplefin-picks.ts';

assert.equal(simplefinRawId('simplefin:f17a9587b001da1b:Demo Checking'), 'Demo Checking');
assert.equal(simplefinRawId('simplefin:0123456789abcdef:acct:with:colons'), 'acct:with:colons');

// A kept account with the same SimpleFIN id is suggested; a different id is 'new'.
const kept = [{ uuid: 'u1', plaid_account_id: 'simplefin:oldref0000000000:A1' }, { uuid: 'u2', plaid_account_id: null }];
assert.deepEqual(suggestTargets([{ id: 'A1' }, { id: 'B2' }], kept).map((x) => x.suggested), ['u1', 'new']);

assert.equal(checkChoices([{ id: 'A1', target: 'u1' }, { id: 'B2', target: 'new' }], ['A1', 'B2'], ['u1', 'u2']), null);
assert.match(checkChoices([{ id: 'A1', target: 'u1' }, { id: 'B2', target: 'u1' }], ['A1', 'B2'], ['u1']) ?? '', /one bank account/);
assert.match(checkChoices([{ id: 'A1', target: 'new' }], ['A1', 'B2'], []) ?? '', /every bank account/);
assert.ok(checkChoices([{ id: 'A1', target: 'nope' }], ['A1'], []));
assert.ok(checkChoices([{ id: 'Z', target: 'new' }], ['A1'], []));
assert.ok(checkChoices([{ id: 'A1', target: 'new' }, { id: 'A1', target: 'skip' }], ['A1'], []));
assert.deepEqual(skipIds([{ id: 'A1', target: 'skip' }, { id: 'B2', target: 'new' }]), ['A1']);

console.log('simplefin-picks: ok');
