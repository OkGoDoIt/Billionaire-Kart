#!/usr/bin/env node
/* Puts a signed app for the website into a folder, with the small file that tells older apps of it.

     node apps/android/scripts/release.mjs [out]      (default out: apps/android/app/build/download)

   Takes app-direct-release.apk as `./gradlew :app:assembleDirectRelease` leaves it, refuses one that is not signed with the
   Direct download certificate in download/android/release.js, and writes BillionaireKart-<version>.apk and android.json: { version, build, url, sha256, size, name,
   pub_date }, the form all our downloads share. Both belong in /download/ on the site. An app looks there once a day
   (AppUpdate.kt) and compares only `build`, the number of commits. */
import { certificate, validRelease } from '../../../download/android/release.js';
import { languages } from '../../../src/i18n/index.js';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), app = resolve(here, '..');
const apk = join(app, 'app/build/outputs/apk/direct/release/app-direct-release.apk'), out = resolve(process.argv[2] || join(app, 'app/build/download'));
const stop = why => { console.error('release:', why); process.exit(1); };
if (!existsSync(apk)) stop(`no ${apk}: set the release key (docs/native-apps.md) and run ./gradlew :app:assembleDirectRelease`);
execFileSync(process.execPath, [join(here, 'assetlinks.mjs'), '--check'], { stdio: 'inherit' });

const sdk = process.env.ANDROID_HOME || '/opt/homebrew/share/android-commandlinetools';
// A direct download must keep the same signer even when App Links are off or Play has its own key.
const certs = execFileSync(join(sdk, 'build-tools/36.0.0/apksigner'), ['verify', '--print-certs', apk], { encoding: 'utf8' });
const signers = [...certs.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})$/gm)];
if (signers.length !== 1 || signers[0][1] !== certificate) stop('unexpected Direct release certificate');
const links = JSON.parse(readFileSync(join(app, 'signing.json'))).direct;
if (links && links.replaceAll(':', '').toLowerCase() !== certificate) stop('Direct App Links certificate mismatch');
const dump = (type, ...args) => execFileSync(join(sdk, 'build-tools/36.0.0/aapt2'), ['dump', type, apk, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
const badging = dump('badging');
if (!badging.startsWith("package: name='com.okgodoit.billionairekart'") ||
    !badging.includes("uses-permission: name='android.permission.REQUEST_INSTALL_PACKAGES'")) stop('expected the Direct app');
const [, build, version] = /versionCode='(\d+)' versionName='([^']+)'/.exec(badging) || stop('the app does not say its version');
if (/application-debuggable/.test(badging)) stop('this is a debug build');

// Inspect the signed APK itself. R8 shortens resource paths, so follow the
// manifest's localeConfig reference instead of guessing the XML file name.
const [, localesId] = /android:localeConfig\(0x\w+\)=@(0x[\da-f]+)/i.exec(dump('xmltree', '--file', 'AndroidManifest.xml')) || stop('no Android locale config');
const config = dump('resources').match(new RegExp('resource ' + localesId + ' xml/\\w+\\s+\\(\\) \\(file\\) (\\S+)'));
if (!config) stop('missing compiled locale config');
const declared = [...dump('xmltree', '--file', config[1]).matchAll(/android:name\(0x\w+\)="([^"]+)"/g)].map(m => m[1]);
const tags = Object.keys(languages).sort();
if (declared.sort().join() !== tags.join()) stop('Android language menu does not match the game');
const prefix = 'assets/site/i18n/packs/';
const files = execFileSync(process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin/jar') : 'jar',
  ['--list', '--file', apk, prefix], { encoding: 'utf8' }).split(/\r?\n/).filter(f => f && !f.endsWith('/'));
const expected = tags.filter(tag => tag !== 'en').map(tag => prefix + tag + '.json');
if (files.sort().join() !== expected.sort().join()) stop('unexpected or missing offline language packs');

const data = readFileSync(apk), name = `BillionaireKart-${version}.apk`;
const feed = { version, build: +build, url: `/download/${name}`, sha256: createHash('sha256').update(data).digest('hex'), size: data.length, name, pub_date: new Date().toISOString() };
if (!validRelease(feed)) stop('invalid release metadata');
const current = join(out, 'android.json');
if (existsSync(current)) {
  const last = JSON.parse(readFileSync(current));
  if (last.build >= feed.build && last.sha256 !== feed.sha256) stop('use a higher version code for a new APK');
}
mkdirSync(out, { recursive: true });
copyFileSync(apk, join(out, name));
writeFileSync(join(out, 'android.json'), JSON.stringify(feed, null, 2) + '\n');
console.log(`release: ${join(out, name)} and android.json (${version}, build ${build}, ${(data.length / 1e6).toFixed(1)} MB)`);
