'use strict';
/* Live or bundled (architecture 5.2). Every launch starts at START and ends LIVE or BUNDLED, never looping:
     1. debug start path -> load it, watchdog off; forced bundled -> BUNDLED
     2. no network -> BUNDLED
     3. probe GET <live>/version.txt (3 s, a commit SHA in the body) fails -> BUNDLED
     4. load <live>/ and watch it: main-frame load failure, no commit in 8 s, no app.boot within 5 s of commit, or
        app.bootFailed before app.ready -> BUNDLED; app.ready -> LIVE
     5. BUNDLED loads <bundled>/ and is final for this attempt.
   While bundled, the controller probes again (every 60 s, backing off 1, 5, 15 min after failures, and at once on
   resume) and reports changes; a live load happens again only when the player asks (nav.goLive). The Electron
   parts (loading, the probe request, timers) are passed in, so this file runs under plain Node in tests. */

const COMMIT_MS = 8000, BOOT_MS = 5000, PROBE_MS = 3000;
const REPROBE_OK_MS = 60000, BACKOFF_MS = [60000, 5 * 60000, 15 * 60000];
const SHA_RE = /^[0-9a-f]{7,40}$/;

/* The probe itself, given a fetch: 200 and a commit SHA, or it is not the game (a captive portal, an error page). */
async function probeLive(fetch, liveOrigin, ms = PROBE_MS) {
  try {
    const res = await fetch(liveOrigin + '/version.txt', { cache: 'no-store', headers: { 'Cache-Control': 'no-store' }, signal: AbortSignal.timeout(ms) });
    if (res.status !== 200) return false;
    return SHA_RE.test((await res.text()).trim());
  } catch { return false; }
}

class LoadController {
  constructor({ liveOrigin, bundledOrigin, startPath = null, forceBundled = false, isOnline = () => true, probe, load,
    log = () => {}, onLiveAvailable = () => {}, timers = { setTimeout, clearTimeout }, now = Date.now }) {
    Object.assign(this, { liveOrigin, bundledOrigin, startPath, forceBundled, isOnline, probe, load, log, onLiveAvailable, timers, now });
    this.state = 'idle';        // idle | probing | loading | committed | booting | live | bundled
    this.gen = 0;               // bumps on every START and every shell-started load; stale async results are ignored
    this.watch = false;
    this.liveAvailable = false;
    this.liveFailedAt = 0;
    this.failures = 0;
    this._t = null; this._probeT = null;
  }

  _clear() { if (this._t) this.timers.clearTimeout(this._t); this._t = null; }
  _clearProbe() { if (this._probeT) this.timers.clearTimeout(this._probeT); this._probeT = null; }
  _after(ms, fn) { this._clear(); const g = this.gen; this._t = this.timers.setTimeout(() => { if (g === this.gen) fn(); }, ms); }

  async start(reason = 'launch') {
    const g = ++this.gen;
    this._clear(); this._clearProbe();
    this.log('load: start', reason);
    if (this.forceBundled) return this._bundled('forced');
    if (this.startPath) return this._live(this.startPath, false);
    if (!this.isOnline()) return this._bundled('offline');
    this.state = 'probing';
    const ok = await this.probe();
    if (g !== this.gen) return;
    if (!ok) return this._bundled('probe');
    this._live('/', true);
  }

  _live(path, watch) {
    this.gen++;
    this.state = 'loading';
    this.watch = watch;
    this.log('load: live', this.liveOrigin + path, watch ? '' : '(watchdog off)');
    this.load(this.liveOrigin + path, 'live');
    if (watch) this._after(COMMIT_MS, () => this._bundled('no commit in 8 s'));
  }

  _bundled(reason) {
    this.gen++;
    this._clear();
    if (reason !== 'forced') this.liveFailedAt = this.now();
    this.state = 'bundled';
    this.watch = false;
    const path = this.forceBundled && this.startPath ? this.startPath : '/';
    this.log('load: bundled', reason);
    this.load(this.bundledOrigin + path, 'bundled');
    this._scheduleProbe(this.liveAvailable ? REPROBE_OK_MS : BACKOFF_MS[0]);
  }

  /* Main frame committed (Electron did-navigate). */
  onCommit(url, httpCode = 200) {
    if (this.state !== 'loading' || origin(url) !== this.liveOrigin) return;
    if (this.watch && httpCode >= 500) return this._bundled('HTTP ' + httpCode);
    if (!this.watch) { this._clear(); this.state = 'live'; return; }
    this.state = 'committed';
    this._after(BOOT_MS, () => this._bundled('no app.boot within 5 s of commit'));
  }

  /* Main-frame load failure (did-fail-load). -3 is an aborted load (replaced by another): not a failure. */
  onFailLoad(code, url, isMainFrame) {
    if (!isMainFrame || code === -3) return;
    if (['loading', 'committed', 'booting'].includes(this.state)) this._bundled('load failed ' + code);
  }

  /* The live page's boot messages, already checked for sender and origin. */
  onMessage(cmd, from) {
    if (from !== this.liveOrigin || !['loading', 'committed', 'booting'].includes(this.state)) return;
    if (cmd === 'app.boot' && this.state === 'committed') { this._clear(); this.state = 'booting'; }
    else if (cmd === 'app.bootFailed' && this.watch) this._bundled('app.bootFailed');
    else if (cmd === 'app.ready') { this._clear(); this.state = 'live'; this.log('load: live and ready'); }
  }

  /* The player chose Online (or Play) on the bundled copy. */
  async goLive(then) {
    if (this.state !== 'bundled') return;
    const g = this.gen;
    this._clearProbe();
    const ok = await this.probe();
    if (g !== this.gen || this.state !== 'bundled') return;
    this._setAvailable(ok);
    if (!ok) { this.failures++; return this._scheduleProbe(this._backoff()); }
    this._live(then === 'online' ? '/?go=online' : '/', true);
  }

  /* Resume from sleep, network back: probe now if bundled. */
  probeNow() { if (this.state === 'bundled') this._scheduleProbe(0); }

  _backoff() { return BACKOFF_MS[Math.min(this.failures, BACKOFF_MS.length) - 1] || BACKOFF_MS[0]; }

  _scheduleProbe(ms) {
    this._clearProbe();
    this._probeT = this.timers.setTimeout(async () => {
      this._probeT = null;
      if (this.state !== 'bundled') return;
      const g = this.gen;
      const ok = await this.probe();
      if (g !== this.gen || this.state !== 'bundled') return;
      this._setAvailable(ok);
      if (ok) this.failures = 0; else this.failures++;
      this._scheduleProbe(ok ? REPROBE_OK_MS : this._backoff());
    }, ms);
  }

  _setAvailable(ok) {
    if (ok === this.liveAvailable) return;
    this.liveAvailable = ok;
    this.log('load: live available', ok);
    this.onLiveAvailable(ok);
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

module.exports = { LoadController, probeLive, origin, allowedSender, COMMIT_MS, BOOT_MS, PROBE_MS, BACKOFF_MS, REPROBE_OK_MS };
