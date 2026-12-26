/* Tally: the game's own play analytics. It records what happens (screens, races, results, errors) and posts it to
   the game's own server, which keeps it for the admin's Analytics page. What is sent, and how to read it, is in
   docs/analytics.md.

   Best effort by design. Nothing here may throw into the game or hold it up: every entry point swallows its own
   errors, sending happens in the background, and where there is no server (a plain file server, the old address,
   offline) it does nothing or waits. Unsent events are kept in localStorage and go out on a later visit; the
   server ignores anything it has already stored.

   In the App Store's edition the player can turn it off: Share diagnostics in Options (docs/analytics.md, "The App
   Store's edition"). Off means nothing is recorded, kept, or sent, and the id is forgotten.

   What went wrong does not wait for the next batch: a crash of the page before this one, a script error, a lost picture,
   and the rest of PROBLEMS go at once (docs/problems.md). What the game was doing comes from the trail in flight.js.

   The file and the address say "tally" because content blockers drop requests whose address says "analytics". */
import P from '../platform/platform.js';
import { hasServer, api, playerToken, lastMove, roomIn } from './server.js';
import { gameFile, scriptFault } from './fault.js';
import * as flight from './flight.js';
import { CLICKS, TAGS, tagged } from './clicks.js';

const ENDPOINT = '/api/tally', KEY = 'billionaire-kart-tally';
const HAND = 'bk-visit';                      // this tab's visit, on its way from one page of the site to the next
const PAD = P.native && /\/pad\/?#/.test(globalThis.BKShell?.launchUrl || '');   // the app was opened by another screen's code, to be its controller (src/pad/app.js)
const SITE = !!globalThis.BKTallyPage;        // a website page (src/site/visits.js), or a phone controller (src/pad/main.js)
const CHOICE = 'billionaire-kart-tally-on';   // the App Store's edition: '0' once the player has turned statistics off
const TICK_MS = 5000;        // the one timer: keeps the play clock and decides when to send
const SEND_MS = 10000;       // queued events wait at most this long
const BEAT_MS = 60000;       // with nothing queued, a visible game still says it is open this often
const MAX_BATCH = 40;        // events per request
const MAX_BYTES = 56000;     // the server's /api limit is 64 KB
const MAX_KEPT = 400;        // browser events kept for one visit
const APP_CHUNK = 100;       // seal a full chunk so an offline app never rewrites a whole day's play per event
const APP_SPACE = 1000000;   // serialized characters across pending chunks, leaving room for the save and ghosts
const MAX_PROPS = 3500;      // characters of one event's details
const MAX_PROBLEM = 9000;    // the same for a problem, which brings its trail along
const CRASH_SEQ = 1000000;   // the number a crash has in the visit it ended: after everything that visit can have said
const LAST_SEQ = CRASH_SEQ - 1, LAST_MS = 30000;   // and what the page would have said at its end (whenEnding), written down this often
const FREEZE_MS = 5000;      // the page stood still this long beyond its timer
const ASLEEP_MS = 120000;    // and this long is a device that slept
/* What is wrong, and how often one visit may say so: the server reads these as problems (Problems/Intake.cs). */
const PROBLEMS = { crash: 5, vanished: 5, error: 10, load_fail: 10, boot_fail: 3, gl_lost: 4, gl_gone: 2, shader_fail: 4, race_late: 3, freeze: 5, online_lost: 6, online_refused: 4, app_problem: 12, tv_fail: 4, tv_drops: 1 };
const WITH_TRAIL = new Set(['error', 'load_fail', 'gl_lost', 'gl_gone', 'shader_fail', 'race_late', 'freeze', 'online_lost', 'online_refused', 'tv_fail', 'tv_drops']);
const BOOT = KEY + ':boot';  // index.html leaves a start that failed here
const MAX_REFUSALS = 3;      // browser only: give up on a batch after this many server failures
const AWAY_MS = 30 * 60000;  // back after this long off screen is a new visit (the usual rule for a session)

let on = false;              // recording at all (false: no server here, or it said to stop)
let frames;
// Only a game with a matching native recorder can replace the ordinary freeze timer.
export function monitorFrames(start) {
  if (!P.frameSample || SITE) return;
  frames = start;
  P.on('stall', report => { if (on && !hidden() && !hiddenAt) track('freeze', report); });
  frames(on && !hidden() && !hiddenAt && !aside);
}
let ctx = null;              // this visit: ids and what the device is (sent with every batch)
let queue = [];              // this visit's unsent events
const older = [];            // earlier visits and full chunks of this one: [{ v, e, a, key, size }]
let part = '', reconnecting = false;
// One visit can include several game pages. The server pairs starts and ends by this number.
let races = 0, racing = false;
export const nextRaceNumber = () => ++races;
let seq = 0, active = 0, lastTick = 0, lastSend = 0, sending = false, refusals = 0, misses = 0, waitUntil = 0, saveTimer = 0;
let hiddenAt = 0, hurry = false, hurryTimer = 0, told = {}, seen = new Map(), leaving = null;   // leaving: what the game says it was doing when it left the screen
let aside = PAD;             // this device is another screen's controller: that screen's race is counted there, and no time is counted here
const pauses = new Set();   // a native overlay, lost focus and backgrounding can overlap
const hidden = () => document.hidden || pauses.size > 0;
/** The game is on the screen, and nothing of the system's covers it. */
export const inFront = () => !hidden() && !hiddenAt;
/** Something is being recorded. */
export const recording = () => on;
// What counts by visit starts over: fn(true) for the same player's next visit, fn(false) when recording begins or stops.
const visitListeners = new Set();
export function onVisit(fn) { visitListeners.add(fn); }
function visitChanged(same) { for (const fn of visitListeners) { try { fn(same); } catch { /* goes without */ } } }

const now = () => Date.now();
const short = (v, max) => (typeof v === 'string' && v ? v.slice(0, max) : undefined);
function uuid() {
  try { return crypto.randomUUID(); } catch { /* an old browser, or not a secure context */ }
  const b = new Uint8Array(16);
  try { crypto.getRandomValues(b); } catch { for (let i = 0; i < 16; i++) b[i] = Math.random() * 256; }
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const x = [...b].map(v => v.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
/** A code for a link (src/core/links.js): ten letters and digits, none easily taken for another. Null while nothing is recorded. */
export const newCode = () => (on ? makeCode() : null);
// Codes already visible in an invitation belong to the previous visit.
const codeListeners = new Set();
export function onCodesChanged(fn) { codeListeners.add(fn); return () => codeListeners.delete(fn); }
function refreshCodes() { for (const fn of codeListeners) fn(); }
function makeCode() {
  const b = new Uint8Array(10);
  try { crypto.getRandomValues(b); } catch { for (let i = 0; i < 10; i++) b[i] = Math.random() * 256; }
  return [...b].map(v => LETTERS[v % LETTERS.length]).join('');
}
/** The code this device's own copies of the game's address carry. It is not the visitor id, which is never shown to anyone. */
export const ownCode = () => (on && ctx?.code) || null;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const load = key => { try { return JSON.parse(localStorage.getItem(key)) || null; } catch { return null; } };
const store = (key, value) => { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode or full: the events stay in memory */ } };

// The redirect page for a shared link is on our own host, too. It must
// not adopt the visit that happened to be open in this tab beforehand.
function previousPage() {
  try {
    const u = new URL(document.referrer);
    if (u.origin !== location.origin) return null;
    const redirect = /^\/(?:r|s|t)\//.test(u.pathname) ||
      (u.pathname === '/' && /[?&](room|c|track|race|racer|go|get|app|view|r|fly|auto|debug|install)=/.test(u.search));
    return { redirect, query: u.search };
  } catch { return null; }
}

/** What can be known about this visit without asking the game: where it came from and what it is running on. */
function describe() {
  const q = new URLSearchParams(location.search);
  const moved = q.has('go') && lastMove.get() !== null;   // the page reloaded itself for a new version (src/ui/online.js): the same player, carrying on
  let ref = document.referrer || '', came = null;
  // the website notes who sent the visitor (src/site/visits.js)
  const prior = previousPage();
  try {
    if (prior) came = prior.redirect ? prior : JSON.parse(sessionStorage.getItem('bk-came-from'));
    if (!SITE) sessionStorage.removeItem('bk-came-from');
  } catch { /* no storage */ }
  const from = new URLSearchParams(typeof came?.query === 'string' ? came.query : ''), tag = k => short(q.get(k) || from.get(k), 80);
  if (typeof came?.ref === 'string') ref = came.ref;
  const room = !SITE && !moved && roomIn(q);
  let landing = moved ? 'resume' : room ? 'room' : !SITE && /^[A-Za-z0-9]{10,16}$/.test(q.get('c') || '') ? 'challenge' : 'home';
  try { const r = ref && new URL(ref); if (!SITE && landing === 'home' && r && r.host === location.host && r.pathname.startsWith('/t/')) landing = 'track-page'; } catch { /* not an address */ }
  const coarse = matchMedia('(pointer: coarse)').matches, w = screen.width, h = screen.height;
  if (PAD || globalThis.BKTallyPage === 'pad') landing = 'pad';
  return {
    landing, ref: moved ? undefined : short(ref, 300),
    // the shared result or the room whose link brought this visit: who sent it is worked out from these
    share: landing === 'challenge' ? short(q.get('c'), 16) : undefined, room: room || undefined,
    via: moved ? undefined : short(q.get('i') || from.get('i'), 16),   // the code in the link: whose it was
    utm_source: tag('utm_source'), utm_medium: tag('utm_medium'), utm_campaign: tag('utm_campaign'), utm_content: tag('utm_content'), utm_term: tag('utm_term'),
    // which site's own mark the link carried, without its value: that one stands for a person's click
    click: moved ? undefined : CLICKS.find(k => q.has(k) || from.has(k)),
    out: moved ? undefined : left(q) || short(from.get('out'), 24),
    lang: short(navigator.language, 16), tz: short(Intl.DateTimeFormat().resolvedOptions().timeZone, 64), tzo: -new Date().getTimezoneOffset(),   // tzo: minutes ahead of UTC
    screen: [w, h], view: [innerWidth, innerHeight], dpr: Math.round((devicePixelRatio || 1) * 100) / 100,
    touch: coarse, device: P.native ? P.form : !coarse ? 'desktop' : Math.min(w, h) < 600 ? 'phone' : 'tablet',   // an app says what it is
    cores: navigator.hardwareConcurrency || undefined, mem: navigator.deviceMemory || undefined,
    platform: P.native ? undefined : P.os,   // the game says it again with what it knows (_describeVisit); the front page has only this
    webdriver: navigator.webdriver === true || undefined,
    cached: !!navigator.serviceWorker?.controller || undefined,   // the game's files came from this device, not the network
    prefs: { dark: likes('(prefers-color-scheme: dark)'), calm: likes('(prefers-reduced-motion: reduce)'), hdr: likes('(dynamic-range: high)'), p3: likes('(color-gamut: p3)') },
    ...connection(),
  };
}
/** This page's address for another browser on the same device, with what brought the visit here (src/core/clicks.js). Without the
    player's own code: they would arrive there as a guest of their own. */
export function onward() {
  const u = new URL(location.href), q = new URLSearchParams();
  if (u.searchParams.get('i') === ctx?.code) u.searchParams.delete('i');
  for (const k of TAGS) { const v = k === 'i' ? ctx?.via : ctx?.[k]; if (v) q.set(k, v); }
  if (ctx?.click) q.set(ctx.click, '');
  return tagged(u, q);
}
/** Another app's browser: this visit was sent on from it (?out=, src/platform/way-out.js), or the visitor stayed in it. The mark has
    done its work once it is read, and is no part of an address to pass on. */
function left(q) {
  const out = short(q.get('out'), 24);
  if (out) try {
    const u = new URL(location.pathname + location.search + location.hash, location.origin);
    u.searchParams.delete('out'); u.searchParams.delete('openExternalBrowser');
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  } catch { /* the address stays as it was */ }
  try { return out || (/(^|; )bk_stay=1/.test(document.cookie) ? 'stayed' : undefined); } catch { return out; }
}
const likes = query => matchMedia(query).matches || undefined;
/** What the browser says of the connection: Wi-Fi or mobile data where it knows (Chrome on Android), how fast it seems. */
function connection() {
  const c = navigator.connection;
  return c ? { net_type: short(c.type, 12), net: short(c.effectiveType, 12), down: Number.isFinite(c.downlink) ? c.downlink : undefined, rtt: Number.isFinite(c.rtt) ? c.rtt : undefined, saver: c.saveData || undefined } : {};
}

/** The details a browser only gives when asked: the model and the system's version. They arrive a moment after the visit
    begins; a device that gives none is none the worse. */
function askBrowser() {
  const brands = navigator.userAgentData;
  brands?.getHighEntropyValues?.(['model', 'platform', 'platformVersion', 'architecture', 'bitness'])
    .then(u => context({ ua: { model: short(u.model, 60), platform: short(u.platform, 24), version: short(u.platformVersion, 24), arch: short(`${u.architecture || ''}${u.bitness || ''}`, 12) } })).catch(() => {});
}
/** What no page can see, from an app (P.deviceInfo). Called once the game is up, because an app is not to be asked while
    it starts; and again when a player turns statistics back on. Nothing is asked while they are off. */
let up = 0;
/** How long the game has been up, in ms: 0 until it is. */
export const upFor = () => (up ? now() - up : 0);
export function askApp() {
  up ||= now();
  if (on) P.deviceInfo().then(hw => { if (hw) context({ hw }); }).catch(() => {});
}
/** Wi-Fi to mobile data, Low Power Mode, a phone running hot: kept with the visit, and recorded when it happened. */
function deviceChanged(before, after) {
  if (after.network && after.network !== 'none' && after.network !== before?.network) reconnect();
  if (!before) return;   // the first word on it, not a change
  const changed = Object.fromEntries(['network', 'metered', 'lowPower', 'thermal'].filter(k => after[k] !== undefined && after[k] !== before[k]).map(k => [k, after[k]]));
  if (Object.keys(changed).length) track('device', changed);
}

/** Whether the player has a switch for statistics: in the App Store's edition, where they are on until it is used. */
export const mayChoose = P.edition === 'store';
let declined = false, listening = false;
let inFlight = null, sendingController = null, eraseOnly = null;
try { declined = mayChoose && localStorage.getItem(CHOICE) === '0'; } catch { /* no storage: the switch lasts as long as the page */ }
/** Whether statistics are shared, as the player left the switch. */
export const sharing = () => !declined;
/** The switch in Options. Off forgets who this device was, so turning it on again is a new visitor's first visit. */
export function share(yes) {
  if (!mayChoose || yes === sharing()) return;
  // Off clears all stored IDs immediately. Keep only the ability to delete the previous
  // visit during this page's lifetime. It is never used to send statistics or to resume.
  eraseOnly = yes ? null : visitorToErase();
  declined = !yes;
  try { if (yes) localStorage.removeItem(CHOICE); else localStorage.setItem(CHOICE, '0'); } catch { /* as above */ }
  try { if (yes) start(); else forget(); } catch { on = false; }
  refreshCodes();
}
/** Stop recording and forget who this device is: the id, and every event that has not been sent, this visit's and earlier ones'. */
function forget() {
  sendingController?.abort();
  on = false; ctx = null; queue = []; older.length = 0;
  frames?.(false);
  seq = races = active = 0; racing = false; part = ''; reconnecting = false; told = {}; seen = new Map(); flight.stop();
  P.shareProblems(false);
  P.problems = []; P.lastTrail = null;   // never restore these if the player immediately switches back on
  clearTimeout(hurryTimer); hurryTimer = 0; hurry = false; waitUntil = refusals = misses = 0;
  try { sessionStorage.removeItem(HAND); sessionStorage.removeItem('bk-tab'); sessionStorage.removeItem('bk-early-play'); } catch { /* no storage */ }
  clearTimeout(saveTimer); saveTimer = 0;
  try { for (let i = localStorage.length - 1; i >= 0; i--) { const key = localStorage.key(i); if (key === KEY || key?.startsWith(KEY + ':')) localStorage.removeItem(key); } } catch { /* no storage */ }
  visitChanged(false);
}

function start() {
  if (typeof window === 'undefined' || !hasServer()) return;
  if (!sharing()) return forget();
  P.shareProblems(true);
  flight.look(P.lastTrail);
  const me = load(KEY) || {};
  const known = UUID.test(me.visitor || '');
  const visitor = known ? me.visitor : uuid(), first = known && Number.isFinite(me.first) ? me.first : now(), before = known && Number.isFinite(me.visits) ? me.visits : 0;
  // From one page of the site to the next in the same tab is one visit: the front page's carries on in the game.
  const hand = SITE || P.mode !== 'bundled' ? takeHand(visitor) : null;
  // only opening the game counts towards "has been here before"; reading the front page does not
  const counts = !SITE && !PAD && !hand?.v.game, visits = before + (counts ? 1 : 0);
  const code = (known && /^\w{10}$/.test(me.code || '') && me.code) || makeCode();
  store(KEY, { visitor, first, visits, code });
  const page = describe();
  // The copy that is running, even if another version went live before the first request.
  if (typeof __BK_BUILD__ === 'string') page.build = __BK_BUILD__;
  if (page.via === code) page.via = undefined;   // their own address, bookmarked or opened again
  if (hand) {
    // how the visit arrived was settled on its first page, unless the front page was left by a link that says more
    const { ref, share, room, via, utm_source, utm_medium, utm_campaign, utm_content, utm_term, click, out } = hand.v;
    ctx = { ...page, landing: !hand.v.game && hand.v.landing === 'home' && (page.landing === 'room' || page.landing === 'challenge') ? page.landing : hand.v.landing, ref, share: page.share || share, room: page.room || room, via: via || page.via, code, utm_source, utm_medium, utm_campaign, utm_content, utm_term, click, out: out || page.out, visitor, visit: hand.v.visit, started: hand.v.started, first, nth: Math.max(1, visits), game: !SITE || hand.v.game || undefined, site: SITE || undefined };
    ctx.entry = hand.v.entry; ctx.first_page = hand.v.first_page;
    seq = hand.seq; races = Number.isSafeInteger(hand.races) ? hand.races : 0;
    queue = (load(`${KEY}:${hand.v.visit}`)?.e || []).slice(-MAX_KEPT);
  } else ctx = { ...page, code, visitor, visit: uuid(), started: now(), nth: Math.max(1, visits), first, game: (!SITE && !PAD) || undefined, site: SITE || undefined };
  // what earlier visits could not send (closed mid-request, offline): each goes out as its own batch
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(KEY + ':') || key.startsWith(flight.TRAIL) || key === BOOT || key === `${KEY}:${ctx.visit}`) continue;
      const text = localStorage.getItem(key);
      let job;
      try { job = JSON.parse(text); } catch { /* discard this entry and continue */ }
      if (UUID.test(job?.v?.visit || '') && UUID.test(job.v.visitor || '') && Array.isArray(job.e) && job.e.length && job.e.every(e => Number.isInteger(e?.s))) {
        older.push({ v: job.v, e: job.e.slice(-MAX_KEPT), a: job.a || 0, key, size: text.length });
      } else store(key, null);
    }
  } catch { /* no storage */ }
  // Storage keys have no chronological order. Keep a race's start, laps and finish in sequence across chunks.
  older.sort((a, b) => a.v.started - b.v.started || a.e[0].s - b.e[0].s);
  on = true; lastTick = lastSend = now();
  flight.open(() => ctx, P.keepTrail);
  if (globalThis.BKTallyPage !== 'pad' && P.mode === 'web') recoverPress();
  findEnded().catch(() => {});
  if (P.native && older.length) soon();
  askBrowser();
  if (up) askApp();
  flight.hidden(hidden());   // also when statistics are re-enabled behind a native overlay
  frames?.(!hidden() && !hiddenAt && !aside);
  visitChanged(false);
  if (listening) return;   // turned off and on again: the page is already watched
  listening = true;
  setInterval(tick, TICK_MS);
  // the page going away is the last chance to send; whatever does not make it is kept for the next visit
  const leave = () => {
    clock();
    if (!hiddenAt) { hiddenAt = now(); let doing; try { doing = leaving?.(); } catch { /* goes without */ } track('away', doing); }
    save(); flush(); leaveHand();
  };
  flight.whenLate(doing => track('race_late', doing));
  const resume = () => {
    if (hidden()) return;
    flight.hidden(false);
    const gone = hiddenAt ? now() - hiddenAt : 0;
    hiddenAt = 0; lastTick = hiddenLast = now();
    frames?.(on && !aside);
    // Race events are joined by visit and race number. Keep a paused race together even after a long break.
    if (gone >= AWAY_MS && !racing) renew(now() - gone); else if (gone > 0) track('back', { after: Math.round(gone / 1000) });
    reconnect();
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return resume();
    flight.hidden(true);
    frames?.(false);
    leave();
  });
  addEventListener('online', reconnect);
  addEventListener('pagehide', () => { pagesLeft++; frames?.(false); lastWord(); leave(); flight.end(); });
  // an app says when it is being put away or covered, which comes before the page is hidden, or instead of it
  P.on('pause', d => {
    if (d.reason === 'headphones') return;   // audio interruption, no matching resume
    clock();
    pauses.add(d.reason);
    frames?.(false);
    flight.hidden(true);
    save();
  });
  P.on('resume', d => {
    pauses.delete(d?.reason);
    resume();
  });
  // back to a page the browser had kept: the pages since then used up some of the visit's event numbers
  addEventListener('pageshow', e => {
    if (!e.persisted || !ctx) return;
    flight.again();
    frames?.(on && !hidden() && !hiddenAt && !aside);
    const h = readHand();
    if (h?.v?.visit === ctx.visit && h.seq > seq) {
      seq = h.seq; ctx.entry ||= h.v.entry; ctx.first_page ||= h.v.first_page; ctx.game ||= h.v.game;
      if (Number.isSafeInteger(h.races)) races = Math.max(races, h.races);
    }
  });
  navigator.connection?.addEventListener?.('change', () => { const c = connection(), was = ctx?.net_type; context(c); deviceChanged(was && { network: was }, { network: c.net_type }); });
  if (P.has('screenshots')) P.on('screenshot', () => track('screenshot'));   // the apps can tell: a picture of the game is often on its way to a friend
  P.on('device', d => { const was = ctx?.hw; context({ hw: { ...was, ...d } }); deviceChanged(was, d); });
  addEventListener('error', e => {
    if (e.target && e.target !== window) return missing(e.target);   // a file that would not load, not a script error
    fault(e.message, e.error, e);
  }, true);
  addEventListener('unhandledrejection', e => fault(e.reason?.message ?? e.reason, e.reason));
  // the player deleted their online data in another tab: this one has nothing left to say for that visitor either
  addEventListener('storage', e => { if (e.key === KEY && !e.newValue) forget(); });
}

// A quick same-tab tap can beat the website's analytics import. Only recover
// that click on the matching navigation, never on reload or a later visit.
function recoverPress() {
  try {
    const early = sessionStorage.getItem('bk-early-play');
    if (!early) return;
    sessionStorage.removeItem('bk-early-play');
    const { page, press, at } = JSON.parse(early);
    if (!(now() - at >= 0 && now() - at < 60000) || previousPage()?.redirect !== false ||
        performance.getEntriesByType('navigation')[0]?.type !== 'navigate' || !!press.play === SITE ||
        press.to !== location.pathname + location.search + location.hash) return;
    track('page', page);
    track('press', press);
  } catch { /* unavailable storage or referrer */ }
}

const readHand = () => { try { return JSON.parse(sessionStorage.getItem(HAND)); } catch { return null; } };
/** Leave this tab's visit where the site's next page finds it. */
function leaveHand() {
  if (!on || !ctx || P.mode === 'bundled') return;
  try { sessionStorage.setItem(HAND, JSON.stringify({ v: ctx, seq, races, at: now() })); } catch { /* no storage: the next page is a visit of its own */ }
}
/** The visit the page before this one left, when this page was opened from it just now: not a reload, not a new arrival. */
function takeHand(visitor) {
  const h = readHand();
  try { sessionStorage.removeItem(HAND); } catch { /* no storage */ }
  if (!h || h.v?.visitor !== visitor || !UUID.test(h.v.visit || '') || !Number.isFinite(h.v.started) || !Number.isInteger(h.seq) || !(now() - h.at < AWAY_MS)) return null;
  // Back and Forward stay in the visit, whoever first linked to the page they land on
  try { const how = performance.getEntriesByType('navigation')[0]?.type; if (how === 'reload' || (how !== 'back_forward' && previousPage()?.redirect !== false)) return null; } catch { return null; }
  return h;
}

/** Back on screen after a long time away: the earlier visit is closed (what it still has to send goes out as an
    earlier visit's) and a new one begins, so a game left open for days counts as a visit each time it is played. */
function renew(since) {
  if (!on) return;
  lastWord(since);
  archive();
  part = '';
  const me = load(KEY) || {}, visits = (Number.isFinite(me.visits) ? me.visits : ctx.nth) + (SITE ? 0 : 1);
  store(KEY, { visitor: ctx.visitor, first: ctx.first, visits, code: ctx.code });
  ctx = { ...ctx, visit: uuid(), started: now(), nth: Math.max(1, visits), game: !SITE || undefined, landing: 'resume', first_page: 'resume', launch_code: undefined, entry: undefined, ref: undefined, utm_source: undefined, utm_medium: undefined, utm_campaign: undefined, utm_content: undefined, utm_term: undefined, click: undefined, out: undefined, share: undefined, room: undefined, via: undefined, tv: undefined };
  seq = 0; active = 0; told = {}; seen = new Map();
  flight.open(() => ctx);
  visitChanged(true);
}

/** A picture, sound, or script the page asked for and did not get. WebKit says so too of a film still arriving as the
    page is left, a moment before the page hears that it is going: a film counts once the page has stayed. */
let pagesLeft = 0;
function missing(el) {
  const src = String(el.src || el.href || el.currentSrc || ''), tag = String(el.tagName || '').toLowerCase(), was = pagesLeft;
  // What the front page fetches ahead (src/site/warm.js) is asked for again when it is needed, and leaving the page ends it.
  if (!src || el.rel === 'prefetch') return;
  if (!/^(source|video|audio)$/.test(tag)) return missingFile(src, tag);
  if (tag === 'source' && el.type && !el.parentElement?.canPlayType?.(el.type)) return;   // a kind of film this browser does not play: it goes on to the next
  setTimeout(() => { if (pagesLeft === was) missingFile(src, tag); }, 1000);
}
/** The same for what the game's loaders ask for themselves (src/game/app.js). */
export function missingFile(src, tag) {
  const file = gameFile(src);
  if (file && first('load_fail', file)) track('load_fail', { tag, src: file, online: navigator.onLine });
}

function fault(message, error, event) {
  const report = scriptFault(message, error, event);
  if (first('error', report.message + report.where)) track('error', { ...report, on: SITE ? globalThis.BKTallyPage : undefined });
}
/** A loop that fails the same way says so twice, not ten times. */
function first(kind, what) { const key = kind + what, n = (seen.get(key) || 0) + 1; seen.set(key, n); return n <= 2; }

/* ---------- what ended before this page began ---------- */
/** The page before this one, and what the app saw of it: reported before anything else is, because this page may not
    live long either. */
async function findEnded() {
  const app = P.mode === 'bundled', died = P.problems, taken = [], current = ctx;
  const late = key => setTimeout(() => { if (on && localStorage.getItem(key)) { flight.look(); flight.ended(app, null).then(report).catch(() => {}); } }, flight.RECHECK_MS);
  const report = list => {
    if (!on || ctx !== current) return;
    for (const c of list) {
      const props = fit(c.props, MAX_PROBLEM), job = { v: c.v, e: [{ n: c.name, t: c.at, s: CRASH_SEQ, p: props }], a: 0, key: `${KEY}:${c.v.visit}` };
      const waiting = [...older].reverse().find(o => o.v.visit === c.v.visit);   // follow that visit's final unsent event
      if (waiting) { waiting.e.push(job.e[0]); writeJob(waiting); } else { writeJob(job); older.unshift(job); }
      if (c.taken) taken.push(c.taken);
    }
    if (list.length) flush();
  };
  const list = await flight.ended(app, app ? died.filter(d => d.kind === 'page_ended') : null, late).catch(() => []);
  if (!on || ctx !== current) return;
  report(list);
  // A replacement page can die a second time before its first frame. Count its visit even without a completed boot.
  if (list.some(c => c.name === 'crash')) track('restart');
  for (const { id, kind, at, ...p } of died) {
    if (taken.includes(id)) continue;
    // The native queue sends an unacknowledged stall itself. It belongs to the previous page.
    if (kind === 'stall') continue;
    // an end that no trail tells of: the page had not come far enough to leave one, or it was off the screen, which is no fault
    if (kind !== 'page_ended') track('app_problem', { kind, ...p, uid: id }, at);
    else if (!p.away) track('crash', { sure: p.sure || 'certain', by: p.by, doing: p.doing || (at ? 'starting' : undefined), step: p.step, track: p.track, online: p.online, build: p.build, app_version: p.app_version, mem: p.mem, most: p.most, app: p, uid: id }, at);   // (at: it was this run of the app, whose page had just begun)
    else track('page_ended', { by: p.by, away: true, uid: id }, at);
    taken.push(id);
  }
  if (taken.length) { save(); P.problems = []; P.lastTrail = null; }
  const boot = load(BOOT);
  if (boot) { store(BOOT, null); track('boot_fail', { reason: short(boot.reason, 40), src: gameFile(boot.src) || undefined, again: boot.again || undefined, uid: short(boot.id, 40), on: 'start' }, boot.at); }
}

/** Seconds the game has been on screen this visit. */
function clock() {
  const t = now();
  if (on && !hiddenAt && !hidden() && !aside) active += Math.min(Math.max(0, t - lastTick), TICK_MS * 2) / 1000;
  lastTick = t;
}

function tick() {
  try {
    stood();
    clock(); flight.beat();
    const t = now();
    if (ending && t - saved >= LAST_MS && !hidden()) save();
    if (t < waitUntil) return;
    if (older.length || (queue.length && t - lastSend >= SEND_MS) || (!hidden() && t - lastSend >= BEAT_MS)) flush();
  } catch { /* never the game's problem */ }
}

/** Did the page stand still? The timer came far too late although the page was on the screen the whole time. A device that
    slept is not that: its own clock stood still too, or it was away for minutes. */
let ticked = 0, ran = 0;
function stood() {
  const t = now(), r = performance.now(), gap = t - ticked - TICK_MS, real = r - ran - TICK_MS;
  // The visibility flag can flip before the resume listener gets its turn.
  if ((!frames || aside) && ticked > hiddenLast && !hiddenAt && !hidden() && gap > FREEZE_MS && real > FREEZE_MS && gap < ASLEEP_MS) track('freeze', { ms: Math.round(gap) });
  ticked = t; ran = r;
}
let hiddenLast = 0;

/** `last`: an event for the copy on the device alone, which the next page finds there if this one never says it. */
function writeJob(job, last) {
  const { v, e, a, key } = job;
  if (!e.length && !last) return store(key, null);
  const text = JSON.stringify({ v, e: last ? [...e, last] : e, a });
  job.size = text.length;
  if (P.native && e === queue) {
    let size = older.reduce((n, o) => n + o.size, job.size);
    while (size > APP_SPACE && older.length) {
      const oldest = older.shift();
      size -= oldest.size;
      store(oldest.key, null);
    }
  }
  try { localStorage.setItem(key, text); } catch { /* keep sending from memory */ }
}

let saved = 0;
function save(full = false) {
  clearTimeout(saveTimer); saveTimer = 0;
  if (!ctx) return;
  saved = now();
  const job = { v: ctx, e: queue, a: SITE ? 0 : Math.round(active), key: `${KEY}:${ctx.visit}${part}` };
  let last;
  if (on && ending && !full) try { const [n, p] = ending(false); last = { n, t: saved, s: LAST_SEQ, p: fit(p, MAX_PROPS) }; } catch { /* goes without */ }
  writeJob(job, last);
  return job;
}

/* Something that is still going on and has to be told of when it ends (the game is on a TV): a page can end first, in an
   orderly way or not. fn(true) gives the event, [name, details], as the page is leaving, and it is recorded there and then.
   A page that just dies cannot: so the event as it would be now, fn(false), lies with the unsent ones on the device, and
   the next page sends it for the visit it belongs to. Either way it is said once. A visit can end before its page does, too
   (renew): fn(true, true), said of the moment the player left. */
let ending = null;
export function whenEnding(fn) { ending = fn; if (on) save(); }
function lastWord(left) {
  let said; try { said = ending?.(true, !!left); } catch { /* goes without */ }
  ending = null;
  if (said) track(...said, left);
}

function archive() {
  const job = save(true);
  if (queue.length) older.push(job);
  queue = [];
}
const saveSoon = () => { if (!saveTimer) saveTimer = setTimeout(save, 1500); };

/** From an app's copy this is a plain cross-origin post: a header of our own would need a question first, which a page
    that is going away cannot wait for. */
const send = (body, signal) => P.mode === 'bundled' ? fetch(P.liveOrigin + ENDPOINT, { method: 'POST', body, signal, credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'text/plain' } })
  : api(ENDPOINT, { method: 'POST', body, signal, keepalive: true, headers: { 'Content-Type': 'text/plain' } });

// A phone can move straight from a failing Wi-Fi connection to mobile data without an 'online' event.
// Coalesce the two signals and remember a reconnect even if the old request has not timed out yet.
function reconnect() {
  if (!P.native || !on || !(queue.length || older.length)) return;
  waitUntil = misses = 0;
  reconnecting = true;
  soon();
}

async function flush() {
  if (!on || sending) return;
  sending = true; hurry = reconnecting = false;
  let again = false;
  try {
    const { visitor } = ctx;
    const job = older[0], source = job ? job.e : queue;
    const live = !job || job.v.visit === ctx.visit;
    let events = source.slice(0, MAX_BATCH), body;
    const seconds = live ? (SITE ? 0 : Math.round(active)) : job.a;
    const pack = () => JSON.stringify({ v: live ? ctx : job.v, sent: now(), active: seconds, live, player: playerToken() || undefined, e: events });
    for (body = pack(); events.length > 1 && new TextEncoder().encode(body).length > MAX_BYTES; body = pack()) events = events.slice(0, events.length >> 1);
    lastSend = now();
    let status = 0;
    const stop = new AbortController(), timeout = setTimeout(() => stop.abort(), 15000);
    sendingController = stop;
    try { inFlight = send(body, stop.signal); status = (await inFlight).status; }
    catch { /* offline, or the page is going away: everything is kept */ }
    finally { sendingController = null; inFlight = null; clearTimeout(timeout); }
    if (ctx?.visitor !== visitor) { sending = false; return; }   // turned off meanwhile (and perhaps on again, as a new visitor): what it held is gone
    // The tally answers 204. A captive portal can return a 200 login page instead.
    const taken = P.native ? status === 204 : status >= 200 && status < 300, refused = status === 400 || status === 413 || status === 422;
    // In an app even repeated 5xx responses can be a temporary outage on the way to the server.
    const stuck = !P.native && status >= 500 && ++refusals >= MAX_REFUSALS;
    if (taken || refused || stuck) {
      refusals = 0; waitUntil = 0;
      const last = events.length ? events[events.length - 1].s : -1;
      // A long suspension or a full chunk may have moved this array to older during the POST.
      // Only acknowledge that exact queue, never the new visit's overlapping sequence numbers.
      const index = older.findIndex(o => o.e === source);
      if (index >= 0) {
        const sent = older[index];
        sent.e = source.filter(e => e.s > last);
        writeJob(sent);
        if (!sent.e.length) older.splice(index, 1);
      } else if (source === queue) { queue = source.filter(e => e.s > last); save(); }
      again = older.length > 0 || queue.length >= MAX_BATCH || ((job || P.native) && queue.length > 0);
    } else if (!P.native && (status === 403 || status === 404 || status === 405 || status === 501)) {
      on = false;                       // no tally here (or this visit is not wanted): stop for the visit, keep nothing
      queue = []; save();
    } else if (!reconnecting) {
      misses++;                         // offline, busy, or failing: back off (20 s, 40 s, … 5 min) and keep everything
      waitUntil = now() + Math.min(300000, SEND_MS * 2 ** Math.min(misses, 5));
      if (P.native) save();
    }
    if (taken) {
      misses = 0;
      // The shell's disk copy is the last resort if storage failed or another page died while sending.
      const ids = events.map(e => e.p?.uid).filter(Boolean);
      if (ids.length) P.problemsTaken(ids);
    }
  } catch { /* never the game's problem */ }
  sending = false;
  if (again || (hurry && now() >= waitUntil)) setTimeout(flush, 400);
}
/** Gather events for a quarter second instead of waiting for the ordinary ten-second batch. */
function soon() {
  hurry = true;
  if (!hurryTimer) hurryTimer = setTimeout(() => { hurryTimer = 0; if (now() >= waitUntil) flush(); }, 250);
}
/** Details as they may be sent, within `max` characters: the trail goes first, then the stack. */
function fit(props, max) {
  let text = JSON.stringify(props);
  if (text.length > max && (props.trail || props.steps)) text = JSON.stringify({ ...props, [props.trail ? 'trail' : 'steps']: (props.trail || props.steps).slice(-6) });
  if (text.length > max && typeof props.stack === 'string') text = JSON.stringify({ ...props, steps: undefined, stack: props.stack.slice(0, 1200) });
  return text.length > max ? { cut: text.length } : JSON.parse(text);
}

/** Record that something happened. `props` is a small plain object of details; anything else about the visit is
    already known. Safe to call anywhere, any number of times: it never throws and never waits. */
export function track(name, props, at = now()) {
  if (!on) return;
  try {
    const most = PROBLEMS[name];
    if (most) {
      if ((told[name] = (told[name] || 0) + 1) > most) return;
      if (WITH_TRAIL.has(name)) {
        // `steps` of a move to a TV are the app's own: there the trail is `trail`
        const { steps, ...doing } = flight.now();
        props = { ...doing, [/^tv_/.test(name) ? 'trail' : 'steps']: steps, ...props };
      }
    }
    // Freeze the original destination separately from the link used to start playing.
    if (name === 'link_open' && props?.launch && !ctx.first_page) {
      ctx.first_page = props.launch;
      // The network report already counts the app's link_open event. Putting
      // the code in via as well would credit a second arrival to the sender.
      ctx.launch_code = props.code;
    }
    if (name === 'page' && (SITE || PAD || props?.name !== 'pad')) ctx.first_page ||= props?.name;
    if (name === 'game_open') ctx.first_page ||= props?.route;
    // Compare visits by the first Play link. Keep each later choice on its own event.
    if (name === 'press' && props?.play && props.entry && !ctx.entry)
      ctx.entry = { kind: props.entry, track: props.track, racer: props.racer };
    if (name === 'race_start') racing = true;
    if (name === 'race_end') racing = false;
    // Distance checkpoints have no place in the synchronous crash trail.
    if (name !== 'race_progress') flight.step(name, props);
    if (P.native && queue.length >= APP_CHUNK) { archive(); part = ':' + seq; }
    queue.push({ n: String(name), t: at, s: ++seq, p: props == null ? undefined : fit(props, most ? MAX_PROBLEM : MAX_PROPS) });
    if (queue.length > MAX_KEPT) queue.splice(0, queue.length - MAX_KEPT);
    const urgent = most || name === 'boot' || name === 'restart' || name === 'game_open' || name === 'grid_menu' || (SITE && name === 'page');
    if (P.native || urgent) save(); else saveSoon();
    if (urgent) soon();
  } catch { /* never the game's problem */ }
}

/** This device is a controller for another screen from now on (true), or its player is back in their own game (false). An app
    that was opened only to be one becomes a visit to the game when its player goes on to play here. */
export function controller(yes) {
  clock(); aside = yes;
  frames?.(on && !hidden() && !hiddenAt && !aside);
  if (yes || !on || ctx.game || SITE) return;
  const me = load(KEY) || {}, visits = (Number.isFinite(me.visits) ? me.visits : 0) + 1;
  store(KEY, { ...me, visits });
  context({ game: true, nth: visits });
}

/** Let the game say what it was doing whenever it leaves the screen (`fn` returns the `away` event's details). */
export function whenLeaving(fn) { leaving = fn; }

/** Add to what is known about this visit (the installed app or a browser tab, the picture quality, the save's progress). */
export function context(more) {
  if (!on) return;
  try { Object.assign(ctx, JSON.parse(JSON.stringify(more))); saveSoon(); } catch { /* never the game's problem */ }
}

/** This device's statistics may be on the server (src/core/erase.js asks, to know whether there is anything to delete). */
const visitorToErase = () => [ctx?.visitor, eraseOnly, load(KEY)?.visitor].find(id => UUID.test(id || ''));
export const hasVisitor = () => typeof location !== 'undefined' && hasServer() && !!visitorToErase();

/** Delete this device's statistics: `ask(visitor)` has the server do it, and throws if it did not, which leaves all as
    it was. Nothing is sent meanwhile, or a batch on its way could arrive after the deletion and be kept. */
export async function eraseVisitor(ask) {
  const visitor = visitorToErase(), was = on, visit = ctx;
  on = false;
  // A POST can take up to 15 seconds. A five-second wait let it recreate the visit after deletion.
  if (inFlight) await inFlight.catch(() => {});
  try { await ask(visitor); } catch (error) { if (ctx === visit) on = was; throw error; }
  eraseOnly = null;
  forget();
  refreshCodes();
}

// An app can still have the player's saved switch after WebKit has emptied its localStorage.
// Resolve it before we take *or send* a report from a prior launch, including a trail from the shell.
export function savedChoice(enabled) {
  if (mayChoose && enabled === false && sharing()) return share(false);
  if (!on) { try { start(); } catch { on = false; } }
}
if (!mayChoose || P.mode !== 'bundled') savedChoice();

/** The game and the standalone phone controller both reconcile the save before starting a visit.
    A choice in iOS Settings wins over both older copies. Until one exists, honor either legacy opt-out. */
export function bindStatistics(save, enabled) {
  if (!P.has('statistics')) return savedChoice(save.settings.statistics);
  let started = false;
  function apply(changed) {
    const choice = P.statistics;
    if (choice === undefined) return;   // no recording or replay before this page's native confirmation
    const yes = choice ?? (sharing() && save.settings.statistics !== false);
    if (started && yes === sharing()) return;   // a repeated notice must not restart a deleted visit
    started = true;
    if (choice == null && !yes) P.setStatistics(false, true);
    if (!yes) eraseOnly = visitorToErase();
    if (yes === sharing()) savedChoice(yes); else share(yes);
    if (save.settings.statistics !== yes && (choice != null || !yes)) save.set('statistics', yes);
    if (changed && yes) enabled?.();
  }
  P.on('statistics', () => apply(true));
  apply(false);
}
