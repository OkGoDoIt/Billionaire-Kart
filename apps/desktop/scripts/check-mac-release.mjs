#!/usr/bin/env node
/* Read-only checks of the files from sign-mac.mjs. No sign-in, executable launch, or upload.
   node scripts/check-mac-release.mjs out/release [previous-release-folder] */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { release } from '../app-update.js';

const ID = 'com.okgodoit.billionairekart.desktop', TEAM = 'R73F7TNT65';
const NAME = 'Billionaire Kart Direct.app';

function run(command, ...args) {
  const r = spawnSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.error) throw r.error;
  const output = [r.stdout, r.stderr].join('\n').trim();
  if (r.status !== 0) throw new Error(`${command} ${args.join(' ')} failed\n${output}`);
  return output;
}

async function checkBytes(file, info, kind) {
  if (statSync(file).size !== info.size) throw new Error(kind + ' size differs from mac.json');
  const hash = createHash('sha256');
  for await (const part of createReadStream(file)) hash.update(part);
  if (hash.digest('hex') !== info.sha256) throw new Error(kind + ' digest differs from mac.json');
}

export async function checkFeed(folder, previousBuild = 0) {
  const data = JSON.parse(readFileSync(join(folder, 'mac.json'), 'utf8')), feed = release(data);
  if (!feed) throw new Error('The desktop updater cannot read mac.json');
  if (feed.build <= previousBuild) throw new Error('The new build must be higher than the previous build');
  const name = `Billionaire-Kart-${feed.version}-${feed.build}`, url = new URL(feed.url);
  if (url.protocol !== 'https:' || !url.pathname.endsWith('/' + name + '.zip')) throw new Error('Expected an HTTPS URL for ' + name + '.zip');
  const zip = join(folder, name + '.zip'), dmg = join(folder, name + '.dmg');
  await checkBytes(zip, feed, 'ZIP');
  if (data.dmg?.url !== new URL(name + '.dmg', url).href) throw new Error('Expected the matching DMG URL');
  await checkBytes(dmg, data.dmg, 'DMG');
  return { feed, zip, dmg };
}

export function checkSigner(info) {
  if (!/^Authority=Developer ID Application: /m.test(info) || !info.split('\n').includes('TeamIdentifier=' + TEAM) || !/^Timestamp=./m.test(info))
    throw new Error('Expected a timestamped Developer ID Application signature from team ' + TEAM);
}

// Keep checking the signed copies and both architectures if a ticket is missing.
// Any trust failure still fails the entire release check.
function verify(file, label, failures, disk = false) {
  run('codesign', '--verify', '--strict', ...(disk ? [] : ['--deep', '--all-architectures']), file);
  checkSigner(run('codesign', '-dv', '--verbose=4', file));
  for (const [name, command, ...args] of [
    ['ticket', 'xcrun', 'stapler', 'validate', file],
    ['Gatekeeper', 'spctl', '--assess', '--type', ...(disk ? ['open', '--context', 'context:primary-signature'] : ['execute']), '--verbose', file],
  ]) {
    try { run(command, ...args); }
    catch (error) { failures.push(label + ' ' + name + ': ' + error.message); }
  }
}

// --deep alone passed even when the CI archive had an unsigned Intel ShipIt and dylibs.
function checkNested(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) checkNested(file);
    if (!entry.isFile() || (!(statSync(file).mode & 0o111) && !file.endsWith('.dylib'))) continue;
    if (!run('file', '-b', file).includes('Mach-O')) continue;
    run('codesign', '--verify', '--strict', '--all-architectures', file);
    for (const arch of ['arm64', 'x86_64']) checkSigner(run('codesign', '-dv', '--verbose=4', '--arch', arch, file));
  }
}

async function checkApp(app, feed, previous, source, failures) {
  const info = join(app, 'Contents', 'Info.plist');
  const field = key => run('plutil', '-extract', key, 'raw', info);
  if (field('CFBundleIdentifier') !== ID) throw new Error('Expected the direct Mac download ' + ID);
  if (field('CFBundleVersion') !== String(feed.build) || field('CFBundleShortVersionString') !== feed.version)
    throw new Error('App version or build differs from mac.json');
  verify(app, feed.build + ' ' + source + ' app', failures);
  checkNested(join(app, 'Contents', 'Frameworks'));
  const { extractFile } = await import('@electron/asar');
  const pkg = JSON.parse(extractFile(join(app, 'Contents', 'Resources', 'app.asar'), 'package.json').toString());
  if (pkg.appUpdates !== true || pkg.testCopy !== false || pkg.store || Number(pkg.buildNumber) !== feed.build)
    throw new Error('Expected a direct release with automatic updates and the same build as mac.json');
  const signatures = {};
  for (const arch of ['arm64', 'x86_64']) {
    const details = run('codesign', '-dv', '--verbose=4', '--arch', arch, '-r-', app);
    checkSigner(details);
    const hash = /^CDHash=(\w+)$/m.exec(details)?.[1], requirement = /^designated => (.+)$/m.exec(details)?.[1];
    if (!hash || !requirement || !/^CodeDirectory .*\bruntime\b/m.test(details)) throw new Error('Missing hardened runtime or signature details for ' + arch);
    if (previous) run('codesign', '--verify', '--arch', arch, '-R=' + previous.signatures[arch].requirement, app);
    signatures[arch] = { hash, requirement };
  }
  return signatures;
}

async function checkFolder(folder, previous, failures) {
  const { feed, zip, dmg } = await checkFeed(folder, previous?.build);
  verify(dmg, feed.build + ' DMG', failures, true);
  run('hdiutil', 'verify', '-quiet', dmg);
  const temp = mkdtempSync(join(tmpdir(), 'bk-mac-release-')), unpacked = join(temp, 'zip'), mount = join(temp, 'disk');
  let mounted = false;
  try {
    run('ditto', '-xk', zip, unpacked);
    const signatures = await checkApp(join(unpacked, NAME), feed, previous, 'ZIP', failures);
    run('hdiutil', 'attach', '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', mount, dmg);
    mounted = true;
    try {
      if (readlinkSync(join(mount, 'Applications')) !== '/Applications') throw new Error('Unexpected Applications shortcut');
      const disk = await checkApp(join(mount, NAME), feed, previous, 'DMG', failures);
      for (const arch of Object.keys(disk)) if (disk[arch].hash !== signatures[arch].hash) throw new Error('DMG and ZIP contain different apps for ' + arch);
    } finally { run('hdiutil', 'detach', mount); mounted = false; }
    console.log(`Hashes and signatures match · ${feed.version} (${feed.build}) · ${ID} · ${TEAM} · universal ZIP and DMG`);
    return { build: feed.build, signatures };
  } finally {
    // A failed detach should report the mount path and never trigger cleanup inside that volume.
    rmSync(mounted ? unpacked : temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.platform !== 'darwin') throw new Error('Run on a Mac with Xcode command-line tools');
    const [candidate, previous] = process.argv.slice(2);
    if (!candidate || process.argv.length > 4) throw new Error('Usage: node scripts/check-mac-release.mjs candidate-folder [previous-folder]');
    const failures = [];
    const older = previous && await checkFolder(resolve(previous), null, failures);
    await checkFolder(resolve(candidate), older, failures);
    if (older) console.log('Both architectures satisfy the previous app’s signing requirements. A live upgrade still needs testing.');
    if (failures.length) throw new Error('Release blocked.\n' + failures.join('\n'));
    console.log('All tickets and Gatekeeper checks passed.' + (older ? '' : ' Single release checked. No upgrade tested.'));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
