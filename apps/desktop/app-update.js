'use strict';
/* The app itself gets newer (the game inside it has its own way: versions.js). Electron brings the browser the game runs in,
   so an app that never changed would fall behind on its repairs.
   The feeds on our site, /download/mac.json, windows.json, windows-arm64.json, and linux.json, name the newest app:
     { version: "1.0.1", build: 5120, url, sha256, size, name, pub_date }
   `build` is the commit count, and the only thing compared. No file (404) means that nothing has been released. It is looked
   at soon after launch and once a day, never during a race, and a look that fails says nothing. What comes then is the
   system's own matter: an installer fetches the file, checks it against sha256, and leaves it to be installed when the player
   quits. Nothing is asked, and nothing restarts by itself.
   The decisions (AppUpdate) are plain Node, unit-tested; attach() wires them to the app. */

const FIRST_MS = 20000, AGAIN_MS = 10 * 60000, DAY_MS = 24 * 3600000;

/* The release a file names, checked, or null. */
function release(v, windowsArch) {
  if (!v || typeof v !== 'object' || !Number.isSafeInteger(v.build) || v.build < 1) return null;
  if (typeof v.version !== 'string' || !/^\d+(\.\d+){1,3}$/.test(v.version) || typeof v.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(v.sha256) || !(Number.isSafeInteger(v.size) && v.size > 0)) return null;
  if (typeof v.url !== 'string') return null;
  try {
    const u = new URL(v.url);
    if (u.username || u.password || (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === 'localhost'))) return null;
    if (windowsArch) {
      // The original x64 feed predates the arch field. An emulated x64 process keeps using that feed.
      if ((v.arch === undefined ? 'x64' : v.arch) !== windowsArch) return null;
      const name = windowsArch === 'arm64' ? 'Billionaire-Kart-Setup-arm64.exe' : 'Billionaire-Kart-Setup.exe';
      if (!u.pathname.endsWith('/' + name)) return null;
    }
  } catch { return null; }
  return { version: v.version, build: v.build, url: v.url, sha256: v.sha256.toLowerCase(), size: v.size };
}

class AppUpdate {
  /* feed: the file's address. build: this app's own. read(url) -> the parsed file, null for a 404, or it throws.
     install(release) -> settles once the new app waits for the player to quit, or with 'told' where nothing can be
     installed and the player only hears of it (Linux). busy(): a race is on. */
  constructor({ feed, build, windowsArch, read, install, busy = () => false, changed = () => {}, log = () => {}, now = Date.now, later = (fn, ms) => setTimeout(fn, ms).unref?.() }) {
    Object.assign(this, { feed, build, windowsArch, read, install, busy, changed, log, now, later });
    this.state = 'idle';       // idle | looking | fetching | ready | told
    this.found = null;         // the release that is being fetched, is ready, or was told of
    this.due = 0;
  }
  _is(state) { if (state !== this.state) { this.state = state; this.changed(this); } }

  start() { this.later(() => this._tick(), FIRST_MS); }
  async _tick() {
    if (this.state !== 'ready') this.later(() => this._tick(), AGAIN_MS);
    if (this.state !== 'fetching' && this.state !== 'looking' && this.state !== 'ready' && this.now() >= this.due && !this.busy()) await this.look();
  }

  /* -> 'current', 'failed', 'fetching' (a new app is on its way), 'ready', or 'told'. */
  async look() {
    if (this.state === 'ready' || this.state === 'fetching') return this.state;
    if (this.state === 'looking') return this._looking;
    this._is('looking');
    return (this._looking = this._look());
  }
  _rest() { this._is(this.found ? 'told' : 'idle'); }
  async _look() {
    let v;
    try { v = await this.read(this.feed); } catch (e) { this.log('app update: no answer:', String(e?.message || e).slice(0, 200)); this._rest(); return 'failed'; }
    this.due = this.now() + DAY_MS;
    const r = release(v, this.windowsArch);
    if (v && !r) this.log('app update: the file is not one this app reads');
    if (!r || r.build <= this.build) { this.found = null; this._is('idle'); return v && !r ? 'failed' : 'current'; }
    if (this.found?.build === r.build) { this._rest(); return 'told'; }   // once is enough
    this.log(`app update: ${r.version} (${r.build}), this is ${this.build}`);
    this.found = r; this._is('fetching');
    this._fetching = Promise.resolve().then(() => this.install(r)).then(how => { this.log(how === 'told' ? 'app update: told' : 'app update: installs at quit'); this._is(how === 'told' ? 'told' : 'ready'); },
      e => { this.log('app update: not installed:', String(e?.message || e).slice(0, 300)); this.found = null; this._is('idle'); });
    return 'fetching';
  }
}

/* How each system installs a release: async (release, kit) => {}. Windows adds its own (installers.windows = …); a system
   without one never looks here. One that resolves to 'told' has only said that there is a new version; found.version and `onUpdate` are there for it. `restart` puts the new app in place now, at the player's word. */
const installers = { macos: require('./mac-update').install, windows: require('./win-update').install };

function feedName(os, arch) {
  if (os === 'windows' && arch === 'arm64') return 'windows-arm64.json';
  return (os === 'macos' ? 'mac' : os) + '.json';
}

let update = null;
function attach(kit) {
  const { net } = require('electron'), install = installers[kit.os];
  // only a package that was made to update itself (scripts/package.mjs). A test names a file on this computer: in the
  // package, or for an unpackaged run in BK_APP_FEED
  const own = kit.dev ? kit.env.BK_APP_FEED : kit.pkg.appUpdates, test = /^http:\/\/localhost:\d+\//.test(own || '') ? own : null;
  if (!install || !(test || own === true)) return;
  update = new AppUpdate({
    feed: test || `${kit.liveOrigin}/download/${feedName(kit.os, process.arch)}`, build: Number(kit.pkg.buildNumber) || 0, log: kit.log,
    windowsArch: kit.os === 'windows' ? process.arch : undefined,
    read: async url => {
      const r = await net.fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(20000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('status ' + r.status);
      return r.json();
    },
    install: r => install(r, kit, update.feed), busy: () => kit.screen === 'race',
    changed: u => { for (const fn of listeners) fn(u); },
  });
  if (kit.os === 'macos') require('./mac-update').attach(kit, update, fn => listeners.push(fn));
  update.start();
}
const listeners = [];

module.exports = { attach, installers, AppUpdate, release, feedName, onUpdate: fn => listeners.push(fn), get update() { return update; } };
