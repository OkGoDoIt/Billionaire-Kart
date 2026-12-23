/* Shared by the uploader, the public release, and the read-only reports. Credentials never leave this computer. */
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HOME = join(homedir(), '.appstoreconnect');
const { keyId, issuerId, appId } = JSON.parse(readFileSync(join(HOME, 'config.json'), 'utf8'));
function token() {
  const b64 = x => Buffer.from(JSON.stringify(x)).toString('base64url'), now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: 'ES256', kid: keyId, typ: 'JWT' })}.${b64({ iss: issuerId, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
  const key = createPrivateKey(readFileSync(join(HOME, 'private_keys', `AuthKey_${keyId}.p8`)));
  return `${head}.${sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
async function apple(method, path, data) {
  for (let left = 8; ; left--) {   // a lost connection, or Apple having a moment, is no reason to give up on a build that is on its way
    const r = await fetch(`https://api.appstoreconnect.apple.com${path.startsWith('/v2/') ? '' : '/v1'}${path}`, { method, headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' }, body: data && JSON.stringify({ data }), signal: AbortSignal.timeout(60000) }).catch(e => ({ status: 0, error: e }));
    if (r.status >= 200 && r.status < 300) return r.json().catch(() => null);
    // only a question is asked again: a change whose answer was lost may have been made, and whoever asked for it looks first
    if (left && (r.status === 429 || method === 'GET' && (r.status === 0 || r.status >= 500))) { await new Promise(go => setTimeout(go, 15000)); continue; }
    throw Object.assign(new Error(`${method} ${path}: ${r.status || r.error?.message} ${((await r.json?.().catch(() => null))?.errors || []).map(e => e.detail).join(' ')}`), { status: r.status });
  }
}
export { apple, appId, token };
