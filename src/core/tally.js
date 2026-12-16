/* Tally: the game's own play analytics. It records what happens (screens, races, results, errors) and posts it to
   the game's own server, which keeps it for the admin's Analytics page. What is sent, and how to read it, is in
   docs/analytics.md.

   Best effort by design. Nothing here may throw into the game or hold it up: every entry point swallows its own
   errors, sending happens in the background, and where there is no server (a plain file server, the old address,
   offline) it does nothing or waits. Unsent events are kept in localStorage and go out on a later visit; the
   server ignores anything it has already stored.

   In the App Store's edition the player can turn it off: Share play statistics in Options (docs/analytics.md, "The App
   Store's edition"). Off means nothing is recorded, kept, or sent, and the id is forgotten.

   The file and the address say "tally" because content blockers drop requests whose address says "analytics". */
import P from '../platform/platform.js';
import { hasServer, onLiveSite, api, playerToken, lastMove } from './server.js';

const ENDPOINT = '/api/tally', KEY = 'billionaire-kart-tally';
const HAND = 'bk-visit';                      // this tab's visit, on its way from one page of the site to the next
const PAD = P.native && /\/pad\/?#/.test(globalThis.BKShell?.launchUrl || '');   // the app was opened by another screen's code, to be its controller (src/pad/app.js)
const SITE = !!globalThis.BKTallyPage;        // a page beside the game: the website's front page (src/site/home.js), or a phone that is a controller (src/pad/page.js)
const CHOICE = 'billionaire-kart-tally-on';   // the App Store's edition: '0' once the player has turned statistics off
const TICK_MS = 5000;        // the one timer: keeps the play clock and decides when to send
const SEND_MS = 10000;       // queued events wait at most this long
const BEAT_MS = 60000;       // with nothing queued, a visible game still says it is open this often
const MAX_BATCH = 40;        // events per request
const MAX_BYTES = 56000;     // the server's /api limit is 64 KB
const MAX_KEPT = 400;        // events kept for one visit while they cannot be sent
const MAX_PROPS = 3500;      // characters of one event's details
const MAX_ERRORS = 10;       // script errors recorded per visit
const MAX_REFUSALS = 3;      // a batch the server keeps failing on is dropped after this many tries
const AWAY_MS = 30 * 60000;  // back after this long off screen is a new visit (the usual rule for a session)

let on = false;              // recording at all (false: no server here, or it said to stop)
let ctx = null;              // this visit: ids and what the device is (sent with every batch)
let queue = [];              // this visit's unsent events
const older = [];            // earlier visits' unsent events: [{ v, e, a, key }]
let seq = 0, active = 0, lastTick = 0, lastSend = 0, sending = false, refusals = 0, misses = 0, waitUntil = 0, errors = 0, saveTimer = 0;
let aside = PAD;             // this device is another screen's controller: that screen's race is counted there, and no time is counted here
let hiddenAt = 0, failures = 0, leaving = null;   // leaving: what the game says it was doing when it left the screen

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

/** What can be known about this visit without asking the game: where it came from and what it is running on. */
function describe() {
  const q = new URLSearchParams(location.search);
  const moved = q.has('go') && lastMove.get() !== null;   // the page reloaded itself for a new version (src/ui/online.js): the same player, carrying on
  let ref = document.referrer || '', came = null;
  // the website's front page stands between a link and the game: it notes who sent the visitor (src/site/home.js)
  try { if (ref && new URL(ref).host === location.host) came = JSON.parse(sessionStorage.getItem('bk-came-from')); if (!SITE) sessionStorage.removeItem('bk-came-from'); } catch { /* no storage, or not ours */ }
  const from = new URLSearchParams(typeof came?.query === 'string' ? came.query : ''), tag = k => short(q.get(k) || from.get(k), 80);
  if (typeof came?.ref === 'string') ref = came.ref;
  let landing = moved ? 'resume' : q.has('room') ? 'room' : q.has('c') ? 'challenge' : 'home';
  try { const r = ref && new URL(ref); if (landing === 'home' && r && r.host === location.host && r.pathname.startsWith('/t/')) landing = 'track-page'; } catch { /* not an address */ }
  const coarse = matchMedia('(pointer: coarse)').matches, w = screen.width, h = screen.height;
  if (PAD || globalThis.BKTallyPage === 'pad') landing = 'pad';
  return {
    landing, ref: moved ? undefined : short(ref, 300),
    // the shared result or the room whose link brought this visit: who sent it is worked out from these
    share: short(q.get('c'), 16), room: moved ? undefined : short(q.get('room'), 8),
    via: moved ? undefined : short(q.get('i') || from.get('i'), 16),   // the code in the link: whose it was
    utm_source: tag('utm_source'), utm_medium: tag('utm_medium'), utm_campaign: tag('utm_campaign'),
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
let up = false;
export function askApp() {
  up = true;
  if (on) P.deviceInfo().then(hw => { if (hw) context({ hw }); }).catch(() => {});
}
/** Wi-Fi to mobile data, Low Power Mode, a phone running hot: kept with the visit, and recorded when it happened. */
function deviceChanged(before, after) {
  if (!before) return;   // the first word on it, not a change
  const changed = Object.fromEntries(['network', 'metered', 'lowPower', 'thermal'].filter(k => after[k] !== undefined && after[k] !== before[k]).map(k => [k, after[k]]));
  if (Object.keys(changed).length) track('device', changed);
}

/** Whether the player has a switch for statistics: in the App Store's edition, where they are on until it is used. */
export const mayChoose = P.edition === 'store';
let declined = false, listening = false;
try { declined = mayChoose && localStorage.getItem(CHOICE) === '0'; } catch { /* no storage: the switch lasts as long as the page */ }
/** Whether statistics are shared, as the player left the switch. */
export const sharing = () => !declined;
/** The switch in Options. Off forgets who this device was, so turning it on again is a new visitor's first visit. */
export function share(yes) {
  if (!mayChoose || yes === sharing()) return;
  declined = !yes;
  try { if (yes) localStorage.removeItem(CHOICE); else localStorage.setItem(CHOICE, '0'); } catch { /* as above */ }
  try { if (yes) start(); else forget(); } catch { on = false; }
}
/** Stop recording and forget who this device is: the id, and every event that has not been sent, this visit's and earlier ones'. */
function forget() {
  on = false; ctx = null; queue = []; older.length = 0;
  seq = active = errors = failures = 0;
  clearTimeout(saveTimer); saveTimer = 0;
  try { for (let i = localStorage.length - 1; i >= 0; i--) { const key = localStorage.key(i); if (key === KEY || key?.startsWith(KEY + ':')) localStorage.removeItem(key); } } catch { /* no storage */ }
}

function start() {
  if (typeof window === 'undefined' || !hasServer()) return;
  if (!sharing()) return forget();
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
  if (page.via === code) page.via = undefined;   // their own address, bookmarked or opened again
  if (hand) {
    // how the visit arrived was settled on its first page, unless the front page was left by a link that says more
    const { ref, share, room, via, utm_source, utm_medium, utm_campaign } = hand.v;
    ctx = { ...page, landing: !hand.v.game && hand.v.landing === 'home' && (page.landing === 'room' || page.landing === 'challenge') ? page.landing : hand.v.landing, ref, share: page.share || share, room: page.room || room, via: via || page.via, code, utm_source, utm_medium, utm_campaign, visitor, visit: hand.v.visit, started: hand.v.started, first, nth: Math.max(1, visits), game: !SITE || hand.v.game || undefined, site: SITE || undefined };
    seq = hand.seq;
    queue = (load(`${KEY}:${hand.v.visit}`)?.e || []).slice(-MAX_KEPT);
  } else ctx = { ...page, code, visitor, visit: uuid(), started: now(), nth: Math.max(1, visits), first, game: (!SITE && !PAD) || undefined, site: SITE || undefined };
  // what earlier visits could not send (closed mid-request, offline): each goes out as its own batch
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(KEY + ':') || key === `${KEY}:${ctx.visit}`) continue;
      const job = load(key);
      if (job && UUID.test(job.v?.visit || '') && Array.isArray(job.e) && job.e.length) older.push({ v: job.v, e: job.e.slice(-MAX_KEPT), a: job.a || 0, key });
      else store(key, null);
    }
  } catch { /* no storage */ }
  on = true; lastTick = lastSend = now();
  askBrowser();
  if (up) askApp();
  // which build this is: the live site and an app's copy both name their commit
  if (onLiveSite() || P.mode === 'bundled') fetch('version.txt', { cache: 'no-store' }).then(r => (r.ok ? r.text() : '')).then(t => { const sha = t.trim(); if (/^[0-9a-f]{7,40}$/.test(sha)) context({ build: sha }); }).catch(() => {});
  if (listening) return;   // turned off and on again: the page is already watched
  listening = true;
  setInterval(tick, TICK_MS);
  // the page going away is the last chance to send; whatever does not make it is kept for the next visit
  const leave = () => {
    clock();
    if (!hiddenAt) { hiddenAt = now(); let doing; try { doing = leaving?.(); } catch { /* goes without */ } track('away', doing); }
    save(); flush(); leaveHand();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return leave();
    const gone = hiddenAt ? now() - hiddenAt : 0;
    hiddenAt = 0; lastTick = now();
    if (gone >= AWAY_MS) renew(); else if (gone > 0) track('back', { after: Math.round(gone / 1000) });
  });
  addEventListener('pagehide', leave);
  // back to a page the browser had kept: the pages since then used up some of the visit's event numbers
  addEventListener('pageshow', e => { if (!e.persisted || !ctx) return; const h = readHand(); if (h?.v?.visit === ctx.visit && h.seq > seq) seq = h.seq; });
  navigator.connection?.addEventListener?.('change', () => { const c = connection(), was = ctx?.net_type; context(c); deviceChanged(was && { network: was }, { network: c.net_type }); });
  if (P.has('screenshots')) P.on('screenshot', () => track('screenshot'));   // the apps can tell: a picture of the game is often on its way to a friend
  P.on('device', d => { const was = ctx?.hw; context({ hw: { ...was, ...d } }); deviceChanged(was, d); });
  addEventListener('error', e => {
    if (e.target && e.target !== window) return missing(e.target);   // a file that would not load, not a script error
    fault(e.message, e.error, `${String(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}`);
  }, true);
  addEventListener('unhandledrejection', e => fault(e.reason?.message ?? e.reason, e.reason, 'promise'));
  // the player deleted their online data in another tab: this one has nothing left to say for that visitor either
  addEventListener('storage', e => { if (e.key === KEY && !e.newValue) forget(); });
}

const readHand = () => { try { return JSON.parse(sessionStorage.getItem(HAND)); } catch { return null; } };
/** Leave this tab's visit where the site's next page finds it. */
function leaveHand() {
  if (!on || !ctx || P.mode === 'bundled') return;
  try { sessionStorage.setItem(HAND, JSON.stringify({ v: ctx, seq, at: now() })); } catch { /* no storage: the next page is a visit of its own */ }
}
/** The visit the page before this one left, when this page was opened from it just now: not a reload, not a new arrival. */
function takeHand(visitor) {
  const h = readHand();
  try { sessionStorage.removeItem(HAND); } catch { /* no storage */ }
  if (!h || h.v?.visitor !== visitor || !UUID.test(h.v.visit || '') || !Number.isFinite(h.v.started) || !Number.isInteger(h.seq) || !(now() - h.at < AWAY_MS)) return null;
  // Back and Forward stay in the visit, whoever first linked to the page they land on
  try { const how = performance.getEntriesByType('navigation')[0]?.type; if (how === 'reload' || (how !== 'back_forward' && new URL(document.referrer).host !== location.host)) return null; } catch { return null; }
  return h;
}

/** Back on screen after a long time away: the earlier visit is closed (what it still has to send goes out as an
    earlier visit's) and a new one begins, so a game left open for days counts as a visit each time it is played. */
function renew() {
  if (!on) return;
  const key = `${KEY}:${ctx.visit}`;
  if (queue.length) { const job = { v: ctx, e: queue, a: Math.round(active) }; store(key, job); older.push({ ...job, key }); } else store(key, null);
  const me = load(KEY) || {}, visits = (Number.isFinite(me.visits) ? me.visits : ctx.nth) + (SITE ? 0 : 1);
  store(KEY, { visitor: ctx.visitor, first: ctx.first, visits, code: ctx.code });
  ctx = { ...ctx, visit: uuid(), started: now(), nth: Math.max(1, visits), game: !SITE || undefined, landing: 'resume', ref: undefined, utm_source: undefined, utm_medium: undefined, utm_campaign: undefined, share: undefined, room: undefined, via: undefined };
  queue = []; seq = 0; active = 0; errors = 0; failures = 0;
}

/** A picture, sound, or script the page asked for and did not get. */
function missing(el) {
  if (failures++ >= MAX_ERRORS) return;
  const src = String(el.src || el.href || el.currentSrc || '');
  if (src) track('load_fail', { tag: String(el.tagName || '').toLowerCase(), src: src.replace(location.origin, '').slice(0, 160), online: navigator.onLine });
}

function fault(message, error, where) {
  if (errors++ >= MAX_ERRORS) return;
  track('error', { message: String(message ?? 'unknown').slice(0, 300), where, stack: typeof error?.stack === 'string' ? error.stack.slice(0, 900) : undefined });
}

/** Seconds the game has been on screen this visit. */
function clock() {
  const t = now();
  if (on && !document.hidden && !aside) active += Math.min(Math.max(0, t - lastTick), TICK_MS * 2) / 1000;
  lastTick = t;
}

function tick() {
  try {
    clock();
    const t = now();
    if (t < waitUntil) return;
    if (older.length || (queue.length && t - lastSend >= SEND_MS) || (!document.hidden && t - lastSend >= BEAT_MS)) flush();
  } catch { /* never the game's problem */ }
}

function save() {
  clearTimeout(saveTimer); saveTimer = 0;
  if (!ctx) return;
  store(`${KEY}:${ctx.visit}`, queue.length ? { v: ctx, e: queue, a: SITE ? 0 : Math.round(active) } : null);
}
const saveSoon = () => { if (!saveTimer) saveTimer = setTimeout(save, 1500); };

/** From an app's copy this is a plain cross-origin post: a header of our own would need a question first, which a page
    that is going away cannot wait for. */
const send = body => P.mode === 'bundled' ? fetch(P.liveOrigin + ENDPOINT, { method: 'POST', body, credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'text/plain' } })
  : api(ENDPOINT, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } });

async function flush() {
  if (!on || sending) return;
  sending = true;
  let again = false;
  try {
    const { visitor } = ctx;
    const job = older[0] || null, source = job ? job.e : queue;
    let events = source.slice(0, MAX_BATCH), body;
    const pack = () => JSON.stringify({ v: job ? job.v : ctx, sent: now(), active: job ? job.a : SITE ? 0 : Math.round(active), live: !job, player: playerToken() || undefined, e: events });
    for (body = pack(); body.length > MAX_BYTES && events.length > 1; body = pack()) events = events.slice(0, events.length >> 1);
    lastSend = now();
    let status = 0;
    try { status = (await send(body)).status; }
    catch { /* offline, or the page is going away: everything is kept */ }
    if (ctx?.visitor !== visitor) { sending = false; return; }   // turned off meanwhile (and perhaps on again, as a new visitor): what it held is gone
    const taken = status >= 200 && status < 300, refused = status === 400 || status === 413 || status === 422;
    // a server that keeps failing on one batch never gets to hold up the ones behind it
    const stuck = status >= 500 && ++refusals >= MAX_REFUSALS;
    if (taken || refused || stuck) {
      refusals = 0; waitUntil = 0;
      const last = events.length ? events[events.length - 1].s : -1;
      if (job) { job.e = job.e.filter(e => e.s > last); if (job.e.length) store(job.key, { v: job.v, e: job.e, a: job.a }); else { store(job.key, null); older.shift(); } }
      else { queue = queue.filter(e => e.s > last); save(); }
      again = older.length > 0 || queue.length >= MAX_BATCH;
    } else if (status === 403 || status === 404 || status === 405 || status === 501) {
      on = false;                       // no tally here (or this visit is not wanted): stop for the visit, keep nothing
      queue = []; save();
    } else {
      misses++;                         // offline, busy, or failing: back off (20 s, 40 s, … 5 min) and keep everything
      waitUntil = now() + Math.min(300000, SEND_MS * 2 ** Math.min(misses, 5));
    }
    if (taken) misses = 0;
  } catch { /* never the game's problem */ }
  sending = false;
  if (again) setTimeout(flush, 400);
}

/** Record that something happened. `props` is a small plain object of details; anything else about the visit is
    already known. Safe to call anywhere, any number of times: it never throws and never waits. */
export function track(name, props) {
  if (!on) return;
  try {
    let text = props == null ? null : JSON.stringify(props);
    if (text && text.length > MAX_PROPS) text = JSON.stringify({ cut: text.length });
    queue.push({ n: String(name), t: now(), s: ++seq, p: text ? JSON.parse(text) : undefined });
    if (queue.length > MAX_KEPT) queue.splice(0, queue.length - MAX_KEPT);
    saveSoon();
  } catch { /* never the game's problem */ }
}

/** This device is a controller for another screen from now on (true), or its player is back in their own game (false). An app
    that was opened only to be one becomes a visit to the game when its player goes on to play here. */
export function controller(yes) {
  clock(); aside = yes;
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
export const hasVisitor = () => typeof location !== 'undefined' && hasServer() && UUID.test(load(KEY)?.visitor || '');

/** Delete this device's statistics: `ask(visitor)` has the server do it, and throws if it did not, which leaves all as
    it was. Nothing is sent meanwhile, or a batch on its way could arrive after the deletion and be kept. */
export async function eraseVisitor(ask) {
  const visitor = load(KEY)?.visitor, was = on;
  on = false;
  for (let i = 0; sending && i < 50; i++) await new Promise(r => setTimeout(r, 100));
  try { await ask(visitor); } catch (error) { on = was; throw error; }
  forget();
}

try { start(); } catch { on = false; }
