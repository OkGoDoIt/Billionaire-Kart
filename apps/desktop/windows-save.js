'use strict';
// The download keeps its original AppData files. A Store package may have a
// different view of AppData. Exchange only offline progress through the current
// user's Saved Games folder, never a player token, a Steam account or a profile.
const fs = require('node:fs');
const path = require('node:path');
const { SaveStore, retry, fileOf } = require('./store');

const MAIN = 'billionaire-kart-v2', CUP = MAIN + ':cup';
const ghost = /^billionaire-kart-v2:ghost:[a-z0-9-]{1,60}:(50|100|150|200)$/;
const sharedKey = key => key === MAIN || key === CUP || (typeof key === 'string' && ghost.test(key));
const same = (a, b) => a?.at === b?.at && a?.v === b?.v;
const object = o => o !== null && typeof o === 'object' && !Array.isArray(o);
const positive = n => Number.isFinite(n) && n > 0;
function parse(entry) {
  try { const o = JSON.parse(entry.v); if (object(o)) return o; } catch {}
  return null;
}

// As in src/core/ghost.js, old recordings need no sample interval.
function time(g) {
  return positive(g?.time) && Array.isArray(g.d) && g.d.length >= 8 && g.d.length <= 16000 &&
    g.d.length % 4 === 0 && g.d.every(Number.isFinite) &&
    (g.racer === undefined || (typeof g.racer === 'string' && g.racer.length <= 120)) ? g.time : Infinity;
}

// Keep the latest settings and the better records, matching BKSaveMerge.better.
// An older installer can have progressed independently since the last sync.
function combine(key, a, b) {
  if (!a || !b || same(a, b)) return a || b;
  if (b.at > a.at) [a, b] = [b, a];
  const newer = parse(a), older = parse(b);
  if (key === CUP) return a.at === b.at && older.over ? b : a;
  if (key !== MAIN) return time(older) < time(newer) ? b : a;
  let changed = false;
  // A later deletion of a player's name counts even if the rest of that save is older.
  if (positive(older.online?.nameAt) && !(newer.online?.nameAt >= older.online.nameAt)) {
    newer.online = { ...newer.online, nameAt: older.online.nameAt };
    if (typeof older.online.name === 'string') newer.online.name = older.online.name;
    else {
      delete newer.online.name;
      if (object(newer.racerNames)) {
        delete newer.racerNames.online;
        delete newer.racerNames.private;
      }
    }
    changed = true;
  }
  for (const section of ['stats', 'best', 'trophies']) {
    if (!object(older[section])) continue;
    if (!object(newer[section])) newer[section] = {};
    const target = newer[section];
    for (const [id, old] of Object.entries(older[section])) {
      if (id === '__proto__') continue;
      const cur = Object.hasOwn(target, id) ? target[id] : undefined;
      if (section === 'stats') {
        if (positive(old) && !(positive(cur) && cur >= old)) { target[id] = old; changed = true; }
      } else if (section === 'trophies') {
        if (positive(old?.rank) && (!positive(cur?.rank) || old.rank < cur.rank ||
            (old.rank === cur.rank && old.points > cur.points))) { target[id] = old; changed = true; }
      } else {
        const best = object(cur) ? cur : {};
        for (const part of ['race', 'lap']) {
          if (!positive(old?.[part]) || (positive(best[part]) && best[part] <= old[part])) continue;
          best[part] = old[part];
          if (part === 'race') best.racer = old.racer;
          target[id] = best;
          changed = true;
        }
      }
    }
  }
  return changed ? { v: JSON.stringify(newer), at: a.at + 1 } : a;
}

function valid(key, entry) {
  if (!entry || !positive(entry.at)) return false;
  const data = parse(entry);
  if (!data) return false;
  if (key === CUP) return positive(data.at) && (data.over === true || typeof data.cup === 'string');
  if (key === MAIN) return ['settings', 'stats', 'best', 'trophies', 'last'].some(k => object(data[k]));
  return Number.isFinite(time(data));
}

class WindowsSaves {
  constructor(dir, helper, shared, options) {
    this.dir = dir;
    this.helper = helper;
    this.shared = shared;
    this.options = options;
    this.progress = new Map();
    // Even when both installations see the same AppData, each session has
    // its own online token. Only the original download keeps it in save.
    if (options.privateDir) this.private = new SaveStore(options.privateDir, options);
    if (!shared) {
      this.local = new SaveStore(dir, options);
      return;
    }
    this.locked(() => {
      // Load both sides under the same handle. A late opening copy must never
      // push an old snapshot over progress saved while it waited for the lock.
      this.local = new SaveStore(dir, options);
      this.peer = new SaveStore(shared, options);
      const keys = new Set([...this.local.items.keys(), ...this.peer.items.keys()]);
      for (const key of keys) if (sharedKey(key)) this.sync(key);
      return true;
    });
    // A busy lock can outlast the startup retries. Keep reads available and
    // require a successful lock and fresh read before the next progress write.
    this.local ??= new SaveStore(dir, options);
  }

  locked(fn) {
    if (!this.shared) return fn();
    try {
      this.options.fs.mkdirSync(this.shared, { recursive: true });
      return retry(() => this.helper.withSaveLock(path.join(this.shared, 'save.lock'), fn),
        code => code === 'EBUSY') || { ok: false, error: 'lock' };
    } catch (e) {
      this.options.log('store: shared save unavailable', e.code);
      return { ok: false, error: 'lock' };
    }
  }

  snapshot() {
    const copy = this.private ? this.private.snapshot() : {};
    for (const [key, entry] of Object.entries(this.local.snapshot())) {
      if (!this.private || sharedKey(key)) copy[key] = entry;
    }
    for (const [key, entry] of this.progress) copy[key] = entry;
    return copy;
  }

  // Repair an interrupted second write on the next launch. A broken replay
  // never beats a playable one, even if its stamp or claimed time looks better.
  sync(key) {
    const a = this.peer?.get(key), b = this.local.get(key);
    const current = combine(key, valid(key, a) ? a : null, valid(key, b) ? b : null);
    if (current) this.persist(key, current);
    return current;
  }

  persist(key, entry) {
    let written = false;
    for (const store of this.peer ? [this.local, this.peer] : [this.local]) {
      const previous = store.get(key);
      // Automatic repair must preserve the old bytes even when a backup
      // tool or a full disk prevents SaveStore's usual best-effort backup.
      if (store.corrupt.has(key)) {
        const file = path.join(store.dir, fileOf(key));
        try { store.fs.copyFileSync(file, file + '.bad'); }
        catch (e) { this.options.log('store: repair pending', e.code); continue; }
        store.corrupt.delete(key);
      } else if (same(previous, entry)) { written = true; continue; }
      const result = store.set({ key, value: entry.v, at: entry.at, base: previous?.at || 0 });
      if (result.ok) written = true;
      else this.options.log('store: progress copy pending', result.error);
    }
    if (written) this.progress.set(key, entry);
    return written ? { ok: true } : { ok: false, error: 'write' };
  }

  set(args = {}) {
    const { key, value, at, base } = args;
    if (!sharedKey(key)) return (this.private || this.local).set(args);
    const next = { v: value, at };
    if (typeof value !== 'string' || !valid(key, next) || !Number.isFinite(base) || base < 0) return { ok: false, error: 'value' };
    return this.locked(() => {
      if (this.shared) this.peer ??= new SaveStore(this.shared, this.options);
      const seen = this.progress.get(key) || this.local.get(key);
      if (!this.local.refresh(key) || (this.peer && !this.peer.refresh(key))) return { ok: false, error: 'unreadable' };
      const cur = this.sync(key);
      if (same(cur, next)) return { ok: true };
      if (cur && (cur.at !== base || !same(cur, seen) || at <= cur.at ||
          (ghost.test(key) && time(parse(cur)) < time(parse(next))))) {
        return { ok: false, conflict: { key, value: cur.v, at: cur.at } };
      }
      // A page can have more than one write in flight when it receives a
      // conflict. A matching timestamp alone must not erase a better record.
      const merged = key === MAIN && cur ? combine(key, next, cur) : next;
      const result = this.persist(key, merged);
      if (!result.ok || merged === next) return result;
      return { ok: false, conflict: { key, value: merged.v, at: merged.at } };
    });
  }
}

function openWindowsSaves(dir, helper, { log = () => {}, fs: files = fs, privateDir = null } = {}) {
  const options = { log, fs: files, privateDir };
  const root = helper?.savedGames?.();
  if (!root || !path.isAbsolute(root) || !helper.withSaveLock) {
    log('store: Saved Games unavailable, using the existing profile');
    return new WindowsSaves(dir, null, null, options);
  }
  return new WindowsSaves(dir, helper, path.join(root, 'OkGoDoIt', 'Billionaire Kart'), options);
}

module.exports = { openWindowsSaves };
