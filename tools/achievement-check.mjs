/* What each achievement asks for (src/content/achievements.js) is what the game checks (src/platform/achievements.js): just
   short of it earns nothing, and exactly that earns it. Whoever has one keeps it, whatever its rule says today.
   Run: node tools/achievement-check.mjs (fast, no browser). Exits non-zero on any failure. */
import assert from 'node:assert/strict';
import { ACHIEVEMENTS } from '../src/content/achievements.js';
import { CHECKS, Counters, beatGhost } from '../src/platform/achievements.js';
import { TRACKS } from '../src/content/tracks.js';
import { cleanSave } from '../src/core/save.js';

const line = Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, a.line]));
const save = more => cleanSave({ stats: {}, trophies: {}, ...more });
const cup = (key, rank = 1, stars = 1) => save({ trophies: { [key]: { rank, points: 60, stars } } });
/** One race of one player, through the counters: `events` are [type, data] of the kart or { hit } for a rival hit with an item. */
function race({ events = [], rank = 1, stats = {}, net = null, trialBest = null, mode = 'race', time = 90 } = {}) {
  const me = { stats: { hitsTaken: 1, overtakes: 0, airtime: 0, ...stats }, rank }, rivals = [1, 2, 3].map(() => ({}));
  const counters = new Counters({ race: { players: [me], karts: [me, ...rivals] }, config: { mode, cc: 150 }, net, trialBest });
  for (const e of events) if (e.hit) counters.event('race', { type: 'kartHit', data: { by: me, victim: rivals[0], with: e.hit } }, null); else counters.event('kart', { type: e[0], data: e[1] }, me);
  return counters.run(me, { rank, time });
}
const times = (n, ...list) => Array.from({ length: n }, () => list).flat();
const ride = n => [['itemUse', 'bailout'], ...times(n, { hit: 'bailout' })];
const ghosts = n => save({ stats: Object.fromEntries(TRACKS.slice(0, n).map(t => ['ghost:' + t.id, 1])) });
const none = save();

/* id: what its line must say, then short of it, then exactly it. */
const RULES = {
  cup_seed: [/Seed Round Cup/, [cup('seed:50', 2)], [cup('seed:50')]],
  cup_unicorn: [/100cc or faster/, [cup('unicorn:50')], [cup('unicorn:100')]],
  cup_offshore: [/150cc or faster/, [cup('offshore:100')], [cup('offshore:150')]],
  three_stars: [/every race.*150cc or faster/, [cup('seed:100', 1, 3)], [cup('seed:150', 1, 3)]],
  beat_ghost: [/five tracks/, [ghosts(4)], [ghosts(5)]],
  rocket_start: [/rocket start and win/, [none, race({ events: [['rocketStart', 1]], rank: 2 })], [none, race({ events: [['rocketStart', 1]] })]],
  purple_sparks: [/purple three times in one race/, [none, race({ events: times(2, ['driftTier', 3], ['miniTurbo', 3]) })], [none, race({ events: times(3, ['driftTier', 3], ['miniTurbo', 3]), rank: 8 })]],
  too_big_to_fail: [/three rivals with one Government Bailout/, [none, race({ events: [...ride(2), ...ride(2)] })], [none, race({ events: [...ride(1), ...ride(3)], rank: 8 })]],
  hypergrowth: [/twenty overtakes in one race and win/, [none, race({ stats: { overtakes: 30 }, rank: 2 })], [none, race({ stats: { overtakes: 20 } })]],
  cloud_native: [/thirty seconds in the air/, [none, race({ stats: { airtime: 29.9 } })], [none, race({ stats: { airtime: 30 }, rank: 8 })]],
  going_public: [/Win an online race/, [none, { ...race({ net: {}, rank: 2 }) }], [none, race({ net: {} })]],
};
for (const [id, [says, short, enough]] of Object.entries(RULES)) {
  assert.match(line[id], says, `${id}: the line says what is asked`);
  assert.ok(!CHECKS[id](...short), `${id}: just short of it is not enough`);
  assert.ok(CHECKS[id](...enough), `${id}: and that is`);
}
assert.ok(!CHECKS.rocket_start(none, race({ events: [['rocketStart', 0.7]] })), 'a good rocket start is not a perfect one');
assert.ok(!CHECKS.hypergrowth(none, race({ stats: { overtakes: 19 } })), 'nineteen overtakes are not twenty');
assert.ok(!CHECKS.going_public(none, race()), 'a race on this device is not online');
assert.ok(beatGhost(race({ mode: 'timetrial', trialBest: 90.1 })) && !beatGhost(race({ mode: 'timetrial', trialBest: 90 })) && !beatGhost(race({ mode: 'timetrial' })), 'a ghost is beaten only by a faster time');

// Game Center takes 1,000 points in all and 100 at most for one, and Play Games steps of five.
assert.ok(ACHIEVEMENTS.reduce((n, a) => n + a.points, 0) <= 1000 && ACHIEVEMENTS.every(a => a.points % 5 === 0 && a.points >= 5 && a.points <= 100));
assert.ok(ACHIEVEMENTS.every(a => a.id === 'challenge_beaten' || CHECKS[a.id]), 'every achievement can be earned');
console.log(`achievement-check: ok (${ACHIEVEMENTS.length} achievements, ${Object.keys(RULES).length} rules on both sides of the line)`);
