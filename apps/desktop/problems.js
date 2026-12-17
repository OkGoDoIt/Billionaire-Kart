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

const MOST = 20, WAIT_MS = 45000, STACK = 4000, TRAIL = 32768;

class ProblemLog {
  /** `server`: its address, or '' to send nothing from here. `facts()`: what this app is, for a report that goes without a page. */
  constructor({ dir, server, facts = () => ({}), fetch, log = () => {}, timers = { setTimeout, clearTimeout }, now = Date.now }) {
    Object.assign(this, { server, facts, fetch, log, timers, now });
    this.file = path.join(dir, 'problems.json'); this.run = path.join(dir, 'run.json'); this.trailFile = path.join(dir, 'trail.txt');
    const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
    const saved = read(this.file), last = read(this.run);
    this.sharing = saved?.sharing !== false;
    this.pending = Array.isArray(saved?.list) ? saved.list.filter(p => p && typeof p.id === 'string' && typeof p.kind === 'string').slice(-MOST) : [];
    this._t = null; this._sending = false; this._trail = '';
    /** The trail of a page that did not end as it should, for the next page. */
    this.lastTrail = null;
    try { this.lastTrail = fs.readFileSync(this.trailFile, 'utf8') || null; } catch { /* none */ }
    // a run that was going and never said that it ended: the app crashed, or somebody ended it by force, or the computer went off
    if (last?.state === 'on') this.note('page_ended', last.page ? { by: 'app', sure: 'likely' } : { by: 'app', away: true }, null);
  }
  /** The run goes on (`page`: the game can be seen), or has ended as it should. */
  state(state, page = true) { this._write(this.run, { state, page, at: this.now() }); }
  _write(file, data) { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.new', JSON.stringify(data)); fs.renameSync(file + '.new', file); } catch (e) { this.log('problems: could not write', String(e)); } }
  _save() { this._write(this.file, { sharing: this.sharing, list: this.pending }); }

  /** The page's trail as it is now; '' when the page ends as it should. */
  trail(text) {
    if (typeof text !== 'string' || text.length > TRAIL || (!this.sharing && text)) return;
    this._trail = text; this.lastTrail = null;
    try { fs.writeFileSync(this.trailFile, text); } catch { /* the page has its own */ }
  }
  /** The page's process ended. `away`: nobody could see it. */
  pageEnded(details) { this.lastTrail = this._trail || this.lastTrail; this.note('page_ended', details); }

  note(kind, details = {}, at = this.now()) {
    if (!this.sharing) return;
    this.log('problem:', kind, details.message || details.by || '');
    this.pending = [...this.pending, { ...details, id: randomUUID(), kind, ...(at && { at }) }].slice(-MOST);
    this._save(); this.wait();
  }
  /** A fault in the app's own code. */
  fault(e) { this.note('app_crash', { message: String(e?.message || e).slice(0, 300), stack: String(e?.stack || '').replaceAll(__dirname, 'app').slice(0, STACK) }); }
  taken(ids) {
    if (!Array.isArray(ids)) return;
    const left = this.pending.filter(p => !ids.includes(p.id));
    if (left.length !== this.pending.length) { this.pending = left; this._save(); }
  }
  share(on) {
    if (typeof on !== 'boolean' || on === this.sharing) return;
    this.sharing = on; if (!on) { this.pending = []; this.trail(''); }
    this._save();
  }

  /** Give a page its time to take them; then they go from here. */
  wait() {
    if (this._t) this.timers.clearTimeout(this._t);
    this._t = this.pending.length ? this.timers.setTimeout(() => { this._t = null; this.send(); }, WAIT_MS) : null;
  }
  async send() {
    if (!this.server || !this.sharing || this._sending || !this.pending.length) return;
    this._sending = true;
    const sent = this.now(), ids = this.pending.map(p => p.id);
    const list = this.pending.filter(p => !p.away).map(({ id, kind, at, ...p }) => ({ id, t: at || sent,
      ...(kind === 'page_ended' ? { n: 'crash', p: { sure: 'certain', ...p, doing: 'starting' } } : { n: 'app_problem', p: { kind, ...p } }) }));   // (no page has come up since to tell of more)
    try {
      const r = list.length ? await this.fetch(this.server + '/api/problem', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ sent, app: await this.facts(), list }) }) : { ok: true };
      if (r.ok || r.status === 400 || r.status === 413) this.taken(ids);   // else they stay for the next launch
      this.log('problems: sent', list.length, 'without a page', r.status || '');
    } catch { /* offline: the next launch */ }
    this._sending = false;
  }
}

module.exports = { ProblemLog, MOST, WAIT_MS };
