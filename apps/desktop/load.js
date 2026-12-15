'use strict';
/* Live or bundled (architecture 5.2). Every launch starts at START and ends LIVE or BUNDLED, never looping:
     1. debug start path -> load it, watchdog off; forced bundled -> BUNDLED
     2. no network -> BUNDLED
     3. probe GET <live>/version.txt (3 s, a commit SHA in the body) fails -> BUNDLED
     4. load <live>/ and watch it: main-frame load failure, no commit in 8 s, no app.boot within 5 s of commit, or
        app.bootFailed before app.ready -> BUNDLED; app.ready -> LIVE
     5. BUNDLED loads <bundled>/ and is final for this attempt.
   While bundled, the controller probes again (every 60 s, backing off 1, 5, 15 min after failures, and at once on
   resume, when the network comes back, and when the app returns to the front after 60 s or more away) and reports
   changes. These checks run only on the title, the main menu, or "Can't reach the online server" (onMenuScreen); one
   that falls due elsewhere waits until the page is back on one of them. A live load happens again only when the player
   asks (nav.goLive), or when a room or Online link arrives on one of those screens (liveForLink, amendment 2).
   A live load that fails takes the offer away (liveAvailable false) and checks again after 1, then 5, then 15 minutes;
   that count resets only when a live page reaches app.ready (amendment 3). A link does not wait for it: it is the player's own act, so it
   always checks. A renderer that crashes restarts at START, at most CRASH_MAX times within CRASH_WINDOW_MS; after that
   it loads the bundled copy once, and if that keeps crashing too it stops until the app comes back to the
   foreground (amendment 4). The Electron
   parts (loading, the probe request, timers) are passed in, so this file runs under plain Node in tests. */

const COMMIT_MS = 8000, BOOT_MS = 5000, PROBE_MS = 3000;
const REPROBE_OK_MS = 60000, BACKOFF_MS = [60000, 5 * 60000, 15 * 60000];
const SHA_RE = /^[0-9a-f]{7,40}$/;
const CRASH_MAX = 3, CRASH_WINDOW_MS = 60000;
const AWAY_MS = 60000;
const NETWORK_MS = 10000;   // a returning network brings a check at most this often

/* The probe itself, given a fetch: 200 and a commit SHA, or it is not the game (a captive portal, an error page). */
async function probeLive(fetch, liveOrigin, ms = PROBE_MS) {
  try {
    const res = await fetch(liveOrigin + '/version.txt', { cache: 'no-store', headers: { 'Cache-Control': 'no-store' }, signal: AbortSignal.timeout(ms) });
    if (res.status !== 200) return false;
    return SHA_RE.test((await res.text()).trim());
  } catch { return false; }
}

class LoadController {
  constructor({ liveOrigin, bundledOrigin, startPath = null, forceBundled = false, isOnline = () => true,
    onMenu = () => true, probe, load, log = () => {}, onLiveAvailable = () => {}, onStopped = () => {}, timers = { setTimeout, clearTimeout }, now = Date.now }) {
    Object.assign(this, { liveOrigin, bundledOrigin, startPath, forceBundled, isOnline, onMenu, probe, load, log,
      onLiveAvailable, onStopped, timers, now });
    this.state = 'idle';        // idle | probing | loading | committed | booting | live | bundled | stopped
    this.gen = 0;               // bumps on every START and every shell-started load; stale async results are ignored
    this.watch = false;
    this.liveAvailable = false;
    this.liveFailedAt = 0;
    this.failures = 0;          // live loads that failed since the last live app.ready
    this.misses = 0;            // background probes that failed since the last one that answered
    this.crashes = [];          // times of recent renderer crashes
    this.crashLoop = false;     // the bundled copy has been loaded once because of them
    this._t = null; this._probeT = null;
    this.online = null;         // the OS's network state when last asked
    this.probeDue = false;      // a background check fell due on a screen where none may run
    this.checkedAt = -Infinity; // when the last background check ran
  }

  _clear() { if (this._t) this.timers.clearTimeout(this._t); this._t = null; }
  _clearProbe() { if (this._probeT) this.timers.clearTimeout(this._probeT); this._probeT = null; this.probeDue = false; }
  _after(ms, fn) { this._clear(); const g = this.gen; this._t = this.timers.setTimeout(() => { if (g === this.gen) fn(); }, ms); }

  async start(reason = 'launch') {
    const g = ++this.gen;
    this._clear(); this._clearProbe();
    this.log('load: start', reason);
    this.online = !!this.isOnline();   // so onNetwork sees the network come back even if it was gone from the start
    if (this.forceBundled) return this._bundled('forced');
    if (this.startPath) return this._live(this.startPath, false);
    if (!this.online) return this._bundled('offline');
    this.state = 'probing';
    const ok = await this.probe();
    if (g !== this.gen) return;
    if (!ok) { this.misses++; return this._bundled('probe', this._backoff()); }
    this.misses = 0;
    this._live('/', true);
  }

  _live(path, watch) {
    this.gen++;
    this.state = 'loading';
    this.watch = watch;
    this.log('load: live', this.liveOrigin + path, watch ? '' : '(watchdog off)');
    this.load(this.liveOrigin + path, 'live');
    if (watch) this._after(COMMIT_MS, () => this._liveFailed('no commit in 8 s'));
  }

  /* A live load the shell started did not reach app.ready: no Online offer until a later probe says so. */
  _liveFailed(reason) {
    this.failures++;
    this._setAvailable(false);   // before the bundled load, so its snapshot says false
    this._bundled(reason, this._backoff());
  }

  _bundled(reason, probeIn = this.liveAvailable ? REPROBE_OK_MS : BACKOFF_MS[0]) {
    this.gen++;
    this._clear();
    if (reason !== 'forced') this.liveFailedAt = this.now();
    this.state = 'bundled';
    this.watch = false;
    const path = this.forceBundled && this.startPath ? this.startPath : '/';
    this.log('load: bundled', reason);
    this.load(this.bundledOrigin + path, 'bundled');
    this._scheduleProbe(probeIn);
  }

  /* A room or Online link reached the bundled page on a screen that onMenuScreen allows: try the live game first.
     beforeLoad() runs just before the live load starts (the caller hands the link to that load). stillOk() is asked
     again after the probe: the player may have left that screen while it ran, and then the link goes to the bundled
     page (amendment 2). Resolves true if the live game is loading, false if
     the link should go to the bundled page. A link is the player's own act, so it is checked even while a failed live
     load is backing off (amendment 3); a check that fails leaves that wait as it was. */
  async liveForLink(beforeLoad = () => {}, stillOk = () => true) {
    if (this.state !== 'bundled') return false;
    const g = this.gen;
    const ok = await this.probe();
    if (g !== this.gen || this.state !== 'bundled') return false;
    if (!ok) { this._setAvailable(false); return false; }
    this._probed(true);
    if (!stillOk()) return false;
    this._clearProbe();
    beforeLoad();
    this._live('/', true);
    return true;
  }

  /* The app is in front again (awayMs: how long it was not): a page that stopped after crashing gets one more go,
     and after 60 s or more away the bundled copy checks the live game at once (5.2). */
  onForeground(awayMs = 0) {
    if (this.state === 'stopped') {
      this.crashes = []; this.crashLoop = false;
      return this.start('foreground after crashes');
    }
    if (awayMs >= AWAY_MS) this.probeNow();
  }

  /* The OS's network state, polled: when it comes back after being gone, the bundled copy checks the live game
     without the rest of its wait (5.2), but not within NETWORK_MS of the last check. */
  onNetwork(online) {
    const was = this.online;
    this.online = !!online;
    if (this.online && was === false && this.state === 'bundled') this._scheduleProbe(Math.max(0, this.checkedAt + NETWORK_MS - this.now()));
  }

  /* The page reported its screen: a check that waited for one onMenuScreen allows runs now. */
  onScreen() { if (this.probeDue && this.state === 'bundled' && this.onMenu()) this._scheduleProbe(0); }

  /* The renderer died (not a clean exit). */
  onCrash(reason) {
    const t = this.now();
    this.crashes = this.crashes.filter(x => t - x < CRASH_WINDOW_MS);
    this.crashes.push(t);
    if (this.crashes.length <= CRASH_MAX) return this.start('renderer ' + reason);
    if (!this.crashLoop) {
      this.crashLoop = true;
      this.log('load: the page keeps crashing; loading the bundled copy and staying there');
      this.gen++; this._clearProbe();
      return this._bundled('renderer keeps crashing');
    }
    this.gen++; this._clear(); this._clearProbe();
    this.state = 'stopped';
    this.log('load: the page keeps crashing; not reloading');
    this.onStopped();   // the window is empty now: the player is told, and can reload or quit
  }

  /* The player asked to reload a page that stopped after crashing (the same as coming back to the front). */
  reload() { if (this.state === 'stopped') this.onForeground(); }

  /* Main frame committed (Electron did-navigate). */
  onCommit(url, httpCode = 200) {
    if (this.state !== 'loading' || origin(url) !== this.liveOrigin) return;
    if (this.watch && httpCode >= 500) return this._liveFailed('HTTP ' + httpCode);
    if (!this.watch) { this._clear(); this.state = 'live'; return; }
    this.state = 'committed';
    this._after(BOOT_MS, () => this._liveFailed('no app.boot within 5 s of commit'));
  }

  /* Main-frame load failure (did-fail-load). -3 is an aborted load (replaced by another): not a failure. */
  onFailLoad(code, url, isMainFrame) {
    if (!isMainFrame || code === -3) return;
    if (['loading', 'committed', 'booting'].includes(this.state)) this._liveFailed('load failed ' + code);
  }

  /* The live page's boot messages, already checked for sender and origin. */
  onMessage(cmd, from) {
    if (from !== this.liveOrigin || !['loading', 'committed', 'booting'].includes(this.state)) return;
    if (cmd === 'app.boot' && this.state === 'committed') { this._clear(); this.state = 'booting'; }
    else if (cmd === 'app.bootFailed' && this.watch) this._liveFailed('app.bootFailed');
    else if (cmd === 'app.ready') { this._clear(); this.state = 'live'; this.failures = 0; this.log('load: live and ready'); }
  }

  /* A live load the shell started and still watches: it can yet fall back to the bundled copy (until app.ready). */
  watchingLive() { return this.watch && ['loading', 'committed', 'booting'].includes(this.state); }

  /* The player chose Online (or Play) on the bundled copy, or followed a link only the live game can serve
     (amendment 11: beforeLoad hands that link to the live load as its launchUrl, and the live copy loads at /).
     stillOk() is asked again after the probe, as above. */
  async goLive(then, stillOk = () => true, beforeLoad = null) {
    if (this.state !== 'bundled') return;
    const g = this.gen;
    this._clearProbe();
    const ok = await this.probe();
    if (g !== this.gen || this.state !== 'bundled') return;
    this._probed(ok);
    if (!ok || !stillOk()) return;
    this._clearProbe();
    if (beforeLoad) beforeLoad();
    this._live(!beforeLoad && then === 'online' ? '/?go=online' : '/', true);
  }

  /* Resume from sleep, network back, back in front: probe now if bundled. Only this one probe skips the backoff. */
  probeNow() { if (this.state === 'bundled') this._scheduleProbe(0); }

  /* Waits 1, 5, then 15 minutes, by the number of failed checks in a row (a failed live load counts as one). */
  _backoff() { return BACKOFF_MS[Math.max(0, Math.min(this.failures + this.misses, BACKOFF_MS.length) - 1)]; }

  /* A probe answered: tell the page, and keep probing in the background (sooner while the site is up). */
  _probed(ok) {
    this._setAvailable(ok);
    if (ok) this.misses = 0; else this.misses++;
    this._scheduleProbe(ok ? REPROBE_OK_MS : this._backoff());
  }

  _scheduleProbe(ms) {
    this._clearProbe();
    this._probeT = this.timers.setTimeout(async () => {
      this._probeT = null;
      if (this.state !== 'bundled') return;
      if (!this.onMenu()) { this.probeDue = true; return; }
      const g = this.gen;
      this.checkedAt = this.now();
      const ok = await this.probe();
      if (g !== this.gen || this.state !== 'bundled') return;
      this._probed(ok);
    }, ms);
  }

  _setAvailable(ok) {
    if (ok === this.liveAvailable) return;
    this.liveAvailable = ok;
    this.log('load: live available', ok);
    this.onLiveAvailable(ok);
  }
}

/* The page's last reported screen is its title or main menu: the only places the app may swap the bundled copy for the
   live one (5.2, amendments 2 and 11). A link from outside and the background checks (forLink) also count a page that
   has reported no screen yet, and "Can't reach the online server": the page shows that only for a link it could not
   follow, never over a race, its results, or a room, and a player who opens the link again there is trying again. */
function onMenuScreen(screen, forLink = false) {
  return screen === 'title' || screen === 'main' || (forLink && (screen == null || screen === 'linkUnreachable'));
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

module.exports = { LoadController, probeLive, onMenuScreen, origin, allowedSender, shellUserAgent, COMMIT_MS, BOOT_MS, PROBE_MS, BACKOFF_MS, REPROBE_OK_MS, CRASH_MAX, CRASH_WINDOW_MS, AWAY_MS, NETWORK_MS };
