/* The game's server: rooms, ratings, shared results, and the tally. A web page talks to its own address. The copy of
   the game inside a native app runs from the app's own address, so it names the server in full and says who is playing
   with a token, because the player cookie belongs to the site (docs/native/offline-updates.md). Links people share
   always name the public site. Safe to import anywhere, including Node tools. */
import P from '../platform/platform.js';
import { shell, has } from '../platform/bridge.js';
import { mirrorSet } from '../platform/store.js';
import { readParty } from './party-code.js';
import { languageOverride } from '../i18n/index.js';

/* Where a server lives beside the game: the live site, and the development server (server/README.md). */
const LIVE = 'billionaire-kart.okgodoit.com', DEV = /^(localhost|127\.0\.0\.1):5[23]\d\d$/;   // 5210 by hand; the tools and sessions that start a server of their own take the others
export { LIVE as SITE };
/** The game runs from inside an app, not from the site. */
const onDevice = P.mode === 'bundled';
/** The server's address: '' for this page's own, null when there is none (a plain file server, the old address). */
const base = () => (onDevice ? P.liveOrigin || null : typeof location !== 'undefined' && (location.host === LIVE || DEV.test(location.host)) ? '' : null);

export const hasServer = () => base() !== null;
/** This page is the live site itself. */
export const onLiveSite = () => location.host === LIVE;
/** The site's address, for links and QR codes. */
export const siteOrigin = () => (onDevice ? P.liveOrigin : location.origin);

/* The versions that store builds carry are kept on the site, each in its folder (docs/native/offline-updates.md, "A build
   that may not update itself"). A page there is an ordinary copy of the game that is here for an online race only. */
const KEPT = /^\/v\/[0-9a-f]+\//;
/** The folder this page was loaded from when it is a kept version, '/v/<race version>/'; null for the game as the site serves it now. */
export const keptAt = (P.mode !== 'bundled' && typeof location !== 'undefined' && KEPT.exec(location.pathname)?.[0]) || null;
/** Which other versions this device can load, as the server is told: 'any' that the site has, only the 'site's own, or 'none'. */
export const canMove = () => (P.mode === 'web' ? 'any' : P.mode !== 'bundled' ? 'site' : !has('updates') ? 'none' : has('updates.kept') ? 'any' : 'site');

/* Who plays online from an app is kept with the save, in the app's own store, which a phone's backup brings to a new phone and
   to a game that is installed again; the web view's storage is lost with both. '' stands for a player who was deleted: not
   the same as none, which would let an older note bring them back. A browser has its cookie, and none of this. */
const TOKEN = 'bk-player', KEPT_TOKEN = 'billionaire-kart-v2:player';   // the first is where builds before this kept it, and still the second place to look
let token = null;
let opening = null, deleting = false;
const tokenIn = text => { try { const t = JSON.parse(text)?.token; return typeof t === 'string' ? t : null; } catch { return null; } };
function keepToken(value) {
  token = value;
  const text = JSON.stringify({ token: value });
  for (const [k, v] of [[TOKEN, value], [KEPT_TOKEN, text]]) { try { localStorage.setItem(k, v); } catch { /* kept for this visit, and by the app */ } }
  mirrorSet(KEPT_TOKEN, text);
}
if (onDevice) {
  token = tokenIn(shell?.save?.[KEPT_TOKEN]?.v);
  if (token === null) {
    try { token = localStorage.getItem(TOKEN); } catch { /* no storage: a new guest each time */ }
    // a player from a build of the app that still loaded the site: the app hands over the cookie it was given then
    if (token === null && typeof shell?.player === 'string' && shell.player) token = shell.player;
    // the app takes it into its store as the game starts, with the save (store.js reconcile)
    if (token !== null) try { localStorage.setItem(KEPT_TOKEN, JSON.stringify({ token })); } catch { /* the next session does it */ }
  }
}
/** Who is playing, for a request that cannot carry a header (the tally's); null where the cookie says it. */
export const playerToken = () => token;

/** This player is gone from the server (src/core/erase.js): stop saying who it was. The next session makes a new one. */
export function forgetPlayer() {
  opening = null;
  if (onDevice) keepToken(''); else token = null;
}

/** A result share can still be opening the player's first session. Wait for its credentials
    before deleting, and don't create a second player while the request is in flight. */
export async function erasePlayer(erase) {
  if (deleting) throw new Error('Already deleting');
  deleting = true;
  try {
    if (opening) await opening.catch(() => {});
    await erase();
    forgetPlayer();
  } finally { deleting = false; }
}

/** fetch() on the server: '/api/…' or '/healthz'. */
export function api(path, { headers, ...init } = {}) {
  if (!hasServer()) return Promise.reject(new Error('no game server here'));
  if (!onDevice) return fetch(base() + path, { credentials: 'same-origin', headers, ...init });
  return fetch(base() + path, { ...init, keepalive: false, credentials: 'omit', headers: { ...headers, ...(token ? { 'X-BK-Player': token } : {}) } });
}
// From the first tap through loading the Online screen, session, and welcome.
export const CONNECT_MS = 10000;
/** Who this player is, made on the spot for a new one: { id, handle, rating }. Throws when the server does not answer. */
export function openSession(ms = CONNECT_MS) {
  if (deleting) return Promise.reject(new Error('Deleting online data'));
  if (opening) return opening;
  const request = session(ms).then(me => {
    if (opening !== request) throw new Error('Player forgotten');
    if (onDevice && typeof me.token === 'string' && me.token !== token) keepToken(me.token);
    return me;
  }).finally(() => { if (opening === request) opening = null; });
  return opening = request;
}
async function session(ms) {
  const res = await api('/api/session', { method: 'POST', signal: AbortSignal.timeout(ms) });
  if (!res.ok) {
    const message = 'session ' + res.status;
    import('./tally.js').then(m => m.track('online_refused', { message })).catch(() => {});
    throw new Error(message);
  }
  return res.json();
}
/** A room's code (src/ui/install.js has the same, with its letters). */
export const ROOM_RE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/;
/** The room an address names, as ?room=BCDF or as a party code (?c=000-443, party-code.js), or ''. */
export const roomIn = q => { const room = (q.get('room') || '').trim().toUpperCase(); return ROOM_RE.test(room) ? room : readParty(q.get('c'))?.room || ''; };
/** Only a generated screen label can suggest where to show a scanned kart. */
export const screenIn = q => { const label = q.get('screen'); return label && /^[A-Za-z0-9 ]{1,40}$/.test(label) ? label : null; };
/** How a link came about, where its address says so: Game Center's invitations carry the activity they are for (?a=). */
export const howIn = q => (q.get('a') === 'bk.activity.friends' ? 'gamecenter' : undefined);
/** The room an address or a scanned code names: https://…/r/BCDF (what Share sends), or one that roomIn reads. Any site's: the
    same game is on a local server and in the apps. '' for none. */
export function roomOf(url) {
  try { const u = new URL(url), m = /^\/r\/([^/]+)\/?$/.exec(u.pathname), code = m ? m[1].toUpperCase() : ''; return ROOM_RE.test(code) ? code : roomIn(u.searchParams); } catch { return ''; }
}
/** Every place a ?go= link can name; src/platform/go.js opens them. 'create' is the website's word for 'friends'. */
const PLACES = ['gp', 'quick', 'trial', 'cup', 'howto', 'items', 'tv', 'options', 'steering', 'records', 'pair', 'friends', 'find', 'join', 'online', 'create', 'menu'];
/** Straight on to one place in the game, with no tap at the title: from the website's buttons and an app's icon menu, and how
    a page carries on after it changed version (src/ui/online.js _old, exit), with the room to go back to. A party that
    Apple's Games app began (?c=) is a room to open. { go, room, watch, party, how, track, cc } or null. */
export function goLink(q) {
  // Game Center's fallback URL on devices without activity support has no board or party for a Time Trial.
  if (!q.get('go') && q.get('a') === 'bk.activity.trial') return { go: 'trial', cc: 150 };
  const party = readParty(q.get('c'))?.party, go = q.get('go') || (party && 'create'), room = roomIn(q), track = q.get('track') || '', cc = +q.get('cc'), how = howIn(q);
  if (!PLACES.includes(go)) return null;
  // On a failed kept-page boot the browser returns here at /play. Stop at Online there.
  if (go === 'online' && q.has('watch')) {
    const watch = q.get('watch');
    return { go, ...(keptAt && P.mode === 'web' && ROOM_RE.test(watch) && { watch }) };
  }
  const screen = room && screenIn(q);
  return { go, ...(room && { room }), ...(screen && { screen }), ...(party && ['friends', 'create'].includes(go) && { party, ...(how && { how }) }),
    ...(go === 'trial' && /^[a-z0-9-]{1,60}$/.test(track) && { track }), ...(go === 'trial' && [50, 100, 150, 200].includes(cc) && { cc }) };
}
/** Continue this launch on another version. Shared invites use the recipient's own language. */
export function goQuery({ go, room, screen, party, watch } = {}) {
  const q = new URLSearchParams(watch ? { go: 'online', watch } :
    { go: go || 'online', ...(room && { room }), ...(room && screen && { screen }), ...(party && { c: party }) });
  if (languageOverride) q.set('lang', languageOverride);
  return '?' + q;
}

/** A kept version keeps its way back into the room in the address, so a reload carries on there. */
export const keepAddress = (room, watch) => { if (keptAt) history.replaceState(history.state, '', keptAt + goQuery({ room, watch })); };

/* Moving a web page to another version: the one the site serves now, or a kept one. */
const FRESH_MS = 8000, SILENT_MS = 20000, MOVED = 'bk-moved-to', STAY = 'bk-stay';
/** Where the site's own version is, from this page. */
export const homeAt = () => (keptAt ? '/' : location.pathname);
/** Before a reload that is meant to bring new code: Safari hands a new page the scripts that the page before it had
    preloaded, whatever their headers say, so each is asked for again first. Waits FRESH_MS at most: a page that still
    ends up with an old file is turned away as "mixed" (src/core/version.js), never let in. */
export function freshFiles() {
  const root = new URL(keptAt ? '/' : './', location.href);
  const scripts = new Set([...(typeof SHELL === 'undefined' ? [] : SHELL.filter(path => path.endsWith('.js'))), ...Object.keys(globalThis.BKR || {})]);   // SHELL: offline-shell.js
  const asks = [...scripts].map(path => fetch(new URL(path, root), { cache: 'no-cache' }).then(r => r.arrayBuffer()));
  asks.push(Promise.resolve(navigator.serviceWorker?.getRegistration?.()).then(r => r?.update()));
  return Promise.race([Promise.allSettled(asks), new Promise(r => setTimeout(r, FRESH_MS))]);
}
/** Before a move to the kept version in the folder `at`: everything it starts with is asked for here, so that one that is
    not there, or a connection that stops, is noticed while there is still a page to go on with. The browser then has
    the files already. onProgress(done, total) in files. Returns false only for a requested watch on a page without
    spectator links. Throws when the page cannot be had, or when `signal` ends it. */
export async function fetchKept(at, race, onProgress = () => {}, signal = null, watch = false) {
  const stop = new AbortController();
  const cancel = () => stop.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', cancel, { once: true });
  let timer = null, done = 0;
  const heard = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), SILENT_MS); };   // silence, not slowness
  const get = async path => {
    const r = await fetch(new URL(at + path, location.origin), { cache: 'no-cache', signal: stop.signal });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    const text = await r.text(); heard();
    return text;
  };
  heard();
  try {
    if ((await get('race.txt')).trim() !== race) throw new Error('another version');
    const bundle = JSON.parse(await get('bundle.json'));
    if (bundle.race !== race) throw new Error('another version');
    if (watch && bundle.watchLinks !== true) return false;
    // Online has imports outside the offline shell (codec, nearby rooms, names, ...).
    // Ask for the files of this release before leaving a page that can still retry.
    const shell = [...(await get('offline-shell.js')).matchAll(/["']([\w./-]+\.(?:js|css))["']/g)].map(m => m[1]);
    if (!shell.includes('src/main.js')) throw new Error('no startup list');
    const code = Object.keys(bundle.files).filter(p => /^(src|styles)\/[\w./-]+\.(js|css)$/.test(p) && !p.includes('..'));
    const list = [...new Set(['index.html', ...shell, ...code])];
    onProgress(0, list.length);
    await Promise.all(list.map(async path => { await get(path); onProgress(++done, list.length); }));
    return true;
  } finally { signal?.removeEventListener('abort', cancel); clearTimeout(timer); stop.abort(); }
}
/** This visit could not load a kept version when it was sent to one for a race with strangers: it is not sent again. */
export const stayHere = {
  get() { try { return !!sessionStorage.getItem(STAY); } catch { return false; } },
  set() { try { sessionStorage.setItem(STAY, '1'); } catch { /* no storage: it may be sent once more */ } },
};
/** The version this page was loaded to get. Told again that it needs that one, a page stops and says so, so it can never
    go round in circles. */
export const lastMove = {
  get() { try { return sessionStorage.getItem(MOVED); } catch { return null; } },
  /** This page was loaded for `race`, or a page before it was and did not start: in a browser index.html then leaves 'failed:'
      and the version, and an app has loaded its usual version again, with the note for the kept one still there. */
  is(race) { return [race, 'kept:' + race, 'failed:' + race].includes(lastMove.get()); },
  /** The server let this page in, which runs `race`: done, unless it stands in for a kept version that did not start. */
  arrived(race) { const was = lastMove.get(); if (was === 'kept:' + race || !/^(kept|failed):/.test(was)) lastMove.set(null); },
  /** A race version, 'kept:' and one that the site keeps, or another reason for the move. */
  set(race) { try { if (race) sessionStorage.setItem(MOVED, race); else sessionStorage.removeItem(MOVED); } catch { /* no storage: the server still has the last word */ } },
};
/** The room socket's address, and the subprotocols that carry an app's token. */
export function socket() {
  const at = new URL('/ws', siteOrigin());
  at.protocol = at.protocol === 'https:' ? 'wss:' : 'ws:';
  return { url: at.href, protocols: onDevice && token ? ['bk', 'bk.' + token] : undefined };
}
