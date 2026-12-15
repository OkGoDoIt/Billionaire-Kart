'use strict';
/* Links into the app (contract 3.6.3, 5.6). Every inbound form becomes one URL on the live origin, which the page
   routes: bkart://open/<path>?<query>#<fragment> -> <liveOrigin>/<path>?<query>#<fragment>, and --room=XXXX ->
   <liveOrigin>/?room=XXXX. Everything else on the command line is ignored. Plain Node, unit-tested. */

const SCHEME = 'bkart';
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
  return u.origin === liveOrigin ? u.href : null;
}

function fromArgv(argv, liveOrigin) {
  if (!Array.isArray(argv)) return null;
  const scheme = argv.find(a => typeof a === 'string' && a.toLowerCase().startsWith(SCHEME + '://'));
  if (scheme) return fromScheme(scheme, liveOrigin);
  const room = argv.find(a => typeof a === 'string' && a.startsWith('--room='));
  if (room) {
    const code = room.slice(7);
    if (ROOM_RE.test(code)) return liveOrigin + '/?room=' + code;
  }
  return null;
}

module.exports = { SCHEME, ROOM_RE, fromScheme, fromArgv };
