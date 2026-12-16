'use strict';
/* What only the Mac has, for the Mac app that is downloaded: the Dock (a bounce and a number while the player is away, and
   its menu), the share menu, the player's first name, and the phone's page handed to their own iPhone. The Mac App Store app
   does the same in Swift (apps/apple/Mac). Does nothing on other systems.
   The decisions are plain functions, unit-tested; attach() wires them to Electron. */
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { RoomNews } = require('./room-news');
const { pictureOf } = require('./downloads');

const NOBODY = new Set(['administrator', 'admin', 'guest', 'user', 'mac', 'root', 'owner', 'test']);
/* The first name in a Mac user's full name, for the name field of a friends' room (contract: at most 16 characters), or
   null: an account that is nobody's in particular, or a name that cannot be shown whole. */
function firstName(full) {
  const word = String(full || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().split(/\s+/)[0];
  return word && !NOBODY.has(word.toLowerCase()) && /\p{L}/u.test(word) && word.length <= 16 ? word : null;
}

/* The Dock's menu above what macOS adds itself, from the page's shortcuts.state (null before it has spoken): the room and
   the cup that can be gone back to, then the ways in that are always there. Each is a game link. */
function dockItems(s, origin) {
  const go = q => `${origin}/play?${q}`, items = [];
  if (s?.room && /^[A-Z]{4}$/.test(s.room.code)) items.push({ label: 'Back to Room', link: `${origin}/?room=${s.room.code}` });
  if (s?.cup) items.push({ label: 'Continue Cup', link: go('go=cup') });
  if (items.length) items.push(null);
  return [...items, { label: 'Race with Friends', link: go('go=friends') }, { label: 'Quick Race', link: go('go=quick') }, { label: 'Time Trial', link: go('go=trial') }];
}

/* share.open, checked: { url, sharing } for the menu, or null. Only web pages (`own`: the game's server, which
   in development is on this Mac). A picture is written to a file first, so that it arrives with
   its name; the link then goes into the words, because a picture and an address beside it become two things to send. */
function shareItem(args, writePicture, own) {
  const text = typeof args.text === 'string' ? args.text.slice(0, 4000).trim() : '';
  let url = null;
  if (args.url != null) {
    try { url = new URL(args.url); } catch { return null; }
    if (url.protocol !== 'https:' && url.origin !== own) return null;
    url = url.href;
  }
  if (args.image) {
    const p = pictureOf(args.image), file = p && writePicture(p);
    if (!file) return null;
    const words = [text, url].filter(Boolean).join(' ');
    return { url, sharing: { filePaths: [file], ...(words && { texts: [words] }) } };
  }
  return url || text ? { url, sharing: { ...(text && { texts: [text] }), ...(url && { urls: [url] }) } } : null;
}

function attach(kit) {
  if (process.platform !== 'darwin') return;
  const { Menu, clipboard } = require('electron');
  const { app, log, win } = kit, dock = app.dock;

  /* A friend came in: one bounce, and how many are there. The race starts: it bounces until the player comes. */
  let bounce = -1;
  const still = () => { if (bounce >= 0) dock.cancelBounce(bounce); bounce = -1; };
  const news = new RoomNews({
    away: () => !win.isDestroyed() && !win.isFocused(),
    tell: n => {
      if (kit.dev) log('room news:', n.kind, n.count);
      still();
      if (n.kind === 'starting') bounce = dock.bounce('critical'); else if (n.kind === 'joined' && n.who) bounce = dock.bounce('informational');
      dock.setBadge(n.count ? String(n.count) : '');
    },
  });
  kit.caps.push('rooms');
  kit.on('room.state', a => news.room(a.room));
  win.on('focus', () => news.clear());

  const front = () => { if (win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); app.focus({ steal: true }); };
  const menu = s => dock.setMenu(Menu.buildFromTemplate(dockItems(s, kit.liveOrigin).map(i => i ? { label: i.label, click: () => { front(); kit.link(i.link); } } : { type: 'separator' })));
  kit.caps.push('shortcuts');
  kit.on('shortcuts.state', menu);
  menu(null);

  /* Share: Copy Link, and the Mac's own places to share to. Electron does not say which of those was chosen. */
  const folder = path.join(app.getPath('temp'), 'billionaire-kart-share');
  const writePicture = p => {
    try {
      fs.rmSync(folder, { recursive: true, force: true }); fs.mkdirSync(folder, { recursive: true });
      const file = path.join(folder, p.name); fs.writeFileSync(file, p.data); return file;
    } catch (e) { log('share: no picture file', String(e)); return null; }
  };
  app.on('will-quit', () => fs.rmSync(folder, { recursive: true, force: true }));
  let open = false;
  kit.caps.push('share');
  kit.on('share.open', (args, answer) => {
    if (!answer) return;
    if (open) return answer.fail('unavailable', 'busy');
    if (!win.isFocused()) return answer.fail('denied', 'not in front');
    const item = shareItem(args, writePicture, kit.liveOrigin);
    if (!item) return answer.fail('invalid', 'nothing to share');
    let result = 'menu';
    const r = args.anchor || {}, at = [r.x, r.y, r.h].every(Number.isFinite) ? { x: Math.round(r.x), y: Math.round(r.y + r.h + 4) } : {};
    open = true;
    Menu.buildFromTemplate([
      ...(item.url ? [{ label: 'Copy Link', click: () => { clipboard.writeText(item.url); result = 'copied'; } }] : []),
      { role: 'shareMenu', sharingItem: item.sharing },
    ]).popup({ window: win, ...at, callback: () => setTimeout(() => { open = false; answer.ok({ result }); }, 50) });   // a choice may be told after the menu has closed
  });

  /* The name this Mac's user goes by. The page only suggests it (docs/native/amendments-mac.md). */
  kit.caps.push('suggestedName');
  execFile('/usr/bin/id', ['-F'], { timeout: 2000 }, (e, out) => {
    const name = e ? null : firstName(out);
    if (name) { kit.fields.suggestedName = name; kit.send('identity.changed', { suggestedName: name }); }
  });

  /* Phones as controllers: while the Join screen shows its code, the player's own iPhone offers the page beside it. */
  kit.caps.push('padOffer');
  const handoff = url => { if (url) app.setUserActivity('NSUserActivityTypeBrowsingWeb', {}, url); else app.invalidateCurrentActivity(); };
  kit.on('pad.offer', a => {
    let u = null;
    try { u = new URL(a.url); } catch { /* none */ }
    handoff(u && (u.protocol === 'https:' || u.origin === kit.liveOrigin) && u.pathname.startsWith('/pad/') ? u.href : null);
  });
}

module.exports = { attach, firstName, dockItems, shareItem };
