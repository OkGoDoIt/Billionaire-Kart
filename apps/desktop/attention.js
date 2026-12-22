'use strict';
const { t } = require('./locale');
/* Windows and Linux: what calls a player back to their room while another window is in front. The taskbar flashes, and a
   notification says who joined or that the race starts; pressing it brings the game back. What is news is room-news.js's
   matter (the Mac has its Dock: mac.js). Where the system holds notifications back, or the game was unpacked and never
   installed, so that Windows knows no name to show them under, the flashing is still there.
   The words are made here and go nowhere. */
const { RoomNews } = require('./room-news');

const GAP_MS = 5000;   // between two "joined" that say so: a room that fills up is one piece of news

/** What a piece of news says: { title, body }, or null for one that needs no words (a friend left). `host`: it is the player's own room. */
function words({ kind, who, title }, host) {
  if (kind === 'starting') return { title: t('Your race is starting'), body: title || '' };
  return kind === 'joined' && who ? { title: host || !title ? t('{name} joined your room', { name: who }) : t('{name} joined {room}', { name: who, room: title }), body: '' } : null;
}

class Attention {
  /** notify({ title, body }, pressed) shows one and returns what closes it; flash(on) is the taskbar. */
  constructor({ notify, flash, front, now = Date.now }) { Object.assign(this, { notify, flash, front, now, host: false, at: -Infinity, close: null }); }
  tell(news) {
    const text = words(news, this.host), starting = news.kind === 'starting';
    if (news.kind === 'clear') { this.flash(false); this._drop(); this.at = -Infinity; return; }
    if (!text) return;
    this.flash(true);
    if (!starting && this.now() - this.at < GAP_MS) return;
    this._drop();                                   // the start takes the place of who joined
    this.at = this.now();
    this.close = this.notify(text, () => this.front());
  }
  _drop() { try { this.close?.(); } catch { /* gone already */ } this.close = null; }
}

function attach(kit) {
  if (kit.os === 'macos') return;
  const { Notification } = require('electron'), { win, app } = kit;
  const front = () => { if (win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
  const bell = new Attention({
    flash: on => { if (!win.isDestroyed()) win.flashFrame(on); },
    front,
    notify: (text, pressed) => {
      if (!Notification.isSupported()) return null;
      const n = new Notification({ ...text, silent: false });
      n.on('click', pressed);
      n.on('failed', (_e, why) => kit.log('notification not shown:', why));
      n.on('show', () => kit.log('notification shown'));
      n.show();
      return () => n.close();
    },
  });
  const news = new RoomNews({ away: () => !win.isDestroyed() && !win.isFocused(), tell: n => { kit.log('room news:', n.kind, n.count); bell.tell(n); } });
  if (!kit.caps.includes('rooms')) kit.caps.push('rooms');
  kit.on('room.state', a => { bell.host = a.room?.host === true; news.room(a.room); });
  kit.on('app.hello', () => news.room(null));      // a new page: it is in no room yet
  win.on('focus', () => news.clear());
  app.on('will-quit', () => bell._drop());
}

module.exports = { attach, Attention, words, GAP_MS };
