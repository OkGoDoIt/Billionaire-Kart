/* The page's side of the bridge to a native app (the iPhone, iPad, Android, and desktop apps that host this same game).
   An app announces itself as window.BKShell before any page script runs (contract version 1: messages are JSON
   strings, capability-based, additive; the full contract is in the native-apps architecture notes, section 3).
   In a normal browser there is no BKShell: `shell` is null, `has()` is false for everything, requests answer
   'unsupported' at once, and nothing is listened for or sent. Safe to import anywhere, including Node tools. */

const g = typeof window !== 'undefined' ? window : null;
const raw = g && g.BKShell;
/** The BKShell object an app injected, or null in a browser (or for anything that does not look like one). */
export const shell = raw && typeof raw === 'object' && Number(raw.v) >= 1 && typeof raw.post === 'function' && typeof raw.listen === 'function' ? raw : null;
const caps = new Set(shell && Array.isArray(shell.caps) ? shell.caps.filter(c => typeof c === 'string') : []);

/** Does the app offer this capability? Always false in a browser. */
export const has = cap => caps.has(cap);

/* Size limits in characters of the serialised message (3.2): most 64 KB, a save write 2.5 MB, a picture 4 MB, a video 16 MiB plus its envelope. */
// A cloud copy has up to 200,000 characters before its JSON is quoted inside the notice.
const LIMIT = { 'share.video': 16 * 1024 * 1024 + 4096, 'cloud.set': 2 * 200000 + 4096, 'store.set': 2.5 * 1024 * 1024, 'share.open': 4 * 1024 * 1024, 'media.saveImage': 4 * 1024 * 1024 };
const MAX = 64 * 1024;
/* Requests that wait for the player (a dashboard, a question) get a minute; the rest ten seconds. A share or an invitation gets ten minutes:
   the message is written while its sheet is up. */
const SLOW = { 'share.video': 600000, 'share.open': 600000, 'invite.open': 600000, 'media.saveImage': 60000, 'services.show': 60000, 'ui.textInput': 60000 };

let nextId = 0;
const pending = new Map();          // id -> { resolve, timer }
const handlers = new Map();         // event name -> Set of functions
/* Events that come before anything listens for them, kept and handed in order to the first listener: the initial controller list, links while the game is
   still booting (src/platform/links.js starts once the title is up; contract amendment 10), and the name and the ways to
   invite of a game service that signs in before the player goes online (src/platform/rooms.js). */
const kept = new Map([['link.open', []], ['pads.changed', []], ['identity.changed', []], ['invites.changed', []]]);
const KEPT_MAX = 32;
// A native link can be waiting before the module that routes it has loaded.
export const linkWaiting = () => kept.get('link.open').length > 0;

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const err = (code, message) => ({ ok: false, error: { code, message } });

/** Serialise one message, or null when it cannot be sent (no app, unserialisable, or over its size limit). */
function pack(msg) {
  if (!shell) return null;
  let text;
  try { text = JSON.stringify(msg); } catch { return null; }
  return text && text.length <= (LIMIT[msg.cmd] || MAX) ? text : null;
}
function send(text) {
  try { shell.post(text); return true; } catch { return false; }
}

/** Send a notice (fire and forget). Returns true if it went to the app. */
export function notify(cmd, args = {}) {
  const text = pack({ v: 1, cmd, args: isObj(args) ? args : {} });
  return text ? send(text) : false;
}

/** Send a request and wait for its reply: resolves to { ok: true, value } or { ok: false, error: { code, message } },
    never rejects. Times out after 10 s (longer for the commands that wait on the player, SLOW) as error 'failed'. */
export function request(cmd, args = {}, { timeout } = {}) {
  if (!shell) return Promise.resolve(err('unsupported', 'no app'));
  const id = ++nextId;
  const text = pack({ v: 1, id, cmd, args: isObj(args) ? args : {} });
  if (!text) return Promise.resolve(err('invalid', 'too large or not serialisable'));
  return new Promise(resolve => {
    const ms = timeout || SLOW[cmd] || 10000;
    const timer = setTimeout(() => { pending.delete(id); resolve(err('failed', 'timeout')); }, ms);
    pending.set(id, { resolve, timer });
    if (!send(text)) { clearTimeout(timer); pending.delete(id); resolve(err('failed', 'post failed')); }
  });
}

/** Listen for an event from the app ('app.pause', 'store.changed', …). Returns a function that stops listening. */
export function on(ev, fn) {
  if (!handlers.has(ev)) handlers.set(ev, new Set());
  handlers.get(ev).add(fn);
  const early = kept.get(ev);
  if (early?.length) for (const data of early.splice(0)) { try { fn(data); } catch (e) { setTimeout(() => { throw e; }); } }
  return () => handlers.get(ev)?.delete(fn);
}

/** One message from the app: a reply to a request, or an event. Anything malformed is ignored. */
function receive(text) {
  let m;
  try { m = typeof text === 'string' ? JSON.parse(text) : text; } catch { return; }
  if (!isObj(m)) return;
  if (Number.isInteger(m.re)) {
    const p = pending.get(m.re);
    if (!p) return;
    pending.delete(m.re); clearTimeout(p.timer);
    p.resolve(m.ok === true ? { ok: true, value: isObj(m.value) ? m.value : {} }
      : err(typeof m.error?.code === 'string' ? m.error.code : 'failed', typeof m.error?.message === 'string' ? m.error.message : ''));
    return;
  }
  if (typeof m.ev !== 'string') return;
  const data = isObj(m.data) ? m.data : {};
  if (!handlers.get(m.ev)?.size && kept.has(m.ev)) { const q = kept.get(m.ev); if (q.length < KEPT_MAX) q.push(data); return; }
  for (const fn of [...(handlers.get(m.ev) || [])]) { try { fn(data); } catch (e) { setTimeout(() => { throw e; }); } }
}

// The shell can flush audio changes as soon as we listen, before the title creates its audio engine.
// Keep the latest state. Returning from the background does not end a call or make an iOS
// scene active yet. Each outstanding pause needs its own matching resume.
export const audioState = { other: has('audioMix') && shell.otherAudio === true, holds: new Set() };
if (has('audioMix')) on('audio.otherPlaying', d => { audioState.other = d.on === true; });
if (shell?.platform === 'android' || shell?.platform === 'ios') {
  on('app.pause', d => { if (d.reason === 'inactive' || d.reason === 'background') audioState.holds.add(d.reason); });
  on('app.resume', d => audioState.holds.delete(d.reason));
}

// the app holds its messages until the page listens: listen at once, so nothing waits on a later import
if (shell) { try { shell.listen(receive); } catch { /* an app that cannot deliver: requests time out */ } }
