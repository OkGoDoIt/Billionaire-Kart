/* After the line. A local player who has finished keeps their screen while the others race: their kart drives
   itself (Race._cruise) and the camera circles it for the finish. Online, with other people still out there, the
   screen then watches them: a chase camera on one of them, a card saying who it is, and a board of every human's
   race. Left and right (or the card's arrows, or a row on the board) switch who is on screen. Offline, the other
   players are already on screen in their own panes, so the camera stays on your kart.
   Someone watching from the start or joining mid-race gets the same controls without a kart of their own. */
import { WatchPanel } from '../ui/watch.js';
import { feedLine } from '../ui/symbols.js';

const CELEBRATE = 3.6;   // seconds on your own finish before the camera goes to watch the others
const THEIRS = 3.4;      // seconds on someone else's finish before moving on to whoever is still racing
const GRACE_SHOWN = 120; // the wait for the results shows once it is this short (seconds)

export class AfterFinish {
  constructor(session) {
    this.s = session;
    const race = session.race;
    this.online = !!session.net;
    // A display without its own driver is still showing the assigned cameras. A spectator
    // panel must not take over the first person's view, or switch to a kart already on screen.
    const visible = session.net?.room?.unified ? session.panes : race.players;
    this.remote = (race.humans || []).filter(k => !visible.includes(k));
    this.humans = race.humans || race.players;
    this.panes = visible.map((k, i) => ({ k, i, t: 0, target: k, doneT: 0, manual: false, panel: null, seen: new Set() }));
    if (this.online && !this.panes.length && this.remote.length) {
      const p = { i: 0, k: null, target: null, doneT: 0 };
      p.panel = new WatchPanel(null, { parent: session.app.ui, onStep: d => this.step(0, d), onPick: k => this._aim(p, k, true) });
      this.panes.push(p);
    }
  }

  /** The remote humans still racing, best placed first, leaving out anyone another pane already shows when there is a choice. */
  _pick(p) {
    const open = this.remote.filter(k => !k.finished).sort((a, b) => a.rank - b.rank);
    if (!p.k) return open.find(k => !this.s.who(k).away) || open[0];
    const free = open.filter(k => !this.panes.some(q => q !== p && q.target === k));
    return free[0] || open[0] || null;
  }

  _aim(p, kart, manual) {
    const cam = this.s.view.cams[p.i];
    p.manual = manual; if (p.target === kart) return;
    p.target = kart; p.doneT = 0;
    if (!cam) return;
    cam.kart = kart; cam.mode = kart.finished ? 'orbit' : 'chase'; cam.t = 0; cam.snap();
    const hud = this.s.huds[p.i]; if (hud) hud.mapWatch = kart === p.k ? null : kart;
  }

  /** Left or right from a player's controls or the card's arrows: the next person in race order, yourself included. */
  step(i, dir) {
    const p = this.panes[i]; if (!p || (p.k && !p.k.finished) || !this.remote.length) return false;
    const ring = (p.k ? [p.k, ...this.remote] : [...this.remote]).sort((a, b) => a.rank - b.rank), at = ring.indexOf(p.target);
    this._aim(p, ring[(at + dir + ring.length) % ring.length], true);
    return true;
  }
  /** Which pane a device's left and right belong to. */
  paneFor(device) {
    const assign = this.s.app.input.assign || ['any'];
    const i = assign.findIndex(d => d === 'any' || d === device);
    return i >= 0 ? (this.s.playerPanes?.[i] ?? i) : this.panes.findIndex(p => !p.k || p.k.finished);
  }

  /** Wait for the first snapshots before picking the leading human. Hold a manual choice through overtakes. */
  _watch(p, dt) {
    const s = this.s, cam = s.view.cams[0];
    const hidden = !!(s.menuOpen || s.net.ended || s.net.late);
    if (p.panel.root.hidden !== hidden) p.panel.root.hidden = hidden;
    if (hidden) return;
    if (!p.target || (!p.manual && s.who(p.target).away)) this._aim(p, this._pick(p) || p.target || this.remote[0], false);
    if (p.target.finished) {
      if (cam.mode !== 'orbit') { cam.mode = 'orbit'; cam.t = 0; }
      p.doneT += dt;
      if (p.doneT > THEIRS) {
        const next = this._pick(p);
        if (next) this._aim(p, next, false);
      }
    }
    p.panel.render(this._state(p, true));
  }

  frame(dt) {
    const s = this.s;
    let boardShown = false;
    for (const p of this.panes) {
      if (!p.k) { this._watch(p, dt); continue; }
      const cam = s.view.cams[p.i], hud = s.huds[p.i];
      if (!p.k.finished || !cam) continue;
      p.t += dt;
      if (!p.after) { p.after = true; hud?.root.classList.add('hud-after'); if (p.k.isPlayer && p.k.playerIndex === s.touchIndex) s.touch?.root.classList.add('done'); }
      const t = p.target;
      if (t !== p.k && t.finished) p.doneT += dt;
      // who to show: your own finish first; then whoever is still racing; someone who just finished gets their moment
      if (p.t > CELEBRATE) {
        if (t === p.k) { if (!p.manual) { const next = this._pick(p); if (next) this._aim(p, next, false); } }
        else if (t.finished && p.doneT > THEIRS) { const next = this._pick(p); if (next || !p.manual) this._aim(p, next || p.k, false); }
      }
      if (cam.kart.finished && cam.mode !== 'orbit') { cam.mode = 'orbit'; cam.t = 0; }
      // the others' news, in this player's feed: each person who gets home
      for (const k of this.remote) if (k.finished && !p.seen.has(k)) { p.seen.add(k); if (p.t > 0.5) hud?.feed(feedLine('{name} finished', s.who(k)), 3200); }
      if (!this.online || !hud) continue;
      if (!p.panel) p.panel = new WatchPanel(hud, { onStep: d => this.step(p.i, d), onPick: k => this._aim(p, k, true) });
      const board = !boardShown; boardShown = true;
      p.panel.render(this._state(p, board));
    }
  }

  _state(p, board) {
    const race = this.s.race, laps = race.laps;
    const row = k => {
      const lap = Math.min(Math.max(k.lap, 1), laps);
      return { kart: k, who: this.s.boardWho(k), me: race.players.includes(k), finished: k.finished, rank: k.finished ? (k.finishRank || k.rank) : k.rank,
        lap, laps, prog: k.raceProgress, time: k.finished && !k.dnfEstimate ? k.finishTime : 0 };
    };
    const rows = this.humans.map(row).sort((a, b) => a.rank - b.rank);
    const target = rows.find(r => r.kart === p.target) || row(p.target);
    const net = this.s.net, until = net?.room?.until, left = until ? (until - net.conn.now()) / 1000 : null;
    // the card names who is on screen: it waits through your own finish, and shows yourself only when you chose to look
    if (this.s.view.blank) return { privateRace: true, target: null, rows, board, switchable: false, until: left != null && left >= 0 && left < GRACE_SHOWN ? left : null };   // a controller: its picture is on another screen
    return { privateRace: !!net?.room?.unified, target: this.remote.length && (p.target !== p.k || p.manual) ? target : null, rows, board, switchable: p.k ? this.remote.length > 0 : rows.length > 1, until: left != null && left >= 0 && left < GRACE_SHOWN ? left : null };
  }

  dispose() { for (const p of this.panes) p.panel?.dispose(); }
}
