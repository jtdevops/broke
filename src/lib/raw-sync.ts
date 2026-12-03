// Keeps a bank's own responses as they arrive, before broke maps them into rows. Used only when the user turns on
// 'Save raw bank data' (user_metadata.save_raw_sync, off by default). No '@/' imports, so raw-sync.test.ts runs with plain node.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type RawResponse = { url: string; status: number; body: unknown };

// Only endpoints that carry account or transaction data. Token, consent and session calls are never kept.
const KEEP = /[/](accounts|transactions|balances|holdings)([/]|$)/;

// Where saved responses go. docker-compose bind-mounts this folder to the host (./data/raw-sync).
export const rawSyncRoot = () => process.env.RAW_SYNC_DIR || '/app/data/raw-sync';

export function recordingFetch(onResponse: (r: RawResponse) => Promise<void>, base: typeof fetch = fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await base(input, init);
    const url = String(input);
    let pathname: string;
    try {
      pathname = new URL(url).pathname;
    } catch {
      return res;
    }
    if (!KEEP.test(pathname)) return res;
    // Read a copy, so the caller still gets the untouched body. The save finishes before the caller parses it.
    const text = await res.clone().text();
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      // Not JSON: keep the text as it came.
    }
    await onResponse({ url, status: res.status, body });
    return res;
  }) as typeof fetch;
}

// One user's folder. The id is reduced to letters, digits and dashes so it can't point outside the root.
export function userRawDir(root: string, userId: string): string {
  const id = userId.replace(/[^a-zA-Z0-9-]/g, '');
  if (!id) throw new Error('raw sync: empty user id');
  return path.join(root, id);
}

// Writes one response to <root>/<user>/<provider>/<time>-<rand>.json. Credentials in the URL are removed.
export async function saveRawFile(root: string, userId: string, provider: string, r: RawResponse): Promise<string> {
  const dir = path.join(userRawDir(root, userId), provider.replace(/[^a-z0-9_-]/gi, ''));
  await mkdir(dir, { recursive: true });
  const at = new Date();
  const file = path.join(dir, `${at.toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 8)}.json`);
  let url = r.url;
  try {
    const u = new URL(url);
    u.username = '';
    u.password = '';
    url = u.toString();
  } catch {
    // Not an absolute URL: keep it as it was.
  }
  await writeFile(file, JSON.stringify({ fetched_at: at.toISOString(), provider, url, status: r.status, body: r.body }, null, 2));
  return file;
}

// 'Clear my data': removes everything saved for this user.
export async function clearRawFiles(root: string, userId: string): Promise<void> {
  await rm(userRawDir(root, userId), { recursive: true, force: true });
}
