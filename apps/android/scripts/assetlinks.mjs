#!/usr/bin/env node
/* The file that makes links to the site open the Android app: .well-known/assetlinks.json, published with the site.
   Android fetches it when the app is installed and compares it with the key the app was signed with.

     node apps/android/scripts/assetlinks.mjs                 write it from apps/android/signing.json
     node apps/android/scripts/assetlinks.mjs --check         fail when the file is not what signing.json says
     node apps/android/scripts/assetlinks.mjs --apk <file>    also fail when that app was signed with another key

   signing.json holds the SHA-256 fingerprints of the two release keys, which are public: `direct`, the key of the
   download from the website, and `play`, the key that Google Play signs with (Play Console, App integrity). Null: there is
   none yet. With neither there is no file, and links open the browser. A debug key's fingerprint must never be in it: that
   key is on every developer's computer, and any app signed with it could then take the site's links. */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..'), file = join(root, '.well-known/assetlinks.json');
const stop = why => { console.error('assetlinks:', why); process.exit(1); };
const keys = JSON.parse(readFileSync(join(root, 'apps/android/signing.json'), 'utf8'));
const prints = ['direct', 'play'].map(k => keys[k]).filter(Boolean).map(p => String(p).trim().toUpperCase());
for (const p of prints) if (!/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(p)) stop(`"${p}" is not a SHA-256 fingerprint (AB:CD:…, 32 pairs)`);

const RELATION = 'delegate_permission/common.handle_all_urls';
/* Android 15 and later read these, first match first; older ones go by the manifest alone. The bare address is the website's
   front page and a shared picture is a picture: neither opens the app. The last line lets everything else through that the
   manifest names; without it nothing would. */
const components = [
  { '/': '/s/*.jpg', exclude: true },
  { '/': '/r/*.jpg', exclude: true },
  ...['room', 'c', 'go', 'race', 'racer'].map(q => ({ '/': '/', '?': { [q]: '?*' } })),
  { '/': '/', '#': 'moved=*' },
  { '/': '/', exclude: true },
  { '/': '*' },
];
const want = prints.length ? JSON.stringify([{
  relation: [RELATION],
  target: { namespace: 'android_app', package_name: 'com.okgodoit.billionairekart', sha256_cert_fingerprints: [...new Set(prints)] },
  relation_extensions: { [RELATION]: { dynamic_app_link_components: components } },
}], null, 2) + '\n' : null;

const args = process.argv.slice(2), apk = args.includes('--apk') ? args[args.indexOf('--apk') + 1] : null;
if (apk) {
  const sdk = process.env.ANDROID_HOME || '/opt/homebrew/share/android-commandlinetools';
  const out = execFileSync(join(sdk, 'build-tools/36.0.0/apksigner'), ['verify', '--print-certs', apk], { encoding: 'utf8' });
  if (/CN=Android Debug/.test(out)) stop(`${apk} is signed with a debug key`);
  const its = [...out.matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})/g)].map(m => m[1].toUpperCase().match(/../g).join(':'));
  if (!its.some(p => prints.includes(p))) stop(`${apk} is signed with ${its.join(', ') || 'no key'}, which signing.json does not have`);
}
const is = existsSync(file) ? readFileSync(file, 'utf8') : null;
if (args.includes('--check') || apk) {
  if (is !== want) stop('.well-known/assetlinks.json is not what signing.json says: run this without --check, and commit the file');
} else if (want) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, want); }
else rmSync(file, { force: true });
console.log(want ? `assetlinks: ${prints.length} key${prints.length > 1 ? 's' : ''}` : 'assetlinks: no release key yet, so no file');
