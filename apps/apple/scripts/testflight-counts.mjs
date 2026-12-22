#!/usr/bin/env node
// App Store Connect's tester state counts people once, even across multiple devices, builds, and groups.
// Only aggregate counts leave this Mac. See docs/analytics.md for the hourly job.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const origin = 'https://api.appstoreconnect.apple.com';
export const publicGroup = '0f8ecfbf-663f-4058-9809-89cce5430beb'; // Friends, even if the link is turned off

async function* list(path, get) {
  const seen = new Set();
  let total;
  while (path) {
    const url = new URL(path, origin);
    if (url.origin !== origin || !url.pathname.startsWith('/v1/')) throw Error('Unexpected Apple address');
    const page = await get(url);
    total ??= page.meta?.paging?.total;
    if (!Number.isInteger(total) || total !== page.meta?.paging?.total) throw Error('Tester list changed during collection');
    for (const row of page.data) {
      if (!row.id || seen.has(row.id)) throw Error('Incomplete Apple page');
      seen.add(row.id);
      yield row;
    }
    path = page.links?.next;
  }
  if (seen.size !== total) throw Error('Incomplete Apple list');
}

export async function countTesters(app, get, groupId = publicGroup) {
  const groups = new Map();
  for await (const { id, attributes: a } of list('/v1/apps/' + app + '/betaGroups?limit=200&fields[betaGroups]=isInternalGroup,publicLinkEnabled,publicLinkLimitEnabled,publicLinkLimit', get)) {
    if (typeof a.isInternalGroup !== 'boolean') throw Error('Missing group type');
    groups.set(id, a);
  }
  const link = groups.get(groupId);
  if (!link || link.isInternalGroup || typeof link.publicLinkEnabled !== 'boolean' ||
      (link.publicLinkEnabled && typeof link.publicLinkLimitEnabled !== 'boolean') ||
      (link.publicLinkLimitEnabled && !(Number.isSafeInteger(link.publicLinkLimit) && link.publicLinkLimit > 0)))
    throw Error('Check the TestFlight public group');

  const counts = { signedUp: 0, installed: 0, pending: 0, viaLink: 0, installedViaLink: 0,
    linkEnabled: link.publicLinkEnabled, linkLimit: link.publicLinkLimitEnabled ? link.publicLinkLimit : null };
  const path = '/v1/betaTesters?filter[apps]=' + app + '&fields[betaTesters]=state,inviteType,betaGroups' +
    '&include=betaGroups&fields[betaGroups]=isInternalGroup&limit[betaGroups]=50&limit=200';
  for await (const { attributes: { state, inviteType }, relationships } of list(path, get)) {
    if (state === 'REVOKED') continue;
    const membership = relationships?.betaGroups;
    if (!Array.isArray(membership?.data) || membership.data.length !== membership.meta?.paging?.total)
      throw Error('Incomplete group membership');
    const ids = membership.data.map(g => g.id).filter(id => groups.has(id));
    // A tester can also be assigned directly. Only exclude those solely in internal groups.
    if (ids.length && ids.every(id => groups.get(id).isInternalGroup)) continue;
    if (state === 'INVITED' || state === 'NOT_INVITED') { counts.pending++; continue; }
    if (!['ACCEPTED', 'INSTALLED'].includes(state) || !['EMAIL', 'PUBLIC_LINK'].includes(inviteType))
      throw Error('Unknown tester state');
    counts.signedUp++;
    if (state === 'INSTALLED') counts.installed++;
    if (inviteType === 'PUBLIC_LINK' && ids.includes(groupId)) {
      counts.viaLink++;
      if (state === 'INSTALLED') counts.installedViaLink++;
    }
  }
  return counts;
}

// Keep a failed delivery for the next run. A lost SSH response can safely replay the same timestamp.
export function insertCounts(rows) {
  const integer = n => {
    if (!Number.isSafeInteger(n) || n < 0) throw Error('Invalid TestFlight count');
    return n;
  };
  const values = rows.map(r => {
    if (typeof r.linkEnabled !== 'boolean') throw Error('Invalid link status');
    const counts = [r.signedUp, r.installed, r.pending, r.viaLink, r.installedViaLink].map(integer);
    return '(to_timestamp(' + integer(r.checkedAt) + '), ' + counts.join(', ') + ', ' + r.linkEnabled + ', ' +
      (r.linkLimit === null ? 'NULL' : integer(r.linkLimit)) + ')';
  });
  return 'INSERT INTO testflight_snapshots (checked_at, signed_up, installed, pending, via_link, installed_via_link, link_enabled, link_limit) VALUES\n' +
    values.join(',\n') + '\nON CONFLICT (checked_at) DO NOTHING;\n';
}

function sync(row) {
  const dir = join(homedir(), '.appstoreconnect', 'kart-counts');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, row.checkedAt + '.json'), JSON.stringify(row), { mode: 0o600 });
  const files = readdirSync(dir).filter(f => /^\d+\.json$/.test(f)).map(f => join(dir, f));
  const input = insertCounts(files.map(f => JSON.parse(readFileSync(f, 'utf8'))));
  execFileSync('/usr/bin/ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', process.env.BK_DEPLOY_HOST || 'root@178.128.11.103',
    'sudo -u billionaire-kart psql -Xq -v ON_ERROR_STOP=1 -d billionaire_kart'], { input, timeout: 60000 });
  for (const file of files) unlinkSync(file);
}

if (import.meta.main) {
  const { appId, token } = await import('./connect.mjs');
  const counts = await countTesters(appId, async url => {
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token() }, redirect: 'error', signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw Error('App Store Connect HTTP ' + res.status);
    return res.json();
  });
  const row = { checkedAt: Math.floor(Date.now() / 1000), ...counts };
  console.log(JSON.stringify(row));
  if (process.argv.includes('--sync')) sync(row);
}
