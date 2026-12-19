#!/usr/bin/env node
/* Online play, headless (docs/online-protocol.md). Several simulated devices in one process, each with
   its own Race + NetRace + Conn, joined by an in-memory relay that does what the server does during a race:
   relays snapshots (only from a slot's owner) and events, keeps the finishing order, hands the karts of a device
   that has stopped driving to the CPU owner and back, and keeps the shared clock. Links have latency, jitter, and TCP-style
   stalls: a lost packet delays everything behind it by a retransmit time; nothing is ever dropped. Frames
   written in the same moment travel in one packet, so the stall rate is per packet, not per frame.

   Usage: node tools/net-check.mjs [--only conn,tracking,items,...] [--quick] [--verbose]
          node tools/net-check.mjs --pages [...]   two real pages and the real server instead: see tools/net-pages.mjs
   Prints PASS/FAIL per check and exits 1 on any failure.

   Latency in the tracking table is one-way device to device (each device-to-server link carries half). */
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { takeSlot } from './slot.mjs';
import { Race } from '../src/race/race.js';
import { AIDriver } from '../src/race/ai.js';
import { getTrack } from './tracks.mjs';
import { RACERS, RACER_BY_ID } from '../src/content/racers.js';
import { makeRng, mod } from '../src/core/util.js';
import { Conn } from '../src/net/conn.js';
import { NetRace, STEP_MS } from '../src/net/netrace.js';
import { encodeSnap, decodeSnap, readHeader, SNAP_BYTES, TIMERS } from '../src/net/codec.js';

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const a = args[i]; if (a.startsWith('--')) { const k = a.slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; } }
if (opt.pages) { await import('./net-pages.mjs'); process.exit(process.exitCode || 0); }
await takeSlot('net-check');
const only = opt.only ? new Set(String(opt.only).split(',')) : null;
const STEP = 1 / 60, DELAY = 6, COUNTDOWN_STEPS = 216;
Math.random = makeRng(4711);   // reconnecting waits a random moment: the same one in every run
let failures = 0;
const result = (ok, name, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); return ok; };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const pct = (arr, p) => { if (!arr.length) return NaN; const s = Float64Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const mean = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : NaN;

/* ---------- simulated time ---------- */
class Sched {
  constructor() { this.t = 0; this.q = []; }
  at(t, fn) { const q = this.q; let i = q.length; while (i > 0 && q[i - 1].t > t) i--; q.splice(i, 0, { t, fn }); }
  after(ms, fn) { let live = true; this.at(this.t + ms, () => { if (live) fn(); }); return () => { live = false; }; }
  until(t) { while (this.q.length && this.q[0].t <= t) { const e = this.q.shift(); this.t = Math.max(this.t, e.t); e.fn(); } this.t = t; }
}

/* A one-way link: ordered like TCP. Each frame may stall (lost and retransmitted), holding up everything behind it. */
class Link {
  constructor(sched, rng, { latency = 40, jitter = 0.15, stall = 0, rto = 200 } = {}) { Object.assign(this, { sched, rng, latency, jitter, stall, rto }); this.last = 0; this.held = null; }
  /** The network is gone, and nobody is told: what is sent waits, and arrives in one go when it is back. The server
      skips snapshots for a device with more than 240 frames waiting (Connection.cs). */
  hold(on) { const h = this.held; this.held = on ? h || [] : null; if (!on) for (const [data, deliver] of h || []) this.send(data, deliver); }
  send(data, deliver) {
    if (this.held) { if (typeof data === 'string' || this.held.length < 240 || this.isUp) this.held.push([data, deliver]); return; }
    // frames written in the same moment travel in one packet and share its fate
    if (this.sched.t !== this.sentAt) {
      this.sentAt = this.sched.t;
      let at = this.sched.t + this.latency * (1 + this.jitter * this.rng());
      if (this.rng() < this.stall) at += this.rto;
      this.packetAt = Math.max(at, this.last); this.last = this.packetAt;
    }
    this.sched.at(this.packetAt, () => deliver(data));
  }
}

/* ---------- the relay: the race phase of the server ---------- */
class Relay {
  constructor(world, room) {
    this.world = world; this.room = room; this.members = new Map(); this.rejected = 0; this.latest = new Map();
    this.firstHumanFinish = null; this.silenceMs = 2000;
  }
  attach(id, down, sock) { const { peak = 0, rate = [] } = this.members.get(id) || {}; this.members.delete(id); this.members.set(id, { id, down, sock, droveAt: -Infinity, here: true, rate, peak }); }
  /** The socket closed: someone else drives at once. The seat stays. */
  detach(id) { const m = this.members.get(id); m.here = false; this._reassign(); }
  get now() { return this.world.sched.t; }
  sendTo(m, obj) { m.down.send(typeof obj === 'string' || obj instanceof ArrayBuffer ? obj : JSON.stringify(obj)); }
  broadcastRoom() { const s = JSON.stringify({ t: 'room', room: this.room }); for (const m of this.members.values()) this.sendTo(m, s); }
  others(id, data) { for (const m of this.members.values()) if (m.id !== id) this.sendTo(m, data); }
  receive(id, data, sock) {
    const m = this.members.get(id); if (!m?.here || m.sock !== sock) return;
    m.rate.push(this.now); while (this.now - m.rate[0] >= 1000) m.rate.shift(); m.peak = Math.max(m.peak, m.rate.length);
    if (typeof data !== 'string') {
      const h = readHeader(data), slot = h && this.room.race?.slots[h.slot];
      if (!slot || slot.owner !== id || this.room.phase !== 'race') { this.rejected++; return; }
      this._touch(m, true);
      this.latest.set(h.slot, { ...h, frame: data });
      this.others(id, data);
      return;
    }
    const msg = JSON.parse(data);
    if (msg.t === 'hello' || msg.t === 'ping') this._touch(m, msg.drive);
    switch (msg.t) {
      case 'hello': this.sendTo(m, { t: 'welcome', you: id, now: this.now }); this._reassign(); this.sendTo(m, { t: 'room', room: this.room }); break;
      case 'ping': this.sendTo(m, { t: 'pong', c: msg.c, now: this.now }); break;
      case 'loaded': for (const h of this.latest.values()) this.sendTo(m, h.frame); break;
      case 'ev': this.others(id, JSON.stringify({ t: 'ev', e: msg.e, from: id })); break;
      case 'finish': {
        const r = this.room.race, slot = r?.slots[msg.slot];
        if (!slot || slot.owner !== id || r.finished.some(f => f.slot === msg.slot)) break;
        r.finished.push({ slot: msg.slot, time: msg.time, rank: 0 });
        r.finished.sort((a, b) => a.time - b.time).forEach((f, i) => { f.rank = i + 1; });
        if (slot.member != null && this.firstHumanFinish == null) this.firstHumanFinish = this.now;
        this.broadcastRoom();
        break; }
    }
  }
  tick() {
    const r = this.room.race; if (!r || this.room.phase !== 'race') return;
    this._reassign();
    const all = r.finished.length === r.slots.length;
    if (all || (this.firstHumanFinish != null && this.now - this.firstHumanFinish > 30000) || this.now - r.startAt > 480000) this._end();
  }
  _touch(m, driving) { if (driving != null) m.droveAt = driving ? this.now : -Infinity; this._reassign(); }
  _canOwn(id) { const m = this.members.get(id); return !!m?.here && this.now - Math.max(m.droveAt, this.room.race.startAt) <= this.silenceMs; }
  _reassign() {
    if (this.room.phase !== 'race') return;
    const cpu = this._canOwn(this.room.host) ? this.room.host : [...this.members.keys()].find(id => this._canOwn(id));
    let changed = false;
    for (const s of this.room.race.slots) {
      const want = s.member != null && this._canOwn(s.member) ? s.member : cpu;
      if (want && want !== s.owner) { this.world.note(`relay: kart ${s.slot} goes from ${s.owner} to ${want}`); s.owner = want; s.moves = (s.moves || 0) + 1; changed = true; }
    }
    if (changed) this.broadcastRoom();
  }
  _end() {
    const r = this.room.race, L = this.world.track.length;
    const done = new Set(r.finished.map(f => f.slot));
    const rest = r.slots.filter(s => !done.has(s.slot)).sort((a, b) => (this.latest.get(b.slot)?.rd ?? -1e9) - (this.latest.get(a.slot)?.rd ?? -1e9));
    const results = [...r.finished.map(f => ({ slot: f.slot, time: f.time, estimated: false })), ...rest.map(s => ({ slot: s.slot, time: null, estimated: true }))]
      .map((x, i) => { const s = r.slots[x.slot]; return { ...x, racer: s.racer, member: s.member, rank: i + 1, points: [15, 12, 10, 8, 6, 4, 2, 1][i] || 0, before: null, after: null }; });
    void L;
    this.room.phase = 'results'; this.room.last = { trackId: r.trackId, results };
    this.broadcastRoom();
  }
}

/* ---------- a device: Conn + Race + NetRace, driven on simulated time ---------- */
class Device {
  constructor(world, id, idx, { comesIn = false } = {}) {
    this.world = world; this.id = id; this.idx = idx; this.frozen = false; this.hidden = false; this.held = [];
    this.offset = 1000 * (idx + 1) * 7.3 + 123.4;    // its own clock, unrelated to the server's
    const w = world; this.rng = makeRng(31 + idx * 17); this.gone = null; this.sockets = 0;
    this.conn = new Conn({ transport: () => this._socket(), clock: () => w.sched.t + this.offset, schedule: (fn, ms) => w.sched.after(ms, () => this._deliver(fn)),
      racing: () => !this.hidden && w.room.phase === 'race' });
    // a page that comes in during the race builds it from the room it is sent, as the game does
    if (comesIn) { const off = this.conn.on('room', m => { off(); this._load(m.room); }); } else this._load(JSON.parse(JSON.stringify(w.relay.room)));
  }
  /** A connection to the relay. The first is there at once; a later one opens as soon as the network lets it. */
  _socket() {
    const w = this.world, id = this.id, dev = this, up = new Link(w.sched, this.rng, w.link), down = new Link(w.sched, this.rng, w.link);
    up.isUp = true;
    const t = { open: false, up, down, onopen: null, onmessage: null, onclose: null, send(d) { if (!dev.frozen) up.send(d, x => w.relay.receive(id, x, t)); }, close() { if (dev.opening === t) dev.opening = null; } };
    const attach = () => w.relay.attach(id, { send: d => down.send(d, x => dev._deliver(() => t.onmessage?.(x))) }, t);
    if (!this.sockets++) { attach(); t.open = true; } else {
      t.begin = () => w.sched.after(w.link.latency * 4, () => { if (dev.opening !== t || dev.gone) return; dev.opening = null; attach(); dev._deliver(() => t.onopen?.()); });
      if (this.gone === 'refused') w.sched.after(5, () => t.onclose?.()); else { this.opening = t; if (!this.gone) t.begin(); }
    }
    return this.transport = t;
  }
  /** The network goes: 'silent' (nothing arrives and nobody is told) or 'refused' (the connection breaks, and no other can be made). */
  cut(how) {
    this.gone = how; const t = this.transport;
    if (how === 'silent') { t.up.hold(true); t.down.hold(true); } else { this.world.relay.detach(this.id); t.onclose?.(); }
    this.cutSocket = t;
  }
  mend() { this.gone = null; this.cutSocket.up.hold(false); this.cutSocket.down.hold(false); this.opening?.begin(); }
  _load(room) {
    const w = this.world, id = this.id;
    this.race = new Race(NetRace.raceOptions(room, id, RACER_BY_ID, getTrack));
    this.net = new NetRace({ race: this.race, conn: this.conn, room, me: id, delay: w.delay });
    this.pilots = new Map(this.race.karts.filter(k => k.isPlayer).map(k => [k.slot, new AIDriver(k, 'hard', makeRng(99 + k.slot))]));
    this.script = null;            // (kart, n) => input | undefined: overrides the autopilot
    this.rec = this.race.karts.map(() => ({ x: [], z: [], y: [], s: [], fin: [], own: [], rescue: [], hitT: [], ff: [], shrink: [], play: [] }));
    this.hits = this.race.karts.map(() => []); this.seen = this.race.karts.map(() => []); this.explosions = []; this.dodged = []; this.ff = 0; this.nan = 0;
    this.events = []; this.took = [];   // took: where each kart was when this device took it over
  }
  _deliver(fn) { if (this.frozen) this.held.push(fn); else fn(); }
  freeze() { this.frozen = true; }
  /** A hidden page: it no longer steps, but its timers and messages go on. */
  hide() { this.hidden = true; this.net.rest(); }
  show() { this.hidden = false; }
  resume() { this.frozen = false; const h = this.held; this.held = []; for (const fn of h) fn(); }
  tick() {
    if (this.frozen || this.hidden || !this.net) return;
    const net = this.net, race = this.race, target = net.targetStep();
    const ff = target - net.n > 120;
    if (ff) this.ff++;
    while (net.n < target) {
      const inputs = [];
      for (const k of race.players) {
        if (ff) continue;   // the game gives its karts no input while it catches up (RaceSession._frameOnline)
        const s = this.script?.(k, net.n);
        inputs[k.playerIndex] = s || (k.puppet ? undefined : this.pilots.get(k.slot).think(STEP));
      }
      const n = net.n;
      race.step(STEP, inputs);
      this._record(n, ff);
    }
  }
  _record(n, ff) {
    const race = this.race;
    for (const k of race.karts) {
      const r = this.rec[k.slot];
      if (!k.puppet && !r.own[n - 1]) this.took.push({ n, slot: k.slot, x: k.x, z: k.z, rd: k.raceDistance, lap: k.lap, item: k.item });
      r.shrink[n] = k.shrinkT > 0 ? 1 : 0; r.x[n] = k.x; r.z[n] = k.z; r.s[n] = k.hit.s; r.fin[n] = k.finished; r.y[n] = k.y; r.own[n] = k.puppet ? 0 : 1; r.rescue[n] = k.rescueT > 0 ? 1 : 0; r.hitT[n] = k.hitT; r.ff[n] = ff ? 1 : 0; r.play[n] = k.puppet ? this.net.pp[k.slot].t : null;
      if (!Number.isFinite(k.x + k.y + k.z + k.yaw + k.vx + k.vz)) this.nan++;
      for (const e of k.events) {
        if (e.type === 'hit') (k.puppet ? this.seen : this.hits)[k.slot].push({ n, kind: e.data.kind });
        if (e.type === 'dodged') this.dodged.push({ n, slot: k.slot, what: e.data });
      }
      k.events.length = 0;
    }
    for (const e of race.events) { if (e.type === 'explosion') this.explosions.push({ n, x: e.data.x, z: e.data.z }); this.events.push({ n, type: e.type, data: e.data }); }
    race.events.length = 0;
    if (this.events.length > 4000) this.events.splice(0, 2000);
  }
}

class World {
  constructor({ trackId = 'silicon-valley', slots, latency = 80, stall = 0, rto = 200, jitter = 0.15, seed = 4242, laps, delay = DELAY, verbose = !!opt.verbose }) {
    this.sched = new Sched(); this.track = getTrack(trackId); this.verbose = verbose; this.delay = delay;
    this.link = { latency: latency / 2, stall, rto, jitter };
    const startAt = 3000;
    const members = [...new Set(slots.map(s => s.owner))];
    this.room = {
      code: 'TEST', public: false, host: members[0], phase: 'race', until: null,
      rules: { mode: 'single', cup: null, cc: 150, level: 'normal', cpus: true, pick: 'vote' },
      members: members.map(id => ({ id, handle: { title: 0, number: 1 }, racer: null, ready: true, connected: true, spectating: false, valuation: null, track: null })),
      race: { n: 1, trackId, seed, laps: laps ?? this.track.laps, startAt, slots, finished: [] }, offer: null, cupState: null, last: null,
    };
    this.relay = new Relay(this, this.room);
    this.devices = members.map((id, i) => new Device(this, id, i));
    this.dev = Object.fromEntries(this.devices.map(d => [d.id, d]));
  }
  note(s) { if (this.verbose) console.log(`  [${(this.sched.t / 1000).toFixed(2)} s] ${s}`); }
  /** A device's page is closed; `back` ms later it is opened again (never, when left out). */
  reload(id, back = null) {
    const old = this.dev[id], i = this.devices.indexOf(old);
    old.conn.close(); old.net.dispose(); this.relay.detach(id); old.gone = true; this.devices.splice(i, 1);
    if (back != null) this.sched.after(back, () => { const d = new Device(this, id, old.idx, { comesIn: true }); this.dev[id] = d; this.devices.splice(i, 0, d); });
  }
  /** Advance simulated time by ms, in 4 ms ticks; each device steps whenever its clock says so. */
  run(ms, stop = null) {
    const end = this.sched.t + ms;
    while (this.sched.t < end) {
      this.sched.until(this.sched.t + 4);
      this.relay.tick();
      for (const d of this.devices) d.tick();
      if (stop?.()) return true;
    }
    return false;
  }
  /** Run until every device has taken step n. */
  runTo(n) { return this.run(1e9, () => this.devices.every(d => d.frozen || d.net.n >= n)); }
}

/** A field: humans first in `humans` (owner ids), CPUs owned by the first id; humans at the back of the grid. */
function field({ humans = ['A', 'B'], cpus = 6, seed = 4242 } = {}) {
  const rng = makeRng(seed), racers = rng.shuffle(RACERS.slice());
  const slots = [];
  for (let i = 0; i < cpus; i++) slots.push({ slot: slots.length, racer: racers[slots.length].id, member: null, level: 'normal', owner: humans[0] });
  for (const h of humans) slots.push({ slot: slots.length, racer: racers[slots.length].id, member: h, level: null, owner: h });
  return slots;
}

/* =================================================================================== */

/* ---------- codec ---------- */
function checkCodec() {
  const race = new Race({ track: getTrack('silicon-valley'), cc: 150, seed: 1, entries: RACERS.slice(0, 2).map(racer => ({ racer, player: -1 })) });
  const k = race.karts[1];
  Object.assign(k, { x: 123.456, y: -7.25, z: 9876.5, yaw: 2.9, pitch: -0.3, roll: 0.21, vx: 31.27, vy: -4.5, vz: -12.03, steer: -0.6, grounded: false, drifting: true, driftDir: -1, hopping: true, trick: true, trickDir: 1,
    driftPaused: true, drafting: true, goldenActive: true, driftTier: 2, boostKind: 'mini', boostT: 1.3, boostMul: 1.22, hitKind: 'tumble', hitT: 0.71, hitDur: 1.65, item: 'subpoena3', itemUses: 2, rouletteT: 0.4,
    coins: 7, lap: 3, cpNext: 2, circuit: 2, starT: 7.5, shrinkT: 0.01, ghostT: 4.2, bulletT: 6.2, invulnT: 1.6, squashT: 2.4, rescueT: 2.1, goldenT: 5.5, inkT: 4.8 });
  const buf = encodeSnap(k, 123456), d = decodeSnap(buf), h = readHeader(buf);
  const errs = [];
  const near = (name, a, b, tol) => { if (!(Math.abs(a - b) <= tol)) errs.push(`${name} ${a} vs ${b}`); };
  if (buf.byteLength !== SNAP_BYTES) errs.push(`size ${buf.byteLength}`);
  if (h.type !== 1 || h.slot !== 1 || h.step !== 123456) errs.push('header');
  near('rd', h.rd, k.raceDistance, 0.01);
  for (const f of ['x', 'y', 'z']) near(f, d[f], k[f], 0.002);
  for (const f of ['yaw', 'pitch', 'roll']) near(f, d[f], k[f], 1e-4);
  for (const f of ['vx', 'vy', 'vz']) near(f, d[f], k[f], 0.006);
  near('steer', d.steer, k.steer, 0.005); near('boostMul', d.boostMul, k.boostMul, 0.003);
  for (const f of ['boostT', 'hitT', 'hitDur', 'rouletteT', ...TIMERS]) { if (!(d[f] >= k[f] - 1e-9 && d[f] - k[f] < 0.05 + 1e-9)) errs.push(`${f} ${d[f]} vs ${k[f]}`); }
  for (const f of ['grounded', 'drifting', 'driftDir', 'hopping', 'trick', 'trickDir', 'driftPaused', 'drafting', 'goldenActive', 'driftTier', 'boostKind', 'hitKind', 'item', 'itemUses', 'coins', 'lap', 'cpNext', 'circuit']) if (d[f] !== k[f]) errs.push(`${f} ${d[f]} vs ${k[f]}`);
  // yaw wraps; a fresh kart round-trips too
  const k0 = race.karts[0], d0 = decodeSnap(encodeSnap(k0, 0));
  if (d0.item !== null || d0.hitKind !== '' || d0.boostKind !== '' || d0.driftDir !== 0) errs.push('fresh kart');
  result(!errs.length, 'codec: snapshot round trip', `${SNAP_BYTES} bytes${errs.length ? '; ' + errs.join(', ') : ''}`);

  // a frame from a modified client (#378, #380): any float that is not finite, or out of every track's reach, drops the
  // whole frame; short frames are no frame at all, and never throw
  const poisoned = [];
  for (const [off, name] of [[6, 'rd'], [10, 'x'], [14, 'y'], [18, 'z']]) for (const bad of [NaN, Infinity, -Infinity, 3e38]) {
    const b = buf.slice(0), v = new DataView(b); v.setFloat32(off, bad, true);
    if (decodeSnap(b) !== null) poisoned.push(`${name}=${bad}`);
  }
  result(!poisoned.length, 'codec: a snapshot with NaN, Infinity, or an impossible place is dropped whole', poisoned.join(', '));
  const shorts = [];
  for (const n of [0, 1, 5, 6, 9, 10, SNAP_BYTES - 1]) {
    try {
      const part = buf.slice(0, n), hd = readHeader(part);
      if (decodeSnap(part) !== null) shorts.push(`decode ${n}`);
      if ((n < 10) !== (hd === null)) shorts.push(`header ${n}`);
    } catch (e) { shorts.push(`${n} threw ${e.message}`); }
  }
  try { if (readHeader(null) !== null || decodeSnap(new Uint8Array(3)) !== null) shorts.push('null / typed array'); } catch (e) { shorts.push('null threw ' + e.message); }
  result(!shorts.length, 'codec: short frames read as no header and no snapshot, without throwing', shorts.join(', '));
  // relayed item events: one whose position or speed is not a finite number never reaches the race
  const reached = ev => { try { NetRace.prototype._apply.call({ get race() { throw new Error('reached'); } }, ev); return false; } catch (e) { return e.message === 'reached'; } };
  const shot = { k: 'shot', nid: 'a1', type: 'tweet', s: 0, x: 1, y: 2, z: 3, vx: 4, vy: 0, vz: 5, yaw: 0.5, speed: 30, target: -1, phase: 'fly' };
  const leaks = [[{ ...shot, x: 'NaN' }, 'shot x string'], [{ ...shot, speed: 1e400 }, 'shot speed Infinity'], [{ ...shot, yaw: undefined }, 'shot no yaw'],
    [{ ...shot, x: 1e308 }, 'impossible coordinate'], [{ ...shot, type: 'antitrust', phase: 'dive' }, 'dive before target'], [{ ...shot, type: 'missing' }, 'unknown projectile'],
    [{ k: 'use', s: 0, id: 'missing' }, 'unknown item'], [{ k: 'hazard', s: 0, type: 'leak', x: 1, y: null, z: 3 }, 'hazard y null'], [{ k: 'boom', s: 0, x: 1, y: 2 }, 'boom no z'], [{ k: 'shock', s: 0, x: {}, y: 0, z: 0 }, 'shock x object'],
    [{ k: 'ink', s: 0, rank: 'first' }, 'ink rank string'], ['ev', 'a string']].filter(([ev]) => reached(ev)).map(([, name]) => name);
  result(!leaks.length && reached(shot) && reached({ ...shot, type: 'pinkslip', phase: 'arc' }) && reached({ k: 'coin', s: 0, i: 3 }), 'events: malformed items are dropped, good ones go through', leaks.join(', '));
  const stolen = (id, item, goldenActive = false, itemUses = 1) => {
    const victim = { item, itemUses, goldenActive, emit() {} };
    NetRace.prototype._apply.call({ kart: s => s ? victim : { puppet: true }, stats: { rx: {} }, race: { emit() {} } },
      { k: 'steal', s: 0, from: 1, id, uses: 1 });
    return victim.item === null;
  };
  result(stolen('leak', 'leak') && !stolen('leak', 'boost') && !stolen('golden', 'golden', true) && !stolen('boost3', 'boost3', false, 3),
    'a delayed steal takes the matching item and leaves replacement pickups and active boosts alone');
}

/* ---------- tracking and smoothness ---------- */
function trackingRun(latency, stall, seconds) {
  const w = new World({ latency, stall, slots: field() });
  w.runTo(COUNTDOWN_STEPS + Math.round(seconds * 60));
  const [A, B] = w.devices, errs = [], jumps = [], delays = [];
  let maxJump = 0;
  const from = COUNTDOWN_STEPS + 60;
  // the error is against the owner's own kart at the moment the puppet is showing (its delay is adaptive, and fractional)
  const at = (arr, t) => { const i = Math.floor(t), f = t - i; return f ? arr[i] + (arr[i + 1] - arr[i]) * f : arr[i]; };
  for (const [O, R] of [[A, B], [B, A]]) for (const k of O.race.karts) {
    if (!O.rec[k.slot].own[from]) continue;
    const o = O.rec[k.slot], r = R.rec[k.slot], end = Math.min(o.x.length, r.x.length);
    for (let n = from; n < end; n++) {
      const t = r.play[n]; if (t == null) continue;
      let skip = false;
      for (let j = Math.floor(t) - 30; j <= n + 2 && !skip; j++) if (o.rescue[j] || r.rescue[j] || !o.own[j] || r.own[j]) skip = true;
      if (skip) continue;
      errs.push(Math.hypot(r.x[n] - at(o.x, t), r.z[n] - at(o.z, t)));
      delays.push(n - t);
      const jmp = Math.hypot(r.x[n] - r.x[n - 1], r.z[n] - r.z[n - 1]);
      jumps.push(jmp); if (jmp > maxJump) maxJump = jmp;
    }
  }
  return { latency, stall, mean: mean(errs), p95: pct(errs, 0.95), max: Math.max(...errs), samples: errs.length, maxJump, over: jumps.filter(j => j > 1.5).length, nan: A.nan + B.nan, clock: Math.max(...w.devices.map(d => Math.abs(d.conn.now() - w.sched.t))),
    delay: mean(delays), delay95: pct(delays, 0.95) };
}

function checkTracking() {
  const secs = opt.quick ? 30 : 75;
  const rows = [];
  for (const latency of [30, 80, 160, 200]) for (const stall of [0, 0.01, 0.03]) rows.push(trackingRun(latency, stall, secs));
  console.log(`\n  Puppet error vs. the owner's own kart at the moment the puppet shows (2 devices, 8 karts, ${secs} s of racing each)`);
  console.log(`  delay: how far in the past puppets are shown, mean and 95th percentile, in ms (the fixed delay was ${(DELAY * STEP_MS).toFixed(0)} ms)`);
  console.log('  ' + 'one-way'.padEnd(9) + 'stall'.padStart(6) + 'mean m'.padStart(9) + 'p95 m'.padStart(9) + 'max m'.padStart(9) + 'max step m'.padStart(12) + 'delay ms'.padStart(10) + 'p95 ms'.padStart(8) + 'samples'.padStart(9) + 'clock ms'.padStart(10));
  for (const r of rows) console.log('  ' + `${r.latency} ms`.padEnd(9) + `${(r.stall * 100).toFixed(0)}%`.padStart(6) + r.mean.toFixed(3).padStart(9) + r.p95.toFixed(3).padStart(9) + r.max.toFixed(2).padStart(9) + r.maxJump.toFixed(2).padStart(12) + (r.delay * STEP_MS).toFixed(0).padStart(10) + (r.delay95 * STEP_MS).toFixed(0).padStart(8) + String(r.samples).padStart(9) + r.clock.toFixed(1).padStart(10));
  console.log('');
  const row = (l, s) => rows.find(r => r.latency === l && r.stall === s);
  const gates = [[30, 0.01, 0.2], [80, 0.01, 0.6], [160, 0.01, 1.2], [200, 0.01, 1.5], [200, 0.03, 2.5]];
  for (const [l, s, lim] of gates) { const r = row(l, s); result(r.p95 <= lim, `tracking: ${l} ms, ${s * 100}% stall, 95th percentile within ${lim} m`, `p95 ${r.p95.toFixed(3)} m, mean ${r.mean.toFixed(3)} m, delay ${(r.delay * STEP_MS).toFixed(0)} ms`); }
  for (const [l, s] of [[30, 0.01], [80, 0.01]]) { const r = row(l, s); result(r.maxJump <= 1.5, `smoothness: no puppet step over 1.5 m at ${l} ms, ${s * 100}% stall`, `largest ${r.maxJump.toFixed(2)} m`); }
  result(rows.every(r => r.clock < 5), 'clock: every device within 5 ms of the server clock', `worst ${Math.max(...rows.map(r => r.clock)).toFixed(1)} ms`);
  result(rows.every(r => !r.nan), 'tracking: no NaN');
}

/* ---------- scripted item scenarios ---------- */
const CALM = { steer: 0, throttle: 0, brake: 0, drift: false, item: false };
/** A straight stretch for scripted scenes: the start of the longest low-curvature run of road. */
function straight(track, len = 160) {
  let best = 0, bestS = 0;
  for (let i = 0; i < track.N; i += 4) {
    let m = 0; for (let j = 0; j * track.ds < len; j++) m = Math.max(m, Math.abs(track.curv[mod(i + j, track.N)]));
    const score = -m; if (i === 0 || score > best) { best = score; bestS = i * track.ds; }
  }
  return bestS;
}

function scene(name, build) {
  const w = new World({ latency: 80, stall: 0.01, slots: [
    { slot: 0, racer: 'musk', member: 'A', level: null, owner: 'A' },
    { slot: 1, racer: 'bezos', member: 'B', level: null, owner: 'B' },
  ].map(s => ({ ...s, racer: RACER_BY_ID[s.racer] ? s.racer : RACERS[s.slot].id })) });
  const [A, B] = w.devices, tr = w.track, s0 = straight(tr);
  const P = { x: 0, y: 0, z: 0 };
  const scripts = { A: new Map(), B: new Map() };
  for (const d of w.devices) d.script = (k, n) => { const f = scripts[d.id].get(k.slot); return f ? f(n, k) : CALM; };
  w.runTo(COUNTDOWN_STEPS + 60);
  const place = (dev, slot, ahead, lat = 0) => { const k = dev.race.karts[slot]; tr.pointAt(s0 + ahead, lat, P); k.place(P.x, P.y, P.z, tr.yawAt(s0 + ahead), -1); k.lap = 1; k.cpNext = 1; return k; };
  const ctx = { w, A, B, tr, s0, place, scripts, press: (n0) => n => (n === n0 ? { ...CALM, item: true } : CALM) };
  const plan = build(ctx);
  w.run(300);                                   // let the placements reach the other screen
  const t0 = A.net.n;
  for (const d of w.devices) { d.hits.forEach(a => { a.length = 0; }); d.seen.forEach(a => { a.length = 0; }); d.explosions.length = 0; d.dodged.length = 0; d.events.length = 0; d.net.stats.rx = {}; d.net.stats.tx = {}; }
  plan.go?.(t0);
  w.run((plan.seconds || 4) * 1000);
  if (opt.verbose) console.log(`  ${name}: A tx ${JSON.stringify(A.net.stats.tx)} rx ${JSON.stringify(A.net.stats.rx)}; B tx ${JSON.stringify(B.net.stats.tx)} rx ${JSON.stringify(B.net.stats.rx)}; ready ${A.conn.ready} ${B.conn.ready}; n ${A.net.n} ${B.net.n}; snaps ${A.net.stats.snapsIn} ${B.net.stats.snapsIn}`);
  const out = plan.check({ ...ctx, t0 });
  for (const [ok, detail] of out) result(ok, `items: ${name}`, detail);
}

/** The victim is hurt once on its owner's device, the other device shows it within 0.5 s, and hears the hit. */
function hurtOnce(owner, other, slot, kind = null) {
  const h = owner.hits[slot], first = h[0];
  const hurt = h.length === 1 && (!kind || first.kind === kind);
  let shown = null;
  if (first) { const r = other.rec[slot]; for (let n = first.n; n < r.hitT.length; n++) if (r.hitT[n] > 0 && !r.own[n]) { shown = n - first.n; break; } }
  const heard = (other.net.stats.rx.hit || 0) >= 1;
  return [hurt && shown != null && shown <= 30 && heard, `hurt ${h.length}× on its owner${first ? ` (${first.kind})` : ''}, other screen ${shown == null ? 'never' : `+${shown} steps`}, hit event ${heard ? 'received' : 'missing'}`];
}
function noneLeft(devs) {
  const left = devs.map(d => d.race.items.shots.filter(s => s.nid).length + d.race.items.hazards.filter(h => h.nid).length);
  return [left.every(n => n === 0), `shots and hazards left: ${left.join(' / ')}`];
}

function checkItems() {
  scene('subpoena fired at a kart straight ahead', ({ A, B, place, scripts }) => {
    place(A, 0, 0); place(B, 1, 16);
    return { go: n0 => { A.race.items.give(A.race.karts[0], 'subpoena'); scripts.A.set(0, n => n === n0 + 2 ? { ...CALM, item: true } : CALM); },
      check: () => [hurtOnce(B, A, 1), noneLeft([A, B])] };
  });
  scene('data leak dropped and driven over by the other kart', ({ A, B, place, scripts }) => {
    place(A, 0, 30); place(B, 1, 0);
    return { seconds: 5, go: n0 => {
      A.race.items.give(A.race.karts[0], 'leak');
      scripts.A.set(0, n => ({ ...CALM, throttle: n < n0 + 40 ? 0 : 0.6, item: n === n0 + 2 }));
      scripts.B.set(1, n => ({ ...CALM, throttle: n > n0 + 20 ? 1 : 0 }));
    }, check: () => [hurtOnce(B, A, 1), noneLeft([A, B])] };
  });
  scene('pink slip thrown, exploding by the other kart', ({ A, B, place, scripts }) => {
    place(A, 0, 0); place(B, 1, 13);
    return { go: n0 => { A.race.items.give(A.race.karts[0], 'pinkslip'); scripts.A.set(0, n => n === n0 + 2 ? { ...CALM, item: true } : CALM); },
      check: () => [hurtOnce(B, A, 1), noneLeft([A, B]), [A.explosions.length === 1 && B.explosions.length === 1, `explosions seen: ${A.explosions.length} / ${B.explosions.length}`]] };
  });
  scene('viral tweet homing', ({ A, B, place, scripts }) => {
    place(A, 0, 0, 2.5); place(B, 1, 45, -2.5);
    return { seconds: 5, go: n0 => { A.race.items.give(A.race.karts[0], 'tweet'); scripts.A.set(0, n => n === n0 + 2 ? { ...CALM, item: true } : CALM); },
      check: () => [hurtOnce(B, A, 1), noneLeft([A, B])] };
  });
  for (const dodge of [false, true]) scene(dodge ? 'antitrust suit dodged with a funding boost in the window' : 'antitrust suit on the leader', ({ A, B, place, scripts }) => {
    place(A, 0, 0); place(B, 1, 70);
    return { seconds: 5, go: n0 => {
      A.race.items.give(A.race.karts[0], 'antitrust'); scripts.A.set(0, n => n === n0 + 2 ? { ...CALM, item: true } : CALM);
      if (dodge) {
        const kb = B.race.karts[1]; B.race.items.give(kb, 'boost');
        scripts.B.set(1, () => ({ ...CALM, item: B.race.items.shots.some(s => s.type === 'antitrust' && s.hoverTarget === kb && s.fundingWindow) }));
      }
    }, check: () => {
      const agree = [(A.net.stats.tx.commit || 0) === 1 && (B.net.stats.rx.commit || 0) === 1, `commit sent ${A.net.stats.tx.commit || 0}, received ${B.net.stats.rx.commit || 0} (target slot 1)`];
      if (!dodge) return [hurtOnce(B, A, 1), agree, noneLeft([A, B])];
      const used = B.dodged.some(d => d.slot === 1 && d.what === 'antitrust');
      const dodged = used && B.hits[1].length === 0 && A.seen[1].length === 0;
      return [[dodged, `dodge ${used ? 'made' : 'not made'} on the victim's device; victim hurt ${B.hits[1].length}× there, ${A.seen[1].length}× seen on the shooter's screen`], agree, noneLeft([A, B])];
    } };
  });
  scene('market crash', ({ A, B, place, scripts }) => {
    place(A, 0, 0); place(B, 1, 30);
    return { go: n0 => { A.race.items.give(A.race.karts[0], 'crash'); scripts.A.set(0, n => n === n0 + 2 ? { ...CALM, item: true } : CALM); },
      check: ({ t0 }) => {
        const own = B.rec[1].shrink.indexOf(1, t0), seen = A.rec[1].shrink.indexOf(1, t0);
        return [hurtOnce(B, A, 1, 'zap'), [own >= 0 && seen >= 0 && seen - own <= 30, `shrunk on its owner at +${own - t0}, on the other screen ${seen < 0 ? 'never' : (seen - own) + ' steps later'}`]];
      } };
  });
  scene('PR blitz', ({ A, B, place, scripts }) => {
    place(A, 0, 0); place(B, 1, 5);
    return { go: n0 => { A.race.items.give(A.race.karts[0], 'pr'); scripts.A.set(0, n => n === n0 + 2 ? { ...CALM, item: true } : CALM); },
      check: () => [hurtOnce(B, A, 1, 'spin')] };
  });
  scene('smear campaign', ({ A, B, place, scripts }) => {
    place(A, 0, 0); place(B, 1, 30);
    let inkedOwner = null, inkedOther = null, t0b = 0;
    return { go: n0 => { t0b = n0; A.race.items.give(A.race.karts[0], 'smear'); scripts.A.set(0, n => { if (inkedOwner == null && B.race.karts[1].inkT > 0) inkedOwner = n; if (inkedOther == null && A.race.karts[1].inkT > 0) inkedOther = n; return n === n0 + 2 ? { ...CALM, item: true } : CALM; }); },
      check: () => [[inkedOwner != null && inkedOther != null && inkedOther - inkedOwner <= 30, `inked on its owner ${inkedOwner == null ? 'never' : 'at +' + (inkedOwner - t0b)}, on the other screen ${inkedOther == null ? 'never' : (inkedOther - inkedOwner) + ' steps later'}`]] };
  });
  scene('insider trading steal', ({ A, B, place, scripts }) => {
    place(A, 0, 0); place(B, 1, 30);
    return { go: n0 => { B.race.items.give(B.race.karts[1], 'leak'); A.race.items.give(A.race.karts[0], 'insider'); scripts.A.set(0, n => n === n0 + 20 ? { ...CALM, item: true } : CALM); },
      check: () => {
        const ok = B.race.karts[1].item === null && A.race.karts[0].item === 'leak' && A.race.karts[1].item === null && B.race.karts[0].item === 'leak';
        return [[ok, `victim's item on its owner: ${B.race.karts[1].item}, thief's item: ${A.race.karts[0].item} (seen by the victim's device: ${B.race.karts[0].item})`]];
      } };
  });
  scene('star contact', ({ A, B, place, scripts }) => {
    place(A, 0, 0); place(B, 1, 14);
    return { go: n0 => { A.race.items.give(A.race.karts[0], 'star'); scripts.A.set(0, n => ({ ...CALM, item: n === n0 + 2, throttle: n > n0 + 4 ? 1 : 0 })); },
      check: () => [hurtOnce(B, A, 1, 'spin')] };
  });
  scene('item box broken and coin taken', ({ A, B, scripts }) => {
    const items = A.race.items, box = items.boxes[0], coin = items.coins[0];
    return { seconds: 1.5, go: n0 => {
      const k = A.race.karts[0];
      scripts.A.set(0, n => { if (n === n0 + 2) k.place(box.x, box.y - 1.15, box.z, 0, -1); if (n === n0 + 40 && coin) k.place(coin.x, coin.y - 0.9, coin.z, 0, -1); return CALM; });
    }, check: () => {
      const bi = 0, ci = 0;
      const boxOk = !B.race.items.boxes[bi].active || B.events.some(e => e.type === 'boxBreak' && e.data.box === B.race.items.boxes[bi]);
      const coinOk = !coin || B.events.some(e => e.type === 'coinTaken' && e.data.coin === B.race.items.coins[ci]);
      return [[boxOk && (A.net.stats.tx.box || 0) === 1, `box broken by A: ${(A.net.stats.tx.box || 0) === 1}, seen on B: ${boxOk}`], [coinOk, `coin taken by A seen on B: ${coinOk}`]];
    } };
  });
}

/* ---------- ownership ---------- */
function checkOwnership() {
  const w = new World({ latency: 80, stall: 0.01, slots: field() });
  const [A, B] = w.devices, slot = 7;
  w.runTo(COUNTDOWN_STEPS + 40 * 60);
  const frozeAt = B.net.n;
  B.freeze();
  let adoptedAt = null;
  w.run(4000, () => { if (adoptedAt == null && !A.race.karts[slot].puppet) adoptedAt = A.net.n; return false; });
  const rdAdopt = A.race.karts[slot].raceDistance;
  const lapAt = A.race.karts[slot].lap;
  B.resume();
  let backAt = null;
  w.run(6000, () => { if (backAt == null && !B.race.karts[slot].puppet && A.race.karts[slot].puppet) backAt = A.net.n; return false; });
  const rdBack = B.race.karts[slot].raceDistance;
  let jumpA = 0, jumpB = 0;
  if (backAt != null) for (let n = backAt - 30; n < backAt + 180; n++) {
    const a = A.rec[slot], b = B.rec[slot];
    if (!a.rescue[n] && a.x[n - 1] != null) jumpA = Math.max(jumpA, Math.hypot(a.x[n] - a.x[n - 1], a.z[n] - a.z[n - 1]));
    if (!b.rescue[n] && !b.ff[n] && !b.ff[n - 1] && b.x[n - 1] != null) { const j = Math.hypot(b.x[n] - b.x[n - 1], b.z[n] - b.z[n - 1]); if (opt.verbose && j > 3) console.log(`  B jump ${j.toFixed(1)} m at ${n - backAt} steps from hand-back, own ${b.own[n - 1]}→${b.own[n]}, B frozen at ${frozeAt}, B n ${B.net.n}`); jumpB = Math.max(jumpB, j); }
  }
  if (opt.verbose && backAt != null) for (let n = backAt - 20; n < backAt - 8; n++) console.log(`   ${n - backAt}: B ${B.rec[slot].x[n]?.toFixed(1)},${B.rec[slot].z[n]?.toFixed(1)} ff ${B.rec[slot].ff[n]} own ${B.rec[slot].own[n]} | A ${A.rec[slot].x[n]?.toFixed(1)},${A.rec[slot].z[n]?.toFixed(1)}`);
  result(adoptedAt != null, 'ownership: a silent device\'s kart is adopted by the CPU owner', adoptedAt == null ? 'never' : `${((adoptedAt - frozeAt) / 60).toFixed(2)} s after it went quiet`);
  result(rdBack - rdAdopt > 60 && A.race.karts[slot].lap >= lapAt, 'ownership: the adopted kart keeps lapping', `${(rdBack - rdAdopt).toFixed(0)} m in the hands of the other device`);
  result(backAt != null && jumpA < 3 && jumpB < 3, 'ownership: the returning device takes its kart back without a jump over 3 m', backAt == null ? 'never handed back' : `largest step ${jumpA.toFixed(2)} m on A, ${jumpB.toFixed(2)} m on B`);
  result(B.ff > 0, 'ownership: the returning device fast-forwards', `${B.ff} catch-up frames`);
}

/* ---------- away and back: a reload, a hidden page, a stall ---------- */
/** What a device showed of some karts from step `from`: the furthest along the track any went back in a tenth of a second, and the longest any stood still. */
function watch(dev, slots, from) {
  const L = dev.world.track.length;
  let back = 0, still = 0;
  for (const slot of slots) {
    const r = dev.rec[slot]; let run = 0;
    for (let n = from; n < r.s.length; n++) {
      if (r.s[n - 6] == null || r.fin[n]) continue;
      back = Math.max(back, mod(r.s[n - 6] - r.s[n] + L / 2, L) - L / 2);
      const moved = Math.hypot(r.x[n] - r.x[n - 1], r.z[n] - r.z[n - 1]);
      run = moved < 0.02 && !r.rescue[n] && !(r.hitT[n] > 0) ? run + 1 : 0; still = Math.max(still, run);
    }
  }
  return { back, still: still / 60 };
}

function checkAway() {
  const START = COUNTDOWN_STEPS + 25 * 60;
  const all = [0, 1, 2, 3, 4, 5, 6, 7], kartsOf = { A: [0, 1, 2, 3, 4, 5, 6], B: [7] };
  // Two brief socket resets during the same race (#591). Opening and greeting alone take 360 ms on this link.
  {
    const w = new World({ trackId: 'singularity-speedway', latency: 120, jitter: 0, slots: field() });
    const { B } = w.dev, times = [];
    w.runTo(START);
    for (let i = 0; i < 2; i++) {
      const at = w.sched.t;
      B.cut('refused'); B.mend();
      w.run(2000, () => B.conn.ready);
      times.push(w.sched.t - at);
      w.run(12000);
    }
    const slot = w.room.race.slots[7];
    result(times.every(t => t < 500) && B.sockets === 3 && slot.moves === 4 && slot.owner === 'B' && B.net.mine.has(7),
      'away: two brief resets on Singularity Speedway each restore the same driver on the first retry', times.join(' ms, ') + ' ms');
  }
  for (const [who, id, seer] of [['guest', 'B', 'A'], ['host', 'A', 'B']]) for (const [what, go, back, latency = 80] of [
    ['reloads, back after 7 s', w => w.reload(id, 7000), () => {}],
    ['is hidden for 13 s', w => w.dev[id].hide(), w => w.dev[id].show()],
    ['is suspended for 13 s', w => w.dev[id].freeze(), w => w.dev[id].resume()],
    ['hears nothing for 13 s', w => w.dev[id].cut('silent'), w => w.dev[id].mend()],
    ['hears nothing for 13 s, on a fast network', w => w.dev[id].cut('silent'), w => w.dev[id].mend(), 4],
    ['cannot connect for 13 s', w => w.dev[id].cut('refused'), w => w.dev[id].mend()],
  ]) {
    const w = new World({ latency, stall: 0.01, slots: field() }), slots = kartsOf[id], see = w.dev[seer];
    w.runTo(START);
    const own = slots.at(-1), was = see.race.karts[own].raceDistance, moves = () => slots.map(s => w.room.race.slots[s].moves || 0);
    const gone = w.dev[id], from = see.net.n;
    const held = [];       // what the other screen showed in the last 0.3 s: an item that came in that moment is still on its way
    let atReturn = null;   // the kart as the others see it, and as the device that takes it has it, at the moment it changes hands
    const look = () => { const d = w.dev[id], k = d.net && d.race.karts[own], o = see.race.karts[own]; held.push(o.item); if (!atReturn && d.net && d.took.findLast(t => t.slot === own)?.n > from) { atReturn = { rd: [k.raceDistance, o.raceDistance], lap: [k.lap, o.lap], item: [k.item, o.item], same: held.slice(-75).includes(k.item), v: k.speed }; } return false; };
    go(w); w.run(13000, look); back(w); w.run(8000, look);
    const seen = watch(see, slots, from), name = `away: the ${who} ${what}`;
    // a hidden page says so, and a closed one is missed at once; a suspended one is missed after the 2 s of silence
    const limit = /suspended|hears nothing/.test(what) ? 2.4 : 0.5;
    result(seen.back < 4 && seen.still < limit, `${name}: on the other screen no kart goes back or stands still again`, `furthest back ${seen.back.toFixed(1)} m, longest still ${seen.still.toFixed(2)} s`);
    result(!!atReturn && Math.abs(atReturn.rd[0] - atReturn.rd[1]) < 12 && atReturn.rd[0] > was + 150 && atReturn.lap[0] === atReturn.lap[1] && atReturn.same && atReturn.v > 5,
      `${name}: the kart goes on from where its stand-in had it`, atReturn ? `${was.toFixed(0)} m when it left; taken over at ${atReturn.rd[0].toFixed(0)} m (the other screen: ${atReturn.rd[1].toFixed(0)} m), lap ${atReturn.lap.join('/')}, item ${atReturn.item.join('/')}, ${atReturn.v.toFixed(0)} m/s` : 'never taken over');
    result(moves().every(n => n === 2), `${name}: its karts change hands twice, out and back`, moves().join(' '));
    if (gone.cutSocket) result(w.relay.members.get(id).peak < 400, `${name}: it comes back without a burst the server would cut it off for`, `at most ${w.relay.members.get(id).peak} frames in a second`);
  }
  // short silences: nobody stands in for the first, and the second is over before the device gives its socket up
  for (const ms of [1500, 3000]) {
    const w = new World({ latency: 80, slots: field() });
    w.runTo(START);
    const { A, B } = w.dev, from = B.net.n, sockets = A.sockets;
    w.relay.members.get('A').peak = 0;
    A.cut('silent'); w.run(ms); A.mend(); w.run(6000);
    const seen = watch(B, kartsOf.A, from), peak = w.relay.members.get('A').peak;
    result(seen.back < 4 && A.sockets === sockets && peak < 400 && kartsOf.A.every(s => A.net.mine.has(s)), `away: the host hears nothing for ${ms / 1000} s: no kart goes back, it keeps its connection, and it drives on`, `furthest back ${seen.back.toFixed(1)} m, ${A.sockets - sockets} new connections, at most ${peak} frames in a second`);
  }
  // nobody else in the race: a lost connection stops nothing here, and nothing has to be handed back
  {
    const w = new World({ latency: 80, slots: field({ humans: ['A'], cpus: 7 }) });
    w.runTo(START);
    const A = w.dev.A, from = A.net.n, was = A.race.karts[7].raceDistance;
    A.cut('silent'); w.run(13000); const there = A.race.karts[7].raceDistance; A.mend(); w.run(6000);
    const seen = watch(A, all, from);
    result(there > was + 200 && seen.back < 4 && seen.still < 1 && A.net.owns(A.race.karts[7]) && w.relay.latest.get(7).step > A.net.n - 30, 'away: a lone player hears nothing for 13 s: the race goes on, and the server has it again afterwards',
      `${was.toFixed(0)} to ${there.toFixed(0)} m meanwhile, furthest back ${seen.back.toFixed(1)} m, longest still ${seen.still.toFixed(2)} s`);
  }
  // nobody else there to stand in, so the karts stay with the device that has gone: every one goes on from its last snapshot
  for (const [name, id, humans, before] of [
    ['a lone player reloads', 'A', ['A'], () => {}],
    ['the host reloads after the guest has gone', 'A', ['A', 'B'], w => w.reload('B')],
    ['the guest reloads while the host is hidden', 'B', ['A', 'B'], w => w.dev.A.hide()],
  ]) {
    const w = new World({ latency: 80, slots: field({ humans, cpus: 8 - humans.length }) }), own = w.room.race.slots.find(s => s.member === id).slot;
    w.runTo(START);
    before(w); w.run(4000);
    w.reload(id, 7000);
    const last = all.map(slot => decodeSnap(w.relay.latest.get(slot).frame));
    w.run(13000);
    const d = w.dev[id], took = all.map(slot => d.took.find(t => t.slot === slot)), now = d.race.karts.map(k => k.raceDistance);
    const off = took.map((t, i) => t ? dist(t, last[i]) : Infinity);   // a step of driving is at most about 1 m
    result(off.every(v => v < 2) && took.every((t, i) => t.lap === last[i].lap && t.item === last[i].item), `away: ${name}: every kart is taken over where it was last seen`,
      `at most ${Math.max(...off).toFixed(1)} m from its last snapshot; the player's kart at ${took[own]?.rd.toFixed(0)} m (${last[own].rd.toFixed(0)} m), lap ${took[own]?.lap}/${last[own].lap}, item ${took[own]?.item}/${last[own].item}`);
    result(now.every((v, i) => v > last[i].rd + 30), `away: ${name}: and goes on from there`, `${Math.min(...last.map(l => l.rd)).toFixed(0)} to ${Math.max(...last.map(l => l.rd)).toFixed(0)} m when the page closed, ${Math.min(...now).toFixed(0)} to ${Math.max(...now).toFixed(0)} m 13 s later`);
    if (!w.dev.A.hidden) continue;
    w.dev.A.show(); w.run(4000);
    const there = w.dev.A.race.karts, here = d.race.karts, gap = Math.max(...all.map(i => Math.abs(there[i].raceDistance - here[i].raceDistance)));
    result(gap < 12 && there.every((k, i) => k.raceDistance > now[i]), `away: ${name}: the host sees the same when it comes back`, `the player's kart at ${there[own].raceDistance.toFixed(0)} m (its own screen: ${here[own].raceDistance.toFixed(0)} m), at most ${gap.toFixed(1)} m apart`);
  }
  // a stalled page: the server cuts off a device that sends more than 400 frames in a second
  for (const ms of [1900, 2600, 6000]) {
    const w = new World({ latency: 80, slots: field({ humans: ['A'], cpus: 7 }) });
    w.runTo(START);
    w.relay.members.get('A').peak = 0;
    w.dev.A.freeze(); w.run(ms); w.dev.A.resume(); w.run(4000);
    const peak = w.relay.members.get('A').peak;
    result(peak < 400 && w.dev.A.net.owns(w.dev.A.race.karts[0]), `away: a device with 8 karts that stalls for ${ms / 1000} s stays under the limit of 400 frames a second`, `at most ${peak}`);
  }
}

/* ---------- a kart whose driver goes as it reaches the line ---------- */
function checkLine() {
  // the other device shows the kart a little past where it was last heard of, which may be over the line: the lap must count
  for (const trackId of ['silicon-valley', 'apple-park']) {
    const lost = [], how = []; let runs = 0, over = 0;
    for (const gap of [12, 9, 7, 5, 3, 2, 1, 0.5]) for (const slot of [0, 7]) {   // a CPU kart, and the player's own
      const w = new World({ trackId, latency: 60, slots: [...field({ humans: ['H'], cpus: 6 }), { slot: 7, racer: RACERS.at(-1).id, member: 'G', level: null, owner: 'G' }].map((s, i, all) => ({ ...s, slot: i, racer: RACERS[i].id, ...(i === 6 ? { member: 'G', owner: 'G' } : i === 7 ? { member: 'H', owner: 'H' } : {}) })) });
      const line = w.track.lapLines ? w.track.lapLines[0] : w.track.length, { H, G } = w.dev, k = H.race.karts[slot]; runs++;
      w.run(120000, () => line - k.raceDistance < gap && k.lap === 1);
      H.freeze();
      let took = null; w.run(10000, () => took = G.took.find(t => t.slot === slot));
      w.run(8000);
      const there = G.race.karts[slot];
      if (took?.rd > line) over++;
      if (there.lap !== 2 || there.raceDistance < line) lost.push(`${slot} at ${gap} m: lap ${there.lap}, ${there.raceDistance.toFixed(0)} m`);
      how.push(took?.rd - line);
    }
    result(!lost.length && over > 2, `line, ${trackId}: a kart whose driver goes as it reaches the line gets its lap`, `${runs - lost.length} of ${runs}; ${over} taken over past the line${lost.length ? '; lost: ' + lost.join(', ') : ''}`);
  }
}

/* ---------- full race ---------- */
function offlineReference(trackId, slots) {
  const room = { rules: { cc: 150, level: 'normal' }, race: { trackId, seed: 4242, laps: getTrack(trackId).laps, slots } };
  const race = new Race(NetRace.raceOptions(room, 'A', RACER_BY_ID, getTrack));
  const pilots = race.players.map(k => new AIDriver(k, 'hard', makeRng(99 + k.slot)));
  for (let n = 0; n < 60 * 400 && race.state !== 'done'; n++) {
    race.step(STEP, pilots.map(p => p.think(STEP)));
    for (const k of race.karts) k.events.length = 0; race.events.length = 0;
  }
  return race;
}

function checkFullRace() {
  for (const trackId of ['silicon-valley', 'mars-colony']) {
    const slots = field();
    const w = new World({ trackId, latency: 80, stall: 0.01, slots });
    w.run(60 * 400 * STEP_MS, () => w.devices.every(d => d.net.ended));
    const [A, B] = w.devices, r = w.room.race;
    const relayOrder = r.finished.map(f => f.slot).join(',');
    const orders = w.devices.map(d => d.race.finishOrder.filter(k => r.finished.some(f => f.slot === k.slot)).map(k => k.slot).join(','));
    const ended = w.devices.every(d => d.net.ended && d.net.phase === 'results');
    result(ended && r.finished.length === slots.length, `full race ${trackId}: finishes on both devices`, `${r.finished.length}/${slots.length} finished, phase ${w.room.phase}`);
    result(orders.every(o => o === relayOrder), `full race ${trackId}: both devices end with the relay's order`, `relay ${relayOrder}; devices ${orders.join(' | ')}`);
    result(A.nan + B.nan === 0, `full race ${trackId}: no NaN`);
    const ref = offlineReference(trackId, JSON.parse(JSON.stringify(slots)));
    const online = A.race.karts.filter(k => !k.human).flatMap(k => k.lapTimes), offline = ref.karts.filter((k, i) => slots[i].member == null).flatMap(k => k.lapTimes);
    const mo = mean(online), mf = mean(offline), diff = Math.abs(mo - mf) / mf;
    result(diff <= 0.05, `full race ${trackId}: CPU lap times within 5% of an offline run`, `online ${mo.toFixed(2)} s, offline ${mf.toFixed(2)} s (${(diff * 100).toFixed(1)}%), ${online.length} laps; snapshots rejected by the relay: ${w.relay.rejected}`);
  }
}

/* ---------- offline unchanged ----------
   The same seeded offline races, run with this checkout's simulation and with the simulation at a git ref
   (default origin/main, or --offline-ref <ref>), must match step for step: the online hooks do nothing
   when race.net is null. Once the hooks are on main this compares main with itself on main, and still
   guards any branch that touches them. */
async function offlineRuns(root) {
  const at = p => new URL(p, root).href;
  const [{ Race }, { AIDriver }, { getTrack, loadTrack }, { RACERS }, { makeRng }] = await Promise.all([import(at('src/race/race.js')), import(at('src/race/ai.js')), import(at('src/content/tracks.js')), import(at('src/content/racers.js')), import(at('src/core/util.js'))]);
  const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
  const mix = (h, v) => { f64[0] = v; h = Math.imul(h ^ u32[0], 16777619); return Math.imul(h ^ u32[1], 16777619); };
  const out = {};
  for (const trackId of ['silicon-valley', 'mars-colony']) for (const humans of [0, 2]) {
    await loadTrack?.(trackId);   // a ref from before tracks were fetched one by one has them already
    const track = getTrack(trackId), rng = makeRng(4242);
    const fieldR = rng.shuffle(RACERS.slice()).slice(0, 8);
    const entries = fieldR.map((racer, i) => i >= 8 - humans ? { racer, player: i - (8 - humans), assist: {} } : { racer, player: -1, level: 'normal' });
    const race = new Race({ track, cc: 150, seed: 777, entries });
    const pilots = race.players.map(k => new AIDriver(k, 'hard', makeRng(99)));
    const hashes = []; let steps = 0;
    while (race.state !== 'done' && steps < 60 * 400) {
      race.step(1 / 60, pilots.map(p => p.think(1 / 60))); steps++;
      let h = 2166136261;
      for (const k of race.karts) { h = mix(h, k.x); h = mix(h, k.y); h = mix(h, k.z); h = mix(h, k.yaw); }
      for (const k of race.karts) k.events.length = 0; race.events.length = 0;
      hashes.push(h >>> 0);
    }
    out[`${trackId}, ${humans} players`] = { steps, hashes, results: race.results().map(r => r.racer.id + ':' + r.time.toFixed(3)).join(' ') };
  }
  return out;
}
async function checkOffline() {
  const ref = typeof opt['offline-ref'] === 'string' ? opt['offline-ref'] : 'origin/main';
  const here = new URL('../', import.meta.url), dir = mkdtempSync(join(tmpdir(), 'bk-offline-'));
  try {
    try {
      execSync(`git archive ${ref} src | tar -x -C "${dir}"`, { cwd: fileURLToPath(here), stdio: ['ignore', 'ignore', 'pipe'] });
      symlinkSync(fileURLToPath(new URL('node_modules', here)), join(dir, 'node_modules'));
    } catch (e) { console.log(`SKIP  offline unchanged: could not read the simulation at ${ref} (${String(e.message).split('\n')[0]})`); return; }
    const theirs = await offlineRuns(pathToFileURL(dir + '/')), mine = await offlineRuns(here);
    for (const key of Object.keys(mine)) {
      const a = mine[key], b = theirs[key], diff = a.hashes.findIndex((h, i) => h !== b.hashes[i]);
      const same = diff < 0 && a.steps === b.steps && a.results === b.results;
      result(same, `offline unchanged: ${key}`, same ? `${a.steps} steps, identical to ${ref} at every step` : `first differs from ${ref} at step ${diff < 0 ? Math.min(a.steps, b.steps) : diff}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/* ---------- the connection itself: a socket that never opens (a proxy holding the upgrade, #371) ---------- */
function checkConn() {
  const sched = new Sched(), schedule = (fn, ms) => sched.after(ms, fn);
  let made = 0, closed = 0;
  const dead = () => { made++; return { open: false, onopen: null, onmessage: null, onclose: null, send() {}, close() { closed++; } }; };
  const conn = new Conn({ transport: dead, clock: () => sched.t, schedule });
  sched.until(9900);
  const early = made;
  sched.until(10700);
  result(early === 1 && made === 2 && closed === 1, 'conn: a socket that never opens is closed after 10 s and another is tried', `${made} sockets, ${closed} closed`);
  conn.close(); sched.until(120000);
  result(made === 2 && closed === 2, 'conn: close() stops the retrying, and no timer fires later', `${made} sockets, ${closed} closed`);
  let t = null, shut = 0, silent = false, clearName = true;
  const greetings = [];
  const live = () => (t = { open: true, onopen: null, onmessage: null, onclose: null, close() { shut++; },
    send(d) {
      const m = JSON.parse(d);
      if (m.t === 'hello') greetings.push(m);
      if (m.t === 'hello') sched.after(80, () => this.onmessage?.(JSON.stringify({ t: 'welcome', you: 'A', now: 0 })));
      else if (!silent) sched.after(80, () => this.onmessage?.(JSON.stringify({ t: 'pong', c: m.c, now: sched.t })));
    } });
  const ok = new Conn({ transport: live, clearName: () => clearName, clock: () => sched.t, schedule });
  let timeout;
  ok.on('close', event => { timeout = event; });
  sched.until(sched.t + 40000);
  result(ok.ready && shut === 0, 'conn: a welcomed socket answering pings stays open', `ready ${ok.ready}, closed ${shut} times`);
  silent = true;
  // No race, so nothing calls alive(). A brief stall or a suspended tab is not a dead socket.
  sched.until(sched.t + 7000);
  sched.t += 60000;
  silent = false; sched.until(sched.t + 6000);
  result(ok.ready && shut === 0, 'conn: a sleeping lobby gives the socket a chance to answer when it wakes');
  const first = t;
  clearName = false;   // the player has since chosen a nickname
  silent = true; sched.until(sched.t + 17000);
  result(greetings.length === 2 && greetings[0].clearName === true && !('clearName' in greetings[1]),
    'conn: a held nickname can be cleared before rejoining, without clearing a later choice on reconnect');
  result(ok.ready && t !== first && shut === 1 && timeout?.timeout && timeout.code == null && timeout.clean == null,
    'conn: a silent lobby socket reports a client timeout and reconnects even without race frames');
  ok.close();
  // A browser may reject construction synchronously. There is no socket to
  // fire a close event in that case, and a queued room choice must survive.
  let attempts = 0, losses = 0, choices = 0;
  const flaky = new Conn({ clock: () => sched.t, schedule, transport() {
    if (++attempts === 2 || attempts === 4) throw new Error('transport unavailable');
    const socket = live(), send = socket.send;
    socket.send = d => { if (JSON.parse(d).t === 'pick') choices++; else send.call(socket, d); };
    return socket;
  } });
  flaky.on('close', () => losses++);
  sched.until(sched.t + 100);
  t.onclose();
  flaky.send({ t: 'pick' });
  sched.until(sched.t + 700);
  const waiting = !flaky.ready && attempts === 2 && !choices;
  sched.until(sched.t + 1500);
  result(waiting && flaky.ready && attempts === 3 && losses === 1 && choices === 1,
    'conn: an exception opening a replacement backs off and then delivers queued choices once');
  t.onclose();
  sched.until(sched.t + 700);
  flaky.close(); sched.until(sched.t + 20000);
  result(attempts === 4 && losses === 2, 'conn: closing after a rejected open cancels the next retry');
  // Run the browser wrapper too. Only the numeric code and flags may reach the close listeners.
  const original = globalThis.WebSocket;
  try {
    const sockets = [], reports = [];
    let racing = false, replaced = false;
    globalThis.WebSocket = class {
      constructor() { sockets.push(this); this.readyState = 1; }
      send() {}
      close() { this.readyState = 3; }
    };
    const mobile = Conn.open({ url: 'ws://localhost/ws', racing: () => racing, clock: () => sched.t, schedule });
    mobile.on('close', event => reports.push(event));
    mobile.on('replaced', () => { replaced = true; });
    const welcome = () => sockets.at(-1).onmessage({ data: JSON.stringify({ t: 'welcome', you: 'A', now: sched.t }) });
    const drop = (code = 1006, wasClean = false, reason = 'private') => sockets.at(-1).onclose({ code, wasClean, reason });
    const wait = ms => sched.until(sched.t + ms);
    welcome(); drop(); wait(399);
    const held = sockets.length === 1;
    wait(201);
    result(held && sockets.length === 2, 'conn: a hidden race or lobby keeps the normal first wait');
    racing = true; welcome(); drop(1001, true); wait(100);
    result(sockets.length === 3 && reports[0].code === 1006 && reports[0].clean === false && reports[0].timeout === false &&
      reports[1].code === 1001 && reports[1].clean && !JSON.stringify(reports).includes('private'),
      'conn: visible race retries within 100 ms and distinguishes a clean close from an unclean one');
    drop(); wait(650);
    const backedOff = sockets.length === 3;
    wait(550);
    result(backedOff && sockets.length === 4 && reports.length === 2, 'conn: a failed retry backs off without reporting a second interruption');
    welcome(); drop(); wait(399);
    const cooled = sockets.length === 4;
    wait(201);
    result(cooled && sockets.length === 5, 'conn: a welcome followed by another quick loss does not accelerate another retry');
    welcome(); drop(1000, true, 'replaced'); wait(15000);
    result(replaced && sockets.length === 5 && reports.length === 3, 'conn: replacement on another page neither reconnects nor reports a loss');
  } finally { globalThis.WebSocket = original; }
  // a page's clock stops while its device sleeps: the next pong puts the estimate right, whatever the best one before it said
  let slept = 0, link = 20;
  const timed = () => (t = { open: true, onopen: null, onmessage: null, onclose: null, close() {},
    send(d) { const m = JSON.parse(d); sched.after(link, () => { const now = sched.t; sched.after(link, () => t.onmessage?.(JSON.stringify(m.t === 'hello' ? { t: 'welcome', you: 'A', now } : { t: 'pong', c: m.c, now }))); }); } });
  const sleeper = new Conn({ transport: timed, clock: () => sched.t - slept, schedule });
  sched.until(sched.t + 3000);
  const before = Math.abs(sleeper.now() - sched.t);
  slept = 12000; link = 90; sleeper.ping(); sched.until(sched.t + 400);
  const after = Math.abs(sleeper.now() - sched.t);
  link = 25; sched.until(sched.t + 6000);
  result(before < 2 && after < 2 && Math.abs(sleeper.now() - sched.t) < 2, 'conn: a clock that stopped for 12 s is put right by the next answer', `${before.toFixed(0)} ms out before, ${after.toFixed(0)} ms after`);
  sleeper.close();
}

const run = async (name, fn) => { if (!only || only.has(name)) await fn(); };
await run('conn', checkConn);
await run('codec', checkCodec);
await run('offline', checkOffline);
await run('items', checkItems);
await run('ownership', checkOwnership);
await run('tracking', checkTracking);
await run('race', checkFullRace);
await run('line', checkLine);
await run('away', checkAway);
console.log(failures ? `\nnet-check: ${failures} FAILED` : '\nnet-check: ok');
process.exit(failures ? 1 : 0);
