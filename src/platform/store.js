/* One save across the app's two copies of the game (live and bundled), held by the app and mirrored here
   (architecture 3.6.1 and 5.4). The browser's localStorage stays what the game reads and writes; inside an app with
   the 'store' capability every write of a save key is also sent to the app, and at boot the app's copy (injected as
   BKShell.save) and this origin's copy are reconciled before the game reads anything.

   The app writes only if the writer saw its latest copy (compare-and-set: `base` is the stamp this page last saw for
   the key). A refused write comes back as a 'store.changed' conflict carrying the app's copy, which is merged in, never
   overwritten: best times and trophies keep the better, numeric stats the higher, settings the newer side's.
   In a browser, or in an app without 'store', nothing here does anything. */
import { shell, has, notify, on } from './bridge.js';
import { cleanSave, laterName } from '../core/save.js';
import { GHOST_SAMPLES } from '../core/ghost.js';

const KEY = 'billionaire-kart-v2';
const KEY_RE = /^billionaire-kart-v2(:[A-Za-z0-9._:-]{1,120})?$/;   // the keys an app accepts (3.4)
/** The keys mirrored here: the main save and ghosts, never the probe page's test key (apps/shared/probe.html). */
const mirrored = key => KEY_RE.test(key) && !key.endsWith(':probe');
const STAMPS = 'bk-store-at';                                      // this origin's stamp per mirrored key (never mirrored)
// Without the shared merge (src/moved.js, loaded before the game) two copies cannot be merged safely: then nothing here
// runs, rather than a merge that drops records.
const active = () => has('store') && typeof globalThis.BKSaveMerge?.better === 'function';

let save = null;                 // the game's Save, once reconcile has run (conflicts merge into it)
const listeners = new Set();

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const parse = text => { try { const v = JSON.parse(text); return isObj(v) ? v : null; } catch { return null; } };
const get = key => { try { return localStorage.getItem(key); } catch { return null; } };
const put = (key, value) => { try { localStorage.setItem(key, value); return true; } catch { return false; } };
/* The stamps live in memory once read, and are written through to localStorage when it has room: with a full
   storage the stamp of the last write still reaches the next one (else every write would be refused, merged, and
   sent again on the same stale stamp, for ever). A stamp written to storage is never newer than the copy stored
   with it, except after a refused write's merge, which the next boot merges again (never a loss). */
let stampCache = null;
const readStamps = () => stampCache || (stampCache = parse(get(STAMPS)) || {});
const writeStamps = s => { stampCache = s; put(STAMPS, JSON.stringify(s)); };
/** A save in a form two copies can be compared by: cleaned, with every object's keys sorted. */
function canonical(data) {
  const sort = v => Array.isArray(v) ? v.map(sort) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sort(v[k])])) : v;
  return JSON.stringify(sort(cleanSave(data)));
}
/** The shared merge from src/moved.js: `a` gains b's better records (it is changed and returned). */
const better = (a, b) => globalThis.BKSaveMerge.better(a, b);
/** A later stamp than any this page has used for the key, so consecutive writes always chain. */
const stampAfter = (stamps, key) => Math.max(Date.now(), (stamps[key] || 0) + 1);
const send = (key, value, at, base) => notify('store.set', { key, value, at, base });
/** Of two ghosts (time-trial best runs), the faster; a tie goes to `tie`. */
const faster = (a, b, tie) => {
  const ta = Number.isFinite(a?.time) ? a.time : Infinity, tb = Number.isFinite(b?.time) ? b.time : Infinity;
  return ta < tb ? a : tb < ta ? b : tie;
};

/** The app's snapshot: key -> { v, at } for well-formed entries only. */
function snapshot() {
  const out = {}, s = isObj(shell?.save) ? shell.save : {};
  for (const key of Object.keys(s)) {
    const e = s[key];
    if (mirrored(key) && isObj(e) && typeof e.v === 'string' && Number.isFinite(e.at)) out[key] = { v: e.v, at: e.at };
  }
  return out;
}
/** This origin's save keys. */
function localKeys() {
  const out = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && mirrored(k)) out.push(k); } } catch { /* no storage */ }
  return out;
}

/** At boot, inside new Save() and before it reads: make this origin's copy and the app's copy agree. Synchronous.
    Returns the main save's text as settled (the game reads that, not localStorage, which may have had no room for
    it), or undefined when there is nothing to settle (a browser, or neither side has a main save).
    A key takes the app's stamp only once this origin holds what the app holds (or a copy that includes it): when
    storage refuses the copy, the old stamp stays, so the next write is refused and merged rather than taken. */
export function reconcile(game) {
  save = game || save;
  if (!active()) return undefined;
  let main;
  try {
    const N = snapshot(), stamps = readStamps();
    // take the app's copy here: its stamp only if it was stored
    const take = (key, n) => { if (put(key, n.v)) stamps[key] = n.at; return n.v; };
    for (const key of new Set([...Object.keys(N), ...localKeys()])) {
      const lv = get(key), n = N[key];
      let text = lv;
      if (n && lv === n.v) stamps[key] = n.at;
      else if (n && lv == null) text = take(key, n);                                          // only the app has it
      else if (!n) {                                                                           // only here: the app takes it if it really has none
        if (lv != null) { const at = stampAfter(stamps, key); send(key, lv, at, 0); stamps[key] = at; }
      } else {
        const mine = parse(lv), theirs = parse(n.v);
        if (!theirs && mine) { const at = stampAfter(stamps, key); send(key, lv, at, n.at); stamps[key] = at; }   // the app's copy is unreadable: this one replaces it
        else if (!mine) text = take(key, n);                                                  // this copy is unreadable: the app's
        else if (key === KEY) {
          if (canonical(mine) === canonical(theirs)) text = take(key, n);
          else {
            const localNewer = (stamps[key] || 0) > n.at;                                      // a tie goes to the app's copy
            const merged = cleanSave(localNewer ? better(mine, theirs) : better(parse(n.v), mine));   // better() changes its first argument: theirs stays as the app has it
            laterName(merged, cleanSave(localNewer ? theirs : parse(lv)));
            if (canonical(merged) === canonical(theirs)) text = take(key, n);
            else {
              // the app gets the merge on its stamp; this origin's stamp moves on only if it holds the merge too
              const at = stampAfter(stamps, key);
              text = JSON.stringify(merged);
              send(key, text, at, n.at);
              if (put(key, text)) stamps[key] = at;
            }
          }
        } else {
          const keep = faster(mine, theirs, (stamps[key] || 0) > n.at ? mine : theirs);
          if (keep === theirs) text = take(key, n);
          else { const at = stampAfter(stamps, key); send(key, lv, at, n.at); stamps[key] = at; }
        }
      }
      if (key === KEY) main = text;
    }
    writeStamps(stamps);
  } catch { /* storage failed part way: the game's own checks (cleanSave) take what was read */ }
  return main;
}

/** After the game wrote a save key to localStorage: send the same to the app. */
export function mirrorSet(key, value) {
  if (!active() || !mirrored(key) || typeof value !== 'string') return;
  try {
    const stamps = readStamps(), base = stamps[key] || 0, at = stampAfter(stamps, key);
    stamps[key] = at; writeStamps(stamps);
    send(key, value, at, base);
  } catch { /* the next boot's reconcile repairs a lost write */ }
}

/** Run fn({ key }) after a copy from the app was merged into this page's save. Returns a function that stops it. */
export function onRemoteSave(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** The app's copy of a key arrived (it refused a write, or another device changed it): merge it in. */
function arrived({ key, value, at, source }) {
  if (!mirrored(key || '') || typeof value !== 'string' || !Number.isFinite(at) || (source !== 'conflict' && source !== 'cloud')) return;
  const theirs = parse(value);
  if (!theirs) return;
  const stamps = readStamps();
  if (key === KEY && save) {
    const clean = cleanSave(theirs), d = save.data;
    better(d, clean); laterName(d, clean);
    for (const k of Object.keys(clean)) if (!(k in d)) d[k] = clean[k];
    stamps[key] = at; writeStamps(stamps);
    if (canonical(d) === canonical(theirs)) put(key, JSON.stringify(d));   // the same save: adopt the app's stamp, nothing to send
    else save.write();                                                     // writes here, and to the app with base = its stamp
  } else if (key === KEY) {
    // no game yet: merge in storage, as reconcile does
    // (a stamp is taken only with the copy it belongs to, as in reconcile)
    const mine = parse(get(key)), merged = mine ? cleanSave(better(mine, theirs)) : theirs;
    if (mine) laterName(merged, cleanSave(theirs));
    const text = JSON.stringify(merged);
    if (mine && canonical(merged) !== canonical(theirs)) { const next = stampAfter({ [key]: Math.max(at, stamps[key] || 0) }, key); send(key, text, next, at); if (put(key, text)) stamps[key] = next; }
    else if (put(key, value)) stamps[key] = at;
    writeStamps(stamps);
  } else {
    const lv = get(key), mine = parse(lv), keep = mine ? faster(mine, theirs, theirs) : theirs;
    if (keep === theirs) { if (put(key, value)) stamps[key] = at; }
    else { const next = stampAfter({ [key]: Math.max(at, stamps[key] || 0) }, key); send(key, lv, next, at); stamps[key] = next; }
    writeStamps(stamps);
  }
  for (const fn of [...listeners]) { try { fn({ key }); } catch { /* a listener's own problem */ } }
}
if (active()) on('store.changed', arrived);

/* What a #moved= link may bring: the main save, and time-trial ghosts for listed tracks under their own keys. */
const GHOST_KEY = /^billionaire-kart-v2:ghost:([a-z0-9-]{1,60}):(50|100|150|200)$/;
/** A ghost as src/core/ghost.js saves it: { racer, step, time, d: [x, y, z, yaw, …] }, at most GHOST_SAMPLES samples. */
const isGhost = g => isObj(g) && Number.isFinite(g.time) && g.time > 0 && Number.isFinite(g.step) && g.step > 0
  && Array.isArray(g.d) && g.d.length >= 8 && g.d.length % 4 === 0 && g.d.length <= 4 * GHOST_SAMPLES && g.d.every(Number.isFinite)
  && (g.racer === undefined || (typeof g.racer === 'string' && g.racer.length <= 120));

/** Read a #moved= link: all or nothing, as src/moved.js reads it. Only what a browser's own play earns comes in: best
    times, trophies (without fields this version does not know), the five counters, and racer counts for known racers
    (never achievement unlocks: they are earned again from the records, architecture 7.1), plus ghosts for listed
    tracks that are no faster than the link's own best for that track and class. `known` = { tracks, racers } (ids). */
function readMoved(packed, known) {
  const unpack = globalThis.BKSaveMerge?.unpack;
  if (typeof packed !== 'string' || !packed || typeof unpack !== 'function') return null;
  const entries = [];
  try {
    const came = unpack(packed);
    if (!isObj(came)) return null;
    for (const key of Object.keys(came)) {
      if (key !== KEY && !key.startsWith(KEY + ':')) continue;
      const value = came[key];
      if (typeof value !== 'string' || !parse(value)) return null;   // one damaged entry: nothing comes in
      entries.push([key, value]);
    }
  } catch { return null; }
  const main = entries.find(([k]) => k === KEY);
  let theirs = null;
  if (main) {
    theirs = cleanSave(parse(main[1]));
    const counters = Object.keys(cleanSave(null).stats), racers = known.racers || [];
    theirs.stats = Object.fromEntries(Object.entries(theirs.stats).filter(([k]) => counters.includes(k) || (k.startsWith('racer:') && racers.includes(k.slice(6)))));
    theirs.trophies = Object.fromEntries(Object.entries(theirs.trophies).map(([k, t]) => [k, { rank: t.rank, points: t.points, stars: t.stars }]));
  }
  const tracks = known.tracks || [], ghosts = [];
  for (const [key, value] of entries) {
    const m = GHOST_KEY.exec(key), g = m && parse(value), best = m && theirs?.best[`${m[1]}:tt:${m[2]}`]?.race;
    if (m && tracks.includes(m[1]) && isGhost(g) && best > 0 && g.time >= best) ghosts.push([key, value]);
  }
  return { theirs, ghosts };
}
/** The main save with the link's progress merged in (a copy; the game's own is not changed). */
const mergedWith = (game, theirs) => cleanSave(globalThis.BKSaveMerge.better(JSON.parse(JSON.stringify(game.data)), JSON.parse(JSON.stringify(theirs))));

/** Progress from a browser, carried by a `#moved=` link (architecture 4.7; the format src/moved.js packs).
    With no game (`importMoved(null, packed, known)`) it only checks and counts: a damaged or cut-off link is
    `{ ok: false }`. With the game, after the player confirmed: the main save is merged into the game's own save in
    memory (the better of every record, this app's settings) and written, which sends it to the app; each time-trial
    ghost is written only where none is kept here. Counts come from the incoming save: records = best times with a race
    time, trophies, races, and time-trial ghosts. */
export function importMoved(game, packed, known = {}) {
  const none = { ok: false, records: 0, trophies: 0, races: 0, ghosts: 0 };
  if (typeof globalThis.BKSaveMerge?.better !== 'function') return none;
  const read = readMoved(packed, known);
  if (!read || (!read.theirs && !read.ghosts.length)) return none;
  const { theirs, ghosts } = read;
  const out = {
    ok: true,
    records: theirs ? Object.values(theirs.best).filter(b => b.race > 0).length : 0,
    trophies: theirs ? Object.keys(theirs.trophies).length : 0,
    races: theirs ? theirs.stats.races : 0,
    ghosts: ghosts.length,
  };
  if (!game) return out;
  if (theirs) { game.data = mergedWith(game, theirs); game.write(); }
  for (const [key, value] of ghosts) {
    if (parse(get(key))) continue;   // a ghost already here stays
    put(key, value); mirrorSet(key, value);
  }
  return out;
}

/** Would bringing in this link change anything in the game's save (a better record, a ghost this copy lacks)? */
export function movedChanges(game, packed, known = {}) {
  if (!game || typeof globalThis.BKSaveMerge?.better !== 'function') return false;
  const read = readMoved(packed, known);
  if (!read) return false;
  if (read.ghosts.some(([key]) => !parse(get(key)))) return true;
  return !!read.theirs && canonical(mergedWith(game, read.theirs)) !== canonical(game.data);
}
