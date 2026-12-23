'use strict';
/* The copies of the game on this device: the one the app shipped with, at most two downloaded ones, and one that Online
   asked for because a store player is on it (a kept version: it runs while the player is in Online, and no launch picks it)
   (docs/native/offline-updates.md has the rules; GameVersions.swift and GameVersions.kt are the same thing for the
   other apps). A version is its bundle.json plus files found by their SHA-256, in the shipped copy or in f/, so an
   update is only the files that changed, and nothing the network says ever becomes a path on disk.
     <dir>/state.json    what may load: written whole, and the only thing that switches versions
     <dir>/<sha>.json    a downloaded version's bundle.json
     <dir>/f/<sha256>    a downloaded file
   Plain Node: fetch, the clock, and the folder are passed in, so the tests run it without Electron. */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { retry, RETRY_MS, BUSY } = require('./store');

const CONTRACT = 1;                     // the newest bridge contract this app speaks
const MAX = { manifest: 2 << 20, files: 5000, file: 20 << 20, total: 300 << 20 };
const TRIES = 2;                        // starts a version gets to reach the title
const LATER_MS = 24 * 3600000;          // one that used them up is left alone this long, unless a player asks for it
const AT_ONCE = 4, FILE_TRIES = 3;
const QUIET_MS = 30000, FILE_MS = 600000;   // a download may be silent this long, and a file may take this long in all
const SHA1 = /^[0-9a-f]{40}$/, SHA256 = /^[0-9a-f]{64}$/, RACE = /^[0-9a-f]{8,64}$/;
const PATH = /^[A-Za-z0-9_][A-Za-z0-9._-]*(\/[A-Za-z0-9_][A-Za-z0-9._-]*)*$/;
/* A picture or sound that only changed may lag behind: its older self stands in until it arrives. Code never does. */
const MEDIA = /\.(webp|png|jpe?g|mp3|ogg|wav)$/i;

/** bundle.json as published, checked, or null: { sha, at, contract, race, edition, files: Map(path -> [hash, bytes]) }.
    `edition`: '' for the game itself, else the name of the one with other words and pictures (tools/build-site.mjs). */
function readManifest(text) {
  let m;
  try { m = JSON.parse(text); } catch { return null; }
  if (!m || m.v !== 1 || !SHA1.test(m.sha) || !Number.isInteger(m.at) || !Number.isInteger(m.contract) || !RACE.test(m.race) || !m.files || typeof m.files !== 'object' || !['undefined', 'string'].includes(typeof m.edition)) return null;
  const list = Object.entries(m.files), files = new Map();
  if (list.length > MAX.files) return null;
  let total = 0;
  for (const [p, f] of list) {
    if (p.length > 200 || !PATH.test(p) || !Array.isArray(f) || !SHA256.test(f[0]) || !Number.isInteger(f[1]) || f[1] < 0 || f[1] > MAX.file) return null;
    files.set(p, f); total += f[1];
  }
  if (total > MAX.total || !files.has('index.html')) return null;
  return { sha: m.sha, at: m.at, contract: m.contract, race: m.race, edition: m.edition || '', files };
}

/** What update.get names: null for the version the site serves now, the race version of a kept one, or undefined when it is
    neither (then nothing is fetched). */
function keptRace({ race, at } = {}) {
  if (race == null && at == null) return null;
  return typeof race === 'string' && RACE.test(race) && at === `/v/${race}/` ? race : undefined;
}

class GameVersions {
  constructor({ shipped, dir, enabled = true, origin = '', fetch = null, log = () => {}, now = Date.now }) {
    Object.assign(this, { root: shipped, dir, origin, fetch, log, now });
    const m = (() => { try { return readManifest(fs.readFileSync(path.join(shipped, 'bundle.json'), 'utf8')); } catch { return null; } })();
    this.byHash = new Map(m ? [...m.files].map(([p, [hash]]) => [hash, p]) : []);
    /** The copy the app came with. Always there, always complete: the last thing to fall back to. */
    this.shipped = { sha: m ? m.sha : '', at: m ? m.at : 0, race: m ? m.race : '', edition: m ? m.edition : '', files: m ? m.files : new Map(), downloaded: false, missing: [] };
    this.enabled = enabled && !!m;
    if (!m) log('versions: the shipped copy has no list of files, so it cannot be updated');
    this.running = this.shipped;
    this.job = null;                    // the check or download that is under way: { stop, done }
    this.checked = null;                // what the last quiet check came to, for device.info: { result, at }
    this.state = { next: null, good: null, kept: null, bad: [], later: null };
    this.coming = null;                 // a kept version that is ready, for wanted()
    this.visiting = null;               // the kept version that is running, if one is
    this.benched = new Set();           // versions that did not start since this launch: not again by themselves until the next one
    if (!this.enabled) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* nothing to remove */ } return; }
    let s = null;
    try { s = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')); } catch { /* none yet, or unreadable: the shipped copy */ }
    if (s && s.v === 1) {
      const one = v => (v && SHA1.test(v.sha) ? { sha: v.sha, tries: Number(v.tries) || 0, asked: v.asked === true } : null);
      // the app itself was updated: it starts over from its own copy, unless the download is newer still
      const same = s.shipped === this.shipped.sha;
      const k = s.kept && SHA1.test(s.kept.sha) && RACE.test(s.kept.race) ? { sha: s.kept.sha, race: s.kept.race, started: s.kept.started === true } : null;
      this.state = { next: one(s.next), good: one(s.good), kept: k, bad: same && Array.isArray(s.bad) ? s.bad.filter(b => SHA1.test(b)).slice(-5) : [],
        later: same && s.later && SHA1.test(s.later.sha) && Number.isFinite(s.later.at) ? { sha: s.later.sha, at: s.later.at } : null };
      if (!same) { for (const v of [this.state.next, this.state.good]) if (v) v.asked = false; this._save(); }
    }
  }

  /* ---------- which version loads ---------- */

  /** The version to load now: never a kept one. Anything that cannot be used is dropped on the way. */
  pick(from = ['next', 'good']) {
    if (!this.enabled) return this.shipped;
    for (const which of from) {
      const want = this.state[which];
      if (!want || this.benched.has(want.sha)) continue;
      const v = want.tries < TRIES ? this._open(want.sha) : null;
      if (v && (v.at > this.shipped.at || want.asked)) return v;
      this.log(`versions: ${want.sha.slice(0, 7)} dropped (${!v ? (want.tries < TRIES ? 'not complete' : 'it never started') : 'the app came with a newer one'})`);
      if (!v && want.tries >= TRIES) this.state.later = { sha: want.sha, at: this.now() };
      this.state[which] = null;
      this._save();
    }
    return this.shipped;
  }
  /** The version the page asked for: the kept one that is ready, else the usual one. That is also the way back from a kept one. */
  wanted() { return this.coming || this.pick(); }
  /** A page is being loaded from this version. */
  loading(v) {
    if (v === this.coming) { this.visiting = v; this.coming = null; } else if (v !== this.visiting) this.visiting = null;
    this.running = v;
    if (this.state.next?.sha === v.sha) { this.state.next.tries++; this._save(); }
  }
  /** The player left while it was loading: if it never comes back from there, that says nothing about the version. */
  left() {
    const next = this.state.next;
    if (next?.sha === this.running.sha && next.tries > 0) { next.tries--; this._save(); }
  }
  /** It reached the title: the one to go back to from now on. */
  booted(v) {
    const { next, good, kept } = this.state;
    this.benched.delete(v.sha);
    if (kept?.sha === v.sha && !kept.started) { kept.started = true; this._save(); }
    if (next?.sha === v.sha) { Object.assign(this.state, { good: { ...next, tries: 0 }, next: null, later: null }); this._save(); this._clean(); }
    else if (good?.sha === v.sha && good.tries) { good.tries = 0; this._save(); }
  }
  /** It did not, and the one before it loads instead. `broken`: the game's own code failed. Only that, in a version that
      has never started and with every file intact, rules the commit out for good. Anything else (a slow start, a lost
      process) may be this device's moment: it gets another try at the next launch, and after two in a row a day later,
      or whenever a player goes online. */
  failed(v, why, broken = false) {
    if (v === this.visiting) this.visiting = null;
    if (!v.downloaded) return this.log(`versions: ${v.sha.slice(0, 7)}, the copy the app came with, would not start (${why})`);
    const { good, kept } = this.state, proven = good?.sha === v.sha || (kept?.sha === v.sha && kept.started), damaged = this._sweep(v), out = !damaged && broken && !proven;
    this.log(`versions: ${v.sha.slice(0, 7)} would not start (${why}${damaged ? `; ${damaged} damaged files removed` : ''})`);
    if (out) this.state.bad = [...this.state.bad, v.sha].slice(-5);
    else if (!damaged) { this.benched.add(v.sha); if (good?.sha === v.sha) good.tries++; }
    if (kept?.sha === v.sha && (out || damaged)) this.state.kept = null;   // else the player may try it again
    for (const which of ['next', 'good']) {
      const it = this.state[which];
      if (it?.sha !== v.sha || !(out || damaged || it.tries >= TRIES)) continue;
      this.state[which] = null;         // damaged: the next check fetches what is missing, and it is as new
      if (!out && !damaged) this.state.later = { sha: v.sha, at: this.now() };
    }
    this._save();
  }
  /** It reached the title, and then its page kept crashing until the shipped copy took its place. No launch picks it again:
      like one that used up its tries it is left alone for a day, unless a player goes online. A newer one comes at once. */
  keptCrashing(v) {
    if (!v.downloaded) return;
    const damaged = this._sweep(v);     // then the next check fetches what is missing, and it is as new
    this.log(`versions: ${v.sha.slice(0, 7)} kept crashing${damaged ? `; ${damaged} damaged files removed` : ''}`);
    if (!damaged) { this.benched.add(v.sha); this.state.later = { sha: v.sha, at: this.now() }; }
    for (const which of ['next', 'good']) if (this.state[which]?.sha === v.sha) this.state[which] = null;
    this._save();
  }
  /** Removes every downloaded file of this version that is not what it should be (a bad sector, a half-written disk);
      returns how many. Reading them all is worth it only once something has gone wrong. */
  _sweep(v) {
    let n = 0;
    for (const [p, [hash]] of v.files) {
      const at = path.join(this.dir, 'f', hash);
      if (v.found.get(p) !== at) continue;
      try { if (createHash('sha256').update(fs.readFileSync(at)).digest('hex') === hash) continue; } catch { /* gone, or cannot be read */ }
      n++;
      try { fs.rmSync(at, { force: true }); } catch { /* best effort */ }
    }
    return n;
  }
  /** The file for a path of the running version, or null. */
  file(p) { return this.running.downloaded ? this.running.found.get(p) || null : path.join(this.root, p); }

  /** Where a file with this content is, or null. */
  _have([hash, size]) {
    const p = this.byHash.get(hash);
    if (p) return path.join(this.root, p);
    const f = path.join(this.dir, 'f', hash);
    try { return fs.statSync(f).size === size ? f : null; } catch { return null; }
  }
  /** A downloaded version's bundle.json, or null. */
  _list(sha) { try { return readManifest(fs.readFileSync(path.join(this.dir, sha + '.json'), 'utf8')); } catch { return null; } }
  /** A downloaded version with every path resolved, or null if something it cannot do without is gone. */
  _open(sha) {
    const m = this._list(sha);
    if (!m || m.sha !== sha || m.contract > CONTRACT || m.edition !== this.shipped.edition) return null;
    const found = new Map(), missing = [];
    for (const [p, f] of m.files) {
      let at = this._have(f);
      if (!at) { at = this._standIn(p); if (!at) return null; missing.push(p); }
      found.set(p, at);
    }
    return { ...m, downloaded: true, found, missing };
  }
  _standIn(p) { const old = MEDIA.test(p) && this.shipped.files.get(p); return old ? path.join(this.root, p) : null; }

  /* ---------- getting a newer one ---------- */

  /** Bring the version the site serves onto the device. 'ready' (pick() now gives it), 'current' (nothing to do),
      'failed', or 'store' (only a new app can run it, or this app may not update itself). `online`: a player is
      waiting to race, so any version the site serves will do, newer or older, and changed pictures may follow later.
      `kept`: not the site's version but the one it keeps for store builds with this race version, for wanted() only.
      onProgress(done, total) in bytes. */
  async update({ online = false, kept = null, onProgress = () => {} } = {}) {
    if (!this.enabled) return online ? 'store' : 'current';
    while (this.job) {
      if (!online) return this.job.done;
      this.job.stop();                  // a quiet check gives way; what it fetched is kept
      await this.job.done;
    }
    const control = new AbortController();
    const job = this.job = { stop: () => control.abort(), done: null };
    job.done = (kept ? this._bringKept(kept, onProgress, control.signal) : this._update(online, onProgress, control.signal)).catch(e => { this.log('versions: not updated:', control.signal.aborted ? 'stopped' : e.message); return 'failed'; }).finally(() => { if (this.job === job) this.job = null; });
    if (!online) job.done.then(result => { if (!control.signal.aborted) this.checked = { result, at: this.now() }; });
    return job.done;
  }
  /** A race began: nothing may compete with it. True if something was stopped. */
  stop() { if (!this.job) return false; this.job.stop(); return true; }

  async _update(online, onProgress, signal) {
    if (online) this.coming = null;
    const live = (await this._get('version.txt', 100, signal)).toString('utf8').trim();
    if (!SHA1.test(live)) throw new Error('the site did not answer with a version');   // a sign-in page, an error page
    const away = !!this.visiting && !(online && live === this.running.sha), has = away ? this.pick(['good']) : this.running;   // on a kept version, the usual one is what may be behind
    if (live === has.sha) this._withdraw(live, has);
    let run = away ? this.pick() : has;
    if (away && online && live === run.sha) return 'ready';   // it never left the device
    if (live === run.sha && !run.missing.length) return 'current';
    if (this.state.bad.includes(live)) { this._withdraw(live, has); throw new Error(`${live.slice(0, 7)} does not work on this device`); }
    const later = this.state.later;
    if (!online && (this.benched.has(live) || (later?.sha === live && Math.abs(this.now() - later.at) < LATER_MS))) { this._withdraw(live, has); this.log(`versions: ${live.slice(0, 7)} did not start here; not again yet`); return 'current'; }
    if (live === this.state.next?.sha && !this.benched.has(live) && this._open(live)) return 'ready';
    const text = await this._get('bundle.json', MAX.manifest, signal), m = readManifest(text);
    if (!m) throw new Error('the site did not answer with a list of files');
    // what was asked above is about the version in version.txt: a deploy between the two requests must not bring in another
    if (m.sha !== live) throw new Error('the site changed during the update');
    this._sameEdition(m);
    this._withdraw(live, has, m.at);
    if (away) run = this.pick();
    if (m.contract > CONTRACT) return 'store';
    // by itself the app only moves forward, or back when the site went back from a version it got here
    if (!online && m.sha !== run.sha && m.at <= run.at && !run.downloaded) return 'current';

    await this._bring(m, '', online, onProgress, signal);
    if (m.sha === run.sha) { this.log('versions: the rest of the pictures are here'); return 'current'; }
    this._write(m.sha + '.json', text);
    if (!this._open(m.sha)) throw new Error('not complete after all');
    this.state.next = { sha: m.sha, tries: 0, asked: m.at <= this.shipped.at };
    this.benched.delete(m.sha);         // only a player going online gets here with one of those
    this._save();                       // the switch: from here on pick() gives the new version
    this.log(`versions: ${m.sha.slice(0, 7)} is ready`);
    return 'ready';
  }

  /** The site serves `live`, from the time `at` once that is known, and the player has `has`. The version that waits for the
      next launch may start only if it is that one or a step on the way to it. Otherwise the site went back from it, and it is
      dropped. So is the one to go back to, once the site serves the very copy the app came with and that is running. */
  _withdraw(live, has, at = 0) {
    const { next, good } = this.state;
    const drop = which => { this.log(`versions: ${this.state[which].sha.slice(0, 7)} dropped (the site serves ${live.slice(0, 7)})`); this.state[which] = null; this._save(); };
    if (next && next.sha !== live) { const from = this._list(next.sha)?.at; if (!(has.at < from && from < at)) drop('next'); }
    if (good && good.sha !== live && has === this.shipped && live === has.sha) drop('good');
  }
  /** Another edition has other names and pictures: an app never leaves the one it came with, whatever its address serves. */
  _sameEdition(m) { if (m.edition !== this.shipped.edition) throw new Error(`the site has another edition of the game (${m.edition || 'the original'})`); }

  /** The version that the site keeps for store builds with this race version. It stands beside the usual ones and replaces
      none of them, so the way back needs no download. The last one stays on the device for the next time. */
  async _bringKept(race, onProgress, signal) {
    this.coming = null;
    if (this.running.race === race) return 'current';
    if (this.pick().race === race) return 'ready';            // an update that has not loaded yet
    const had = this.state.kept, v = this.shipped.race === race ? this.shipped : had?.race === race ? this._open(had.sha) : null;
    if (v) { this.coming = v; this.log(`versions: ${v.sha.slice(0, 7)}, kept for store builds, is here already`); return 'ready'; }
    const folder = `v/${race}/`, text = await this._get(folder + 'bundle.json', MAX.manifest, signal), m = readManifest(text);
    if (!m || m.race !== race) throw new Error('the site does not keep that version');
    this._sameEdition(m);
    if (this.state.bad.includes(m.sha)) throw new Error(`${m.sha.slice(0, 7)} does not work on this device`);
    if (m.contract > CONTRACT) return 'store';
    this.state.kept = null;             // one at a time
    await this._bring(m, folder, true, onProgress, signal);
    this._write(m.sha + '.json', text);
    const got = this._open(m.sha);
    if (!got) throw new Error('not complete after all');
    this.state.kept = { sha: m.sha, race, started: false };
    this._save();
    this.coming = got;
    this.log(`versions: ${m.sha.slice(0, 7)}, kept for store builds, is ready`);
    return 'ready';
  }

  /** Fetch every file of `m` that is not here yet from the site's `folder`. */
  async _bring(m, folder, online, onProgress, signal) {
    const need = [...m.files].filter(([, f]) => !this._have(f)), rank = ([p]) => (!MEDIA.test(p) ? 0 : this._standIn(p) ? 2 : 1);
    const list = [...new Map(need.map(e => [e[1][0], e])).values()].sort((a, b) => rank(a) - rank(b)).filter(e => !online || rank(e) < 2);
    const total = list.reduce((n, [, f]) => n + f[1], 0);
    this.log(`versions: ${m.sha.slice(0, 7)} on the site, ${list.length} files, ${total} bytes to fetch`);
    this._clean(m);
    fs.mkdirSync(path.join(this.dir, 'f'), { recursive: true });
    let done = 0, trouble = null;
    onProgress(0, total);
    // one file that cannot be had ends them all, and this waits until they have ended: nothing may go on downloading
    // that a race could not stop
    const halt = new AbortController(), either = AbortSignal.any([signal, halt.signal]);
    const worker = async () => {
      try { for (let e; !trouble && (e = list.shift());) { await this._fetchFile(folder, e, either); done += e[1][1]; onProgress(done, total); } } catch (e) { trouble ??= e; halt.abort(); }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    signal.throwIfAborted();
    if (trouble) throw trouble;
  }

  async _fetchFile(folder, [p, [hash, size]], signal) {
    for (let n = 1; ; n++) {
      try {
        const data = await this._get(`${folder}${p}?v=${hash.slice(0, 12)}`, size, signal);
        if (data.length !== size || createHash('sha256').update(data).digest('hex') !== hash) throw new Error(`${p} is not the file that was promised`);
        await this._keep(hash, data);
        return;
      } catch (e) {
        if (signal.aborted || n >= FILE_TRIES || e.code === 'ENOSPC') throw e;
        await new Promise(r => setTimeout(r, 500 * n));
      }
    }
  }
  /** One file from the site: 200, from the address asked for, and never more than `max` bytes. */
  async _get(p, max, signal) {
    const quiet = new AbortController();
    let timer = null;
    const heard = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(new Error(`${p}: nothing for ${QUIET_MS / 1000} s`)), QUIET_MS); };
    heard();
    try {
      const res = await this.fetch(`${this.origin}/${p}`, { cache: 'no-store', redirect: 'error', credentials: 'omit', signal: AbortSignal.any([signal, quiet.signal, AbortSignal.timeout(FILE_MS)]) });
      if (res.status !== 200) throw new Error(`${p}: HTTP ${res.status}`);
      const parts = []; let n = 0;
      for await (const part of res.body) { heard(); n += part.length; if (n > max) throw new Error(`${p} is too big`); parts.push(part); }
      return Buffer.concat(parts);
    } finally { clearTimeout(timer); }
  }

  /** A downloaded file, written whole or not at all, and not on the thread that handles the window: there may be hundreds. */
  async _keep(hash, data) {
    const to = path.join(this.dir, 'f', hash), part = `${to}.part`;
    try {
      await fs.promises.writeFile(part, data, { flush: true });
      for (let n = 0; ; n++) {
        try { return await fs.promises.rename(part, to); } catch (e) { if (n >= RETRY_MS.length || !BUSY.has(e.code)) throw e; }
        await new Promise(r => setTimeout(r, RETRY_MS[n]));
      }
    } catch (e) { await fs.promises.rm(part, { force: true }).catch(() => {}); throw e; }
  }
  /** Written whole or not at all. */
  _write(name, data) {
    const to = path.join(this.dir, name), part = `${to}.part`;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    // Windows: a virus scanner often holds a file for a moment right after a write
    try { fs.writeFileSync(part, data, { flush: true }); retry(() => fs.renameSync(part, to), code => BUSY.has(code)); } catch (e) { try { fs.rmSync(part, { force: true }); } catch { /* best effort */ } throw e; }
  }
  _save() {
    try { this._write('state.json', JSON.stringify({ v: 1, shipped: this.shipped.sha, ...this.state })); } catch (e) { this.log('versions: state not written:', String(e)); }
  }
  /** Remove every file that no version worth keeping uses. */
  _clean(coming = null) {
    const keep = new Set(), names = new Set(['state.json', 'f']);
    const use = m => { if (m?.files) for (const [hash] of m.files.values()) keep.add(hash); };
    use(coming); if (this.running.downloaded) { use(this.running); names.add(this.running.sha + '.json'); }
    for (const v of [this.state.next, this.state.good, this.state.kept]) if (v) { names.add(v.sha + '.json'); use(this._list(v.sha)); }
    try {
      for (const n of fs.readdirSync(this.dir)) if (!names.has(n)) fs.rmSync(path.join(this.dir, n), { recursive: true, force: true });
      for (const n of fs.readdirSync(path.join(this.dir, 'f'))) if (!keep.has(n)) fs.rmSync(path.join(this.dir, 'f', n), { force: true });
    } catch { /* nothing there yet */ }
  }
}

module.exports = { GameVersions, readManifest, keptRace, CONTRACT };
