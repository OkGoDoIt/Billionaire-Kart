/* The game's server: rooms, ratings, shared results, and the tally. A web page talks to its own address. The copy of
   the game inside a native app runs from the app's own address, so it names the server in full and says who is playing
   with a token, because the player cookie belongs to the site (docs/native/offline-updates.md). Links people share
   always name the public site. Safe to import anywhere, including Node tools. */
import P from '../platform/platform.js';
import { shell } from '../platform/bridge.js';

/* Where a server lives beside the game: the live site, and the development server (server/README.md). */
const HOSTS = ['billionaire-kart.okgodoit.com', 'localhost:5210', '127.0.0.1:5210', 'localhost:5211', '127.0.0.1:5211', 'localhost:5212', '127.0.0.1:5212', 'localhost:5213', '127.0.0.1:5213', 'localhost:5235', '127.0.0.1:5235'];   // 5211: tools/net-bot.mjs; 5212: a second local server; 5213: tools/version-check.mjs; 5235: tools/pad-check.mjs
/** The game runs from inside an app, not from the site. */
const onDevice = P.mode === 'bundled';
/** The server's address: '' for this page's own, null when there is none (a plain file server, the old address). */
const base = () => (onDevice ? P.liveOrigin || null : typeof location !== 'undefined' && HOSTS.includes(location.host) ? '' : null);

export const hasServer = () => base() !== null;
/** This page is the live site itself. */
export const onLiveSite = () => location.host === HOSTS[0];
/** The site's address, for links and QR codes. */
export const siteOrigin = () => (onDevice ? P.liveOrigin : location.origin);

const TOKEN = 'bk-player';
let token = null;
if (onDevice) {
  try { token = localStorage.getItem(TOKEN); } catch { /* no storage: a new guest each time */ }
  // a player from a build of the app that still loaded the site: the app hands over the cookie it was given then
  if (!token && typeof shell?.player === 'string' && shell.player) token = shell.player;
}
/** Who is playing, for a request that cannot carry a header (the tally's); null where the cookie says it. */
export const playerToken = () => token;

/** fetch() on the server: '/api/…' or '/healthz'. */
export function api(path, { headers, ...init } = {}) {
  if (!hasServer()) return Promise.reject(new Error('no game server here'));
  if (!onDevice) return fetch(base() + path, { credentials: 'same-origin', headers, ...init });
  return fetch(base() + path, { ...init, keepalive: false, credentials: 'omit', headers: { ...headers, ...(token ? { 'X-BK-Player': token } : {}) } });
}
/** Who this player is, made on the spot for a new one: { id, handle, rating }. Throws when the server does not answer. */
export async function openSession(ms = 10000) {
  const res = await api('/api/session', { method: 'POST', signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error('session ' + res.status);
  const me = await res.json();
  if (onDevice && typeof me.token === 'string') { token = me.token; try { localStorage.setItem(TOKEN, token); } catch { /* kept for this visit */ } }
  return me;
}
/** Straight on into online play, with no tap at the title: ?go=online, find, or create, with the room to go back to.
    This is how a page carries on after the game was updated (src/ui/online.js _old). { go, room } or null. */
export function goLink(q) {
  const go = q.get('go'), room = (q.get('room') || '').trim().toUpperCase();
  return ['online', 'find', 'create'].includes(go) ? { go, ...(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/.test(room) ? { room } : {}) } : null;
}
/** The room socket's address, and the subprotocols that carry an app's token. */
export function socket() {
  const at = new URL('/ws', siteOrigin());
  at.protocol = at.protocol === 'https:' ? 'wss:' : 'ws:';
  return { url: at.href, protocols: onDevice && token ? ['bk', 'bk.' + token] : undefined };
}
