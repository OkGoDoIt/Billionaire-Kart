'use strict';
/* What the app does when the graphics card lets the game down, on every desktop.
   Chromium starts a new graphics process by itself when one dies, and the page then draws again. Three things it does not do:
     - after a second loss within two minutes it refuses the page WebGL for good: main.js turns that off
       (app.disableDomainBlockingFor3DAPIs);
     - after a few more it gives up on the card until the program starts again: then the app starts itself again;
     - it never tries another way to talk to the card. When the graphics process died twice in one run, the next start
       does (Windows: OpenGL in place of Direct3D, Linux: Vulkan in place of OpenGL; a Mac has only Metal). One that never
       gets the game to its title is not tried again, and a new Electron, or a week, starts over with the usual one.
   The page says when its picture has been gone for eight seconds that somebody could see (app.graphicsLost, from
   src/platform/graphics.js).
   Plain Node: what Electron knows is passed in. The note is userData/graphics.json. */
const nodeFs = require('node:fs');

const OTHER = { win32: 'gl', linux: 'vulkan' };
const WEEK_MS = 7 * 24 * 3600000;
const RESTART_GAP_MS = 10 * 60000;      // the app starts itself again at most this often; sooner than that, it asks
const AGAIN_MS = 2 * 60000;             // a picture lost again this soon after a reload: a reload is not enough

class Graphics {
  /** `status()`: Electron's word on WebGL (app.getGPUFeatureStatus().webgl). */
  constructor({ file, electron, platform = process.platform, status = () => 'enabled', log = () => {}, now = Date.now, fs = nodeFs }) {
    Object.assign(this, { file, electron, platform, status, log, now, fs });
    this.deaths = 0; this.reloadedAt = -Infinity;
    const fresh = { electron, use: null, since: 0, trying: false, bad: false, restartAt: 0 };
    let s = null;
    try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet, or damaged */ }
    this.note = s && typeof s === 'object' && s.electron === electron ? { ...fresh, use: s.use === OTHER[platform] ? s.use : null, since: Number(s.since) || 0, trying: s.trying === true, bad: s.bad === true, restartAt: Number(s.restartAt) || 0 } : fresh;
    const n = this.note;
    if (!n.use) return;
    if (n.trying) { log('graphics:', n.use, 'never got the game to its title; back to the usual way'); Object.assign(n, { use: null, trying: false, bad: true }); this._save(); }
    else if (Math.abs(now() - n.since) > WEEK_MS) { Object.assign(n, { use: null, since: 0 }); this._save(); }
  }

  /** The command-line switches for this start, before Electron is ready. */
  switches() {
    const { use } = this.note;
    if (!use) return [];
    this.log('graphics: using', use, 'after trouble with the usual way');
    this.note.trying = true; this._save();
    return [['use-angle', use]];
  }
  /** The game reached its title. */
  ready() { if (this.note.trying) { this.note.trying = false; this._save(); } }

  /** A process of Chromium's ended (app 'child-process-gone'). A graphics process that ended properly did so on purpose,
      as it does when the driver was reset or replaced: that is no sign against the way it draws. */
  gone({ type, reason, exitCode, name } = {}) {
    this.log('process gone:', type, name && name !== type ? name : '', reason, exitCode);
    if (type !== 'GPU' || reason === 'clean-exit') return;
    if (++this.deaths === 2) this._switch();
  }
  _switch() {
    const n = this.note, to = n.use ? null : n.bad ? null : OTHER[this.platform] || null;
    if (to === n.use) return;
    Object.assign(n, { use: to, since: this.now(), trying: false, bad: n.bad || !to });   // the other one fails as well: no going back and forth
    this.log('graphics: the next start uses', to || 'the usual way');
    this._save();
  }

  /** Can a page draw at all in this run? */
  get canDraw() { return !/_off$/.test(String(this.status())); }

  /** The page cannot get its picture back, or never had one. -> 'reload' (the page), 'restart' (the app), or 'ask' (the
      player: the app did that a moment ago). */
  lost() {
    const now = this.now(), gone = !this.canDraw;
    this.log('graphics: the game has no picture; WebGL is', this.status());
    if (!gone && now - this.reloadedAt > AGAIN_MS) { this.reloadedAt = now; return 'reload'; }
    const since = now - this.note.restartAt;
    if (since >= 0 && since < RESTART_GAP_MS) return 'ask';
    this.note.restartAt = now; this._save();
    return 'restart';
  }

  _save() {
    try { this.fs.writeFileSync(this.file, JSON.stringify(this.note)); } catch (e) { this.log('graphics: not noted:', String(e)); }
  }
}

module.exports = { Graphics, OTHER, WEEK_MS, RESTART_GAP_MS, AGAIN_MS };
