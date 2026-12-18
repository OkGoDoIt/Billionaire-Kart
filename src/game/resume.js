/* What a game that was closed comes back to: the cup that was under way, and the online room. A phone ends a game that is
   in the background whenever it likes, a TV does too, and a page can crash or be reloaded.

   The cup is kept under a save key of its own, at each race start and after each result, so inside an app the app holds it
   too (src/platform/store.js; on an Apple TV nothing else lasts). A cup that is over is written as over, not removed,
   because the app's copy of a key cannot be removed. The room is only a note that this player was in it a moment ago: the
   server holds the seat, and knows the player. */
import { mirrorSet } from '../platform/store.js';
import { CUP_BY_ID, cupTracks, cupOrder } from '../content/cups.js';
import { RACER_BY_ID } from '../content/racers.js';
import { CLASSES } from '../race/kart.js';
import P from '../platform/platform.js';

const CUP = 'billionaire-kart-v2:cup', CUP_MS = 7 * 24 * 3600e3;   // a week: the next evening, or the next weekend
const ROOM = 'bk-room', NOTE_MS = 5000;
/* The seat is worth going back to for as long as the server holds it (the room says: holdMs), less a little for the way there. */
const HELD_MS = 120e3, WAY_MS = 10e3;

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = v => (typeof v === 'string' ? v.slice(0, 40) : '');

/* ---------- the cup ---------- */
let kept;   // what was last written or read; undefined until asked
const put = c => { kept = c; const json = JSON.stringify(c); try { localStorage.setItem(CUP, json); } catch { /* no storage: for this visit */ } mirrorSet(CUP, json); };

/** Keep the cup as it stands: `raced` when the results of race `index` are in it, false while that race is on. */
export function keepCup(app, raced) {
  const g = app.gp, f = app.flow, c = f.challenge;
  put({
    at: Date.now(), cup: g.cup.id, index: g.index, raced: !!raced, cc: g.cc, level: g.level, grid: g.grid, order: g.order, totals: g.totals, places: g.places,
    racers: f.racers, devices: f.devices, handles: f.handles?.slice(0, f.racers.length), names: f.racers.map((_, i) => app.playerName(i)),
    // Keep the connection to each private name even when a middle seat has left.
    ...(f.privatePlay && { privateSeats: f.racers.map((_, i) => f.privateSeats?.[i] ?? i) }),
    ...(c?.mode === 'cup' && { challenge: { id: c.id, mode: c.mode, cup: c.cup, points: c.points, cc: c.cc } }),
  });
}
// Delete my online data must also clear the Join screen's snapshot of a private
// lineup. Read the latest stored cup in case another tab advanced it.
export function forgetCupNames() {
  try {
    const saved = JSON.parse(localStorage.getItem(CUP));
    if (isObj(saved) && (!kept || saved.at >= kept.at)) kept = saved;
  } catch { /* only the in-memory cup is available */ }
  const c = kept;
  if (!isObj(c) || !c.privateSeats || (!c.names && !c.handles)) return;
  delete c.names; delete c.handles;
  // An unplayable, deeply nested save can parse but fail to serialize. The old
  // names must not remain on disk or prevent the rest of the deletion.
  try { put(c); } catch { put({ at: Date.now(), over: true }); }
}

/** The cup has ended, or its player left before there was anything to come back to. */
export function dropCup() { if (keptCup()) put({ at: Date.now(), over: true }); }

/** The cup to go on with, or null: { cup, tracks, index, raced, next, racers, devices, names, … }, `next` being the race that
    comes now (its place in the cup), or the number of races when only the final standings are left. */
export function keptCup() {
  if (kept === undefined) { kept = null; try { kept = JSON.parse(localStorage.getItem(CUP)); } catch { /* none */ } }
  // read as a stranger's: an old copy of the game, or a damaged one, may have written it
  const c = kept;
  if (!isObj(c) || c.over || typeof c.cup !== 'string' || !Object.hasOwn(CUP_BY_ID, c.cup) || !Number.isFinite(c.at)) return null;
  const cup = CUP_BY_ID[c.cup], tracks = cupTracks(cup), age = Date.now() - c.at;
  const racers = v => Array.isArray(v) && v.every(id => typeof id === 'string' && Object.hasOwn(RACER_BY_ID, id));
  if (age < 0 || age >= CUP_MS || !Number.isInteger(c.index) || c.index < 0 || c.index >= tracks.length || !Number.isInteger(c.cc) || !Object.hasOwn(CLASSES, c.cc)) return null;
  if (c.raced !== undefined && typeof c.raced !== 'boolean') return null;
  if (!racers(c.racers) || !racers(c.grid) || !c.racers.length || c.racers.length > 4 || (c.order && !racers(c.order))) return null;
  if (c.privateSeats !== undefined && (!Array.isArray(c.privateSeats) || c.privateSeats.length !== c.racers.length ||
    !c.privateSeats.every(i => Number.isInteger(i) && i >= 0 && i < 4) || new Set(c.privateSeats).size !== c.racers.length)) return null;
  const field = [...c.grid, ...c.racers], n = c.index + (c.raced ? 1 : 0);
  // A humans-only cup has two to four karts. If a player leaves, that kart moves to the AI grid.
  const shortCup = field.length >= 2 && field.length <= 4 && (!c.grid.length || !!c.privateSeats);
  if ((field.length !== 8 && !shortCup) || new Set(field).size !== field.length || !isObj(c.totals) || !isObj(c.places)) return null;
  if (Object.keys(c.totals).length !== field.length || (c.order && (c.order.length !== field.length || new Set(c.order).size !== field.length || c.order.some(id => !field.includes(id))))) return null;
  if (!field.every(id => Number.isFinite(c.totals[id]) && Array.isArray(c.places[id]) && c.places[id].every(p => Number.isInteger(p) && p >= 0 && p <= field.length))) return null;
  const list = v => c.racers.map((_, i) => text(v?.[i]));
  // Parsing JSON can succeed even if a deeply nested extra field cannot be copied.
  let copy;
  try { copy = structuredClone(c); } catch { return null; }
  return { ...copy, cup, tracks, next: n, level: ['easy', 'normal', 'hard'].includes(c.level) ? c.level : 'normal', handles: Array.isArray(c.handles) ? c.handles.slice(0, c.racers.length) : [], devices: list(c.devices), names: list(c.names) };
}
/** "Seed Round Cup · Race 3 of 4 · 2nd", in parts: { title, race, races, place }. place: the best local player's, once a race has been run. */
export function cupNow(c = keptCup()) {
  if (!c) return null;
  const order = cupOrder(c.totals, c.places);
  return { title: c.cup.name, race: Math.min(c.next + 1, c.tracks.length), races: c.tracks.length, place: c.next ? Math.min(...c.racers.map(id => order.indexOf(id) + 1)) : null, over: c.next >= c.tracks.length };
}

/* ---------- the room ---------- */
/* In a browser the note belongs to the tab, which is what reloads: another tab is another visit. */
const store = () => (P.native ? localStorage : sessionStorage);
let noted = false;
const note = room => {
  try {
    if (room) store().setItem(ROOM, JSON.stringify({ code: room.code, hold: room.holdMs || HELD_MS, at: Date.now() })); else if (noted) store().removeItem(ROOM);
    noted = !!room;
  } catch { /* no storage */ }
};
/** Note the room this player is in, every few seconds and as the page goes. */
export function watchRoom(app) {
  // A seatless viewer must never be restored as a driver on reload.
  const tell = () => note(app.online?.room?.watching ? null : app.online?.room || null);
  setInterval(tell, NOTE_MS);
  for (const ev of ['pagehide', 'visibilitychange']) addEventListener(ev, tell, true);
  P.on('pause', tell);
}
/** The code of the room this player was in a moment ago, once: whatever comes of it, it is not tried again. */
export function roomBefore() {
  let r = null;
  try { r = JSON.parse(store().getItem(ROOM)); store().removeItem(ROOM); } catch { /* none */ }
  if (!isObj(r) || typeof r.code !== 'string' || !Number.isFinite(r.at) || !Number.isFinite(r.hold)) return null;
  const age = Date.now() - r.at;
  return /^[A-Z]{4}$/.test(r.code) && age >= 0 && age < r.hold - WAY_MS ? r.code : null;
}
/** The player means to leave the game: nothing to come back to. */
export const forgetRoom = () => { noted = true; note(null); };
