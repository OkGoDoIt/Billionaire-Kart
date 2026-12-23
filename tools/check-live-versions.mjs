#!/usr/bin/env node
/* Verify the public paths after either kind of deployment. With no site argument, check the registered
   releases against production. A server can be healthy and still have lost a store player's game. */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { checkProtocols } from './keep-versions.mjs';
import { counting, registered } from './store-list.mjs';

const site = process.argv[2], root = 'https://billionaire-kart.okgodoit.com';
// After a deploy, what it took along: a build that came onto the list while it ran is for the next one.
const kept = site && existsSync(join(site, 'v')) ? readdirSync(join(site, 'v')) : [];
const entries = site ? kept.map(race => ({ store: 'kept', version: race, commit: JSON.parse(readFileSync(join(site, 'v', race, 'bundle.json'), 'utf8')).sha, race }))
  : counting(registered());
if (!entries.length) throw new Error('This deploy kept no game at all, and the apps in the stores need theirs');
const races = new Set(entries.map(e => e.race));
const get = async path => {
  const r = await fetch(root + path, { redirect: 'error', headers: { 'Cache-Control': 'no-cache', Origin: 'bkapp://game' }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(path + ' returned ' + r.status);
  if (path === '/healthz' && r.headers.get('access-control-allow-origin') !== 'bkapp://game') throw new Error('The Apple app cannot read /healthz');
  return Buffer.from(await r.arrayBuffer());
};

async function verify() {
  const h = JSON.parse(await get('/healthz'));
  const current = (await get('/race.txt')).toString().trim();
  if (!h.ok || !/^[0-9a-f]{14}$/.test(current) || current !== h.race || (site && current !== readFileSync(join(site, 'race.txt'), 'utf8').trim()))
    throw new Error(`server race ${h.race} does not match the deployed game ${current}`);
  const version = (await get('/version.txt')).toString().trim();
  if (!/^[0-9a-f]{40}$/.test(version) || (site && version !== readFileSync(join(site, 'version.txt'), 'utf8').trim()))
    throw new Error('The website changed while checking the deployed game');
  checkProtocols(entries, h, version);
  for (const race of races) {
    const folder = '/v/' + race + '/';
    if (!h.kept?.includes(race)) throw new Error('Missing from the server’s list of playable races: ' + race);
    const bundle = JSON.parse(await get(folder + 'bundle.json'));
    if (bundle.race !== race || (await get(folder + 'race.txt')).toString().trim() !== race) throw new Error('Wrong game under ' + folder);
    const expected = site ? JSON.parse(readFileSync(join(site, 'v', race, 'bundle.json'), 'utf8')) : bundle;
    const rules = site && join(site, 'v', race, 'rules.txt');
    if (rules && existsSync(rules) && !(await get(folder + 'rules.txt')).equals(readFileSync(rules)))
      throw new Error('Wrong race rules under ' + folder);
    if (bundle.sha !== expected.sha) throw new Error('Stale manifest under ' + folder);
    await Promise.all(['index.html', 'offline-shell.js', 'src/main.js', 'src/core/version.js', 'src/core/race-files.js', 'src/net/conn.js', 'src/ui/online.js'].map(async path => {
      const data = await get(folder + (path === 'index.html' ? '' : path));
      const hash = createHash('sha256').update(data).digest('hex');
      if (hash !== expected.files[path]?.[0] || hash !== bundle.files[path]?.[0]) throw new Error('Wrong or missing ' + folder + path);
    }));
  }
  console.log(`Live race ${current}, protocol ${h.minProtocol}–${h.protocol}. Verified ${races.size} kept games${site ? '' : ` for ${entries.length} registered releases`}.`);
}

// The server reads a new release on its next poll.
for (let attempt = 1; ; attempt++) {
  try { await verify(); break; }
  catch (e) {
    if (attempt >= 4) throw e;
    console.warn(e.message); await delay(3000);
  }
}
