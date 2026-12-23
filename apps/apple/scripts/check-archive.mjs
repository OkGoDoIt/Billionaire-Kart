#!/usr/bin/env node
/* Test the actual archive against production before TestFlight can distribute it.
   Also runs on its own for manual uploads, without App Store Connect credentials. */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { checkProtocols } from '../../../tools/keep-versions.mjs';
import { languages } from '../../../src/i18n/index.js';

const games = { ios: 'BillionaireKart.app/Game', mac: 'Billionaire Kart.app/Contents/Resources/Game' };
const health = 'https://billionaire-kart.okgodoit.com/healthz';

// Check the signed product itself. A working game language picker does not
// guarantee that the shell, settings, and extensions have their own resources.
export function checkLanguages(app, game, files, expected) {
  const tags = [];
  for (const [path, [hash]] of Object.entries(files)) {
    const match = /^i18n\/packs\/([a-z]{2}(?:-[A-Za-z]{2,4})?)\.json$/.exec(path);
    if (!match) continue;
    if (createHash('sha256').update(readFileSync(join(game,path))).digest('hex') !== hash)
      throw Error(`${app}: damaged archived language pack ${path}`);
    tags.push(match[1]);
  }
  if (!tags.length && !expected && !files['src/i18n/index.js']) return; // Frozen releases predating language packs.
  const missing = (expected || Object.keys(languages)).filter(tag => tag !== 'en' && !tags.includes(tag));
  if (missing.length) throw Error(`${app}: missing archived language packs for ${missing.join(', ')}`);
  const resources = dirname(game);
  const tables = [['', 'Localizable'], ['', 'AppShortcuts']];
  if (app === 'ios') tables.push(['', 'InfoPlist'], ['Settings.bundle', 'Root'],
    ['PlugIns/BillionaireKartWidgets.appex', 'Localizable']);
  for (const [folder, table] of tables) {
    const path = tag => join(resources,folder,tag+'.lproj',table+'.strings');
    const english = readFileSync(path('en'));
    for (const tag of tags) {
      const words = readFileSync(path(tag));
      if (!english.length || !words.length || words.equals(english))
        throw Error(`${app}: missing translation in ${path(tag)}`);
    }
  }
  console.log(`${app}: verified ${tags.length} archived game packs and ${tables.length} native tables in ${tags.length+1} languages`);
}

// Build notes and invitations can be translated even for an English-only
// binary. Verify Apple's processed app bundle independently of those fields.
export async function checkUploadedLanguages(apple, id, expected) {
  const response = await apple('GET', `/builds/${id}?include=buildBundles&fields[buildBundles]=bundleType,locales`);
  const app = response.included?.find(b => b.type === 'buildBundles' && b.attributes.bundleType === 'APP');
  const locales = (app?.attributes.locales || []).map(tag => tag.replaceAll('_','-'));
  const missing = expected.filter(tag => !locales.includes(tag));
  if (missing.length) throw Error(`TestFlight app bundle missing languages: ${missing.join(', ')}`);
  return locales;
}

export async function checkArchive(app, archive, url = health, { entry, waitMs = 0, onWait, expectedLanguages } = {}) {
  if (!Object.hasOwn(games, app) || !archive) throw new Error('Usage: node scripts/check-archive.mjs ios|mac <path.xcarchive>');
  const game = join(archive, 'Products/Applications', games[app]);
  const race = readFileSync(join(game, 'race.txt'), 'utf8').trim();
  const { sha, race: bundled, files } = JSON.parse(readFileSync(join(game, 'bundle.json'), 'utf8'));
  if (!/^[0-9a-f]{14}$/.test(race) || race !== bundled || !/^[0-9a-f]{40}$/.test(sha)) throw new Error(`Invalid game version in ${game}`);

  if (entry && (entry.commit !== sha || entry.race !== race))
    throw new Error(`${app}: archived game ${sha} (race ${race}) does not match ${entry.store} ${entry.version} on the list of store builds`);
  checkLanguages(app, game, files, expectedLanguages);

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
      // The race that the site has now is gone after the next deploy, unless the build is on the list by then.
      if (!Array.isArray(h.kept) || !h.kept.includes(race) && !(entry && h.race === race)) {
        if (Date.now() < until) {
          if (!waiting) onWait?.(race);
          waiting = true;
          failures = 0;
          await delay(Math.min(10000, until - Date.now()));
          continue;
        }
        const next = entry ? `Retry with --commit ${sha} after the deploy.`
          : `Put it on the list first, with your marketing version and build number: node tools/with-slot.mjs node tools/keep-versions.mjs --add testflight VERSION-BUILD ${sha}`;
        throw new Error(`${app}: the live server does not keep race ${race}. ${next}`);
      }
      checkProtocols([], h, sha);
      return race;
    } catch (e) {
      if (++failures === 3) throw e;
      await delay(2500);
    }
  }
}

if (import.meta.main ?? (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)) {
  try { console.log(`Production keeps race ${await checkArchive(process.argv[2], process.argv[3])}.`); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
