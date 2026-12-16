// SimpleFIN Bridge (simplefin.org): the user pastes a Setup Token once. broke claims an Access URL and reads accounts
// and posted transactions from it. Read-only. Pure mapping plus fetch, no '@/' imports, so simplefin.test.ts runs with
// plain node. Docs: https://beta-bridge.simplefin.org/info/developers (read 2026-12-02). Limits: about 24 requests a day,
// and a date range of at most 90 days per request.
import { createHash } from 'node:crypto';
import type { FeedAccount, FeedTxn } from '@/lib/providers/feeds';

export type SimpleFinTxn = { id: string; posted?: number | null; amount: string; description?: string | null; payee?: string | null; memo?: string | null; pending?: boolean };
export type SimpleFinAccount = { id: string; name?: string; currency?: string; balance?: string; 'available-balance'?: string; holdings?: unknown[]; transactions?: SimpleFinTxn[]; org?: { name?: string } };

const WINDOW_S = 90 * 86400;

// Stable, non-secret id for one Access URL: 16 hex chars of its SHA-256. Account and row keys include it, so two users' ids never collide.
export const accessRef = (access: string) => createHash('sha256').update(access).digest('hex').slice(0, 16);
const num = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// The Setup Token is base64 of a one-time claim URL on SimpleFIN's own host.
export function claimUrlFrom(setupToken: string) {
  let url: URL;
  try {
    url = new URL(Buffer.from(setupToken.trim(), 'base64').toString('utf8'));
  } catch {
    throw Object.assign(new Error('not a SimpleFIN setup token'), { code: 'SIMPLEFIN_TOKEN' });
  }
  if (url.protocol !== 'https:' || !url.hostname.endsWith('simplefin.org')) throw Object.assign(new Error('not a SimpleFIN setup token'), { code: 'SIMPLEFIN_TOKEN' });
  return url.toString();
}

// Claims the token. The response is the Access URL, which carries user:password for later reads. A claim works once.
export async function claimAccessUrl(setupToken: string, f: typeof fetch = fetch) {
  const res = await f(claimUrlFrom(setupToken), { method: 'POST', headers: { 'Content-Length': '0' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw Object.assign(new Error(`SimpleFIN claim said ${res.status}`), { code: `SIMPLEFIN_CLAIM_${res.status}` });
  const access = new URL((await res.text()).trim());
  if (access.protocol !== 'https:') throw Object.assign(new Error('SimpleFIN returned no access URL'), { code: 'SIMPLEFIN_CLAIM_200' });
  return access.toString();
}

// One window of /accounts. The user:password goes in a Basic auth header, never in the URL.
function accountsRequest(access: string, start: number, end: number) {
  const u = new URL(access);
  const auth = 'Basic ' + Buffer.from(decodeURIComponent(u.username) + ':' + decodeURIComponent(u.password)).toString('base64');
  const path = u.pathname.endsWith('/') ? u.pathname.slice(0, -1) : u.pathname;
  const q = new URLSearchParams({ version: '2', 'start-date': String(start), 'end-date': String(end) });
  return { url: u.origin + path + '/accounts?' + q.toString(), auth };
}

// One request to the bridge, with a second try when the network itself gives out. A bridge that hangs or a dropped
// connection is a blip and should not read as "needs attention"; a 4xx answer is, and is never retried.
async function ask(url: string, auth: string, f: typeof fetch) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await f(url, { headers: { Authorization: auth }, signal: AbortSignal.timeout(45000) });
      if (!res.ok) throw Object.assign(new Error(`SimpleFIN said ${res.status}`), { code: `SIMPLEFIN_${res.status}` });
      return (await res.json()) as { accounts?: SimpleFinAccount[] };
    } catch (e) {
      const name = (e as { name?: string }).name;
      const blip = name === "TimeoutError" || name === "AbortError" || name === "TypeError";
      if (!blip || attempt === 1) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

// Every window from since to now, merged per account (a row can appear in two windows).
async function fetchAccounts(access: string, sinceS: number, nowS: number, f: typeof fetch) {
  const byId = new Map<string, { account: SimpleFinAccount; txns: Map<string, SimpleFinTxn> }>();
  for (let start = sinceS; start < nowS; start += WINDOW_S) {
    const r = accountsRequest(access, start, Math.min(start + WINDOW_S, nowS));
    const body = await ask(r.url, r.auth, f);
    for (const a of body.accounts ?? []) {
      const slot = byId.get(a.id) ?? { account: a, txns: new Map<string, SimpleFinTxn>() };
      slot.account = a;
      for (const t of a.transactions ?? []) slot.txns.set(t.id, t);
      byId.set(a.id, slot);
    }
  }
  return [...byId.values()];
}

// Credit cards and lines of credit owe money. broke keeps debt as a positive balance.
const CARD = /credit|visa|mastercard|amex|american express|line of credit/i;

export function simplefinAccount(a: SimpleFinAccount, bank: string): FeedAccount {
  const name = a.name || a.id;
  const [type, subtype] = CARD.test(name) ? ['credit', 'credit card'] : (a.holdings ?? []).length ? ['investment', 'brokerage'] : ['depository', 'checking'];
  const bal = num(a.balance);
  return {
    plaid_account_id: `simplefin:${a.id}`, name, official_name: a.org?.name ?? bank, mask: null, type, subtype,
    current_balance: bal == null ? null : type === 'credit' ? Math.abs(bal) : bal,
    available_balance: num(a['available-balance']), credit_limit: null, currency: a.currency ?? null,
  };
}

// SimpleFIN: money out is negative. broke: positive means money out. A row with no posted time is still pending, so it is skipped.
export function simplefinTxn(t: SimpleFinTxn, accountId: string): FeedTxn | null {
  const posted = num(t.posted), n = num(t.amount);
  if (!posted || n == null || t.pending) return null;
  return {
    plaid_transaction_id: `simplefin:${accountId}:${t.id}`, account_ref: `simplefin:${accountId}`,
    date: new Date(posted * 1000).toISOString().slice(0, 10), amount: -n,
    name: t.description || t.payee || t.memo || 'Transaction', merchant_name: t.payee || null, logo_url: null, pending: false, plaid_category: null,
  };
}

// Accounts and transactions since an ISO date, for sync.ts. The Access URL is never logged.
export async function simplefinData(access: string, since: string, f: typeof fetch = fetch) {
  const rows = await fetchAccounts(access, Math.floor(new Date(since).getTime() / 1000), Math.floor(Date.now() / 1000), f);
  const ref = accessRef(access);
  const accounts = rows.map((r) => ({ ...simplefinAccount(r.account, 'Bank'), plaid_account_id: `simplefin:${ref}:${r.account.id}` }));
  const txns: FeedTxn[] = [];
  for (const r of rows) for (const t of r.txns.values()) {
    const row = simplefinTxn(t, `${ref}:${r.account.id}`);
    if (row) txns.push(row);
  }
  return { accounts, txns };
}

// The bank accounts a link can choose from. balances-only: no transactions, so this is one small request.
export async function simplefinAccountList(access: string, f: typeof fetch = fetch) {
  const u = new URL(access);
  const auth = 'Basic ' + Buffer.from(decodeURIComponent(u.username) + ':' + decodeURIComponent(u.password)).toString('base64');
  const path = u.pathname.endsWith('/') ? u.pathname.slice(0, -1) : u.pathname;
  const url = u.origin + path + '/accounts?' + new URLSearchParams({ version: '2', 'balances-only': '1' }).toString();
  const body = await ask(url, auth, f);
  return (body.accounts ?? []).map((a) => ({ id: a.id, name: a.name || a.id, org: a.org?.name ?? null, balance: num(a.balance), currency: a.currency ?? null }));
}
