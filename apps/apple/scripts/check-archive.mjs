#!/usr/bin/env node
/* Test the actual archive against production before TestFlight can distribute it.
   Also runs on its own for manual uploads, without App Store Connect credentials. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { checkProtocols } from '../../../tools/keep-versions.mjs';

const games = { ios: 'BillionaireKart.app/Game', mac: 'Billionaire Kart.app/Contents/Resources/Game' };
const health = 'https://billionaire-kart.okgodoit.com/healthz';

export async function checkArchive(app, archive, url = health) {
  if (!Object.hasOwn(games, app) || !archive) throw new Error('Usage: node scripts/check-archive.mjs ios|mac <path.xcarchive>');
  const game = join(archive, 'Products/Applications', games[app]);
  const race = readFileSync(join(game, 'race.txt'), 'utf8').trim();
  const { sha, race: bundled } = JSON.parse(readFileSync(join(game, 'bundle.json'), 'utf8'));
  if (!/^[0-9a-f]{14}$/.test(race) || race !== bundled || !/^[0-9a-f]{40}$/.test(sha)) throw new Error(`Invalid game version in ${game}`);

  // The server polls for new race versions every two seconds and may itself be restarting.
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { redirect: 'error', cache: 'no-store', headers: { Origin: 'bkapp://game' }, signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error(`/healthz returned ${response.status}`);
      if (response.headers.get('access-control-allow-origin') !== 'bkapp://game') throw new Error('The Apple app cannot read /healthz');
      const h = await response.json();
      if (h?.ok !== true) throw new Error('The online server is unavailable');
      if (race !== h.race && !(Array.isArray(h.kept) && h.kept.includes(race)))
        throw new Error(`${app}: production does not accept race ${race} yet. Deploy the game or register ${sha} in apps/store-versions.json and deploy before uploading.`);
      checkProtocols([], h, sha);
      return race;
    } catch (e) {
      if (attempt === 3) throw e;
      await delay(2500);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(`Production accepts race ${await checkArchive(process.argv[2], process.argv[3])}.`); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
