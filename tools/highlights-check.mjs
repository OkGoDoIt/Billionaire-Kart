/* node tools/highlights-check.mjs — replay the three Mars Colony results,
   plus a quiet race long enough to wrap the capture buffer. */
import assert from 'node:assert/strict';
import { takeSlot } from './slot.mjs';
import { Race } from '../src/race/race.js';
import { Track } from '../src/track/track.js';
import { AIDriver } from '../src/race/ai.js';
import { RACERS, RACER_BY_ID } from '../src/content/racers.js';
import { makeRng } from '../src/core/util.js';
import { Highlights } from '../src/game/highlights.js';
import mars from '../src/tracks/mars-colony.js';

await takeSlot('highlights');
const track = new Track(mars), racer = RACER_BY_ID.zuck, dt = 1 / 60;

function run(seed, trial = false) {
  const rivals = trial ? [] : makeRng(seed).shuffle(RACERS.filter(r => r !== racer)).slice(0, 7);
  const entries = rivals.map(racer => ({ racer, player: -1, level: 'normal' }));
  entries.push({ racer, player: 0, assist: { steer: 0 } });
  const race = new Race({ track, entries, cc: 100, seed: seed + 17, mode: trial ? 'timetrial' : 'race' });
  const driver = race.players[0], pilot = new AIDriver(driver, 'hard', makeRng(99));
  const highlights = new Highlights(race);
  let steps = 0;
  while (race.state !== 'done' && ++steps < 300 * 60) {
    race.step(dt, [pilot.think(dt)]);
    const n = driver.events.length, m = race.events.length;
    highlights.step(race);
    assert.equal(driver.events.length, n);
    assert.equal(race.events.length, m);
    if (steps % 5 === 0) {  // several ticks between frames, just as in a slow browser
      for (const kart of race.karts) kart.events.length = 0;
      race.events.length = 0;
    }
  }
  assert.equal(race.state, 'done');
  const tape = highlights.finish(race.results());
  assert.equal(tape.slot, driver.slot);
  assert.equal(tape.duration, race.time);
  assert.ok(tape.clips.length >= 2 && tape.clips.length <= 4);
  let end = 0;
  for (const { start, at, end: until } of tape.clips) {
    assert.ok(start > end && start <= at && at <= until && until <= tape.duration);
    end = until;
  }
  assert.equal(tape.clips.at(-1).kind, 'finish');
  assert.equal(tape.clips.at(-1).at, driver.finishTime);
  const pose = {};
  for (const k of race.karts) {
    assert.equal(tape.racers[k.slot], k.racer.id);
    assert.equal(tape.pose(k.slot, race.time, pose), pose);
    assert.ok(Math.hypot(pose.x - k.x, pose.y - k.y, pose.z - k.z) < .001);
  }
  return tape;
}

const comeback = run(1), win = run(42), trial = run(1, true);
assert.deepEqual(comeback.story, { from: 5 });
assert.equal(comeback.pose(comeback.slot, comeback.photoTime).rank, 3);
assert.ok(comeback.clips.some(c => c.kind === 'attack'));
assert.equal(win.story.gap.toFixed(3), '0.053');
assert.equal(win.pose(win.slot, win.photoTime).rank, 1);
assert.equal(trial.story.air.toFixed(2), '2.07');
assert.equal(trial.pose(trial.slot, trial.photoTime).trick, true);
assert.equal(trial.pose(trial.slot, trial.clips.find(c => c.kind === 'jump').end).grounded, true);
assert.equal(trial.clips.at(-1).duel, undefined);

// The third-place driver was closer to fourth than second. Both of the
// recorded battles change hands during the closing shot.
for (const [tape, opponent, seconds] of [[comeback, 'murdoch', '0.083'], [win, 'holmes', '0.053']]) {
  const { duel, start, at, end } = tape.clips.at(-1);
  assert.equal(tape.racers[duel.slot], opponent);
  assert.equal(duel.winner, tape.slot);
  assert.equal(duel.gap.toFixed(3), seconds);
  assert.equal(duel.line, at);
  assert.ok(duel.margin(start) < 0 && duel.margin(at - .1) > 0);
  for (let t = start; t < at; t += 1 / 30) assert.ok(Number.isFinite(duel.margin(t)));
  assert.equal(duel.margin(at), duel.gap);
  assert.equal(duel.margin(end), duel.gap);
}

// Accelerating along the same path, an eighth of a second apart. The
// crossing falls between ticks and both indicated speeds are zero.
const chase = new Race({ track, entries: [{ racer, player: 0 }, { racer: RACER_BY_ID.sam, player: -1 }] });
chase.frozen = false;
const [me, them] = chase.karts;
me.rank = 2;
const history = new Highlights(chase);
for (let step = 0; step <= 16.5 * 60; step++) {
  chase.time = step / 60;
  me.s = chase.time ** 2;
  them.s = (chase.time + .125) ** 2;
  me.rescueT = step === 600 ? 1 : 0;
  history.step(chase);
}
const compare = (time, other) => history.finish([
  { isPlayer: true, rank: 2, time, kart: me }, { rank: 1, kart: them, time: time - .125, ...other },
]).clips.at(-1).duel;
const loss = compare(12);
assert.equal(loss.winner, them.slot);
assert.equal(loss.line, 11.875);
assert.ok(Math.abs(loss.margin(11.456) + .125) < .0001);
assert.equal(loss.margin(loss.line), -.125);
assert.equal(loss.margin(10), null);  // no measurement during a rescue
assert.equal(compare(12, { estimated: true }), undefined);
assert.equal(compare(12, { time: 12.1 }), undefined);  // order contradicts the clock
assert.equal(compare(10), undefined);  // part of the lookback has already wrapped

// A short-lived change of rank is not a pass. A DNF can't create a winning margin.
const race = new Race({ track, entries: [{ racer, player: 0 }, { racer: RACER_BY_ID.sam, player: -1 }] });
const [k, rival] = race.karts;
race.frozen = false;
k.rank = 2;
const quiet = new Highlights(race);
for (let step = 0; step <= 60 * 250 + 1; step++) {
  race.time = step * dt;
  k.x = race.time; rival.x = k.x + 1;
  k.yaw = race.time < 240 ? Math.PI - .1 : -Math.PI + .1;
  k.rank = race.time >= 230 && race.time < 230.5 || race.time >= 249 ? 1 : 2;
  race.order = k.rank === 1 ? [k, rival] : [rival, k];
  if (step === 60 * 250 + 1) race.state = 'done';
  quiet.step(race);
}
const results = [{ isPlayer: true, rank: 1, time: race.time }, { rank: 2, time: race.time + .1, estimated: true }];
const still = quiet.finish(results);
assert.deepEqual(still.story, {});
assert.equal(still.clips.length, 1);
assert.ok(still.start > 0);
const mid = still.pose(0, 240 - 1 / 24);
assert.ok(Math.abs(mid.x - (240 - 1 / 24)) < .001 && Math.abs(Math.abs(mid.yaw) - Math.PI) < .001);
assert.equal(still.pose(0, race.time).x, Math.fround(k.x));
assert.equal(quiet.finish([results[0], { rank: 2, time: race.time + .30 }]).story.gap, .30);
assert.deepEqual(quiet.finish([results[0], { rank: 2, time: race.time + .301 }]).story, {});
assert.equal(quiet.finish([{ ...results[0], estimated: true }]), null);
assert.equal(new Highlights({ ...race, net: {} }).finish(results), null);
assert.equal(new Highlights({ ...race, players: [k, rival] }).finish(results), null);

// Reusing the same event queues over several simulation ticks must not
// duplicate a boost, shift a cut, or confuse two same-size batches.
function shortTrial(drawEvery) {
  const trial = new Race({ track, entries: [{ racer, player: 0 }], mode: 'timetrial' });
  const k = trial.players[0], capture = new Highlights(trial);
  trial.frozen = false;
  for (let step = 0; step <= 25 * 60; step++) {
    const t = trial.time = step * dt;
    if (t === 8 || t === 18) k.emit('boost', 'mushroom');
    k.boostT = t >= 8 && t < 9 || t >= 18 && t < 19 ? 1 : 0;
    k.speed = k.baseTop * (k.boostT ? 1.2 : 1);
    k.trick = t >= 12 && t < 13;
    k.grounded = !k.trick;
    if (t === 13) k.emit('trickLand');
    k.rescueT = t >= 19 && t < 21 ? 21 - t : 0;
    if (t === 25) trial.state = 'done';
    capture.step(trial);
    if (step % drawEvery === 0) k.events.length = 0;
  }
  return capture.finish([{ isPlayer: true, rank: 1, time: 25 }]);
}
const fast = shortTrial(1), slow = shortTrial(11);
assert.deepEqual(slow.clips, fast.clips);
assert.deepEqual(slow.clips.map(c => c.kind), ['boost', 'jump', 'finish']);
assert.ok(slow.photoTime > 8 && slow.photoTime < 9);  // the clean boost, away from the tow
assert.deepEqual(slow.story, {});
console.log('highlights-check: ok');
