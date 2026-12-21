'use strict';
/* Windows opens its Sticky Keys question after five presses of Shift, in the middle of a race where Shift is the drift key,
   and its Filter Keys one when the right Shift is held for eight seconds. Microsoft asks games to turn the shortcuts off
   while they are played (learn.microsoft.com/windows/win32/dxtecharts/disabling-shortcut-keys-in-games).
   They are off only while a race is on the screen and the window has the keyboard. A player who uses one of the three keeps
   it and its shortcut. Windows does not put them back when a game ends, so what they were is noted in
   userData/shortcut-keys.json first, and a note that is still there at a start is put back before anything else.
   The Windows key is left alone: it opens Start, the race pauses, and nothing is lost.
   Plain Node: the helper (winhelp.js) is passed in. */
const nodeFs = require('node:fs');
const path = require('node:path');

const ON = 1, SHORTCUT = 4 | 8;         // …ON, …HOTKEYACTIVE, and …CONFIRMHOTKEY are the same bits in all three
const KEYS = ['sticky', 'toggle', 'filter'];
const flags = o => (o && typeof o === 'object' ? Object.fromEntries(KEYS.filter(k => Number.isInteger(o[k]) && o[k] >= 0 && o[k] <= 0xffffffff).map(k => [k, o[k]])) : {});

class ShortcutKeys {
  constructor({ helper, file, log = () => {}, fs = nodeFs }) {
    Object.assign(this, { helper, file, log, fs });
    this.focused = false; this.racing = false;
    this.was = null;                    // what to put back, while they are off
    let left = null;
    try { left = flags(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { return; }
    log('shortcut keys: the last run did not put them back');
    this.was = left; this._back();
  }
  focus(on) { this.focused = !!on; this._look(); }
  race(on) { this.racing = !!on; this._look(); }
  /** The app, the page, or the computer is on its way out. */
  end() { this.focused = this.racing = false; this._look(); }

  _look() { if (this.focused && this.racing) this._off(); else this._back(); }
  _off() {
    if (this.was) return;
    const now = flags(this.helper.getKeys()), change = KEYS.filter(k => k in now && !(now[k] & ON) && now[k] & SHORTCUT);
    if (!change.length) return;
    const was = Object.fromEntries(change.map(k => [k, now[k]]));
    try { this.fs.writeFileSync(this.file, JSON.stringify(was), { flush: true }); } catch (e) { return this.log('shortcut keys: left as they are:', String(e)); }
    this.was = was;
    if (!this.helper.setKeys(Object.fromEntries(change.map(k => [k, now[k] & ~SHORTCUT])))) this.log('shortcut keys: Windows did not take the change');
  }
  _back() {
    if (!this.was) return;
    if (!this.helper.setKeys(this.was)) return this.log('shortcut keys: not put back yet');   // the note stays for the next time
    this.was = null;
    try { this.fs.rmSync(this.file, { force: true }); } catch { /* put back again at the next start: no harm */ }
  }
}

function attach(kit) {
  // These settings belong to the Windows session. Two installations must
  // never try to restore one another's changes.
  if (!kit.helper || kit.pkg?.store === 'microsoft') return;
  const keys = new ShortcutKeys({ helper: kit.helper, file: path.join(kit.app.getPath('userData'), 'shortcut-keys.json'), log: kit.log });
  const { powerMonitor } = require('electron');
  const { win } = kit;
  win.on('focus', () => keys.focus(true));
  win.on('blur', () => keys.focus(false));
  keys.focus(win.isFocused());
  kit.on('app.hello', () => keys.race(false));
  kit.on('app.state', a => keys.race(a.screen === 'race'));
  win.webContents.on('render-process-gone', () => keys.race(false));
  powerMonitor.on('suspend', () => keys.focus(false));
  powerMonitor.on('resume', () => { if (!win.isDestroyed()) keys.focus(win.isFocused()); });
  win.on('session-end', () => keys.end());
  kit.app.on('will-quit', () => keys.end());
}

module.exports = { attach, ShortcutKeys };
