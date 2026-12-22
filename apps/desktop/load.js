'use strict';
/* What the window shows (docs/native/offline-updates.md). The game always loads from the device, at one address, from
   the version `versions` picks. A downloaded version must prove itself: app.boot within 10 s, app.ready within 60, and no
   app.bootFailed or crash before that, or the one before it loads (versions.js failed() says what becomes of it). The
   clock stands still while the window cannot be seen: Chromium draws nothing then, so no page can get there. The copy
   the app shipped with has no clock on it, because there is nothing left to fall back to, unless it runs as a version
   kept for store builds: then the usual one is.
   A renderer that crashes is reloaded at most CRASH_MAX times within CRASH_WINDOW_MS, then the shipped copy loads once, the
   version that kept crashing is put aside, and if the shipped copy crashes too nothing reloads until the app comes back to the
   foreground (amendment 4). Coming back, or the page asking for a version, starts that count over.
   This also decides when to look for a newer version: never during a race.
   The Electron parts (loading, timers) are passed in, so this file runs under plain Node in tests. */

const BOOT_MS = 10000, READY_MS = 60000;
const CRASH_MAX = 3, CRASH_WINDOW_MS = 60000;
const CHECK_MS = 10 * 60000, RETRY_MS = 60000, SETTLE_MS = 3000;   // between checks, after one that failed, and after the title is up
const AWAY_MS = 10 * 60000;             // away this long, and back on a menu: a newer version loads, as at a launch

class LoadController {
  constructor({ versions, origin, startPath = null, load, log = () => {}, onStopped = () => {}, onProblem = () => {}, timers = { setTimeout, clearTimeout }, now = Date.now }) {
    Object.assign(this, { versions, origin, startPath, load, log, onStopped, onProblem, timers, now });
    this.state = 'idle';                // idle | loading | booting | ready | stopped
    this.screen = null;                 // the page's last app.state screen
    this.crashes = []; this.shippedTried = false;
    this.hidden = false;                // the window cannot be seen: minimized, hidden, or covered
    this.checkAt = 0;                   // no check before this time
    this._t = null; this._checkT = null;
  }

  _clear() { if (this._t) this.timers.clearTimeout(this._t); this._t = null; }
  get _starting() { return this.state === 'loading' || this.state === 'booting'; }
  /** Another version can take the place of the one that is running. */
  get _hasOther() { const { running, visiting } = this.versions; return running.downloaded || running === visiting; }
  _watch() {
    this._clear();
    if (this.hidden || !this._starting || !this._hasOther) return;
    const [ms, why] = this.state === 'loading' ? [BOOT_MS, 'no app.boot in 10 s'] : [READY_MS, 'no app.ready in 60 s'];
    this._t = this.timers.setTimeout(() => this._bootFailed(why), ms);
  }

  start(reason = 'launch', shippedOnly = false, wanted = null) {
    const v = shippedOnly || this.startPath ? this.versions.shipped : wanted || this.versions.pick();
    const changed = this.state !== 'idle' && v.sha !== this.versions.running.sha;
    if (this.state !== 'idle') this._problem('reloaded', reason);
    this.versions.loading(v);
    this.state = 'loading'; this.screen = null;
    this.log(`load: ${reason}: ${v.downloaded ? 'downloaded' : 'shipped'} version ${v.sha.slice(0, 7)}`);
    if (this.hidden) this.versions.left();
    this._watch();
    this.load(this.origin + (this.startPath || '/'), changed);
  }
  /** For the list that reaches the server (problems.js). */
  _problem(kind, message) { const { running, visiting } = this.versions; this.onProblem(kind, { message: String(message).slice(0, 300), ran: running.sha, copy: running === visiting ? 'kept' : running.downloaded ? 'downloaded' : 'shipped' }); }
  _bootFailed(why, broken = false) {
    this._clear();
    if (!this._starting) return;
    this._problem('start_failed', why);
    if (!this._hasOther) return;
    this.versions.failed(this.versions.running, why, broken);
    this.start('the version before it');
  }

  /** The page's own boot messages, already checked for sender and origin. */
  onMessage(cmd, detail = '') {
    if (cmd === 'app.boot' && this.state === 'loading') { this.state = 'booting'; this._watch(); }
    else if (cmd === 'app.bootFailed') this._bootFailed(('app.bootFailed ' + detail).trim(), detail.startsWith('module'));   // the page's word for a script that failed
    else if (cmd === 'app.ready' && this.state !== 'ready') {
      this._clear(); this.state = 'ready';
      this.versions.booted(this.versions.running);
      this.log('load: ready');
      this._later(SETTLE_MS);
    }
  }
  onFailLoad(code) { if (code !== -3) this._bootFailed('load failed ' + code); }   // -3: replaced by another load
  /** The computer is going to sleep: a clock that runs out meanwhile would blame the version. */
  onSuspend() { this._clear(); }
  onAwake() { this._watch(); this.check(); }
  /** The page can be seen, or not (the preload tells). Closing the app from there says nothing about the version. */
  onHidden(hidden) {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    if (this._starting) { if (hidden) this.versions.left(); else this.versions.loading(this.versions.running); }
    this._watch();
  }

  onScreen(screen) {
    const was = this.screen;
    this.screen = screen;
    if (screen === 'race') { if (this.versions.stop()) this.checkAt = 0; } else if (was === 'race' || this.checkAt <= this.now()) this.check();
  }
  onForeground(awayMs = 0) {
    this.crashes = []; this.shippedTried = false;
    if (this.state === 'stopped') return this.start('foreground after crashes');
    if (awayMs >= AWAY_MS && this.onMenu() && this.versions.pick().sha !== this.versions.running.sha) return this.start('back after a while');
    this.check();
  }
  onMenu() { return this.state === 'ready' && (this.screen === 'title' || this.screen === 'main'); }
  reload() { if (this.state === 'stopped') this.onForeground(); }

  onCrash(reason) {
    // while nobody can see it the system may have taken the process back: the same version again, within the limit below
    if (this._starting && !this.hidden && this._hasOther) return this._bootFailed('renderer ' + reason);
    const t = this.now();
    this.crashes = [...this.crashes.filter(x => t - x < CRASH_WINDOW_MS), t];
    if (!this.shippedTried && this.crashes.length <= CRASH_MAX) return this.start('renderer ' + reason);
    if (!this.shippedTried) {
      if (!this.hidden) this.versions.keptCrashing(this.versions.running);
      this.shippedTried = true;
      return this.start('the page keeps crashing', true);
    }
    this._problem('stopped', 'the page kept ending');
    this.log('load: the page keeps crashing; not reloading');
    this.stop();
  }
  /** Nothing loads any more until the player says so, or comes back to the window. It is empty now: the player is told, and can try again or quit. */
  stop() { this._clear(); this.state = 'stopped'; this.onStopped(); }

  /* ---------- newer versions ---------- */

  _later(ms) { if (this._checkT) this.timers.clearTimeout(this._checkT); this._checkT = this.timers.setTimeout(() => { this._checkT = null; this.check(); }, ms); }
  /** Look for a newer version, quietly, if it is time and nobody is racing. */
  async check() {
    if (!this.versions.enabled || this.startPath || this.state !== 'ready' || this.screen === 'race' || this.versions.job || this.now() < this.checkAt) return;
    this.checkAt = this.now() + CHECK_MS;
    const result = await this.versions.update();
    if (result === 'failed' && this.checkAt) this.checkAt = this.now() + RETRY_MS;
    if (this.state === 'ready') this._later(Math.max(1000, this.checkAt - this.now()));
  }
  /** The player is waiting to race online and the server asked for the site's version, or for the one it keeps for store
      builds with the race version `kept`. */
  get(onProgress, kept = null) { return this.versions.update({ online: true, kept, onProgress }); }
  /** Load the version that is ready, or leave a kept one for the usual one. False when there is no other. */
  use() {
    const v = this.versions.wanted();
    if (v.sha === this.versions.running.sha) return false;
    this.crashes = []; this.shippedTried = false;
    this.start('asked for', false, v);
    return true;
  }
}

/* scheme://host[:port] of a URL. Node's URL gives "null" as the origin of a custom scheme such as bkapp://game,
   which Chromium (where bkapp is registered as standard) calls bkapp://game, so build it from the parts. */
function origin(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin;
    return u.host ? u.protocol + '//' + u.host : null;
  } catch { return null; }
}

/* The origin of an IPC sender, or null: only the window's main frame, only on an allowed origin (3.4). */
function allowedSender(frame, mainFrame, allowed) {
  if (!frame || !mainFrame || frame !== mainFrame) return null;
  let url;
  try { url = frame.url; } catch { return null; }   // a frame that is gone throws
  const o = origin(url);
  return o && allowed.has(o) ? o : null;
}

/* The user agent (4.5, amendment 6): Chromium's own, with the app's token exactly once at the end,
   " BillionaireKart/<shellVersion> (<os>; <form>)". Electron already puts "<app name without spaces>/<version>"
   before Chrome/: that copy is taken out so a parser finds one token, the one with the device. */
function shellUserAgent(fallback, appName, version, os, form) {
  const own = ' ' + String(appName).replace(/\s+/g, '') + '/' + version;
  const ua = String(fallback).split(own).join('').split(' BillionaireKart/' + version).join('');
  return ua + ` BillionaireKart/${version} (${os}; ${form})`;
}

module.exports = { LoadController, origin, allowedSender, shellUserAgent, BOOT_MS, READY_MS, CRASH_MAX, CRASH_WINDOW_MS, CHECK_MS, RETRY_MS, SETTLE_MS, AWAY_MS };
