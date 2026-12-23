#!/usr/bin/env node
/* Brings the descriptions and points of the achievements in App Store Connect in line with the game
   (editions/store/gameCenterResources.json, which gamekit.mjs writes from src/content/achievements.js).

     node apps/apple/scripts/achievement-texts.mjs           what differs; changes nothing
     node apps/apple/scripts/achievement-texts.mjs --write   change exactly that

   It only edits achievements that are there, in the languages they have there. It never adds, archives, or removes one, never
   changes a name or an id, and never submits anything to App Review. Run --write once the build with the new rules is on
   TestFlight, so that the words and the rules change together. */
import { readFileSync } from 'node:fs';
import { apple, appId } from './connect.mjs';

const write = process.argv.includes('--write');
const { resources } = JSON.parse(readFileSync(new URL('../../../editions/store/gameCenterResources.json', import.meta.url), 'utf8'));
const { data: detail } = await apple('GET', `/apps/${appId}/gameCenterDetail`);
const { data: there } = await apple('GET', `/gameCenterDetails/${detail.id}/gameCenterAchievements?limit=200`);
const byId = new Map(there.filter(a => !a.attributes.archived).map(a => [a.attributes.vendorIdentifier, a]));
const missing = resources.achievements.filter(a => !byId.has(a.vendorIdentifier));
if (missing.length || byId.size !== resources.achievements.length) throw new Error(`App Store Connect has ${byId.size} achievements and the game ${resources.achievements.length}; missing there: ${missing.map(a => a.vendorIdentifier).join(', ') || 'none'}`);

const changes = [];
for (const a of resources.achievements) {
  const remote = byId.get(a.vendorIdentifier);
  if (remote.attributes.points !== a.points) changes.push({ id: a.vendorIdentifier, what: `points ${remote.attributes.points} -> ${a.points}`, less: a.points < remote.attributes.points,
    path: `/gameCenterAchievements/${remote.id}`, data: { type: 'gameCenterAchievements', id: remote.id, attributes: { points: a.points } } });
  const { data: texts } = await apple('GET', `/gameCenterAchievements/${remote.id}/localizations?limit=200`);
  for (const want of resources.achievementLocalizations[a.vendorIdentifier]) {
    const text = texts.find(t => t.attributes.locale === want.locale);
    if (!text) throw new Error(`${a.vendorIdentifier} has no ${want.locale} text in App Store Connect`);
    if (text.attributes.name !== want.name) throw new Error(`${a.vendorIdentifier} is called "${text.attributes.name}" there and "${want.name}" in the game`);
    const { beforeEarnedDescription, afterEarnedDescription } = want;
    if (text.attributes.beforeEarnedDescription !== beforeEarnedDescription || text.attributes.afterEarnedDescription !== afterEarnedDescription)
      changes.push({ id: a.vendorIdentifier, what: `"${text.attributes.beforeEarnedDescription}" -> "${beforeEarnedDescription}"`, path: `/gameCenterAchievementLocalizations/${text.id}`,
        data: { type: 'gameCenterAchievementLocalizations', id: text.id, attributes: { beforeEarnedDescription, afterEarnedDescription } } });
  }
}
changes.sort((a, b) => !!b.less - !!a.less);   // points that go down first: Apple allows 1,000 in all at any moment
for (const c of changes) { if (write) await apple('PATCH', c.path, c.data); console.log(`${write ? 'changed' : 'differs'}: ${c.id}: ${c.what}`); }
console.log(`achievement-texts: ${changes.length ? `${changes.length} ${write ? 'changed' : 'to change (--write)'}` : 'App Store Connect agrees with the game'}`);
