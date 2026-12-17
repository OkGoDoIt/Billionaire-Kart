/* The game's server: rooms, ratings, shared results, and the tally. A web page talks to its own address. The copy of
   the game inside a native app runs from the app's own address, so it names the server in full and says who is playing
   with a token, because the player cookie belongs to the site (docs/native/offline-updates.md). Links people share
   always name the public site. Safe to import anywhere, including Node tools. */
import P from '../platform/platform.js';
import { shell, has } from '../platform/bridge.js';

/* Where a server lives beside the game: the live site, and the development server (server/README.md). */
const LIVE = 'billionaire-kart.okgodoit.com', DEV = /^(localhost|127\.0\.0\.1):52\d\d$/;   // 5210 by hand; the tools and sessions that start a server of their own take the others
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

const TOKEN = 'bk-player';
let token = null;
if (onDevice) {
  try { token = localStorage.getItem(TOKEN); } catch { /* no storage: a new guest each time */ }
  // a player from a build of the app that still loaded the site: the app hands over the cookie it was given then
  if (token === null && typeof shell?.player === 'string' && shell.player) token = shell.player;
}
/** Who is playing, for a request that cannot carry a header (the tally's); null where the cookie says it. */
export const playerToken = () => token;

/** This player is gone from the server (src/core/erase.js): stop saying who it was. The next session makes a new one. */
export function forgetPlayer() {
  token = null;
  try { if (onDevice) localStorage.setItem(TOKEN, ''); } catch { /* it names nobody any more */ }   // '' and not gone: else the app would hand the old one over again
}

/** fetch() on the server: '/api/…' or '/healthz'. */
export function api(path, { headers, ...init } = {}) {
  if (!hasServer()) return Promise.reject(new Error('no game server here'));
  if (!onDevice) return fetch(base() + path, { credentials: 'same-origin', headers, ...init });
  return fetch(base() + path, { ...init, keepalive: false, credentials: 'omit', headers: { ...headers, ...(token ? { 'X-BK-Player': token } : {}) } });
}
/** Who this player is, made on the spot for a new one: { id, handle, rating }. Throws when the server does not answer. */
export async function openSession(ms = 10000) {
  const res = await api('/api/session', { method: 'POST', signal: AbortSignal.timeout(ms) });
  if (!res.ok) {
    const message = 'session ' + res.status;
    import('./tally.js').then(m => m.track('online_refused', { message })).catch(() => {});
    throw new Error(message);
  }
  const me = await res.json();
  if (onDevice && typeof me.token === 'string') { token = me.token; try { localStorage.setItem(TOKEN, token); } catch { /* kept for this visit */ } }
  return me;
}
/** Straight on into online play, with no tap at the title: ?go=online, find, or create, with the room to go back to; or
    just to the main menu (?go=menu). This is how a page carries on after it changed version (src/ui/online.js _old, exit).
    { go, room } or null. */
export function goLink(q) {
  const go = q.get('go'), room = (q.get('room') || '').trim().toUpperCase();
  return ['online', 'find', 'create', 'menu'].includes(go) ? { go, ...(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/.test(room) ? { room } : {}) } : null;
}
/** The address goLink reads. */
export const goQuery = ({ go, room } = {}) => '?' + new URLSearchParams({ go: go || 'online', ...(room ? { room } : {}) });

/** A kept version keeps its way back into the room in the address, so a reload carries on there. */
export const keepAddress = room => { if (keptAt) history.replaceState(history.state, '', keptAt + goQuery({ room })); };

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
    the files already. onProgress(done, total) in files. Throws when it cannot be had, or when `signal` ends it. */
export async function fetchKept(at, race, onProgress = () => {}, signal = null) {
  const stop = new AbortController();
  signal?.addEventListener('abort', () => stop.abort());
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
    // its own startup list (offline-shell.js), and what Online loads on top
    const list = [...(await get('offline-shell.js')).matchAll(/["']([\w./-]+\.(?:js|css))["']/g)].map(m => m[1]);
    if (!list.includes('src/main.js')) throw new Error('no startup list');
    list.push('index.html', 'src/ui/online.js', 'src/net/conn.js', 'src/net/netrace.js', 'styles/online.css');
    onProgress(0, list.length);
    await Promise.all(list.map(async path => { await get(path); onProgress(++done, list.length); }));
  } finally { clearTimeout(timer); stop.abort(); }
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
