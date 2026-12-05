/* Drive Apple's three physical laps through the same progress and finish paths used
   in play. Controlled positions let us hit each side of a stripe exactly. */
import assert from 'node:assert/strict';
import { SURFACES, Track, makeGroundHit } from '../src/track/track.js';
import { Race } from '../src/race/race.js';
import { RACERS } from '../src/content/racers.js';
import applePark from '../src/tracks/apple-park.js';
import { takeSlot } from './slot.mjs';

await takeSlot('section laps');
const track = new Track(applePark);
const dt = 1 / 60;
const [secondLap, finalLap, finish] = track.lapLines;
const position = {};
const hit = makeGroundHit();
const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) < tolerance, `${message} (${a} vs ${b})`);

function makeRace() {
  const race = new Race({ track, cc: 150, countdown: 0, items: false, coins: false,
    entries: [{ racer: RACERS[0], player: 0 }] });
  race.step(dt);
  return race;
}

function sample(race, s) {
  const [kart] = race.karts;
  track.pointAt(s, 0, position);
  Object.assign(kart, position);
  track.ground(kart.x, kart.z, -1, hit, kart.y);
  race.time += dt;
  kart._progress(hit, dt);
  race._rank();
  race._finish(dt);
  return hit.s;
}

function approach(race, start, end) {
  for (let s = start + 0.5; s < end; s += 0.5) sample(race, s);
  return sample(race, end);
}

const race = makeRace();
const [kart] = race.karts;
assert.equal(race.laps, 3);
assert.equal(race.distance, finish);
assert.ok(0 < secondLap && secondLap < finalLap && finalLap < finish && finish < track.length);
assert.ok(kart.raceDistance < 0, 'the grid starts before the timing stripe');
assert.equal(kart.lap, 0);
let measured = approach(race, kart.raceDistance, 0.15);
assert.equal(kart.lap, 1);
const startedAt = kart.lapStart;
sample(race, -0.15);
assert.ok(kart.raceDistance < 0, 'reversing across the start moves back onto the grid');
measured = sample(race, 0.15);
assert.equal(kart.lapStart, startedAt, 'crossing the start again does not restart the clock');

for (const [index, line] of track.lapLines.entries()) {
  const before = approach(race, measured, line - 0.15);
  assert.equal(kart.lap, index + 1, 'the next lap has not started before its own stripe');
  assert.equal(kart.finished, false);
  const previousStart = kart.lapStart;
  const after = sample(race, line + 0.15);
  assert.equal(kart.lap, index + 2, 'each stripe counts one lap');
  assert.equal(kart.lapTimes.length, index + 1);
  const crossedAt = race.time - dt * (after - line) / (after - before);
  near(kart.lapTimes[index], crossedAt - previousStart, 1e-5, 'the lap split is timed within the physics step');
  if (index < 2) {
    sample(race, line - 0.15);
    measured = sample(race, line + 0.15);
    assert.equal(kart.lap, index + 2, 'reversing and recrossing a floor cannot earn a second lap');
    near(kart.lapStart, crossedAt, 1e-5, 'recrossing preserves the lap start time');
    near(kart.raceProgress, measured / finish, 1e-6, 'standings use the physical race distance');
  }
}

assert.deepEqual(kart.events.filter(event => event.type === 'lap').map(event => event.data), [1, 2, 3, 4]);
assert.equal(kart.events.filter(event => event.type === 'finalLap').length, 1);
assert.equal(kart.finished, true);
assert.equal(kart.raceProgress, 1);
assert.equal(kart.raceDistance, finish);
near(race.results()[0].time, startedAt + kart.lapTimes.reduce((total, lapTime) => total + lapTime, 0), 1e-5, 'lap splits agree with the race result');

// Set the kart on the approach without granting the skipped checkpoints, then cross normally.
const skipped = makeRace();
const [skippedKart] = skipped.karts;
approach(skipped, skippedKart.raceDistance, 0.15);
track.pointAt(secondLap - 0.15, 0, position);
skippedKart.place(position.x, position.y, position.z, track.yawAt(secondLap));
sample(skipped, secondLap + 0.15);
assert.equal(skippedKart.lap, 1, 'the correct stripe still requires its preceding checkpoints');
assert.equal(skippedKart.lapTimes.length, 0);

// A snapped projection onto another floor must invoke the rescue path and preserve prior progress.
const displaced = makeRace();
const [displacedKart] = displaced.karts;
const safe = secondLap / 2;
approach(displaced, displacedKart.raceDistance, safe);
sample(displaced, finalLap + 0.15);
assert.equal(displacedKart.lap, 1, 'landing on the roof cannot skip the design floor');
assert.ok(displacedKart.rescueT > 0);
for (let frame = 0; displacedKart.rescueT > 0 && frame < 180; frame++) displaced.step(dt);
assert.equal(displacedKart.rescueT, 0, 'the rescue returns the kart to a drivable state');
assert.equal(displacedKart.lap, 1);
near(displacedKart.raceDistance, safe, 16, 'the rescue returns to the last valid floor');

// Nearby centerlines on different floors must still select their own road using elevation.
for (const [a, b, end] of [[0, secondLap, finalLap], [secondLap, finalLap, finish]]) {
  let closePair;
  for (let i = Math.ceil((a + 20) / track.ds); !closePair && i < (b - 20) / track.ds; i++) {
    for (let j = Math.ceil((b + 20) / track.ds); j < (end - 20) / track.ds; j++) {
      if (Math.hypot(track.px[i] - track.px[j], track.pz[i] - track.pz[j]) < 10 && track.py[j] - track.py[i] >= 7) {
        closePair = [i, j];
        break;
      }
    }
  }
  assert.ok(closePair, 'adjacent laps share the headquarters footprint at distinct elevations');
  for (const i of closePair) {
    const ground = track.ground(track.px[i], track.pz[i], -1, hit, track.py[i]);
    assert.ok(ground.onRoad, 'the floor beneath each kart is drivable');
    near(ground.s, track.ds * i, track.ds * 1.01, 'ground query stays on the correct floor');
    near(ground.planeY, track.py[i], 0.5, 'ground height matches the correct floor');
  }
}
// A grip change applies within its painted lane while keeping both choices on the same timed route.
const [polished] = applePark.laneSurfaces;
const polishStart = track.sAtCp(polished.from), polishEnd = track.sAtCp(polished.to);
const midLane = (polishStart + polishEnd) / 2;
for (const [s, lat, surface] of [
  [polishStart - 4, polished.lat, SURFACES.road],
  [midLane, polished.lat, SURFACES.polished],
  [midLane, -polished.lat, SURFACES.road],
  [polishEnd + 4, polished.lat, SURFACES.road],
]) {
  const point = track.pointAt(s, lat, position), ground = track.ground(point.x, point.z, -1, hit, point.y);
  assert.ok(ground.onRoad, 'both material choices remain on the timed route');
  assert.equal(ground.surface, surface);
  near(ground.s, s, track.ds, 'the material boundary does not change progress');
}
// A dense field must choose a branch before the foldable's center divider.
const pack = new Race({ track, cc: 150, seed: 1, countdown: 0, items: false, coins: false,
  entries: RACERS.slice(0, 8).map(racer => ({ racer, player: -1, level: 'normal' })) });
pack.step(dt);
pack.time = 60;
const entry = track.sAtCp(29.04), exit = track.sAtCp(30.4);
for (const rival of pack.karts) {
  const s = entry - Math.floor(rival.slot / 2) * 3, lat = rival.slot % 2 ? 2 : -2;
  const point = track.pointAt(s, lat, position), yaw = track.yawAt(s);
  rival.place(point.x, point.y, point.z, yaw, Math.round(s / track.ds));
  rival.circuit = 0;
  rival.lap = 2;
  rival.cpNext = 2;
  rival.lapStart = 50;
  rival.speed = rival.fwd = 24;
  rival.vx = Math.sin(yaw) * rival.speed;
  rival.vz = Math.cos(yaw) * rival.speed;
}
for (let frame = 0; frame < 6 / dt && pack.karts.some(rival => rival.s < exit); frame++) {
  pack.step(dt);
}
assert.ok(pack.karts.every(rival => rival.s >= exit), 'the entire field gets through the foldable');
assert.ok(pack.karts.every(rival => !rival.events.some(e => e.type === 'rescue')), 'no rival needs a tow at the divider');

console.log('section-laps-check: ok');
