// Pure helpers for the SimpleFIN account picker. No '@/' imports, so simplefin-picks.test.ts runs with plain node.
// A stored SimpleFIN account is plaid_account_id = 'simplefin:<accessRef>:<SimpleFIN account id>'. accessRef is 16 hex
// characters (no colon), so the SimpleFIN account id is everything after the second colon.
export const simplefinRawId = (plaidAccountId: string) => plaidAccountId.split(':').slice(2).join(':');

// What the user chose for one bank account: 'new' adds it, 'skip' leaves it out, anything else is the id of a
// manual account to attach it to (a kept account from an earlier link, or one the user added by hand).
export type Choice = { id: string; target: string };
export type Kept = { uuid: string; plaid_account_id: string | null };

// Default for each bank account: a kept account an earlier link left with the same SimpleFIN id, otherwise 'new'.
export function suggestTargets<A extends { id: string }>(accounts: A[], kept: Kept[]) {
  return accounts.map((a) => {
    const hit = kept.find((k) => k.plaid_account_id && simplefinRawId(k.plaid_account_id) === a.id);
    return { ...a, suggested: hit ? hit.uuid : 'new' };
  });
}

// A reason the choices can't be saved, or null. Every bank account is chosen once, and each manual account takes at most one.
export function checkChoices(choices: Choice[], accountIds: string[], manualIds: string[]): string | null {
  const ids = new Set(accountIds);
  const seen = new Set<string>();
  const attached = new Set<string>();
  for (const c of choices) {
    if (!ids.has(c.id)) return 'That bank account is not part of this connection.';
    if (seen.has(c.id)) return 'Each bank account can be chosen once.';
    seen.add(c.id);
    if (c.target === 'new' || c.target === 'skip') continue;
    if (!manualIds.includes(c.target)) return 'That account can not take a bank account.';
    if (attached.has(c.target)) return 'Each account can take one bank account.';
    attached.add(c.target);
  }
  if (seen.size !== ids.size) return 'Choose what to do with every bank account.';
  return null;
}

export const skipIds = (choices: Choice[]) => choices.filter((c) => c.target === 'skip').map((c) => c.id);
