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

/* The paths the game reads a link from (the page's parseGameLink): / and /play, /s/<id>, and /t/<id>/. */
function knownPath(p) { return /^\/(play\/?)?$/.test(p) || /^\/[st]\/[^/]+\/?$/.test(p); }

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
  const room = argv.find(a => typeof a === 'string' && a.startsWith('--room='));
  if (room) {
    const code = room.slice(7);
    if (ROOM_RE.test(code)) return liveOrigin + '/?room=' + code;
  }
  const at = argv.findIndex(a => typeof a === 'string' && /^\+bkroom(\s|$)/.test(a));
  return at < 0 ? null : fromConnect(argv[at] + ' ' + (argv[at + 1] || ''), liveOrigin);
}

/* How a friend gets into a room through Steam: the words that Steam keeps beside the player's name, and gives back to the
   friend's game. They are another computer's words, so only a room code is ever taken from them. */
const connectText = code => (ROOM_RE.test(code) ? '+bkroom ' + code : null);
function fromConnect(text, liveOrigin) {
  const m = /^\s*\+bkroom\s+([A-Z]{4})(?=\s|$)/.exec(typeof text === 'string' ? text.slice(0, 300) : '');
  return m && ROOM_RE.test(m[1]) ? liveOrigin + '/?room=' + m[1] : null;
}

/* Linux: the system finds a bkart:// handler through a desktop entry (MimeType=x-scheme-handler/bkart), and a plain
   folder installs none. The packaged app writes its own, hidden from menus, pointing at wherever it was unpacked:
   ${XDG_DATA_HOME:-~/.local/share}/applications/billionaire-kart.desktop (package.json desktopName). Electron's
   setAsDefaultProtocolClient then makes it the handler. Returns true, or the reason it did not. */
const DESKTOP_FILE = 'billionaire-kart.desktop';
const quoteExec = p => '"' + p.replace(/[\\"`$]/g, c => '\\' + c).replace(/\\/g, '\\\\').replace(/%/g, '%%') + '"';
function desktopEntry(exe, icon) {
  return ['[Desktop Entry]', 'Type=Application', 'Name=Billionaire Kart', `Exec=${quoteExec(exe)} %u`,
    ...(icon ? [`Icon=${icon}`] : []), 'Terminal=false', 'NoDisplay=true', 'Categories=Game;', `MimeType=x-scheme-handler/${SCHEME};`, ''].join('\n');
}
function installDesktopEntry({ env = {}, home, exe, icon, fs = require('node:fs'), path = require('node:path') }) {
  if (typeof exe !== 'string' || !path.isAbsolute(exe) || /[\n\r]/.test(exe)) return 'no usable path to the app';
  const data = env.XDG_DATA_HOME && path.isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : path.join(home, '.local', 'share');
  const file = path.join(data, 'applications', DESKTOP_FILE);
  const text = desktopEntry(exe, icon && !/[\n\r]/.test(icon) ? icon : null);
  try {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return true;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return true;
  } catch (e) { return String(e && e.message || e); }
}

module.exports = { SCHEME, ROOM_RE, fromConnect, connectText, fromScheme, fromArgv, fromPage, knownPath, desktopEntry, installDesktopEntry, DESKTOP_FILE };
