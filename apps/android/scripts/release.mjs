#!/usr/bin/env node
/* Puts a signed app for the website into a folder, with the small file that tells older apps of it.

     node apps/android/scripts/release.mjs [out]      (default out: apps/android/app/build/download)

   Takes app-direct-release.apk as `./gradlew :app:assembleDirectRelease` leaves it, refuses one that is not signed with the
   key in signing.json, and writes BillionaireKart-<version>.apk and android.json: { version, build, url, sha256, size, name,
   pub_date }, the form all our downloads share. Both belong in /download/ on the site. An app looks there once a day
   (AppUpdate.kt) and compares only `build`, the number of commits. */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), app = resolve(here, '..');
const apk = join(app, 'app/build/outputs/apk/direct/release/app-direct-release.apk'), out = resolve(process.argv[2] || join(app, 'app/build/download'));
const stop = why => { console.error('release:', why); process.exit(1); };
if (!existsSync(apk)) stop(`no ${apk}: set the release key (docs/native-apps.md) and run ./gradlew :app:assembleDirectRelease`);
execFileSync(process.execPath, [join(here, 'assetlinks.mjs'), '--apk', apk], { stdio: 'inherit' });

const sdk = process.env.ANDROID_HOME || '/opt/homebrew/share/android-commandlinetools';
const badging = execFileSync(join(sdk, 'build-tools/36.0.0/aapt2'), ['dump', 'badging', apk], { encoding: 'utf8', maxBuffer: 1 << 26 });
const [, build, version] = /versionCode='(\d+)' versionName='([^']+)'/.exec(badging) || stop('the app does not say its version');
if (/application-debuggable/.test(badging)) stop('this is a debug build');
const data = readFileSync(apk), name = `BillionaireKart-${version}.apk`;
mkdirSync(out, { recursive: true });
copyFileSync(apk, join(out, name));
const feed = { version, build: +build, url: `/download/${name}`, sha256: createHash('sha256').update(data).digest('hex'), size: data.length, name, pub_date: new Date().toISOString() };
writeFileSync(join(out, 'android.json'), JSON.stringify(feed, null, 2) + '\n');
console.log(`release: ${join(out, name)} and android.json (${version}, build ${build}, ${(data.length / 1e6).toFixed(1)} MB)`);
