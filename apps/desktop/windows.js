'use strict';
const { t } = require('./locale');
/* What only Windows has, for the installed app: the jump list on the taskbar icon, the Share window, and the player's first
   name. The Share window and the name need the native helper (winhelp.js); without it the game does what it did before.
   Does nothing on other systems. The decisions are plain functions, unit-tested; attach() wires them to Electron. */
const fs = require('node:fs');
const path = require('node:path');
const { pictureOf } = require('./downloads');

// Before Electron chooses a session or a single-instance lock. The direct
// uninstaller keeps game-store and save. Never prune the other edition's cache.
function storeProfile(app) {
  const dir = path.join(app.getPath('appData'), 'Billionaire Kart', 'game-store');
  fs.mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
}

/* ---- the jump list ------------------------------------------------------------------------------------------------ */

/** From the page's shortcuts.state (null before it has spoken): what can be gone on with, then the ways in that are always
    there, as [label, link] or null for a line between. */
function jumpItems(s) {
  const go = q => 'bkart://open/?' + q, on = [];
  if (s?.room && /^[A-Z]{4}$/.test(s.room.code)) on.push([t('Back to Room'), go('room=' + s.room.code)]);
  if (s?.cup) on.push([t('Continue Cup'), go('go=cup')]);
  return [...on, ...(on.length ? [null] : []), [t('Quick Race'), go('go=quick')], [t('Grand Prix'), go('go=gp')], [t('Time Trial'), go('go=trial')],
    [t('Race with Friends'), go('go=friends')], [t('Find a Race'), go('go=find')]];
}

/** `packaged`: from the Microsoft Store, where only Windows itself may start the program: there the link alone is opened. */
function jumpList({ app, exe, args = '', packaged = false, log }) {
  const explorer = path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe');
  let told = '';
  return s => {
    const items = jumpItems(s), text = JSON.stringify(items);
    if (text === told) return;
    told = text;
    const r = app.setJumpList([{ type: 'tasks', items: items.map(i => (i ? { type: 'task', title: i[0], description: i[0], program: packaged ? explorer : exe, args: packaged ? `"${i[1]}"` : `${args}"${i[1]}"`, iconPath: exe, iconIndex: 0 } : { type: 'separator' })) }]);
    if (r !== 'ok') log('jump list:', r);
  };
}

/* ---- Share -------------------------------------------------------------------------------------------------------- */

/** share.open, checked: { title, text, url, picture, thumb }, or null for nothing that can be shared. Only web pages (`own`: the
    game's server, which in development is on this computer). */
function shared(args, own) {
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n).trim() : '');
  let url = '';
  if (args.url != null) {
    try { const u = new URL(args.url); if (u.protocol !== 'https:' && u.origin !== own) return null; url = u.href; } catch { return null; }
  }
  const picture = args.image ? pictureOf(args.image) : null;
  if (args.image && !picture) return null;
  const text = str(args.text, 4000), thumb = args.thumb ? pictureOf(args.thumb)?.data : undefined;   // a small one for the Share window to show
  return url || text || picture ? { title: str(args.title, 200), text, url, picture, ...(thumb && { thumb }) } : null;
}

const BACK_MS = 2000;      // the window has the keyboard again and nothing was picked: Windows does not always say "cancelled"
const LONGEST_MS = 55000;  // the page waits a minute for an answer

/** One use of the Share window, down to one answer: { result: 'shared', via } or { result: 'cancelled' }, or null when it
    could not be opened. `open(tell)` opens it; `onFocus(fn)` hears the game's window get the keyboard back, and returns what stops it. */
function shareWindow({ open, onFocus, longestMs = LONGEST_MS, later = setTimeout, stop = clearTimeout }) {
  return new Promise(done => {
    let over = false, back = null, off = () => {};
    const end = answer => { if (over) return; over = true; stop(longest); stop(back); off(); done(answer); };
    const longest = later(() => end({ result: 'cancelled' }), longestMs);
    off = onFocus(() => { stop(back); back = later(() => end({ result: 'cancelled' }), BACK_MS); });
    const ok = open((what, app) => {
      if (what === 'chosen') end({ result: 'shared', ...(app && { via: String(app).slice(0, 100) }) });
      else if (what === 'done') end({ result: 'shared' });
      else if (what === 'cancelled') end({ result: 'cancelled' });
      else if (what === 'failed') end(null);
    });
    if (!ok) end(null);
  });
}

function attachShare(kit) {
  const { Menu, clipboard, nativeImage } = require('electron');
  const { win, app, helper, log } = kit;
  const folder = path.join(app.getPath('temp'), 'billionaire-kart-share');
  const tidy = () => { try { fs.rmSync(folder, { recursive: true, force: true }); } catch { /* still open in the app it went to */ } };
  tidy(); app.on('will-quit', tidy);
  const write = p => {
    try { tidy(); fs.mkdirSync(folder, { recursive: true }); const file = path.join(folder, p.name); fs.writeFileSync(file, p.data); return file; } catch (e) { log('share: no picture file', String(e)); return ''; }
  };
  let busy = false;
  kit.caps.push('share');
  kit.on('share.open', (args, answer) => {
    if (!answer) return;
    if (busy) return answer.fail('unavailable', 'busy');
    if (!win.isFocused()) return answer.fail('denied', 'not in front');
    const item = shared(args, kit.liveOrigin);
    if (!item) return answer.fail('invalid', 'nothing to share');
    busy = true;
    const asked = Date.now();
    const end = value => { busy = false; if (value) answer.ok(value); else answer.fail('unavailable', 'the Share window did not open'); };
    const system = () => {
      const { picture, ...rest } = item, data = { ...rest, file: picture ? write(picture) : '' };
      log('share: the Share window', picture ? 'with a picture' : '');
      shareWindow({
        longestMs: Math.max(0, LONGEST_MS - (Date.now() - asked)),
        open: tell => helper.share(win.getNativeWindowHandle(), data, (what, to) => { log('share:', what, to); tell(what, to); }),
        onFocus: fn => { win.on('focus', fn); return () => win.off('focus', fn); },
      }).then(end);
    };
    let picked = null;
    const pick = fn => ({ click: () => { picked = fn; } });
    const r = args.anchor || {}, at = [r.x, r.y, r.h].every(Number.isFinite) ? { x: Math.round(r.x), y: Math.round(r.y + r.h + 4) } : {};
    Menu.buildFromTemplate([
      ...(item.url ? [{ label: t('Copy Link'), ...pick(() => { clipboard.writeText(item.url); end({ result: 'copied' }); }) }] : []),
      ...(item.picture ? [{ label: t('Copy Picture'), ...pick(() => { clipboard.writeImage(nativeImage.createFromBuffer(item.picture.data)); end({ result: 'menu' }); }) }] : []),
      { label: t('Share…'), ...pick(system) },
    ]).popup({ window: win, ...at, callback: () => setTimeout(() => (picked || (() => end({ result: 'cancelled' })))(), 50) });   // a choice may be told after the menu has closed
  });
}

/* ---- the first name ----------------------------------------------------------------------------------------------- */

const NOBODY = new Set(['user', 'admin', 'administrator', 'owner', 'guest', 'pc', 'windows', 'defaultuser', 'test', 'gamer', 'player', 'me', 'home', 'desktop', 'laptop', 'microsoft']);
/** The first name in an account's full name, at most 16 characters, or null: an account that is nobody's in particular, an
    address, or a login. A company's list often has "Smith, Sam". */
function firstName(full) {
  const s = String(full || '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim();
  const word = (s.includes(',') ? s.slice(s.indexOf(',') + 1) : s).trim().split(/\s+/)[0] || '';
  return /^\p{L}[\p{L}\p{M}.'’-]*$/u.test(word) && word.length <= 16 && !NOBODY.has(word.toLowerCase()) ? word : null;
}

function attach(kit) {
  if (kit.os !== 'windows') return;
  const { app, helper } = kit;
  const packaged = kit.pkg.store === 'microsoft' || !!process.windowsStore;
  if (!packaged) require('./win-update').tidy(path.join(app.getPath('userData'), 'update'), Number(kit.pkg.buildNumber) || 0);
  const list = jumpList({ app, exe: process.execPath, args: kit.dev ? `"${app.getAppPath()}" ` : '', packaged, log: kit.log });
  kit.caps.push('shortcuts');
  kit.on('shortcuts.state', list);
  list(null);
  let cup = null;
  kit.on('shortcuts.state', s => { cup = s.cup; });
  app.on('will-quit', () => list({ cup }));        // it stays on the icon while the game is closed: the cup is in the save, and the seat in the room is gone
  if (!helper) return;
  if (helper.canShare()) attachShare(kit);
}

module.exports = { attach, storeProfile, jumpItems, shared, shareWindow, firstName, BACK_MS, LONGEST_MS };
