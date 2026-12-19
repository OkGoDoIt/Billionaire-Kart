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

export async function checkArchive(app, archive, url = health, { entry, waitMs = 0, onWait } = {}) {
  if (!Object.hasOwn(games, app) || !archive) throw new Error('Usage: node scripts/check-archive.mjs ios|mac <path.xcarchive>');
  const game = join(archive, 'Products/Applications', games[app]);
  const race = readFileSync(join(game, 'race.txt'), 'utf8').trim();
  const { sha, race: bundled } = JSON.parse(readFileSync(join(game, 'bundle.json'), 'utf8'));
  if (!/^[0-9a-f]{14}$/.test(race) || race !== bundled || !/^[0-9a-f]{40}$/.test(sha)) throw new Error(`Invalid game version in ${game}`);

  if (entry && (entry.commit !== sha || entry.race !== race))
    throw new Error(`${app}: archived game ${sha} (race ${race}) does not match ${entry.store} ${entry.version} in apps/store-versions.json`);

  // The server polls for new race versions every two seconds and may itself be restarting.
  const until = Date.now() + waitMs;
  let waiting = false;
  for (let failures = 0; ; ) {
    try {
      const response = await fetch(url, { redirect: 'error', cache: 'no-store', headers: { Origin: 'bkapp://game' }, signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error(`/healthz returned ${response.status}`);
      if (response.headers.get('access-control-allow-origin') !== 'bkapp://game') throw new Error('The Apple app cannot read /healthz');
      const h = await response.json();
      if (h?.ok !== true) throw new Error('The online server is unavailable');
      // A current race disappears on the next game deploy unless it is also kept.
      if (!Array.isArray(h.kept) || !h.kept.includes(race)) {
        if (Date.now() < until) {
          if (!waiting) onWait?.(race);
          waiting = true;
          failures = 0;
          await delay(Math.min(10000, until - Date.now()));
          continue;
        }
        const next = entry ? `Retry with --commit ${sha} after the deploy.`
          : `To add a missing entry, use your marketing version and build number in node tools/with-slot.mjs node tools/keep-versions.mjs --add testflight VERSION-BUILD ${sha}.`;
        throw new Error(`${app}: production is not keeping race ${race}. Commit and deploy apps/store-versions.json before uploading. ${next}`);
      }
      checkProtocols([], h, sha);
      return race;
    } catch (e) {
      if (++failures === 3) throw e;
      await delay(2500);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(`Production keeps race ${await checkArchive(process.argv[2], process.argv[3])}.`); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
