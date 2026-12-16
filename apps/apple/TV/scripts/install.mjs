#!/usr/bin/env node
/* Puts the game on your own Apple TV: builds it, signs it, installs it over the one that is there (the save stays), and
   opens it. Says until when that install works. From the repository's root:
     node apps/apple/TV/scripts/install.mjs            the paired Apple TV
       --name "Living Room"                            which one, when several are paired
       --log                                           stays, and shows the app's log until Ctrl+C
       --debug                                         a Debug build (more in the log)
       --build-only                                    builds and signs nothing for a TV that is not there: a check of the first half
   It needs the Apple TV paired with this Mac once, and an Apple account in Xcode: docs/native/apple-tv-first-visit.md. */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const TV = join(dirname(fileURLToPath(import.meta.url)), '..'), ROOT = join(TV, '../../..'), ID = 'com.okgodoit.billionairekart.tv';
const args = process.argv.slice(2), has = a => args.includes(a), name = has('--name') ? args[args.indexOf('--name') + 1] : null;
const config = has('--debug') ? 'Debug' : 'Release', buildOnly = has('--build-only');
const stop = text => { console.error('\n' + text); process.exit(1); };

/** The Apple TVs this Mac knows that are real. */
export function appleTVs(json) {
  return (json?.result?.devices || []).filter(d => d.hardwareProperties?.platform === 'tvOS' && d.hardwareProperties?.reality !== 'simulated').map(d => ({
    id: d.identifier, udid: d.hardwareProperties?.udid, name: d.deviceProperties?.name || 'Apple TV', model: d.hardwareProperties?.marketingName || 'Apple TV',
    paired: d.connectionProperties?.pairingState === 'paired', here: !['unavailable', undefined].includes(d.connectionProperties?.tunnelState) }));
}
/** The day a signed app stops opening, from the profile inside it. */
export function lastDay(app) {
  const file = join(app, 'embedded.mobileprovision');
  if (!existsSync(file)) return null;
  const text = readFileSync(file).toString('latin1'), m = /<key>ExpirationDate<\/key>\s*<date>([^<]+)<\/date>/.exec(text);
  return m ? new Date(m[1]) : null;
}

function find() {
  const out = join(tmpdir(), `bk-tv-${process.pid}.json`);
  spawnSync('xcrun', ['devicectl', 'list', 'devices', '--json-output', out], { stdio: 'ignore' });
  const all = existsSync(out) ? appleTVs(JSON.parse(readFileSync(out, 'utf8'))) : [];
  rmSync(out, { force: true });
  const paired = all.filter(d => d.paired), mine = name ? paired.filter(d => d.name === name) : paired;
  if (!paired.length) stop((all.length ? `${all[0].name} is not paired with this Mac yet.` : 'No Apple TV is paired with this Mac yet.') + '\nHow to pair it: docs/native/apple-tv-first-visit.md');
  if (!mine.length) stop(`No paired Apple TV is called "${name}". There is: ${paired.map(d => d.name).join(', ')}`);
  if (mine.length > 1) stop(`Which one? Say --name "…": ${mine.map(d => d.name).join(', ')}`);
  return mine[0];
}

const run = (cmd, list, opts = {}) => spawnSync(cmd, list, { stdio: 'inherit', cwd: TV, ...opts });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tv = buildOnly ? null : find();
  if (tv) console.log(`For ${tv.name} (${tv.model})`);
  if (!existsSync(join(ROOT, 'node_modules/three'))) stop(`Run npm ci in ${ROOT} first.`);
  try { execFileSync('xcodegen', ['generate', '--spec', 'project.yml', '--quiet'], { cwd: TV, stdio: 'inherit' }); } catch { stop('The Xcode project could not be made. Is xcodegen installed? (brew install xcodegen)'); }

  console.log('Building. The first time takes a few minutes.');
  const built = run('node', [join(ROOT, 'tools/with-slot.mjs'), 'xcodebuild', '-quiet', '-project', 'BillionaireKart-tvOS.xcodeproj', '-scheme', 'BillionaireKart-tvOS',
    '-configuration', config, '-destination', tv ? `platform=tvOS,id=${tv.udid}` : 'generic/platform=tvOS', '-derivedDataPath', 'build/DerivedData',
    ...(buildOnly ? ['CODE_SIGNING_ALLOWED=NO'] : ['-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration']), 'build']);
  if (built.status) stop('The build failed. "No Account" or "No profiles": open Xcode, then Settings, then Accounts, and sign in with the Apple account of the team.');
  const app = join(TV, `build/DerivedData/Build/Products/${config}-appletvos/BillionaireKart.app`);
  if (buildOnly) { console.log(`Built, not signed: ${app}`); process.exit(0); }

  console.log(`Installing on ${tv.name}.`);
  if (run('xcrun', ['devicectl', 'device', 'install', 'app', '--device', tv.id, app]).status) stop(`It could not be installed. Is ${tv.name} on, awake, and on the same network as this Mac?`);
  const end = lastDay(app);
  console.log(`\nInstalled.${end ? ` It works until ${end.toLocaleDateString('en-US', { dateStyle: 'long' })}. Run this again before then; the save stays.` : ''}\n`);
  const open = run('xcrun', ['devicectl', 'device', 'process', 'launch', '--device', tv.id, '--terminate-existing', ...(has('--log') ? ['--console'] : []), ID]);
  if (open.status && !has('--log')) stop(`It is installed, but did not open by itself. Open it on ${tv.name}. The first time, tvOS may want Developer Mode: Settings, Privacy and Security, Developer Mode.`);
}
