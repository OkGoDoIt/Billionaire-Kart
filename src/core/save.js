import { HANDLING } from './steering.js';
/* Saved data: settings, unlocks, trophies, best times. One localStorage key. Inside an app the same keys are also
   kept by the app, so its live and bundled copies of the game share one save (src/platform/store.js). */
import { validHandle } from '../content/handles.js';
import { isGhost } from './ghost.js';
import { reconcile, mirrorSet } from '../platform/store.js';

const KEY = 'billionaire-kart-v2';
const DEFAULTS = {
  settings: { music: 0.7, sfx: 0.9, quality: 'auto', shake: true, autoGo: false, tilt: false, autoTrick: false, flickTrick: true, motionAsked: false, smartSteer: false, hudMap: true, nearby: true, padBinds: null, padSteer: 'both', rumble: true, gasLeft: false, touchSteer: true, touchHandling: 'classic', speedUnit: 'auto' },   // nearby = Rules: friends' rooms show to people on the same network; rumble = Options: Vibration (controllers and the phone); padBinds null = the shipped controller mapping (src/core/input.js); flickTrick is touch only, motionAsked = the iOS flick card has been answered (an app answers it for the player)
  last: { racer: ['elon', 'sam', 'zuck', 'bezos'], cc: 100, trialCc: 100, level: 'normal', cup: 'seed', track: 'silicon-valley' },
  trophies: {},      // `${cupId}:${cc}` -> { rank, points, stars }
  best: {},          // `${trackId}:${cc}` -> { race, lap, racer }
  stats: { races: 0, wins: 0, coins: 0, hitsGiven: 0, hitsTaken: 0 },
  drivingGuide: {},    // per-device successes and exposures for each control lesson
};
const clone = o => JSON.parse(JSON.stringify(o));

/* The stored save is read through these checks, section by section and field by field, so a damaged, old, or
   hand-made save (bit rot, an old version, a #moved= import from the old address) can never hand the game a shape
   it would trip on: anything that does not fit is replaced by its default, the rest is kept. Keyboard and
   controller bindings are checked in full where they are read (keyboardBindings, sanitizePadBindings).
   Data this version does not know (a section, a setting, a field, or a stats counter written by a newer copy of the
   game, such as the app's bundled copy meeting a save the live site wrote) is carried through unchanged within the
   limits below, so an older copy never deletes what a newer one saved. Nothing in the game reads it. Names this game
   once used and retired (RETIRED) are not unknown data: they are dropped, as before. Unknown settings must be plain
   values (a new structured setting belongs in DEFAULTS or in its own section). Fields inside one best time or trophy
   describe that record only: when an older copy sets a new record they may go stale (best) or be dropped (trophies),
   so data that must last goes in numeric stats keys. */
const CCS = [50, 100, 150, 200];                          // the engine classes (CLASSES in src/race/kart.js)
const LEVEL_IDS = ['easy', 'normal', 'hard'], QUALITIES = ['auto', 'low', 'medium', 'high', 'ultra'], PAD_STEERS = ['both', 'stick', 'dpad'];
const MAX_ID = 120, MAX_ENTRIES = 2000, MAX_TEXT = 200;
// Limits for unknown data, sizes in characters of JSON: 16 sections of 64 K at most, 32 fields of 4 K per object, and
// 256 K in all (keys included) across one save, so a hand-made save cannot outgrow storage. Unknown stats counters
// have their own room (512 of them, names like `ach:first_race`, about 70 K at most) and are kept before anything
// else unknown: they hold what a player must never lose (unlocks, racer counts), so other data can never crowd them out.
const KEEP = { sections: 16, sectionKey: 40, sectionJson: 65536, fields: 32, fieldJson: 4096, stats: 512, total: 262144 };
/** A stats counter's name: a word, then optionally `:` and an id (`ach:first_race`, `racer:elon`). Never a number. */
const STAT_NAME = /^[A-Za-z][A-Za-z0-9_]{0,40}(:[A-Za-z0-9._-]{1,100})?$/;
/** Counters kept first: achievement unlocks, racer counts, and the tracks with a beaten ghost. */
const DURABLE = /^(ach|racer|ghost):/;
const RETIRED = { sections: ['seenHowTo', 'touchRaces'], settings: ['autoGas', 'pausePortrait'] };   // names old versions wrote
let room = 0;   // what is left of KEEP.total during one cleanSave
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const count = v => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const time = v => (Number.isFinite(v) && v > 0 ? v : undefined);
const text = (v, max = MAX_ID) => (typeof v === 'string' && v.length <= max ? v : undefined);
const oneOf = (list, v, fallback) => (list.includes(v) ? v : fallback);
/** A copy of what fits in at most `maxJson` characters of JSON, or undefined. */
function json(v, maxJson) {
  try { const s = JSON.stringify(v); return s !== undefined && s.length <= maxJson ? JSON.parse(s) : undefined; } catch { return undefined; }
}
/** The fields of `raw` this version does not know (not in `known`), at most `max` of them, each checked by `fix`. */
function unknown(raw, known, fix, max = KEEP.fields, maxKey = MAX_ID) {
  const out = {};
  if (!isObj(raw)) return out;
  let n = 0;
  for (const k of Object.keys(raw)) {
    if (n >= max) break;
    if (known.includes(k) || k.length > maxKey || k === '__proto__') continue;
    const v = fix(raw[k]);
    if (v === undefined) continue;
    const size = k.length + JSON.stringify(v).length;
    if (size > room) continue;
    room -= size; out[k] = v; n++;
  }
  return out;
}
const field = v => json(v, KEEP.fieldJson);
/** The cleaned known fields laid over the raw object's unknown ones. */
const keep = (raw, known) => Object.assign(unknown(raw, Object.keys(known), field), known);
/** A stored map with short keys: each value goes through `fix`, which returns undefined to drop it. */
function table(raw, fix) {
  const out = {};
  if (!isObj(raw)) return out;
  let n = 0;
  for (const k of Object.keys(raw)) {
    if (n >= MAX_ENTRIES || k.length > MAX_ID || k === '__proto__') continue;
    const v = fix(raw[k]);
    if (v !== undefined) { out[k] = v; n++; }
  }
  return out;
}
const SETTING_NAMES = [...Object.keys(DEFAULTS.settings), 'keyBinds', 'steeringGiven', ...RETIRED.settings];
const setting = v => (typeof v === 'boolean' || Number.isFinite(v) ? v : text(v, MAX_TEXT));
function cleanSettings(raw) {
  const d = DEFAULTS.settings, out = clone(d), r = isObj(raw) ? raw : {};
  for (const k of Object.keys(d)) if (typeof d[k] === 'boolean' && typeof r[k] === 'boolean') out[k] = r[k];
  for (const k of ['music', 'sfx']) if (Number.isFinite(r[k])) out[k] = Math.min(1, Math.max(0, r[k]));
  out.quality = oneOf(QUALITIES, r.quality, d.quality);
  out.speedUnit = oneOf(['auto', 'km/h', 'mph'], r.speedUnit, d.speedUnit);
  out.touchHandling = oneOf(HANDLING, r.touchHandling, d.touchHandling);
  out.padSteer = oneOf(PAD_STEERS, r.padSteer, d.padSteer);
  if (isObj(r.padBinds)) out.padBinds = r.padBinds;
  if (isObj(r.keyBinds)) out.keyBinds = r.keyBinds;
  if (HANDLING.includes(r.steeringGiven)) out.steeringGiven = r.steeringGiven;   // what a new player started with (src/game/steering-given.js)
  return Object.assign(unknown(r, SETTING_NAMES, setting), out);
}
function cleanLast(raw) {
  const d = DEFAULTS.last, r = isObj(raw) ? raw : {}, racers = Array.isArray(r.racer) ? r.racer : [];
  // Another version's IDs can be unfamiliar. Never let a lookup return an inherited property.
  const id = v => text(v) && !Object.hasOwn(Object.prototype, v) ? v : undefined;
  const last = keep(r, {
    racer: d.racer.map((fallback, i) => id(racers[i]) ?? fallback),
    cc: oneOf(CCS, r.cc, d.cc), trialCc: oneOf(CCS, r.trialCc, d.trialCc), level: oneOf(LEVEL_IDS, r.level, d.level),
    cup: id(r.cup) ?? d.cup, track: id(r.track) ?? d.track,
  });
  if (!id(last.trialTrack)) delete last.trialTrack;
  return last;
}
const cleanBest = b => {
  if (!isObj(b)) return undefined;
  const out = {};
  if (time(b.race)) { out.race = b.race; if (text(b.racer)) out.racer = b.racer; }
  if (time(b.lap)) out.lap = b.lap;
  return Object.assign(unknown(b, ['race', 'lap', 'racer'], field), out);
};
const cleanTrophy = t => (isObj(t) && Number.isInteger(t.rank) && t.rank >= 1 && t.rank <= 99 ? keep(t, { rank: t.rank, points: count(t.points), stars: Math.min(3, count(t.stars)) }) : undefined);
const cleanLesson = l => (isObj(l) && text(l.binding, MAX_TEXT) !== undefined ? keep(l, { binding: l.binding, uses: count(l.uses), shows: count(l.shows) }) : undefined);
function cleanStats(raw) {
  const r = isObj(raw) ? raw : {}, known = Object.keys(DEFAULTS.stats), out = Object.fromEntries(known.map(k => [k, count(r[k])]));
  const extra = Object.keys(r).filter(k => !known.includes(k) && k.length <= MAX_ID && STAT_NAME.test(k) && count(r[k]) > 0);
  // unlocks and racer counts first, then the rest in their stored order (sort is stable)
  extra.sort((a, b) => DURABLE.test(b) - DURABLE.test(a));
  for (const k of extra.slice(0, KEEP.stats)) out[k] = count(r[k]);
  return out;
}
const SECTION_NAMES = [...Object.keys(DEFAULTS), 'online', 'racerNames', ...RETIRED.sections];
/** A whole save as the game may use it, from whatever was stored (anything at all, or nothing). */
export function cleanSave(raw) {
  const r = isObj(raw) ? raw : {};
  room = KEEP.total;
  const stats = cleanStats(r.stats);   // its own room, so nothing else unknown can push it out
  const data = Object.assign(unknown(r, SECTION_NAMES, v => json(v, KEEP.sectionJson), KEEP.sections, KEEP.sectionKey), {
    settings: cleanSettings(r.settings),
    last: cleanLast(r.last),
    trophies: table(r.trophies, cleanTrophy),
    best: table(r.best, cleanBest),
    stats,
    drivingGuide: table(r.drivingGuide, p => (isObj(p) ? table(p, cleanLesson) : undefined)),
  });
  if (isObj(r.racerNames)) {
    data.racerNames = {};
    if (isObj(r.racerNames.private)) for (const i of [1, 2, 3]) {
      const nickname = text(r.racerNames.private[i], 16);
      if (nickname) (data.racerNames.private ||= {})[i] = nickname;
    }
    for (const key of ['online', 0, 1, 2, 3]) {
      const h = r.racerNames[key];
      if (validHandle(h)) data.racerNames[key] = { title: h.title, number: h.number };
    }
  }
  // online: the name when it is usable, when it was typed, cleared, or forgotten, and whatever else a newer copy keeps there (readers allow a missing name)
  const name = isObj(r.online) ? text(r.online.name, 40) : undefined, online = unknown(r.online, ['name', 'nameAt'], field);
  if (name !== undefined) online.name = name;
  if (time(r.online?.nameAt)) online.nameAt = r.online.nameAt;
  if (Object.keys(online).length) data.online = online;
  return data;
}

/* The name typed for friends' rooms is the latest one, whichever copy of the save has it: two tabs, or an app's two copies.
   A name from before it was stamped is older than any that is; a copy that never had one says nothing. */
const nameAge = d => (!isObj(d?.online) ? -1 : time(d.online.nameAt) ?? (d.online.name ? 0 : -1));
/** `d` takes the name of `other` if that one is later (or, with `ties`, as late); cleared and forgotten count as names. */
export function laterName(d, other, ties = false) {
  const a = nameAge(d), b = nameAge(other);
  if (b < 0 || b < a || (b === a && !ties)) return;
  const { name, nameAt } = other.online, online = d.online = { ...(d.online || {}) };
  if (name === undefined) delete online.name; else online.name = name;
  if (nameAt === undefined) delete online.nameAt; else online.nameAt = nameAt;
}

// Older time trials used the single 'tt' key and did not record the engine class.
export const trialKey = cc => `tt:${cc}`;

export class Save {
  constructor() {
    // inside an app: agree with the app's copy first, and read what was agreed (storage may have had no room for it);
    // in a browser this does nothing and returns undefined
    const settled = reconcile(this);
    let raw = null;
    this.seen = null;   // the stored text that this copy has in it already
    try { this.seen = localStorage.getItem(KEY); const stored = settled ?? this.seen; if (stored) raw = JSON.parse(stored); } catch { /* private mode or bad data: start fresh */ }
    this.fresh = !raw;   // nothing was saved here before
    this.data = cleanSave(raw);
  }
  /** Another tab of the game may have saved since this one last read or wrote. Take that in first, so that a tab left open
      from before writes only what it changed itself: the better of each record, the later name, and every setting and
      choice that the other tab changed and this one did not. */
  _catchUp() {
    let stored = null;
    try { stored = localStorage.getItem(KEY); } catch { return; }
    if (!stored || stored === this.seen) return;
    const read = s => { try { return cleanSave(JSON.parse(s)); } catch { return cleanSave(null); } }, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const d = this.data, theirs = read(stored), before = read(this.seen);
    this.seen = stored;
    // Each seat changes independently. Editing one must not restore a forgotten online handle.
    function takeChanges(ours, now = {}, was = {}) {
      for (const k of new Set([...Object.keys(now), ...Object.keys(was)])) {
        if (same(now[k], was[k]) || !same(ours[k], was[k])) continue;
        if (now[k] === undefined) delete ours[k]; else ours[k] = now[k];
      }
    }
    for (const part of ['settings', 'last', 'drivingGuide']) takeChanges(d[part], theirs[part], before[part]);
    if (d.racerNames || theirs.racerNames) {
      const names = d.racerNames ||= {};
      takeChanges(names, theirs.racerNames, before.racerNames);
      if (names.private) {
        takeChanges(names.private, theirs.racerNames?.private, before.racerNames?.private);
        if (!Object.keys(names.private).length) delete names.private;
      }
    }
    laterName(d, theirs, true);
    globalThis.BKSaveMerge?.better(d, theirs);
    for (const k of Object.keys(theirs)) if (!(k in d)) d[k] = theirs[k];
  }
  // inside an app the write also goes to the app, even when this browser storage is full
  write() { this._catchUp(); let json; try { json = JSON.stringify(this.data); localStorage.setItem(KEY, json); this.seen = json; } catch { /* storage unavailable */ } mirrorSet(KEY, json); }
  /** The name typed for friends' rooms: '' for none (cleared, so the preset one), null on data deletion to forget all online names. */
  get roomName() { this._catchUp(); return this.data.online?.name || ''; }
  set roomName(name) {
    this._catchUp();
    if (name === null && this.data.racerNames) {
      delete this.data.racerNames.online;
      delete this.data.racerNames.private;
    }
    const { name: _, ...rest } = this.data.online || {};
    this.data.online = { ...rest, ...(name !== null && { name }), nameAt: Math.max(Date.now(), (rest.nameAt || 0) + 1) };
    this.write();
  }
  /** The player has typed a name, cleared it, or had it forgotten: an app's suggestion has no say any more (src/platform/rooms.js). */
  get nameTouched() { this._catchUp(); return nameAge(this.data) >= 0; }
  get settings() { return this.data.settings; }
  set(key, value) { this.data.settings[key] = value; this.write(); }
  /** Record a finished race; returns { newBestRace, newBestLap }. */
  recordRace(trackId, cc, time, lap, racerId, won) {
    // Compare against the latest run before declaring a record, writing a ghost, or incrementing races.
    this._catchUp();
    const k = `${trackId}:${cc}`, b = this.data.best[k] || (this.data.best[k] = {});
    const out = { newBestRace: false, newBestLap: false };
    if (Number.isFinite(time) && time > 0 && (!b.race || time < b.race)) { b.race = time; b.racer = racerId; out.newBestRace = true; }
    if (Number.isFinite(lap) && lap > 0 && (!b.lap || lap < b.lap)) { b.lap = lap; out.newBestLap = true; }
    this.data.stats.races++; if (won) this.data.stats.wins++;
    this.write(); return out;
  }
  bestFor(trackId, cc) { return this.data.best[`${trackId}:${cc}`] || null; }
  recordCup(cupId, cc, rank, points, stars) {
    const k = `${cupId}:${cc}`, t = this.data.trophies[k];
    if (!t || rank < t.rank || (rank === t.rank && points > t.points)) this.data.trophies[k] = { rank, points, stars };
    this.write();
  }
  trophy(cupId, cc) { return this.data.trophies[`${cupId}:${cc}`] || null; }
  /* Time-trial ghosts are stored one per track and engine class under their own keys, so a full storage quota cannot break the main save. */
  ghost(trackId, cc) {
    try {
      const ghost = JSON.parse(localStorage.getItem(`${KEY}:ghost:${trackId}:${cc}`));
      return isGhost(ghost, true) ? ghost : null;
    } catch { return null; }
  }
  setGhost(trackId, cc, ghost) { const key = `${KEY}:ghost:${trackId}:${cc}`; let json; try { json = JSON.stringify(ghost); localStorage.setItem(key, json); } catch { /* out of space: keep the old one */ } mirrorSet(key, json); }
}
