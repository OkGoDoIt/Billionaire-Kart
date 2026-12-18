#!/usr/bin/env node
/* Headless races for testing and balance. Runs full AI-only races at many times
   real speed and reports lap times, incidents, and item statistics.
   Usage: node tools/sim.mjs [--track id] [--races n] [--cc 150] [--level normal] [--quick] [--verbose]
          [--seed n]     another repeatable set of fields and race seeds (default 0, the usual set)
          [--balance]    shipping tracks only, then a table of average finish and win rate per racer
          [--rotate]     with --balance, give each racer each grid position and AI form once per full roster
                         (node tools/sim.mjs --balance --rotate --races 32 runs two complete rotations per track)
          [--trial]      a solo Time Trial on each shipping track (or --track id) by the game's autopilot (the 'hard'
                         AI driving the player's kart, with the Time Trial's three boosts), once with every racer at
                         --cc (default 150); prints each track's fastest run and the leaderboard floor it gives
                         (src/content/achievements.js TRIAL_FLOOR_MS: 0.7 of that time, rounded down to the second) */
import { readdirSync } from 'node:fs';
import { Track } from '../src/track/track.js';
import { Race } from '../src/race/race.js';
import { AIDriver } from '../src/race/ai.js';
import { RACERS } from '../src/content/racers.js';
import { makeRng } from '../src/core/util.js';
import { takeSlot } from './slot.mjs';

await takeSlot('sim');   // a few heavy jobs at a time on this machine: see slot.mjs

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const a = args[i]; if (a.startsWith('--')) { const k = a.slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; } }
if (opt.trial) {
  const { TRACKS } = await import('./tracks.mjs'), cc = +(opt.cc || 150), floors = {};
  let missing = 0;
  for (const def of opt.track ? TRACKS.filter(t => t.id === opt.track) : TRACKS) {
    const track = new Track(def);
    let best = null;
    for (const racer of RACERS) {
      // as the game's development loop runs it (?auto=1): the player's kart in a Time Trial, driven by AIDriver 'hard'
      const race = new Race({ track, cc, seed: 18, entries: [{ racer, player: 0, autoTrick: false, assist: { steer: 0 } }], mode: 'timetrial' });
      const k = race.players[0], pilot = new AIDriver(k, 'hard', makeRng(99));
      for (let steps = 0; race.state !== 'done' && steps < 60 * 60 * 10; steps++) {
        race.step(1 / 60, [pilot.think(1 / 60)]);
        for (const kart of race.karts) kart.events.length = 0;
        race.events.length = 0;
      }
      const t = k.finished && !k.dnfEstimate ? k.finishTime : NaN;
      if (opt.verbose) console.log(`  ${def.id} ${racer.id}: ${Number.isFinite(t) ? t.toFixed(2) + ' s' : 'did not finish'}`);
      if (Number.isFinite(t) && (!best || t < best.t)) best = { t, racer: racer.id };
    }
    if (!best) { console.log(`${def.id}: no finished run (no floor)`); missing++; continue; }
    floors[def.id] = Math.floor(best.t * 0.7) * 1000;
    console.log(`${def.id}: fastest autopilot run ${best.t.toFixed(2)} s (${best.racer}), floor ${floors[def.id]} ms`);
  }
  console.log('TRIAL_FLOOR_MS = ' + JSON.stringify(floors));
  process.exit(missing ? 1 : 0);
}
const trackIds = opt.track ? [opt.track] : readdirSync(new URL('../src/tracks/', import.meta.url)).filter(f => f.endsWith('.js') && !(opt.balance && f.startsWith('_'))).map(f => f.replace('.js', ''));
const races = +(opt.races || (opt.quick ? 2 : 6)), cc = +(opt.cc || 150), level = opt.level || 'normal', seed = +(opt.seed || 0) * 7919;
const DT = 1 / 60;
let failed = 0;
const table = Object.fromEntries(RACERS.map(r => [r.id, { racer: r, n: 0, pos: 0, wins: 0, podiums: 0 }]));

for (const id of trackIds) {
  const def = (await import(`../src/tracks/${id}.js`)).default;
  const track = new Track(def);
  const agg = { laps: [], finish: [], rescues: 0, hits: 0, items: {}, draws: Array.from({ length: 8 }, () => ({})), stuck: 0, drifts: 0, boosts: 0, wall: 0, cuts: {}, winByStat: {}, nan: 0, dnf: 0, spread: [], lead: 0 };
  const t0 = performance.now(); let simT = 0;
  for (let r = 0; r < races; r++) {
    // Reusing the same random fields on every track can give one racer the strongest
    // rival and another the same weak form all day. Hold the draw fixed for a full
    // rotation, then reshuffle for a different set of opponents and a new rival.
    const rotate = opt.balance && opt.rotate;
    const draw = rotate ? trackIds.indexOf(id) * 7919 + Math.floor(r / RACERS.length) : r;
    const roster = makeRng(1000 + draw * 77 + seed).shuffle(RACERS.slice());
    const field = rotate ? Array.from({ length: 8 }, (_, i) => roster[(i + r) % roster.length]) : roster.slice(0, 8);
    const race = new Race({ track, cc, seed: 500 + draw + seed, entries: field.map(racer => ({ racer, player: -1, level })) });
    let steps = 0; const maxSteps = 60 * 60 * 6;
    while (race.state !== 'done' && steps < maxSteps) {
      race.step(DT); steps++;
      for (const k of race.karts) {
        if (!Number.isFinite(k.x + k.y + k.z + k.yaw + k.vx + k.vz)) { agg.nan++; k.x = 0; k.y = 0; k.z = 0; k.vx = 0; k.vz = 0; k.yaw = 0; }
        for (const e of k.events) {
          if (e.type === 'rescue') agg.rescues++;
          else if (e.type === 'hit') agg.hits++;
          else if (e.type === 'itemReady') { agg.items[e.data] = (agg.items[e.data] || 0) + 1; const row = agg.draws[Math.min(7, k.rank - 1)]; row[e.data] = (row[e.data] || 0) + 1; }
          else if (e.type === 'miniTurbo') agg.drifts++;
          else if (e.type === 'wall') agg.wall++;
          else if (e.type === 'shortcut') { const c = agg.cuts[e.data.name] || (agg.cuts[e.data.name] = { n: 0, boost: 0 }); c.n++; if (e.data.boost) c.boost++; }
        }
        k.events.length = 0;
      }
      race.events.length = 0;
    }
    simT += steps * DT;
    if (race.state !== 'done') { agg.dnf++; if (opt.verbose) console.log(`  race ${r}: did not finish; laps ${race.karts.map(k => k.lap).join(',')}`); }
    const res = race.results();
    if (res.length) {
      agg.finish.push(res[0].time); agg.spread.push(res[res.length - 1].time - res[0].time);
      for (const k of race.karts) for (const t of k.lapTimes) agg.laps.push(t);
      const w = res[0].racer; agg.winByStat[w.id] = (agg.winByStat[w.id] || 0) + 1;
      for (const x of res) { const t = table[x.racer.id]; t.n++; t.pos += x.rank; if (x.rank === 1) t.wins++; if (x.rank <= 3) t.podiums++; }
    }
    if (opt.verbose) console.log(`  race ${r}: ` + res.map(x => `${x.racer.id}:${x.time.toFixed(1)}`).join(' '));
  }
  const ms = performance.now() - t0;
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN, min = a => a.length ? Math.min(...a) : NaN;
  console.log(`\n${def.name} — ${races} races, ${cc}cc ${level}, ${track.length.toFixed(0)} m, sim ${(simT / (ms / 1000)).toFixed(0)}x real time`);
  console.log(`  winner time avg ${avg(agg.finish).toFixed(1)} s | lap avg ${avg(agg.laps).toFixed(1)} best ${min(agg.laps).toFixed(1)} s | field spread avg ${avg(agg.spread).toFixed(1)} s`);
  console.log(`  per race: hits ${(agg.hits / races).toFixed(1)}, rescues ${(agg.rescues / races).toFixed(1)}, mini-turbos ${(agg.drifts / races).toFixed(0)}, wall hits ${(agg.wall / races).toFixed(0)}`);
  console.log(`  items drawn: ${Object.entries(agg.items).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  if (opt.verbose) agg.draws.forEach((row, i) => console.log(`    P${i + 1}: ${Object.entries(row).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`));
  if (Object.keys(agg.cuts).length) console.log(`  shortcuts taken: ${Object.entries(agg.cuts).map(([k, v]) => `${k} ${v.n}${v.boost ? ` (${v.boost} on a boost)` : ''}`).join(', ')}`);
  console.log(`  winners: ${Object.entries(agg.winByStat).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  const bad = agg.nan || agg.dnf;
  if (bad) { failed++; console.log(`  FAIL: ${agg.nan} NaN states, ${agg.dnf} unfinished races`); }
}
if (opt.balance) {
  // a fair share of wins is 1/8 of the races a racer started
  const rows = Object.values(table).filter(t => t.n).sort((a, b) => b.wins / b.n - a.wins / a.n || a.pos / a.n - b.pos / b.n);
  const total = rows.reduce((a, t) => a + t.wins, 0);
  console.log(`\nRacer balance — ${total} races, ${cc}cc ${level}, seed ${opt.seed || 0} (fair win rate 12.5%)`);
  console.log('  ' + 'racer'.padEnd(16) + 'spd acc han wgt'.padEnd(18) + 'starts'.padStart(7) + 'avg finish'.padStart(12) + 'wins'.padStart(7) + 'win rate'.padStart(10) + 'podium'.padStart(9));
  for (const t of rows) {
    const st = t.racer.stats;
    console.log('  ' + t.racer.id.padEnd(16) + `${st.speed}   ${st.accel}   ${st.handling}   ${st.weight}`.padEnd(18) + String(t.n).padStart(7) + (t.pos / t.n).toFixed(2).padStart(12) + String(t.wins).padStart(7) + `${(100 * t.wins / t.n).toFixed(1)}%`.padStart(10) + `${(100 * t.podiums / t.n).toFixed(0)}%`.padStart(9));
  }
}
process.exit(failed ? 1 : 0);
