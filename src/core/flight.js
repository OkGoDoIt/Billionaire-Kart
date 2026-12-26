/* The flight recorder: a short trail of what the game was doing, kept so that it survives the sudden end of the page.
   A page that dies (a phone out of memory, a crash) can say nothing any more, and whatever was waiting to be sent dies
   with it. So each step that matters is written to localStorage as it begins. A page that ends in an orderly way takes
   its trail away again; the next page to start finds the trail of one that did not, and reports it at once (`crash` or
   `vanished`, docs/problems.md). src/core/tally.js owns this: it opens the trail, closes it, and sends what is found,
   and while statistics are turned off nothing is written at all. Inside an app the app keeps a copy (P.keepTrail): a
   browser engine writes localStorage to the disk seconds later, so it outlives the page but not the whole app.

   Steps come from what the tally records anyway, and from step() where a race is built. Never call step() from a frame
   of a race. Nothing here throws, and nothing typed by a player and no room code goes in. Imports nothing. */

/** Under the tally's own prefix, so that turning statistics off and deleting the player's data take it along. */
export const TRAIL = 'billionaire-kart-tally:trail:';
const TAB = 'bk-tab';            // sessionStorage: the visit this tab had last
const MAX_STEPS = 30, SENT_STEPS = 24;
const LATE_MS = 60000;           // a race that is not being driven this long after it was asked for
const BEAT_MS = 15000;           // a visible page says it is still there this often (on the tally's timer)
const SAME_TAB_MS = 90000;       // the same tab, back within this: its page died and was loaded again

let keep = null, id = null, visit = null, trail = null, wrote = 0, release = null, measure = null, late = 0, onLate = null, cameBack = 0, tv;
const read = key => { try { return JSON.parse(localStorage.getItem(key)) || null; } catch { return null; } };

/** What a step may say: a few plain facts, never a name, a code, or an address. */
const KEEP = ['name', 'from', 'track', 'mode', 'online', 'cc', 'players', 'racers', 'field', 'humans', 'at', 'outcome', 'lap', 'quality', 'to', 'after', 'ok', 'was', 'racing', 'in_room', 'thermal', 'lowPower', 'network', 'ms', 'again', 'kept', 'cup', 'state', 'tv', 'reason', 'code_no', 'clean', 'timeout', 'screen', 'why', 'by', 'link'];
const TV_ONLY = ['why', 'by', 'link'];   // fixed codes where a TV says them (src/game/tv-tally.js); elsewhere not always
function plain(step, details) {
  if (!details || typeof details !== 'object') return undefined;
  const out = {};
  // The same ms field can mean the age of a page, a startup attempt, or a measured hang.
  if (step === 'app_problem' && ['reloaded', 'start_failed', 'stopped', 'app_hang'].includes(details.kind)) out.kind = details.kind;
  for (const k of KEEP) { const v = details[k]; if ((k === 'to' && step !== 'quality_drop') || (k === 'name' && step !== 'screen' && step !== 'page') || (TV_ONLY.includes(k) && !/^tv_/.test(step)) || v === undefined || v === null || v === '') continue; out[k] = Array.isArray(v) ? v.slice(0, 4).map(x => String(x).slice(0, 24)).join(',') : typeof v === 'string' ? v.slice(0, 120) : typeof v === 'object' ? undefined : v; }
  return Object.keys(out).length ? out : undefined;
}

/** What the player was in the middle of, from the step that began it. */
const PHASE = {
  // a menu over a race (pause, options) does not end it: race_end does
  screen: p => (trail.doing === 'racing' || trail.doing === 'grid' ? null : p?.name === 'results' || p?.name === 'cupResults' ? 'results' : /^online/.test(p?.name || '') ? 'online' : 'menu'),
  race: () => 'building', build: p => (p?.tv ? 'title' : 'building'), built: p => (p?.tv ? 'menu' : 'grid'), racing: () => 'racing', race_end: p => (p?.outcome === 'finished' ? 'results' : 'menu'),
};

function write() {
  if (!trail || wrote === -1) return;
  try {
    trail.at = wrote = Date.now();
    // The existing visit has its own attribution. Never copy link data, room codes, or referrals into a crash report.
    const { room, ref, code, via, share, utm_source, utm_medium, utm_campaign, ...facts } = visit();
    trail.v = facts;
    trail.tv = tv;
    const text = JSON.stringify(trail);
    keep?.(text); localStorage.setItem(id, text);
  } catch { /* full or private: this visit goes without */ }
}

/* A press on a link to another of our pages: nothing comes after it but that page. A press made while the scripts were still
   loading is told here after the browser has said goodbye, so end() never came, and the trail would pass for a crash. */
const leaving = (name, d) => name === 'press' && /^\/(?!\/)/.test(d?.to || '') && d.to.split(/[?#]/)[0] !== location.pathname || undefined;

/** Something began. Written at once: what comes next may be the last thing this page does. */
export function step(name, details) {
  if (!trail) return;
  try {
    const p = plain(name, details), next = PHASE[name]?.(p);
    if (next) trail.doing = next;
    if (name === 'build') trail.step = p?.at; else if (name === 'built' || name === 'race') trail.step = undefined;
    if (p?.track && (name === 'race' || name === 'build' || name === 'race_start')) trail.track = p.track;
    if (name === 'race') { trail.online = !!p?.online; if (!p?.tv) arm(); } else if (name === 'racing' || name === 'race_end' || (name === 'screen' && trail.doing !== 'building')) disarm();
    trail.leaving = leaving(name, details);
    trail.steps.push([Date.now(), name, p]);
    if (trail.steps.length > MAX_STEPS) trail.steps.splice(0, trail.steps.length - MAX_STEPS);
    if (name === 'build' || name === 'built' || name === 'race' || name === 'gl_lost') size();
    if (name === 'lap' || name === 'race_end' || name === 'online_lost' || name === 'quality_drop') setTimeout(write);
    else write();
  } catch { /* never the game's problem */ }
}
/** The game is on a TV now, { w, h, hz, link }, or no longer (nothing): every report of something wrong says so. */
export function onTv(what) { tv = what || undefined; if (trail && !!trail.tv !== !!tv) write(); }
/** The numbers of memory that can be had (src/game/app.js says how): read at the steps that cost the most, and kept at their highest. */
export function measureWith(fn) { measure = fn; }
function size() {
  try { const m = measure?.(); if (m) { trail.mem = m; for (const k in m) if (Number.isFinite(m[k]) && m[k] > (trail.most[k] || 0)) trail.most[k] = m[k]; } } catch { /* goes without */ }
}

/* A race that was asked for and is not being driven a minute later. The clock stands still while the page is hidden. */
function arm() {
  disarm();
  let left = LATE_MS;
  const tick = () => {
    if (!document.hidden && !trail?.hid) left -= 5000;
    if (left > 0) late = setTimeout(tick, 5000);
    else { late = 0; onLate?.(now()); }
  };
  late = setTimeout(tick, 5000);
}
function disarm() { clearTimeout(late); late = 0; }
export function whenLate(fn) { onLate = fn; }

/** What the game is doing, for an event that reports something wrong. */
export const now = (steps = 8) => (trail ? { doing: trail.doing, step: trail.step, track: trail.doing === 'menu' ? undefined : trail.track, online: trail.online || undefined,
  back: cameBack && Date.now() - cameBack < 20000 ? Math.round((Date.now() - cameBack) / 1000) : undefined, mem: trail.mem, tv, steps: told(trail, Date.now(), steps) } : {});
/** Steps as they are sent: how many seconds before `end`, what, and its details. */
const told = (t, end, n) => t.steps.slice(-n).map(([at, name, p]) => [Math.round((at - end) / 100) / 10, name, p].slice(0, p ? 3 : 2));

/** The tally's timer: a visible page is still here. */
export function beat() { if (trail && !trail.hid && Date.now() - wrote >= BEAT_MS) { size(); write(); } }
/** Off the screen, where the system may end a page whenever it likes, and back. */
export function hidden(yes) { if (!trail || !!trail.hid === yes) return; if (!yes) cameBack = Date.now(); trail.hid = yes ? Date.now() : undefined; write(); }
/** An orderly end: closed, reloaded, or on to another page. */
export function end() {
  disarm(); release?.(); release = null; wrote = -1;
  if (id) keep?.('');
  try { if (id) localStorage.removeItem(id); } catch { /* no storage */ }
}

/** Begin this page's trail. `about()` gives the visit it belongs to, as it is then known; `copy(text)` has the app keep it too. */
export function open(about, copy = keep) {
  visit = about; keep = copy;
  const name = about().visit;
  if (id && id !== TRAIL + name) end();
  id = TRAIL + name;
  trail = { v: null, began: Date.now(), at: 0, doing: trail?.doing || 'starting', steps: trail?.steps || [], most: {}, track: trail?.track };
  wrote = 0; hold(name); write();
  try { sessionStorage.setItem(TAB, name); } catch { /* no storage */ }
}
/** A page the browser had put away is shown again: its trail was taken away when it left. */
export function again() { if (trail) { wrote = 0; trail.hid = trail.leaving = undefined; hold(visit().visit); write(); } }
export function stop() { end(); id = trail = visit = null; }

/* While a page lives it holds a lock by its visit's name, and the browser lets go of it however the page ends: so another
   tab of the game is never taken for a dead one. */
const lockName = name => 'bk-visit:' + name;
function hold(name) { release?.(); release = null; try { navigator.locks?.request(lockName(name), () => new Promise(r => { release = r; })).catch(() => {}); } catch { /* not here */ } }
async function living(app) {
  if (app) return () => false;   // an app has one page
  try { const { held } = await navigator.locks.query(); const names = new Set(held.map(l => l.name)); return (key) => names.has(lockName(key.slice(TRAIL.length))); } catch { /* an old browser */ }
  return (key, t) => Date.now() - t.at < BEAT_MS * 3;   // it would have said something by now
}

let before = null;
/** The trails there were when this page began (`kept`: the app's copy of the last one), and the visit its tab had last: read before open() writes. */
export function look(kept = null) {
  before = { tab: null, keys: [], kept: null };
  try { const t = kept && JSON.parse(kept); if (t?.v?.visit && Array.isArray(t.steps)) before.kept = t; } catch { /* cut short */ }
  try {
    before.tab = sessionStorage.getItem(TAB);
    for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i); if (key?.startsWith(TRAIL)) before.keys.push(key); }
  } catch { /* no storage */ }
}
/**
 * The pages before this one that ended without a word, each as { v, name, at, props }, and their trails are gone with that.
 * `died`: what the app saw ([{ at, by, ... }], newest last); null in a browser, or in an app that cannot say.
 *
 * Three degrees of knowing, never mixed up:
 *   certain   the app itself saw the page's process, or the whole app, end by a fault
 *   likely    the same tab came straight back without its page having said goodbye; or the app ended while it was in use; or
 *             the page was gone in the seconds in which a race is built, the heaviest of all, when nobody quits a browser
 *   possible  a page on the screen is just gone: a crash, or a browser forced to quit, or an empty battery
 * A page that was off the screen is none of these: systems end those all the time.
 */
export async function ended(app, died, missing = () => {}) {
  if (!before?.keys.length && !before?.kept) return [];
  const alive = await living(app), out = [], used = new Set(), t0 = Date.now();
  const { kept } = before, own = kept && TRAIL + kept.v.visit;
  for (const key of new Set([...before.keys, ...(own ? [own] : [])])) {
    let t = read(key);
    if (key === own && !(t?.at >= kept.at)) t = kept;   // the app's copy is the later one
    if (!t?.v?.visit || !Array.isArray(t.steps)) { try { localStorage.removeItem(key); } catch { /* no storage */ } continue; }
    if (key === id) continue;
    if (alive(key, t)) { missing(key); continue; }
    try { localStorage.removeItem(key); } catch { /* no storage */ }
    // the app's word on this page: the first end it saw after the trail's last sign of life (its clock is the same one)
    const near = d => d.at == null || d.at >= t.at - 2000;   // (no time: how the whole run before this one ended)
    const word = died?.find(d => !d.away && !used.has(d.id) && near(d));
    if (word) used.add(word.id);
    const tab = before.tab === t.v.visit, gap = t0 - t.at;
    if (t.hid && !word) continue;
    if (t.leaving && !word) continue;   // it was left through one of its own links
    if (!word && globalThis.document?.wasDiscarded) continue;   // the browser put the tab away itself
    if (!word && died?.some(d => d.away && near(d))) continue;
    const sure = word ? word.sure || 'certain' : !app && tab && gap < SAME_TAB_MS || t.doing === 'building' ? 'likely' : 'possible';
    const end = word?.at ? Math.max(word.at, t.at) : t.at;
    const { at, sure: _, away, id: _id, kind, ...shell } = word || {};
    out.push({
      v: t.v, at: end, name: sure === 'possible' ? 'vanished' : 'crash', taken: word?.id,
      props: { uid: word?.id, build: t.v.build || word?.build, app_version: t.v.app_version || word?.app_version, sure, by: word?.by || (tab ? 'tab' : 'page'), doing: t.doing, step: t.step, track: t.doing === 'menu' ? undefined : t.track, online: t.online || undefined, tv: t.tv, lived: Math.round((end - t.began) / 1000), silent: Math.round((end - t.at) / 1000), gap: Math.round((t0 - end) / 1000), mem: t.mem, most: t.most, app: word ? shell : undefined, steps: told(t, end, SENT_STEPS) },
    });
  }
  return out;
}
/** Look at one trail again later: an old browser without locks cannot tell a live tab from a dead one until it has been silent. */
export const RECHECK_MS = BEAT_MS * 3;
