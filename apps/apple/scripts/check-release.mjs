#!/usr/bin/env node
/* Read-only. Compare the build actually selected for each Store version with the one
   that keep-versions and version-check --apple protect. Run in a full checkout.
   Use --latest when both drafts should include the newest TestFlight upload. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { appId, token } from './connect.mjs';
import { readList } from '../../../tools/keep-versions.mjs';

const list = readList(readFileSync(new URL('../../store-versions.json', import.meta.url), 'utf8'));
const git = (...args) => execFileSync('git', args, { cwd: new URL('../../../', import.meta.url), encoding: 'utf8' }).trim();
if (git('rev-parse', '--is-shallow-repository') === 'true') throw new Error('Use full Git history to identify the Apple builds');
async function read(path) {
  const response = await fetch('https://api.appstoreconnect.apple.com/v1/' + path, {
    headers: { Authorization: 'Bearer ' + token() }, signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error('App Store Connect GET failed (' + response.status + ')');
  return response.json();
}

const selected = [];
for (const [store, platform] of [['appstore', 'IOS'], ['macappstore', 'MAC_OS']]) {
  const entry = list.findLast(e => e.store === store);
  if (!entry) throw new Error('No registered ' + store + ' version');
  const expected = git('rev-list', '--count', entry.commit);  // testflight.mjs uses this build number
  const versions = await read('apps/' + appId + '/appStoreVersions?filter[platform]=' + platform + '&filter[versionString]=' + encodeURIComponent(entry.version) + '&include=build');
  const record = versions.data[0];
  const id = record?.relationships.build?.data?.id;
  const build = versions.included?.find(b => b.type === 'builds' && b.id === id)?.attributes;
  console.log(platform, entry.version, record?.attributes.appStoreState || 'no version', record?.attributes.releaseType,
    'selected', build?.version || 'none', build?.processingState, 'registered', expected, entry.commit.slice(0, 8), entry.race);
  if (build?.version !== expected || build?.processingState !== 'VALID' || build?.expired) process.exitCode = 1;
  if (process.argv.includes('--latest')) {
    const recent = await read(`builds?filter[app]=${appId}&filter[preReleaseVersion.platform]=${platform}&sort=-uploadedDate&limit=1`);
    const latest = recent.data[0];
    console.log(platform, 'latest build', latest?.attributes.version || 'none', latest?.attributes.processingState);
    if (!id || latest?.id !== id) {
      console.error(platform, 'the selected build differs from the latest build in App Store Connect.');
      process.exitCode = 1;
    }
  }
  selected.push(entry);
}
if (selected[0].commit !== selected[1].commit || selected[0].race !== selected[1].race) {
  console.error('The registered iOS and Mac games differ. Build both from one commit.');
  process.exitCode = 1;
}
if (process.exitCode) console.error('Reconcile the selection with apps/store-versions.json before review.');
