/* Shared by the uploader and the read-only feedback report. Credentials never leave this computer. */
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
export { appId, token };
