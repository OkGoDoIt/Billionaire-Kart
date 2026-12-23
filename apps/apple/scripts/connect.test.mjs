import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('a question is asked until Apple answers, and a change is sent once', async t => {
  const home = mkdtempSync(join(tmpdir(), 'bk-connect-')), was = process.env.HOME, keys = join(home, '.appstoreconnect/private_keys');
  t.after(() => { process.env.HOME = was; rmSync(home, { recursive: true, force: true }); });
  mkdirSync(keys, { recursive: true });
  writeFileSync(join(home, '.appstoreconnect/config.json'), '{"keyId":"K","issuerId":"I","appId":"app"}');
  writeFileSync(join(keys, 'AuthKey_K.p8'), generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }));
  process.env.HOME = home;
  const { apple } = await import('./connect.mjs');
  const answers = [], asked = [];
  t.mock.method(globalThis, 'fetch', async (url, { method }) => { asked.push(method); const status = answers.shift(); if (!status) throw new Error('lost'); return new Response(status === 204 ? null : '{"data":1}', { status }); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const call = async (...a) => { let is; const done = apple(...a).then(v => { is = { v }; }, e => { is = { status: e.status }; }); while (!is) { await new Promise(r => setImmediate(r)); t.mock.timers.tick(15000); } await done; return is; };
  answers.push(0, 503, 429, 200); assert.deepEqual([await call('GET', '/apps'), asked.splice(0).length], [{ v: { data: 1 } }, 4]);
  for (const [first, status] of [[0, 0], [500, 500], [409, 409], [204, undefined]]) { answers.push(first); const r = await call('PATCH', '/x', {}); assert.deepEqual([r.status, asked.splice(0).length], [status, 1]); }
  answers.push(429, 200); assert.deepEqual([(await call('POST', '/x', {})).v, asked.length], [{ data: 1 }, 2]);   // Apple says that it did nothing
});
