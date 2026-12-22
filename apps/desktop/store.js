'use strict';
/* The save, held natively so the live and the bundled copy of the game share one (contract 3.6.1, 5.4).
   One file per key, {"at":<ms>,"v":"<string>"}, written temp file -> fsync -> rename (-> fsync of the folder), so a
   crash or power cut leaves either the old value or the new one. A missing or unparseable file counts as absent
   (an unparseable one is copied to <file>.bad before it is replaced, so it can be recovered by hand). A file, or the
   folder, that cannot be read for any other reason (a lock held by an antivirus or backup tool, no permission) is
   tried again briefly; if it still cannot be read, that key (or, for the folder, every key) takes no writes this
   session, because a failed read must never pass for an empty save. Writes are compare-and-set: a writer says which
   stamp it last saw (`base`), and a write based on an older stamp is refused with the stored value so the page can
   merge instead of overwriting. Plain Node only (no Electron), so `node --test` covers it. */
const nodeFs = require('node:fs');
const path = require('node:path');

const RETRY_MS = [10, 50, 200];   // what graceful-fs waits on Windows for a file another program holds for a moment
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/* fn(), tried again after each wait in RETRY_MS while it throws an error whose code again(code) accepts. */
function retry(fn, again) {
  for (let i = 0; ; i++) {
    try { return fn(); } catch (e) {
      if (i >= RETRY_MS.length || !again(e && e.code)) throw e;
      pause(RETRY_MS[i]);
    }
  }
}

const KEY_RE = /^billionaire-kart-v2(:[A-Za-z0-9._:-]{1,120})?$/;
const MAX_KEYS = 256;   // a ghost takes one key per track and engine class, beside the main save
const MAX_TOTAL = 20 * 1024 * 1024;   // bytes of stored values, all keys together

const GHOST = /^billionaire-kart-v2~ghost~[a-z0-9-]{1,60}~(50|100|150|200)\.json$/;
const MAX_GHOST_BYTES = 2500000;

// Match isGhost in src/core/ghost.js, including replays recorded before the sample interval was saved.
function ghostTime(v) {
  try {
    const { time, d, racer } = JSON.parse(v);
    if (racer !== undefined && (typeof racer !== 'string' || racer.length > 120)) return Infinity;
    if (Number.isFinite(time) && time > 0 && Array.isArray(d) && d.length >= 8 && d.length <= 16000 && d.length % 4 === 0 && d.every(Number.isFinite)) return time;
  } catch { /* unusable replay */ }
  return Infinity;
}

const fileOf = key => key.replace(/:/g, '~') + '.json';
const keyOf = file => file.slice(0, -5).replace(/~/g, ':');

/* Where the save lives (10.3 / 3.6.1): Windows %APPDATA%\Billionaire Kart\save, macOS ~/Library/Application
   Support/Billionaire Kart/save, Linux ${XDG_DATA_HOME:-~/.local/share}/billionaire-kart/save (not Electron's
   ~/.config userData, which Steam Auto-Cloud cannot reach). `userDataOverride` is the folder of an unpackaged run
   started with --user-data-dir (a second local player), which then keeps its save beside its own profile. */
function saveDir({ platform, env = {}, home, appData, userDataOverride = null }) {
  if (userDataOverride) return path.join(userDataOverride, 'save');
  if (platform === 'linux') {
    const xdg = env.XDG_DATA_HOME && path.isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : path.join(home, '.local', 'share');
    return path.join(xdg, 'billionaire-kart', 'save');
  }
  return path.join(appData, 'Billionaire Kart', 'save');
}

class SaveStore {
  constructor(dir, { log = () => {}, fs = nodeFs } = {}) {
    this.dir = dir;
    this.log = log;
    this.fs = fs;
    this.cloudGhosts = false;   // only enabled in a Steam player’s folder
    this.items = new Map();   // key -> {at, v, size}
    this.total = 0;
    this.unreadable = new Set();   // keys whose file could not be read: no writes this session
    this.allUnreadable = false;    // the folder itself could not be read: no writes at all this session
    this.corrupt = new Set();      // keys whose file did not parse: copied to <file>.bad before the first write
    this._load();
  }

  _load() {
    const fs = this.fs;
    let files = [];
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      files = retry(() => fs.readdirSync(this.dir), code => code !== 'ENOENT');
    } catch (e) {
      this.allUnreadable = true;
      this.log('store: cannot read the save folder; nothing is written this session', String(e));
      return;
    }
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      const key = keyOf(f);
      if (!KEY_RE.test(key)) continue;
      if (this.items.size >= MAX_KEYS) break;
      this.refresh(key);
    }
  }

  // A second installation can have written since launch. Reread just this key
  // under the Windows save lock, leaving every other replay in memory.
  refresh(key) {
    if (typeof key !== 'string' || !KEY_RE.test(key) || this.allUnreadable || this.unreadable.has(key)) return false;
    const file = fileOf(key);
    let text;
    try {
      text = retry(() => this.fs.readFileSync(path.join(this.dir, file), 'utf8'), code => code !== 'ENOENT');
    } catch (e) {
      if (e?.code === 'ENOENT') return true;   // keep any last readable copy
      this.unreadable.add(key);
      this.log('store: cannot read', file, '; it takes no writes this session', String(e));
      return false;
    }
    let entry;
    try { entry = JSON.parse(text); } catch {}
    if (!entry || typeof entry.v !== 'string' || !Number.isFinite(entry.at)) {
      this.corrupt.add(key);
      this.log('store: unparseable, keeping any last good copy', file);
      return true;
    }
    if (!this.items.has(key) && this.items.size >= MAX_KEYS) return false;
    this._remember(key, entry.v, entry.at, Buffer.byteLength(text));
    return true;
  }

  /* Everything stored, for BKShell.save: { key: {v, at} }. */
  snapshot() {
    const out = {};
    for (const [k, { v, at }] of this.items) out[k] = { v, at };
    return out;
  }

  get(key) { const it = this.items.get(key); return it ? { v: it.v, at: it.at } : null; }

  // A faster replay already landed on disk. Adopt it without another write, fsync,
  // or upload. Advance the in-memory stamp even if the two machines' clocks differ.
  adoptGhost(key, { v, at, size }) {
    const cur = this.items.get(key);
    if (this.allUnreadable || this.unreadable.has(key) || (!cur && this.items.size >= MAX_KEYS) ||
        this.total - (cur?.size || 0) + size > MAX_TOTAL) return null;
    at = Math.max(at, (cur?.at || 0) + 1);
    this._remember(key, v, at, size);
    return { key, value: v, at };
  }

  /* Returns {ok:true} when written, {ok:false, conflict:{key, value, at}} when the base is stale (the caller sends
     store.changed), or {ok:false, error} for a write that breaks the rules (dropped and logged). A key the shell
     does not hold has nothing to lose, so its write is accepted whatever the base. */
  set({ key, value, at, base } = {}) {
    if (typeof key !== 'string' || !KEY_RE.test(key)) return { ok: false, error: 'key' };
    if (this.allUnreadable || this.unreadable.has(key)) return { ok: false, error: 'unreadable' };
    if (typeof value !== 'string') return { ok: false, error: 'value' };
    if (!Number.isFinite(at) || at <= 0 || !Number.isFinite(base) || base < 0) return { ok: false, error: 'stamp' };
    const cur = this.items.get(key);
    if (cur && cur.at !== base) return { ok: false, conflict: { key, value: cur.v, at: cur.at } };
    const ghost = this.cloudGhosts && GHOST.test(fileOf(key));
    const time = ghost ? ghostTime(value) : null;
    if (ghost && !Number.isFinite(time)) return { ok: false, error: 'ghost' };
    if (ghost && cur && ghostTime(cur.v) < time) return { ok: false, conflict: { key, value: cur.v, at: cur.at } };
    const text = JSON.stringify({ at, v: value });
    const size = Buffer.byteLength(text);
    if (ghost && size > MAX_GHOST_BYTES) return { ok: false, error: 'size' };
    if (!cur && this.items.size >= MAX_KEYS) { this.log('store: key limit, dropped', key); return { ok: false, error: 'keys' }; }
    if (this.total - (cur ? cur.size : 0) + size > MAX_TOTAL) { this.log('store: size limit, dropped', key); return { ok: false, error: 'size' }; }
    const fs = this.fs, file = path.join(this.dir, fileOf(key)), tmp = file + '.tmp';
    const corrupt = this.corrupt.has(key);
    if (corrupt) {
      try { fs.copyFileSync(file, file + '.bad'); this.log('store: kept the unparseable file as', fileOf(key) + '.bad'); } catch {}
      this.corrupt.delete(key);
    }
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(tmp, text, { flush: true });
      // Windows: an antivirus, indexer, or sync tool often holds the file for a moment right after a write
      const faster = retry(() => {
        // Steam can replace the destination before its callback, during the async wake scan,
        // or while Windows holds the file. Check again immediately before each rename.
        if (ghost) {
          const disk = this._fasterGhost(file, time, corrupt);
          if (disk) return disk;
        }
        fs.renameSync(tmp, file);
      }, code => BUSY.has(code));
      if (faster) {
        fs.rmSync(tmp, { force: true });
        const conflict = this.adoptGhost(key, faster);
        return conflict ? { ok: false, conflict } : { ok: false, error: 'size' };
      }
    } catch (e) {
      this.log('store: write failed', key, String(e));
      try { fs.rmSync(tmp, { force: true }); } catch {}
      return { ok: false, error: 'write' };
    }
    // the rename itself lives in the folder: flush that too, so a power cut cannot undo it (not possible on Windows)
    if (process.platform !== 'win32') {
      let fd = null;
      try { fd = fs.openSync(this.dir, 'r'); fs.fsyncSync(fd); } catch {} finally { if (fd != null) try { fs.closeSync(fd); } catch {} }
    }
    this._remember(key, value, at, size);
    return { ok: true };
  }

  // What the file now holds, so an earlier unparseable one no longer needs a backup.
  _remember(key, v, at, size) {
    this.corrupt.delete(key);
    this.total += size - (this.items.get(key)?.size || 0);
    this.items.set(key, { at, v, size });
  }

  // The run on disk, when it beats `time`. Throws while the file cannot be read, so it is not replaced.
  _fasterGhost(file, time, corrupt) {
    try {
      if (this.fs.statSync(file).size > MAX_GHOST_BYTES) throw new Error('oversized replay');
      const text = this.fs.readFileSync(file, 'utf8');
      const { v, at } = JSON.parse(text) || {};
      if (typeof v !== 'string' || !Number.isFinite(at)) throw new SyntaxError('incomplete replay');
      if (ghostTime(v) < time) return { v, at, size: Buffer.byteLength(text) };
    } catch (e) {
      // A broken file on launch was backed up. A new partial download can still be in progress.
      if (e.code !== 'ENOENT' && !(corrupt && e instanceof SyntaxError)) throw e;
    }
  }
}

module.exports = { SaveStore, saveDir, retry, RETRY_MS, BUSY, KEY_RE, MAX_KEYS, MAX_TOTAL, fileOf, GHOST, ghostTime, MAX_GHOST_BYTES };
