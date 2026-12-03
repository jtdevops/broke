import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { clearRawFiles, recordingFetch, saveRawFile, userRawDir, type RawResponse } from './raw-sync.ts';

const seen: RawResponse[] = [];
const bank = (async (url: string) => new Response(JSON.stringify({ url }), { status: 200 })) as unknown as typeof fetch;
const f = recordingFetch(async (r) => { seen.push(r); }, bank);

const a = await f('https://bridge.example/accounts?start-date=1');
assert.deepEqual(await a.json(), { url: 'https://bridge.example/accounts?start-date=1' }); // the caller still gets its body
await f('https://bridge.example/token'); // a token call is never kept
await f('https://bridge.example/api/accounts/?link=abc');

assert.equal(seen.length, 2);
assert.equal(seen[0].status, 200);
assert.deepEqual(seen[0].body, { url: 'https://bridge.example/accounts?start-date=1' });
assert.equal(seen[1].url, 'https://bridge.example/api/accounts/?link=abc');
console.log('raw-sync fetch: ok');

const root = await mkdtemp(path.join(process.env.TMPDIR || os.tmpdir(), 'raw-sync-'));
const file = await saveRawFile(root, 'abc-123', 'simplefin', { url: 'https://user:pw@bridge.example/accounts', status: 200, body: { accounts: [] } });
const saved = JSON.parse(await readFile(file, 'utf8'));
assert.equal(saved.provider, 'simplefin');
assert.equal(saved.url, 'https://bridge.example/accounts'); // credentials removed
assert.deepEqual(saved.body, { accounts: [] });
assert.ok(file.startsWith(path.join(root, 'abc-123', 'simplefin') + path.sep));
assert.equal((await readdir(path.join(root, 'abc-123', 'simplefin'))).length, 1);
await clearRawFiles(root, 'abc-123');
await assert.rejects(readdir(userRawDir(root, 'abc-123')));
console.log('raw-sync files: ok');
