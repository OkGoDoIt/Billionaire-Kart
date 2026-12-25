/* Exercise the actual foreground loop across slow frames, a backward timestamp,
   and a long interruption. The race runs on level ground without other karts. */
import assert from 'node:assert/strict';
import { takeSlot } from './slot.mjs';
import { Track } from '../src/track/track.js';
import { Race } from '../src/race/race.js';
import { RACERS, RACER_BY_ID } from '../src/content/racers.js';
import { NetRace } from '../src/net/netrace.js';

import { fmtTime } from '../src/core/util.js';
import { fmtGap } from '../src/i18n/index.js';

assert.equal(fmtTime(59.96), '1:00.0');
assert.equal(fmtTime(588.888), '9:48.9');
assert.equal(fmtTime(null), '-:--.-');
assert.equal(fmtGap(0.013), '13 ms');
assert.equal(fmtGap(0.0002), 'less than 1 ms');

globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false });
const { App } = await import('../src/game/app.js');
const { RaceSession, MAX_FRAME_TIME, STEP } = await import('../src/game/session.js');
await takeSlot('foreground race clock');
const track = new Track({ id: 'flat', width: 40, path: [[-500, 0, -500], [-500, 0, 500], [500, 0, 500], [500, 0, -500]].map(p => ({ p })) });
const noop = () => {};
// A second transition can arrive while the first one is still releasing its track.
{
  const app = Object.create(App.prototype);
  let release, built = 0, pendingTap = true;
  app.resetFlyoverTaps = () => { pendingTap = false; };
  app.session = { dispose: () => new Promise(resolve => { release = resolve; }) };
  const start = () => app._stage(() => { built++; return { view: { warm: noop } }; });
  const first = start(), second = start();
  assert.equal(pendingTap, false, 'a double tap cannot carry across a scene change');
  assert.equal(built, 0, 'a replacement waits for the original disposal');
  release();
  assert.equal(await first, null);
  assert.ok(await second);
  assert.equal(built, 1);
  assert.equal(app.freed, null);
}
// The results screen remains interactive while the next cup track loads.
{
  const { CUPS } = await import('../src/content/cups.js');
  const { keepCup, keptCup } = await import('../src/game/resume.js');
  const cup = CUPS[0], ids = RACERS.slice(0, 8).map(r => r.id);
  const gp = { cup, tracks: cup.tracks, index: 0, grid: ids.slice(1), order: ids, cc: 150, level: 'hard',
    totals: Object.fromEntries(ids.map((id, i) => [id, 8 - i])), places: Object.fromEntries(ids.map((id, i) => [id, [i + 1]])) };
  const starts = [];
  const app = Object.assign(Object.create(App.prototype), {
    gp, flow: { players: 1, devices: ['any'], racers: ids.slice(0, 1) }, input: { touch: {} }, save: { settings: {} },
    menus: { screen: {}, close: noop }, _note: noop, _wake: noop, _lockLandscape: noop, transition() { starts.push(this.lastConfig.trackId); },
  });
  keepCup(app, true);
  const abandoned = app.startCup(CUPS[1]);
  app.menus.screen = {};
  await abandoned;
  assert.equal(keptCup().cup.id, cup.id, 'an abandoned start preserves the previous standings');
  const presses = [app.gpNext(), app.gpNext(), app.gpNext()];
  assert.equal(keptCup().raced, true, 'keep the last completed race while loading');
  await Promise.all(presses);
  assert.deepEqual(starts, [cup.tracks[1]], 'repeated taps start just the next race');
  assert.equal(keptCup().next, 1);
}

function sample(fps) {
  let next;
  globalThis.requestAnimationFrame = f => { next = f; };
  const race = new Race({ track, cc: 150, countdown: 0, entries: [{ racer: RACERS[1], player: 0 }], items: false, coins: false });
  const app = { gfx: { render: noop }, input: { poll: () => [{ throttle: 1 }] } };
  const view = { cams: [], snapshot: noop, update: noop };
  app.session = Object.assign(Object.create(RaceSession.prototype), { race, phase: 'racing', view, app, hudOf: new Map(), guides: [], acc: 0 });
  App.prototype.run.call(app);
  const from = performance.now();
  for (let frame = 0; frame <= 4 * fps; frame++) next(from + frame * 1000 / fps);
  const end = race.time;
  next(from + 3999);
  assert.equal(race.time, end);
  next(from + 34000);
  assert.ok(race.time - end <= MAX_FRAME_TIME + STEP);
  const lost = race.time;
  app.gfx.contextLost = true;
  next(from + 35000);
  app.gfx.contextLost = false; app.gfx.restoring = true;
  next(from + 36000);
  assert.equal(race.time, lost, 'no local time charged during loss or texture restoration');
  app.gfx.restoring = null;
  next(from + 36100);
  assert.ok(race.time > lost && race.time - lost <= 0.1 + STEP);
  return end;
}
const reference = sample(60);
assert.ok(4 - reference <= 2 * STEP);
for (const fps of [120, 30, 15, 12, 10, 8, 6, 4]) assert.ok(Math.abs(sample(fps) - reference) <= STEP + 1e-6, fps + ' fps lost race time');

// Touch and a controller sharing the same race. Pause-menu changes apply now,
// a phone dropping out cannot reset either driver's choice, and trials stay unassisted.
{
  const race = new Race({ track, seed: 1, entries: RACERS.slice(0, 2).map((racer, player) => ({ racer, player })) });
  const app = { flickReady: () => true }, config = { mode: 'race', seed: 4 };
  const session = Object.assign(Object.create(RaceSession.prototype), { app, config, race, touch: {}, touchIndex: 1 });
  const assists = () => { session.applyDrivingSettings(); return race.players.map(k => k.assist.steer); };
  assert.deepEqual(assists(), [0, 1]);
  app.save = { settings: { touchSteer: false, smartSteer: true, autoTrick: false } };
  assert.deepEqual(assists(), [1, 0]);
  session._withAway([{ away: true }, {}]);
  assert.deepEqual(race.players.map(k => k.autoTrick), [false, false]);
  app.save.settings.touchSteer = true;
  assert.deepEqual(assists(), [1, 1]);
  config.mode = 'timetrial';
  assert.deepEqual(assists(), [0, 0]);
}
// A cup can reorder the grid between races. The TV here has no driver of its own. A
// controller, a touch driver, and a local pad retain the panes they joined in.
{
  const members = [
    { id: 'tv', displayOnly: true }, { id: 'phone' },
    { id: 'a', device: 'tv', local: 'p3' }, { id: 'b', device: 'tv', local: 'p2' },
  ].map(m => ({ connected: true, screen: 'tv', ...m }));
  const slots = [members[3], members[1], members[2]].map(({ id, device }, slot) =>
    ({ slot, member: id, owner: device || id, device: device || id, racer: RACERS[slot].id }));
  const room = { unified: true, phase: 'race', members, race: { slots, startAt: 0, seed: 99, n: 2 } };
  const me = 'tv', devices = new Map([['p2', 'pad0'], ['p3', 'touch']]);
  let reclaim = false;
  const conn = { on: () => noop, sendBinary: noop, send: noop, now: () => 0, ping: active => { reclaim = active; } };
  const config = { net: { room, me, devices, NetRace, conn } };
  RaceSession.prototype._onlineConfig.call({ app: {} }, config);
  assert.deepEqual(config.players.map(p => p.device), ['touch', 'pad0']);
  assert.deepEqual(NetRace.screenSlots(room, me).map(s => s.member), ['phone', 'a', 'b']);
  assert.deepEqual(NetRace.screenSlots(room, 'phone').map(s => s.member), ['phone']);
  const race = new Race({ ...NetRace.raceOptions(room, me, RACER_BY_ID, () => track), countdown: 0 });
  const net = new NetRace({ race, room, me, conn });
  assert.deepEqual(race.players.map(k => k.slot), [2, 0]);
  for (let i = 0; i < 15; i++) race.step(STEP, [{}, { throttle: 1 }]);
  assert(race.karts[0].speed > 1 && race.karts[1].puppet && race.karts[2].speed < 0.1, 'only the player on the gas accelerates: ' + race.karts.map(k => k.speed));
  const sent = [];
  conn.send = m => sent.push(m);
  net._applyFinished([{ slot: 2, rank: 1, time: 0.24 }]);
  net._scan();
  assert(race.players[0].finished && !sent.some(m => m.t === 'finish'), 'resuming the first driver must not duplicate an existing finish');
  net.heard[0] = 'phone'; net.pp[0].raw = {};
  net._claim();
  assert(reclaim, 'the first local driver finishing must not prevent the other reclaiming their kart');
  net.dispose();
}
console.log('race-clock-check: ok');
