#!/usr/bin/env node
/* From a packaged Mac app to what players download (docs/native-apps.md, "The Mac download"): signs it, has Apple check it,
   and makes the disk image, the zip for updates, and mac.json, which tells the apps out there about it.
   scripts/package.mjs calls it when BK_MAC_IDENTITY is set, and signs for this Mac alone when it is not.
     BK_MAC_IDENTITY     "Developer ID Application: … (TEAM)", from the keychain. With another identity (Apple Development)
                         it stops after the zip: good for trying an update on one's own Mac, refused by every other one.
     BK_NOTARY_PROFILE   the name given to `xcrun notarytool store-credentials` (default: billionaire-kart)
     BK_DMGBUILD         optional absolute path to dmgbuild for the illustrated Finder window
     BK_RELEASE_URL      where the files will be (default: the GitHub release desktop-<build> of this repository)
   Output in apps/desktop/out/release/. Only the ZIP and DMG go to Apple. --sign-only stops before packaging or submission. */
import { sign } from '@electron/osx-sign';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'], ...opts });
const read = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

/* Apple's check of a zip or a disk image. It takes a few minutes; what Apple objected to is printed. */
function notarize(file, profile, step) {
  step('Apple checks', basename(file));
  const r = JSON.parse(read('xcrun', ['notarytool', 'submit', file, '--keychain-profile', profile, '--wait', '--timeout', '30m', '--output-format', 'json']));
  if (r.status === 'Accepted') return;
  if (r.id) run('xcrun', ['notarytool', 'log', r.id, '--keychain-profile', profile]);
  throw new Error(`Apple did not accept ${basename(file)}: ${r.status}`);
}

async function sha256(file) {
  const h = createHash('sha256');
  for await (const part of createReadStream(file)) h.update(part);
  return h.digest('hex');
}

export async function signMac({ app, out, entitlements, identity, version, build, signOnly = false, step = console.log }) {
  const release = /^Developer ID Application/.test(identity);
  if (release && !(build > 1000)) throw new Error('the build number is the commit count, and this checkout does not have them all');
  if (release && !identity.endsWith(' (R73F7TNT65)')) throw new Error('Expected the direct Mac team');

  step('signing as', identity.replace(/:.*/, ''));
  // every part on its own, from the inside out, under the hardened runtime and with what the game may do and no more
  await sign({ app, identity, platform: 'darwin', preAutoEntitlements: false, ...(release ? {} : { type: 'development', timestamp: 'none' }),
    optionsForFile: () => ({ hardenedRuntime: true, entitlements, ...(release ? {} : { timestamp: 'none' }) }) });
  run('codesign', ['--verify', '--deep', '--strict', '--all-architectures', app]);
  if (signOnly) return step('signed locally, no notarization or release files', basename(app));
  return packageSignedMac({ app, out, identity, version, build, step });
}

export async function packageSignedMac({ app, out, identity, version, build, step = console.log }) {
  const release = /^Developer ID Application/.test(identity), profile = process.env.BK_NOTARY_PROFILE || 'billionaire-kart';
  const dir = join(out, 'release'), name = basename(app, '.app'), file = ext => join(dir, `Billionaire-Kart-${version}-${build}.${ext}`);
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const zip = file('zip'), pack = () => run('ditto', ['-c', '-k', '--keepParent', app, zip]);
  pack();
  if (release) {
    notarize(zip, profile, step);
    run('xcrun', ['stapler', 'staple', app]);      // so that it opens without a connection too
    run('xcrun', ['stapler', 'validate', app]);
    run('spctl', ['--assess', '--type', 'execute', '--verbose', app]);
    rmSync(zip); pack();                           // the zip that players get has Apple's word in it

    const disk = join(out, '.disk'), dmg = file('dmg');
    if (process.env.BK_DMGBUILD) {
      const { makeDisk } = await import('./mac-dmg.mjs');
      await makeDisk({ app, out, dmg, tool: process.env.BK_DMGBUILD });
    } else {
      rmSync(disk, { recursive: true, force: true }); mkdirSync(disk);
      run('ditto', [app, join(disk, basename(app))]);
      symlinkSync('/Applications', join(disk, 'Applications'));
      run('hdiutil', ['create', '-volname', name, '-srcfolder', disk, '-ov', '-format', 'ULFO', '-quiet', dmg]);
      rmSync(disk, { recursive: true, force: true });
    }
    run('codesign', ['--sign', identity, '--timestamp', dmg]);
    notarize(dmg, profile, step);
    run('xcrun', ['stapler', 'staple', dmg]);
    run('xcrun', ['stapler', 'validate', dmg]);
    run('spctl', ['--assess', '--type', 'open', '--context', 'context:primary-signature', '--verbose', dmg]);
  }

  await writeMacFeed({ dir, version, build, zip, dmg: release ? file('dmg') : null });
  step('ready in', dir);
  return dir;
}

// Calculate both digests from the finished files. Stapling changes the distributed bytes.
export async function writeMacFeed({ dir, version, build, zip, dmg }) {
  const tag = `desktop-${build}`, at = (process.env.BK_RELEASE_URL || `https://github.com/OkGoDoIt/Billionaire-Kart/releases/download/${tag}`).replace(/\/$/, '');
  const feed = { version, build, url: `${at}/${basename(zip)}`, sha256: await sha256(zip), size: statSync(zip).size, name: `Billionaire Kart ${version}`, pub_date: new Date().toISOString().replace(/\.\d+Z$/, 'Z') };
  if (dmg) {
    feed.dmg = { url: `${at}/${basename(dmg)}`, size: statSync(dmg).size, sha256: await sha256(dmg) };
  }
  writeFileSync(join(dir, 'mac.json'), JSON.stringify(feed, null, 2) + '\n');
}
