#!/usr/bin/env node
/* Brings the descriptions and points of the achievements in App Store Connect in line with the game
   (editions/store/gameCenterResources.json, which gamekit.mjs writes from src/content/achievements.js).

     node apps/apple/scripts/achievement-texts.mjs           what differs; changes nothing
     node apps/apple/scripts/achievement-texts.mjs --write   change exactly that

   It only edits achievements that are there, in the languages they have there. It never adds, archives, or removes one, never
   changes a name or an id, and never submits anything to App Review. An achievement goes through App Review with an app
   version, so --write refuses, before it changes anything, unless every achievement it would touch has a version that is still
   being prepared. What waits for review, is in it, or has been through it belongs to that app version, whose rules it
   describes (apps/apple/AppStore/game-center.md). */
import { readFileSync } from 'node:fs';

const EDITABLE = 'PREPARE_FOR_SUBMISSION';

/** What differs, as the requests that would change it: { id, achievement, what, path, data }, points that go down first. */
export async function differences(apple, appId, resources) {
  const { data: detail } = await apple('GET', `/apps/${appId}/gameCenterDetail`);
  const { data: there } = await apple('GET', `/gameCenterDetails/${detail.id}/gameCenterAchievements?limit=200`);
  const byId = new Map(there.filter(a => !a.attributes.archived).map(a => [a.attributes.vendorIdentifier, a]));
  const missing = resources.achievements.filter(a => !byId.has(a.vendorIdentifier));
  if (missing.length || byId.size !== resources.achievements.length) throw new Error(`App Store Connect has ${byId.size} achievements and the game ${resources.achievements.length}; missing there: ${missing.map(a => a.vendorIdentifier).join(', ') || 'none'}`);
  const changes = [];
  for (const a of resources.achievements) {
    const remote = byId.get(a.vendorIdentifier), change = (what, path, type, id, attributes, less = false) => changes.push({ id: a.vendorIdentifier, achievement: remote.id, what, less, path, data: { type, id, attributes } });
    if (remote.attributes.points !== a.points) change(`points ${remote.attributes.points} -> ${a.points}`, `/gameCenterAchievements/${remote.id}`, 'gameCenterAchievements', remote.id, { points: a.points }, a.points < remote.attributes.points);
    const { data: texts } = await apple('GET', `/gameCenterAchievements/${remote.id}/localizations?limit=200`);
    for (const { locale, name, beforeEarnedDescription, afterEarnedDescription } of resources.achievementLocalizations[a.vendorIdentifier]) {
      const text = texts.find(t => t.attributes.locale === locale);
      if (!text) throw new Error(`${a.vendorIdentifier} has no ${locale} text in App Store Connect`);
      if (text.attributes.name !== name) throw new Error(`${a.vendorIdentifier} is called "${text.attributes.name}" there and "${name}" in the game`);
      if (text.attributes.beforeEarnedDescription !== beforeEarnedDescription || text.attributes.afterEarnedDescription !== afterEarnedDescription)
        change(`"${text.attributes.beforeEarnedDescription}" -> "${beforeEarnedDescription}"`, `/gameCenterAchievementLocalizations/${text.id}`, 'gameCenterAchievementLocalizations', text.id, { beforeEarnedDescription, afterEarnedDescription });
    }
  }
  return changes.sort((a, b) => b.less - a.less);   // Apple allows 1,000 points in all at any moment
}

/** The achievements among these changes that may not be edited now, with why. Asked of Apple anew each time. */
export async function locked(apple, changes) {
  const out = [];
  for (const [achievement, id] of new Map(changes.map(c => [c.achievement, c.id]))) {
    const { data } = await apple('GET', `/v2/gameCenterAchievements/${achievement}/versions?limit=50`);
    const newest = [...data].sort((a, b) => b.attributes.version - a.attributes.version)[0]?.attributes;
    if (newest?.state !== EDITABLE) out.push(`${id} (${newest ? `version ${newest.version} is ${newest.state}` : 'no version'})`);
  }
  return out;
}

/** Make the changes. Nothing is changed when any of them is locked. */
export async function write(apple, changes) {
  const no = await locked(apple, changes);
  if (no.length) throw new Error(`nothing was changed. These belong to an app version that App Review has or had: ${no.join(', ')}. See apps/apple/AppStore/game-center.md.`);
  for (const c of changes) await apple('PATCH', c.path, c.data);
}

if (import.meta.main) {
  const { apple, appId } = await import('./connect.mjs');
  const { resources } = JSON.parse(readFileSync(new URL('../../../editions/store/gameCenterResources.json', import.meta.url), 'utf8'));
  const changes = await differences(apple, appId, resources), asked = process.argv.includes('--write');
  for (const c of changes) console.log(`differs: ${c.id}: ${c.what}`);
  try {
    if (asked) await write(apple, changes);
    console.log(`achievement-texts: ${changes.length ? `${changes.length} ${asked ? 'changed' : 'to change (--write)'}` : 'App Store Connect agrees with the game'}`);
  } catch (e) { console.error(`achievement-texts: ${e.message}`); process.exitCode = 1; }
}
