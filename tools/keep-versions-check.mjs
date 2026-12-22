#!/usr/bin/env node
/* Which Snaps a deploy keeps online play for (tools/snap-versions.mjs), with the Store, GitHub, and the live site played by
   this file. A Snap cannot change its game, so one that is forgotten here locks its players out of Online. */
import assert from 'node:assert/strict';
import { snapVersions } from './snap-versions.mjs';

const commit = n => String(n).padStart(40, '0'), race = n => String(n).padStart(14, '0');
const site = 'https://billionaire-kart.okgodoit.com';
const listed = [{ store: 'testflight', version: '1.0.0-1', commit: commit(1), race: race(1) }];
let said;
console.warn = text => said.push(text);
console.log = () => {};

/* `live` and `kept` are builds by number: number N is commit N with race version N, unless `races` says otherwise.
   `stable` is what the Store serves per architecture. `down` is whatever does not answer. `hours` is how long ago a build
   was made, and `released` how long ago the public Snap came out; without them, long ago. */
async function keeps({ live = 9, kept = [], stable = [live, live], own = race(10), down = [], tags = n => commit(n), races = {}, hours = {}, released = 999 }) {
  said = [];
  const r = n => race(races[n] ?? n), bundle = n => ({ sha: commit(n), at: n in hours ? Date.now() / 1000 - hours[n] * 3600 : 1000 + n, race: r(n) });
  const get = async url => {
    if (down.some(d => url.includes(d))) throw new Error('answered 429');
    if (url === site + '/bundle.json') return bundle(live);
    if (url === site + '/healthz') return { ok: true, kept: [race(1), ...kept.map(r)] };
    const at = kept.find(n => url === `${site}/v/${r(n)}/bundle.json`);
    if (at) return bundle(at);
    assert.ok(url.startsWith('https://api.snapcraft.io/'), url);
    return { 'channel-map': [...stable.map(n => ({ version: `1.0.0-${n}`, channel: { track: 'latest', risk: 'stable', 'released-at': new Date(Date.now() - released * 3600e3).toISOString() } })), { version: '1.0.0-99', channel: { track: 'latest', risk: 'edge' } }] };
  };
  const found = await snapVersions(listed, own, { get, commitOf: async version => tags(+version.split('-')[1]) });
  for (const e of found) assert.ok(e.store === 'snap' && /^[\w.-]+$/.test(e.version) && /^[0-9a-f]{40}$/.test(e.commit));
  assert.equal(new Set(found.map(e => e.commit)).size, found.length, 'one build for each commit');
  return found.map(e => +e.commit).sort((a, b) => a - b);
}

// The usual day: the public Snap is the live site's. It stays, with the newest from before, and the listed one is not repeated.
assert.deepEqual(await keeps({ kept: [3, 4, 5, 6, 7, 8] }), [5, 6, 7, 8, 9]);
assert.deepEqual(said, []);
// A deploy starts before the live site's Snap is out: both that one and the public one can still be played.
assert.deepEqual(await keeps({ live: 9, stable: [3, 3], kept: [3, 4, 5, 6, 7, 8] }), [3, 5, 6, 7, 8, 9]);
// A busy day: 3 was public until the Snap of 9 came out, and the Snaps of 4 to 8 never did. Most computers still have 3.
const busy = { 2: 60, 3: 40, 4: 3, 5: 2.5, 6: 2, 7: 1.5, 8: 1, 9: 0.5 };
assert.deepEqual(await keeps({ kept: [2, 3, 4, 5, 6, 7, 8], hours: busy }), [3, 4, 5, 6, 7, 8, 9]);
// Releases had to wait for days, and 3 was public all that time. It stays for a day after 9 came out.
assert.deepEqual(await keeps({ kept: [3, 4, 5, 6, 7, 8], released: 2 }), [3, 5, 6, 7, 8, 9]);
// However busy it was, a deploy has its own time limit.
const many = Array.from({ length: 20 }, (_, i) => 20 + i);
assert.equal((await keeps({ live: 40, own: race(41), kept: many, hours: Object.fromEntries([...many, 40].map(n => [n, (41 - n) / 2])) })).length, 13);
// Half a release. Each architecture has its own version.
assert.deepEqual(await keeps({ stable: [9, 8] }), [8, 9]);
// Nothing in the race changed, or the App Store list has it: no second copy of the same rules.
assert.deepEqual(await keeps({ own: race(9), kept: [8] }), [8]);
assert.deepEqual(await keeps({ races: { 9: 1 }, kept: [8] }), [8]);
// Without the Store, or without the tag of its version, everything that is kept today stays.
for (const problem of [{ down: ['api.snapcraft.io'] }, { stable: [] }, { stable: [2, 2], tags: () => undefined }, { stable: [2, 2], tags: () => { throw new Error('no network'); } }]) {
  assert.deepEqual(await keeps({ kept: [3, 4, 5, 6, 7, 8], ...problem }), [3, 4, 5, 6, 7, 8, 9]);
  assert.equal(said.length, 1, 'it says so');
}
// One kept game that cannot be read is named, and the others stay.
assert.deepEqual(await keeps({ kept: [7, 8], down: [race(7)] }), [8, 9]);
assert.ok(said.length === 1 && said[0].includes(race(7)));
// Without the live site the public Snap is still found, by its tag. A build tells its race version.
assert.deepEqual(await keeps({ stable: [8, 8], down: [site] }), [8]);
assert.equal(said.length, 1);
// With nothing to go by, the deploy goes on.
assert.deepEqual(await keeps({ down: ['http'] }), []);
assert.equal(said.length, 2);
process.stdout.write('keep-versions: Snap checks passed\n');
