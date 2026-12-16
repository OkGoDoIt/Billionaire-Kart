'use strict';
/* Links into the app (contract 3.6.3, 5.6). Every inbound form becomes one URL on the live origin, which the page
   routes: bkart://open/<path>?<query>#<fragment> -> <liveOrigin>/<path>?<query>#<fragment>, and --room=XXXX ->
   <liveOrigin>/?room=XXXX, as is +bkroom XXXX, which Steam adds when a friend presses Join Game. Everything else on the
   command line is ignored. Plain Node, unit-tested. */

const SCHEME = 'bkart';
const RELEASE_ORIGIN = 'https://billionaire-kart.okgodoit.com';
const ROOM_RE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/;
const MAX_LINK = 60000;   // a #moved= save is at most 48 000 characters

function fromScheme(raw, liveOrigin) {
  if (typeof raw !== 'string' || raw.length > MAX_LINK) return null;
  const m = /^bkart:\/\/open(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i.exec(raw);
  if (!m) return null;
  const pathPart = m[1] || '/';
  if (pathPart.startsWith('//') || /(^|\/)\.\.?(\/|$)/.test(pathPart)) return null;
  let u;
  try { u = new URL(pathPart + (m[2] || '') + (m[3] || ''), liveOrigin + '/'); } catch { return null; }
  return u.origin === liveOrigin && knownPath(u.pathname) ? u.href : null;
}

/* The paths the game reads a link from (the page's parseGameLink): / and /play, /s/<id>, /t/<id>/, a room's /r/<CODE>,
   and a phone controller's /pad/#CODE. */
function knownPath(p) { return /^\/((play|pad)\/?)?$/.test(p) || /^\/[rst]\/[^/]+\/?$/.test(p); }

/* A link the page hands to update.use {url}: where the new version of the game should carry on. It is checked exactly as a link from outside: on the live origin or the
   public site, a path the game knows, and then rebuilt on the live origin. Returns that URL, or null. */
function fromPage(raw, liveOrigin) {
  if (typeof raw !== 'string' || raw.length > MAX_LINK) return null;
  let u;
  try { u = new URL(raw); } catch { return null; }
  if ((u.origin !== liveOrigin && u.origin !== RELEASE_ORIGIN) || u.username || u.password) return null;
  return fromScheme(SCHEME + '://open' + u.pathname + u.search + u.hash, liveOrigin);
}

function fromArgv(argv, liveOrigin) {
  if (!Array.isArray(argv)) return null;
  const scheme = argv.find(a => typeof a === 'string' && a.toLowerCase().startsWith(SCHEME + '://'));
  if (scheme) return fromScheme(scheme, liveOrigin);
  const web = argv.find(a => typeof a === 'string' && (a.startsWith(liveOrigin + '/') || a.startsWith(RELEASE_ORIGIN + '/')));   // a link of the site that the system gave to the app (Microsoft Store)
  if (web) return fromPage(web, liveOrigin);
  const room = argv.find(a => typeof a === 'string' && a.startsWith('--room='));
  if (room) {
    const code = room.slice(7);
    if (ROOM_RE.test(code)) return liveOrigin + '/?room=' + code;
  }
  const at = argv.findIndex(a => typeof a === 'string' && /^\+bkroom(\s|$)/.test(a));
  return at < 0 ? null : fromConnect(argv[at] + ' ' + (argv[at + 1] || ''), liveOrigin);
}

/* A command line without the links in it: one that was followed is not followed again when the app starts itself again. */
function withoutLinks(argv) {
  const at = argv.indexOf('+bkroom');
  return argv.filter((a, i) => !(a.toLowerCase().startsWith(SCHEME + '://') || a.startsWith(RELEASE_ORIGIN + '/') || a.startsWith('--room=') || a.startsWith('+bkroom') || (at >= 0 && i === at + 1 && ROOM_RE.test(a))));
}

/* What kind of link it is, for the log, which holds no codes. */
function kind(url) {
  let u;
  try { u = new URL(url); } catch { return 'unreadable'; }
  const q = ['go', 'room', 'c', 'race', 'racer'].find(k => u.searchParams.has(k));
  return u.hash.startsWith('#moved=') ? 'moved' : q === 'go' ? 'go=' + u.searchParams.get('go').replace(/\W/g, '').slice(0, 12) : q || u.pathname.split('/')[1] || 'home';
}

/* How a friend gets into a room through Steam: the words that Steam keeps beside the player's name, and gives back to the
   friend's game. They are another computer's words, so only a room code is ever taken from them. */
const connectText = code => (ROOM_RE.test(code) ? '+bkroom ' + code : null);
function fromConnect(text, liveOrigin) {
  const m = /^\s*\+bkroom\s+([A-Z]{4})(?=\s|$)/.exec(typeof text === 'string' ? text.slice(0, 300) : '');
  return m && ROOM_RE.test(m[1]) ? liveOrigin + '/?room=' + m[1] : null;
}

module.exports = { SCHEME, ROOM_RE, withoutLinks, kind, fromConnect, connectText, fromScheme, fromArgv, fromPage, knownPath };
