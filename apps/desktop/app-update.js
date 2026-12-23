'use strict';
/* The app itself gets newer (the game inside it has its own way: versions.js). Electron brings the browser the game runs in,
   so an app that never changed would fall behind on its repairs.
   The files on our site, /download/mac.json and linux.json, name the newest app:
     { version: "1.0.1", build: 5120, url, sha256, size, name, pub_date }
   `build` is the commit count, and the only thing compared. Windows reads the record of GitHub Actions instead (win-update.js).
   No file (404) means that nothing has been released. It is looked at soon after launch and once a day, never during a race,
   and a look that fails says nothing. What comes then is the system's own matter: an installer fetches the file, checks it
   against sha256, and leaves it to be installed when the player quits. Nothing is asked, and nothing restarts by itself.
   The decisions (AppUpdate) are plain Node, unit-tested; attach() wires them to the app. */

const FIRST_MS = 20000, AGAIN_MS = 10 * 60000, DAY_MS = 24 * 3600000;

/* The release a file names, checked, or null. */
function release(v) {
  if (!v || typeof v !== 'object' || !Number.isSafeInteger(v.build) || v.build < 1) return null;
  if (typeof v.version !== 'string' || !/^\d+(\.\d+){1,3}$/.test(v.version) || typeof v.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(v.sha256) || !(Number.isSafeInteger(v.size) && v.size > 0)) return null;
  if (typeof v.url !== 'string') return null;
  try {
    const u = new URL(v.url);
    if (u.username || u.password || (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === 'localhost'))) return null;
  } catch { return null; }
  return { version: v.version, build: v.build, url: v.url, sha256: v.sha256.toLowerCase(), size: v.size };
}

class AppUpdate {
  /* feed: the file's address. build: this app's own. read(url) -> the parsed file, null for a 404, or it throws.
     pick(file) -> the release it names for this app, or null; with `shell`, only a copy older than that build needs it.
     install(release) -> settles once the new app waits for the player to quit, or with 'told' where nothing can be
     installed and the player only hears of it (Linux). busy(): a race is on. */
  constructor({ feed, build, pick = release, read, install, busy = () => false, changed = () => {}, log = () => {}, now = Date.now, later = (fn, ms) => setTimeout(fn, ms).unref?.() }) {
    Object.assign(this, { feed, build, pick, read, install, busy, changed, log, now, later });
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
    const r = this.pick(v);
    if (v && !r) this.log('app update: the file is not one this app reads');
    if (!r || (r.shell || r.build) <= this.build) { this.found = null; this._is('idle'); return v && !r ? 'failed' : 'current'; }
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
const windows = require('./win-update');
const installers = { macos: require('./mac-update').install, windows: windows.install };

let update = null;
function attach(kit, exe = process.execPath) {
  const install = installers[kit.os];
  // only a package that was made to update itself (scripts/package.mjs). A test names a file on this computer: in the
  // package, or for an unpackaged run in BK_APP_FEED
  const own = kit.dev ? kit.env.BK_APP_FEED : kit.pkg.appUpdates, test = /^http:\/\/localhost:\d+\//.test(own || '') ? own : null;
  if (!install || !(test || own === true)) return;
  const win = kit.os === 'windows';
  if (win) {
    if (!windows.installed(exe)) return;    // a folder is not the installer's to replace
    kit.caps.push('appUpdates');            // without it the page says that there is a new version (src/ui/new-version.js)
  }
  update = new AppUpdate({
    feed: test || (win ? windows.RECORD : `${kit.liveOrigin}/download/${kit.os === 'macos' ? 'mac' : kit.os}.json`), build: Number(kit.pkg.buildNumber) || 0, log: kit.log,
    ...(win && { pick: v => windows.fromRecord(v, process.arch) }),
    read: async url => {
      const r = await require('electron').net.fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(20000) });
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

module.exports = { attach, installers, AppUpdate, release, onUpdate: fn => listeners.push(fn), get update() { return update; } };
