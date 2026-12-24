#!/usr/bin/env node
/* Brings the descriptions of the achievements in App Store Connect in line with the game
   (editions/store/gameCenterResources.json, which gamekit.mjs writes from src/content/achievements.js).

     node apps/apple/scripts/achievement-texts.mjs           what differs; changes nothing
     node apps/apple/scripts/achievement-texts.mjs --write   gives each of those a new version with the game's words

   A description describes the rules of an app version, so it goes through App Review with the first one that has them:
   ops/stores does this step for a submission and sends the new versions with it (apps/apple/AppStore/game-center.md). By hand
   it is only for looking, or for one that the job could not finish. It never adds, archives, or removes an achievement, never
   changes a name or an id, and never submits anything to App Review. What waits for review or is in it stays as it is.
   Points stay too: Apple lets nobody change them once players have the achievement. */
import { readFileSync } from 'node:fs';
import { pages } from './pages.mjs';

// Apple's states for the newest version of an achievement (GameCenterVersionState). In any other, nobody here knows what to do.
const OUT = 'LIVE', EDITABLE = ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED'], WITH_APPLE = ['READY_FOR_REVIEW', 'WAITING_FOR_REVIEW', 'IN_REVIEW', 'ACCEPTED', 'PENDING_RELEASE'];

/** One achievement as Apple has it: its newest version, and the texts there that are not the game's. */
async function newest(apple, achievement, id, wanted) {
  const { data, included } = await pages(apple, `/v2/gameCenterAchievements/${achievement}/versions?limit=50&include=localizations`);
  const version = data.sort((a, b) => b.attributes.version - a.attributes.version)[0];
  if (!version) throw new Error(`${id} has no version in App Store Connect`);
  const own = (version.relationships?.localizations?.data || []).map(l => l.id), texts = [];
  for (const { locale, name, beforeEarnedDescription, afterEarnedDescription } of wanted) {
    const text = included.find(i => own.includes(i.id) && i.attributes.locale === locale);
    if (!text) throw new Error(`${id} has no ${locale} text in App Store Connect`);
    if (text.attributes.name !== name) throw new Error(`${id} is called "${text.attributes.name}" there and "${name}" in the game`);
    if (text.attributes.beforeEarnedDescription !== beforeEarnedDescription || text.attributes.afterEarnedDescription !== afterEarnedDescription)
      texts.push({ id: text.id, was: text.attributes.beforeEarnedDescription, attributes: { beforeEarnedDescription, afterEarnedDescription } });
  }
  return { id, achievement, version: version.id, state: version.attributes.state, wanted, texts };
}

/** Every achievement of the game as Apple has it. Changes nothing. */
export async function achievements(apple, appId, resources) {
  const { data: detail } = await apple('GET', `/apps/${appId}/gameCenterDetail`);
  const there = (await pages(apple, `/gameCenterDetails/${detail.id}/gameCenterAchievements?limit=200`)).data.filter(a => !a.attributes.archived);
  const byId = new Map(there.map(a => [a.attributes.vendorIdentifier, a])), missing = resources.achievements.filter(a => !byId.has(a.vendorIdentifier));
  if (missing.length || byId.size !== resources.achievements.length) throw new Error(`App Store Connect has ${byId.size} achievements and the game ${resources.achievements.length}; missing there: ${missing.map(a => a.vendorIdentifier).join(', ') || 'none'}`);
  const all = [];
  for (const { vendorIdentifier: id, points } of resources.achievements) all.push({ ...await newest(apple, byId.get(id).id, id, resources.achievementLocalizations[id]), points: [byId.get(id).attributes.points, points] });
  const odd = all.filter(a => ![OUT, ...EDITABLE, ...WITH_APPLE].includes(a.state));
  if (odd.length) throw new Error(`nothing was changed. Somebody has to look at ${odd.map(a => `${a.id} (${a.state})`).join(', ')} in App Store Connect`);
  return all;
}

/** Gives the ones that differ the game's words, and names the versions that are ready to go to App Review. */
export async function write(apple, all) {
  const ready = [];
  for (let a of all) {
    if (a.state === OUT && a.texts.length) {
      await apple('POST', '/v2/gameCenterAchievementVersions', { type: 'gameCenterAchievementVersions', relationships: { achievement: { data: { type: 'gameCenterAchievements', id: a.achievement } } } });
      a = await newest(apple, a.achievement, a.id, a.wanted);
    }
    if (!EDITABLE.includes(a.state)) continue;
    for (const t of a.texts) await apple('PATCH', `/v2/gameCenterAchievementLocalizations/${t.id}`, { type: 'gameCenterAchievementLocalizations', id: t.id, attributes: t.attributes });
    ready.push(a.version);
  }
  return ready;
}

if (import.meta.main) {
  const { apple, appId } = await import('./connect.mjs');
  const { resources } = JSON.parse(readFileSync(new URL('../../../editions/store/gameCenterResources.json', import.meta.url), 'utf8'));
  try {
    const all = await achievements(apple, appId, resources), differ = all.filter(a => a.texts.length), stays = all.filter(a => a.points[0] !== a.points[1]);
    for (const a of differ) for (const t of a.texts) console.log(`differs: ${a.id} (${a.state}): "${t.was}" -> "${t.attributes.beforeEarnedDescription}"`);
    if (stays.length) console.log(`other points in the game, which stay as they are in App Store Connect: ${stays.map(a => `${a.id} ${a.points[0]} (${a.points[1]})`).join(', ')}`);
    const open = differ.filter(a => !WITH_APPLE.includes(a.state)).length;
    if (process.argv.includes('--write')) await write(apple, all);
    console.log(`achievement-texts: ${differ.length} differ, ${differ.length - open} of them are with App Review${open ? `, and ${open} ${process.argv.includes('--write') ? 'have the new words now' : 'can be changed (--write)'}` : ''}`);
  } catch (e) { console.error(`achievement-texts: ${e.message}`); process.exitCode = 1; }
}
