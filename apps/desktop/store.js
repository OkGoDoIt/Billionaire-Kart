'use strict';
/* The save, held natively so the live and the bundled copy of the game share one (contract 3.6.1, 5.4).
   One file per key, {"at":<ms>,"v":"<string>"}, written temp file -> fsync -> rename, so a crash or power cut leaves
   either the old value or the new one. An unreadable file counts as absent. Writes are compare-and-set: a writer
   says which stamp it last saw (`base`), and a write based on an older stamp is refused with the stored value so
   the page can merge instead of overwriting. Plain Node only (no Electron), so `node --test` covers it. */
const fs = require('node:fs');
const path = require('node:path');

const KEY_RE = /^billionaire-kart-v2(:[A-Za-z0-9._:-]{1,120})?$/;
const MAX_KEYS = 64;
const MAX_TOTAL = 20 * 1024 * 1024;   // bytes of stored values, all keys together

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
  constructor(dir, { log = () => {} } = {}) {
    this.dir = dir;
    this.log = log;
    this.items = new Map();   // key -> {at, v, size}
    this.total = 0;
    this._load();
  }

  _load() {
    let files = [];
    try { fs.mkdirSync(this.dir, { recursive: true }); files = fs.readdirSync(this.dir); } catch (e) { this.log('store: cannot read folder', String(e)); }
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      const key = keyOf(f);
      if (!KEY_RE.test(key)) continue;
      try {
        const text = fs.readFileSync(path.join(this.dir, f), 'utf8');
        const o = JSON.parse(text);
        if (!o || typeof o.v !== 'string' || !Number.isFinite(o.at)) continue;
        if (this.items.size >= MAX_KEYS) break;
        const size = Buffer.byteLength(text);
        this.items.set(key, { at: o.at, v: o.v, size });
        this.total += size;
      } catch { /* unreadable: absent */ }
    }
  }

  /* Everything stored, for BKShell.save: { key: {v, at} }. */
  snapshot() {
    const out = {};
    for (const [k, { v, at }] of this.items) out[k] = { v, at };
    return out;
  }

  get(key) { const it = this.items.get(key); return it ? { v: it.v, at: it.at } : null; }

  /* Returns {ok:true} when written, {ok:false, conflict:{key, value, at}} when the base is stale (the caller sends
     store.changed), or {ok:false, error} for a write that breaks the rules (dropped and logged). A key the shell
     does not hold has nothing to lose, so its write is accepted whatever the base. */
  set({ key, value, at, base } = {}) {
    if (typeof key !== 'string' || !KEY_RE.test(key)) return { ok: false, error: 'key' };
    if (typeof value !== 'string') return { ok: false, error: 'value' };
    if (!Number.isFinite(at) || at <= 0 || !Number.isFinite(base) || base < 0) return { ok: false, error: 'stamp' };
    const cur = this.items.get(key);
    if (cur && cur.at !== base) return { ok: false, conflict: { key, value: cur.v, at: cur.at } };
    const text = JSON.stringify({ at, v: value });
    const size = Buffer.byteLength(text);
    if (!cur && this.items.size >= MAX_KEYS) { this.log('store: key limit, dropped', key); return { ok: false, error: 'keys' }; }
    if (this.total - (cur ? cur.size : 0) + size > MAX_TOTAL) { this.log('store: size limit, dropped', key); return { ok: false, error: 'size' }; }
    const file = path.join(this.dir, fileOf(key)), tmp = file + '.tmp';
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(tmp, text, { flush: true });
      fs.renameSync(tmp, file);
    } catch (e) {
      this.log('store: write failed', key, String(e));
      try { fs.rmSync(tmp, { force: true }); } catch {}
      return { ok: false, error: 'write' };
    }
    this.total += size - (cur ? cur.size : 0);
    this.items.set(key, { at, v: value, size });
    return { ok: true };
  }
}

module.exports = { SaveStore, saveDir, KEY_RE, MAX_KEYS, MAX_TOTAL, fileOf };
