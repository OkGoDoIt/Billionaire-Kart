/* One save across the app's two copies of the game (live and bundled), held by the app and mirrored here
   (architecture 3.6.1 and 5.4). The browser's localStorage stays what the game reads and writes; inside an app with
   the 'store' capability every write of a save key is also sent to the app, and at boot the app's copy (injected as
   BKShell.save) and this origin's copy are reconciled before the game reads anything.

   The app writes only if the writer saw its latest copy (compare-and-set: `base` is the stamp this page last saw for
   the key). A refused write comes back as a 'store.changed' conflict carrying the app's copy, which is merged in, never
   overwritten: best times and trophies keep the better, numeric stats the higher, settings the newer side's.
   In a browser, or in an app without 'store', nothing here does anything. */
import { shell, has, notify, on } from './bridge.js';
import { cleanSave } from '../core/save.js';

const KEY = 'billionaire-kart-v2';
const KEY_RE = /^billionaire-kart-v2(:[A-Za-z0-9._:-]{1,120})?$/;   // the keys an app accepts (3.4)
const STAMPS = 'bk-store-at';                                      // this origin's stamp per mirrored key (never mirrored)
const active = () => has('store');

let save = null;                 // the game's Save, once reconcile has run (conflicts merge into it)
const listeners = new Set();

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const parse = text => { try { const v = JSON.parse(text); return isObj(v) ? v : null; } catch { return null; } };
const get = key => { try { return localStorage.getItem(key); } catch { return null; } };
const put = (key, value) => { try { localStorage.setItem(key, value); return true; } catch { return false; } };
const readStamps = () => { const s = parse(get(STAMPS)); return s || {}; };
const writeStamps = s => put(STAMPS, JSON.stringify(s));
/** A save in a form two copies can be compared by: cleaned, with every object's keys sorted. */
function canonical(data) {
  const sort = v => Array.isArray(v) ? v.map(sort) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sort(v[k])])) : v;
  return JSON.stringify(sort(cleanSave(data)));
}
/** The shared merge from src/moved.js: `a` gains b's better records (it is changed and returned). */
const better = (a, b) => (globalThis.BKSaveMerge?.better ? globalThis.BKSaveMerge.better(a, b) : a);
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
    if (KEY_RE.test(key) && isObj(e) && typeof e.v === 'string' && Number.isFinite(e.at)) out[key] = { v: e.v, at: e.at };
  }
  return out;
}
/** This origin's save keys. */
function localKeys() {
  const out = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && KEY_RE.test(k)) out.push(k); } } catch { /* no storage */ }
  return out;
}

/** At boot, inside new Save() and before it reads: make this origin's copy and the app's copy agree. Synchronous. */
export function reconcile(game) {
  save = game || save;
  if (!active()) return;
  try {
    const N = snapshot(), stamps = readStamps();
    for (const key of new Set([...Object.keys(N), ...localKeys()])) {
      const lv = get(key), n = N[key];
      if (n && lv === n.v) { stamps[key] = n.at; continue; }
      if (n && lv == null) { put(key, n.v); stamps[key] = n.at; continue; }                 // only the app has it
      if (!n) {                                                                               // only here: the app takes it if it really has none
        if (lv != null) { const at = stampAfter(stamps, key); send(key, lv, at, 0); stamps[key] = at; }
        continue;
      }
      const mine = parse(lv), theirs = parse(n.v);
      if (!theirs && mine) { const at = stampAfter(stamps, key); send(key, lv, at, n.at); stamps[key] = at; continue; }   // the app's copy is unreadable: this one replaces it
      if (!mine) { put(key, n.v); stamps[key] = n.at; continue; }                             // this copy is unreadable: the app's
      if (key === KEY) {
        if (canonical(mine) === canonical(theirs)) { put(key, n.v); stamps[key] = n.at; continue; }
        const localNewer = (stamps[key] || 0) > n.at;                                         // a tie goes to the app's copy
        const merged = cleanSave(localNewer ? better(mine, theirs) : better(parse(n.v), mine));   // better() changes its first argument: theirs stays as the app has it
        const text = JSON.stringify(merged);
        if (canonical(merged) === canonical(theirs)) { put(key, n.v); stamps[key] = n.at; continue; }
        const at = stampAfter(stamps, key);
        put(key, text); send(key, text, at, n.at); stamps[key] = at;
      } else {
        const keep = faster(mine, theirs, (stamps[key] || 0) > n.at ? mine : theirs);
        if (keep === theirs) { put(key, n.v); stamps[key] = n.at; continue; }
        const at = stampAfter(stamps, key);
        send(key, lv, at, n.at); stamps[key] = at;
      }
    }
    writeStamps(stamps);
  } catch { /* storage failed part way: the game's own checks (cleanSave) take what was read */ }
}

/** After the game wrote a save key to localStorage: send the same to the app. */
export function mirrorSet(key, value) {
  if (!active() || !KEY_RE.test(key) || typeof value !== 'string') return;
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
  if (!KEY_RE.test(key || '') || typeof value !== 'string' || !Number.isFinite(at) || (source !== 'conflict' && source !== 'cloud')) return;
  const theirs = parse(value);
  if (!theirs) return;
  const stamps = readStamps();
  if (key === KEY && save) {
    const clean = cleanSave(theirs), d = save.data;
    better(d, clean);
    for (const k of Object.keys(clean)) if (!(k in d)) d[k] = clean[k];
    stamps[key] = at; writeStamps(stamps);
    if (canonical(d) === canonical(theirs)) put(key, JSON.stringify(d));   // the same save: adopt the app's stamp, nothing to send
    else save.write();                                                     // writes here, and to the app with base = its stamp
  } else if (key === KEY) {
    // no game yet: merge in storage, as reconcile does
    const mine = parse(get(key)), merged = mine ? cleanSave(better(mine, theirs)) : theirs, text = JSON.stringify(merged);
    stamps[key] = at;
    if (mine && canonical(merged) !== canonical(theirs)) { const next = stampAfter(stamps, key); put(key, text); send(key, text, next, at); stamps[key] = next; }
    else put(key, value);
    writeStamps(stamps);
  } else {
    const lv = get(key), mine = parse(lv), keep = mine ? faster(mine, theirs, theirs) : theirs;
    stamps[key] = at;
    if (keep === theirs) put(key, value);
    else { const next = stampAfter(stamps, key); send(key, lv, next, at); stamps[key] = next; }
    writeStamps(stamps);
  }
  for (const fn of [...listeners]) { try { fn({ key }); } catch { /* a listener's own problem */ } }
}
if (active()) on('store.changed', arrived);

/** Bring in progress from a `#moved=` link, after the player confirmed (architecture 4.7). Filled in by package W3;
    until then it brings in nothing. */
export function importMoved(game, packed) {
  return { ok: false, records: 0, trophies: 0, races: 0 };
}
