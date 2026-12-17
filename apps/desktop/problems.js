'use strict';
/* What went wrong outside the page, kept on disk until it has reached the server (docs/problems.md, "From the apps"): how
   the page's process ended, every reload the app decided on, a part of Chromium that ended, a fault in the app's own code,
   and how the run before this one ended.
   The next page gets the list with its snapshot (BKShell.problems), sends it with the play statistics, and answers
   problems.taken. What no page has taken after WAIT_MS, because none came up, goes from here. The player's switch for
   statistics holds: the page says problems.sharing, and while it is off nothing is kept and nothing is sent.
   It also keeps a copy of the page's own trail (src/core/flight.js): Chromium writes localStorage to the disk seconds later,
   so a trail that is only there is lost with the app.
   Plain Node: the Electron parts are passed in, so the tests run it without Electron. */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const MOST = 20, WAIT_MS = 45000, TRAIL = 32768;
const build = s => typeof s === 'string' && /^[0-9a-f]{7,64}$/.test(s) ? s : undefined;

// Only game state, never the visit, link, name, or a copy of a free-form error. Freeze it with each report,
// since the new page can write its own trail or even run a different version before this one gets a reply.
function snapshot(text) {
  let t;
  try { t = JSON.parse(text); } catch { return {}; }
  if (!t || !t.v) return {};
  const result = { build: build(t.v.build) };
  if (typeof t.v.app_version === 'string' && /^\d+(?:\.\d+){1,3}$/.test(t.v.app_version)) result.app_version = t.v.app_version;
  if (['starting', 'title', 'menu', 'online', 'building', 'grid', 'racing', 'results'].includes(t.doing)) result.doing = t.doing;
  if (['track', 'scenery', 'karts', 'shaders'].includes(t.step)) result.step = t.step;
  if (result.doing !== 'menu' && typeof t.track === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(t.track)) result.track = t.track;
  if (t.online === true) result.online = true;
  for (const k of ['mem', 'most']) if (t[k]) {
    result[k] = {};
    for (const n of ['geometries', 'textures', 'shaders', 'heap']) if (Number.isFinite(t[k][n])) result[k][n] = t[k][n];
  }
  return result;
}

function problem(kind, d) {
  const p = {};
  if (d.by === 'app' || d.by === 'render_process') p.by = d.by;
  if (d.away === true) p.away = true;
  if (d.sure === 'likely') p.sure = 'likely';
  if (Number.isInteger(d.code)) p.code = d.code;
  if (/^(?:abnormal-exit|killed|crashed|oom|launch-failed|integrity-failure|memory-eviction)$/.test(d.reason)) p.reason = d.reason;
  if (['race', 'main', 'title', 'online', 'results'].includes(d.screen)) p.screen = d.screen;
  if (build(d.ran)) p.ran = p.build = d.ran;
  if (['shipped', 'downloaded', 'kept'].includes(d.copy)) p.copy = d.copy;
  const message = String(d.message || '');
  if (kind === 'app_crash') {
    p.message = /^(?:Type|Range|Syntax|Reference|URI|Eval|Aggregate)?Error$/.test(message) ? message : 'Error';
    const stack = String(d.stack || '').split('\n').filter(line => /^app\/[\w-]+\.js:\d+:\d+$/.test(line)).slice(0, 30);
    if (stack.length) { p.stack = stack.join('\n'); p.top = stack[0]; }
  } else if (kind === 'part_gone') {
    p.message = /^(?:GPU|Utility|Zygote|Sandbox helper|Pepper Plugin|Pepper Plugin Broker) (?:abnormal-exit|killed|crashed|oom|launch-failed|integrity-failure|memory-eviction)$/.test(message) ? message : 'Child process ended';
  } else if (kind === 'start_failed') {
    p.message = /^(?:load failed -?\d+|no app\.boot in 10 s|no app\.ready in 60 s)$/.test(message) ? message
      : message.startsWith('app.bootFailed module') ? 'Module failed' : 'Game failed to start';
  }
  return p;
}

class ProblemLog {
  /** `server`: its address, or '' to send nothing from here. `facts()`: what this app is, for a report that goes without a page. */
  constructor({ dir, server, facts = () => ({}), fetch, log = () => {}, timers = { setTimeout, clearTimeout }, now = Date.now }) {
    Object.assign(this, { server, facts, fetch, log, timers, now });
    this.file = path.join(dir, 'problems.json'); this.run = path.join(dir, 'run.json'); this.trailFile = path.join(dir, 'trail.txt');
    const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
    const saved = read(this.file), last = read(this.run);
    this.sharing = saved?.sharing !== false;
    this.pending = this.sharing && Array.isArray(saved?.list) ? saved.list.filter(p => p && typeof p.id === 'string' && typeof p.kind === 'string').slice(-MOST) : [];
    this._t = null; this._sending = false; this._trail = '';
    /** The trail of a page that did not end as it should, for the next page. */
    this.lastTrail = null;
    try { if (this.sharing) this.lastTrail = fs.readFileSync(this.trailFile, 'utf8') || null; } catch { /* none */ }
    // a run that was going and never said that it ended: the app crashed, or somebody ended it by force, or the computer went off
    if (this.sharing && last?.state === 'on') this.note('page_ended', last.page ? { by: 'app', sure: 'likely' } : { by: 'app', away: true }, null);
  }
  /** The run goes on (`page`: the game can be seen), or has ended as it should. */
  state(state, page = true) { if (this.sharing) this._write(this.run, { state, page, at: this.now() }); }
  _write(file, data) { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.new', JSON.stringify(data)); fs.renameSync(file + '.new', file); } catch (e) { this.log('problems: could not write', e.code); } }
  _save() { this._write(this.file, { sharing: this.sharing, list: this.pending }); }

  /** The page's trail as it is now; '' when the page ends as it should. */
  trail(text) {
    if (typeof text !== 'string' || text.length > TRAIL || (!this.sharing && text)) return;
    this._trail = text; this.lastTrail = null;
    try { fs.writeFileSync(this.trailFile, text); } catch { /* the page has its own */ }
  }
  /** The page's process ended. `away`: nobody could see it. */
  pageEnded(details) { this.lastTrail = this._trail || null; this._trail = ''; this.note('page_ended', details); }

  note(kind, details = {}, at = this.now()) {
    if (!this.sharing) return;
    const p = problem(kind, details);
    if (kind === 'page_ended' || kind === 'app_crash') Object.assign(p, snapshot(this._trail || this.lastTrail));
    this.log('problem:', kind, p.message || p.by || '');
    this.pending = [...this.pending, { ...p, id: randomUUID(), kind, ...(at && { at }) }].slice(-MOST);
    this._save(); this.wait();
  }
  /** A fault in the app's own code. */
  fault(e) {
    if (!this.sharing) return;
    const stack = [];
    // Keep locations in our installed code. Even a built-in filesystem error can contain the user's home directory.
    for (const line of String(e?.stack || '').split('\n')) {
      const file = line.split(__dirname + path.sep)[1];
      const m = file && /^([\w-]+\.js:\d+:\d+)\)?$/.exec(file);
      if (m) stack.push('app/' + m[1]);
    }
    this.note('app_crash', { message: e?.name, stack: stack.join('\n') });
  }
  taken(ids) {
    if (!Array.isArray(ids)) return;
    const left = this.pending.filter(p => !ids.includes(p.id));
    if (left.length !== this.pending.length) { this.pending = left; this._save(); }
  }
  share(on) {
    if (typeof on !== 'boolean' || on === this.sharing) return;
    this.sharing = on;
    if (!on) {
      this.pending = []; this.trail(''); this._write(this.run, { state: 'ended' });
      if (this._t) this.timers.clearTimeout(this._t);
      this._t = null;
    } else this.state('on');
    this._save();
  }

  /** Give a page its time to take them; then they go from here. */
  wait() {
    if (this.sharing && !this._t && this.pending.length) this._t = this.timers.setTimeout(() => { this._t = null; this.send(); }, WAIT_MS);
  }
  async send() {
    if (!this.server || !this.sharing || this._sending || !this.pending.length) return;
    this._sending = true;
    try {
      const due = this.pending, facts = await this.facts();
      // One bounded request per record. Never acknowledge its neighbours, or discard a failed request on 413.
      for (const { id, kind, at, ...p } of due) {
        if (!this.sharing || !this.pending.some(item => item.id === id)) continue;
        if (p.away) { this.taken([id]); continue; }
        const sent = this.now(), ended = kind === 'page_ended';
        const app = { ...facts, build: p.build || facts.build, version: p.app_version || facts.version };
        const item = { id, n: ended ? 'crash' : 'app_problem', t: at || sent, p: ended ? { sure: 'certain', doing: 'starting', ...p } : { kind, ...p } };
        const r = await this.fetch(this.server + '/api/problem', { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ sent, app, list: [item] }) });
        if (r.ok) this.taken([id]);
        else if (r.status >= 500 || r.status === 429) break;
      }
    } catch { /* offline, retry later */ }
    finally { this._sending = false; this.wait(); }
  }
}

module.exports = { ProblemLog, MOST, WAIT_MS };
