/* Game services: achievements, Time Trial leaderboards, and what the player is doing (architecture 3.6.12 and 7).
   Only inside an app (P.native) is anything checked or recorded, whether or not the app offers a game service yet,
   so what a player earns in any app is kept for the day its service arrives. There an achievement is recorded in
   the save as a numeric stats key, 'ach:<id>' = when it was earned, and each racer finished with as 'racer:<id>' = how many
   races, and each track where the player beat their own ghost as 'ghost:<id>' = how often; numeric stats survive every
   copy of the game and every merge (architecture D2g). The app hears of each
   recorded achievement once per page load, only when it offers a game service ('services' and its sub-capability) that
   says the player is signed in; it keeps its own list, so hearing again does no harm. It hears of every finished Time
   Trial at 150cc, signed in or not: a friend's challenge counts each try, the board keeps the best of them, and the app
   keeps a time until somebody is signed in.
   A leaderboard only ever hears of a race finished in this page load, never of a time already in the save.
   In a browser every method here does nothing: the save gains no keys and nothing is sent. */
import { shell, has, request, notify, on } from './bridge.js';
import { CHECKS, PROGRESS, Counters, beatGhost } from './achievements.js';
import { ACHIEVEMENTS, ACHIEVEMENT_BY_ID, LEADERBOARD_CC, boardId, TRIAL_FLOOR_MS } from '../content/achievements.js';
import P from './platform.js';
import { track } from '../core/tally.js';

const ACH = 'ach:', RACER = 'racer:', GHOST = 'ghost:';
const SAVE_ROWS = ACHIEVEMENTS.filter(a => a.src === 'save').map(a => a.id);
/* the race rows checked from one race's counters; challenge_beaten has no check here: the results screen's verdict
   records it (challengeBeaten below, from src/ui/menus.js) */
const RACE_ROWS = ACHIEVEMENTS.filter(a => a.src === 'race' && CHECKS[a.id]).map(a => a.id);
const ONLINE_ROWS = ACHIEVEMENTS.filter(a => a.src === 'online').map(a => a.id);
/* screens that belong to one way of playing: the app hears which (app.state mode). A new screen in a flow
   (src/ui/menus.js) belongs in this list too, or its app.state has no mode. */
const FLOW_SCREENS = new Set(['players', 'privateRoom', 'lineup', 'privateInputs', 'privatePlayer', 'privateName', 'privateScreens', 'localName', 'join', 'phones', 'racers', 'setup', 'cups', 'tracks', 'flick', 'results', 'cupResults']);
const FLOW_MODE = { gp: 'grandprix', vs: 'quick', timetrial: 'timetrial', online: 'online' };

/** One per game (app.services, P.services). */
export class Services {
  constructor(app) {
    this.app = app;
    this.native = !!shell && P.native;   // inside an app: record (sending also needs its game service)
    this.kind = null; this.signedIn = false; this.alias = null; this.challenges = false;
    this.sent = new Set();          // achievements the app has heard of in this page load
    this.told = new Map();          // id -> the last progress percent the app heard
    this.raceCache = null;          // the app.state object for the race on screen (handed over every frame)
    if (!this.native || !has('services')) return;
    let changed = false;
    on('services.changed', d => { changed = true; this._status(d); });
    request('services.status', {}).then(r => { if (!changed && r.ok) this._status(r.value); });
  }

  /* ---------- the game service ---------- */

  /** { kind, signedIn, alias } as the app last said. */
  status() { return { kind: this.kind, signedIn: this.signedIn, alias: this.alias }; }
  _status(d) {
    if (!d || typeof d !== 'object') return;
    const multi = P.multiplayerRestricted, names = P.communicationRestricted;
    if (typeof d.multiplayerRestricted === 'boolean') P.multiplayerRestricted = d.multiplayerRestricted;
    if (typeof d.communicationRestricted === 'boolean') P.communicationRestricted = d.communicationRestricted;
    if (multi !== P.multiplayerRestricted || names !== P.communicationRestricted) this.app.restrictionsChanged?.();
    if (typeof d.kind === 'string') this.kind = d.kind;
    this.alias = typeof d.alias === 'string' ? d.alias : null;
    this.challenges = d.challenges === true;
    this.challengeBoards = Array.isArray(d.challengeBoards) ? new Set(d.challengeBoards) : null;
    const was = this.signedIn;
    this.signedIn = d.signedIn === true;
    document.documentElement.toggleAttribute('data-game-center', this._can('services.dashboard'));   // the menus' button (Menus._gameCenter)
    // signed out: whoever signs in next (another player, perhaps) hears of everything again
    if (was && !this.signedIn) { this.sent.clear(); this.told.clear(); }
    if (this.signedIn && !was) this._report();   // everything recorded so far, once
  }
  _can(cap) { return this.native && this.signedIn && has('services') && has(cap); }
  /** Open the service's own screen: 'dashboard', 'achievements', or 'leaderboard' (with a board id). True if the app accepted the request. */
  async show(view = 'dashboard', board) {
    if (!this.native || !has('services')) return false;
    const friends = view === 'playTogether' || view === 'addFriends';
    const args = { view: friends || ['dashboard', 'achievements', 'leaderboard'].includes(view) ? view : 'dashboard' }, tell = this._asked(args.view);
    if (friends && P.multiplayerRestricted) return tell(null, 'restricted');
    if (friends && !this._can('services.friends')) return tell(null, 'unavailable');
    if (args.view !== 'leaderboard') return tell(await request('services.show', args));
    if (board) args.board = String(board);
    // The system dashboard takes over the screen. Keep the local times usable when we know it can't open.
    const app = this.app, screen = app.menus.screen;
    this.clearBoardNote?.();
    const result = navigator.onLine === false ? null : await request('services.show', args);
    if (tell(result, 'offline')) return true;
    if (screen && screen === app.menus.screen) {
      const offline = !result || result.error?.message === 'offline';
      this.clearBoardNote = app.menuNotice(offline ? 'Connect to the internet to see leaderboards.' : 'Leaderboard unavailable. Try again.');
    }
    return false;
  }
  /** The board of a track at a class ('tt150_<track>'), when its times can be seen now; else null. */
  boardOf(trackId, cc = LEADERBOARD_CC) { return this._can('services.leaderboards') && cc === LEADERBOARD_CC && Number.isFinite(TRIAL_FLOOR_MS[trackId]) ? boardId(trackId) : null; }
  /** Can friends be challenged to beat a time on a board? */
  canChallenge(board) { return this.challenges && this._can('services.challenges') && (!this.challengeBoards || this.challengeBoards.has(board)); }
  /** Open the service's own screen to challenge friends on a board. True if it opened. */
  async challenge(board) {
    if (!this.canChallenge(board)) return false;
    const tell = this._asked('challenge');
    return tell(await request('services.challenge', { board: String(board) }));
  }
  /** One of the service's own screens is asked for: the returned function tells the tally how that went (`r`, the app's
      answer, or null and why it was not asked), and whether it opened. */
  _asked(view) {
    const from = this.app.menus?.screen?.spec.name;
    return (r, why) => {
      const ok = r?.ok === true, { code, message } = r?.error || {};
      track('gamecenter_open', { view, from, ok, why: ok ? undefined : r ? (message === 'offline' || message === 'timeout' ? message : code) : why });
      return ok;
    };
  }

  /* ---------- the save ---------- */

  get _data() { return this.app?.save?.data; }
  /** Is this achievement recorded in the save? */
  has(id) { return this._data?.stats?.[ACH + id] > 0; }
  /** Record achievements that are newly earned; the app hears of each. True if the save changed (the caller writes). */
  _record(ids) {
    const st = this._data?.stats;
    if (!st) return false;
    let changed = false;
    for (const id of ids) {
      if (!ACHIEVEMENT_BY_ID[id] || st[ACH + id] > 0) continue;
      st[ACH + id] = Date.now(); changed = true;
    }
    if (changed) this._report();
    return changed;
  }
  /** Tell the app every recorded achievement it has not heard of in this page load, and the counting ones' progress. */
  _report() {
    const d = this._data;
    if (!d || !this._can('services.achievements')) return;
    for (const a of ACHIEVEMENTS) {
      if (this.has(a.id)) {
        if (!this.sent.has(a.id)) { this.sent.add(a.id); notify('achievement.unlock', { id: a.id }); }
      } else if (a.progress && PROGRESS[a.id]) {
        const percent = Math.floor(PROGRESS[a.id](d) * 100);
        if (percent > 0 && percent < 100 && this.told.get(a.id) !== percent) { this.told.set(a.id, percent); notify('achievement.progress', { id: a.id, percent }); }
      }
    }
  }
  /** The save-only rows, against the save as it is now. True if the save changed (the caller writes). */
  _saveRows() {
    const d = this._data;
    return d ? this._record(SAVE_ROWS.filter(id => { try { return CHECKS[id](d); } catch { return false; } })) : false;
  }
  /** Check the save and write it if anything was earned (at boot, after progress came in from a browser or the app). */
  saveCheck() {
    if (!this.native) return;
    if (this._saveRows()) this.app.save.write();
    else this._report();
  }
  /** At boot: what the save has already earned. */
  bootCheck() {
    if (!this.native) return;
    this.saveCheck();
    P.on('saveChanged', () => this.saveCheck());   // the app's copy of the save merged in (another copy of the game played)
  }

  /* ---------- races ---------- */

  /** A race is starting: its counters, or null when nothing is checked (a browser, the title's attract race, an
      autopilot, or nobody on this screen driving). RaceSession hands them every event. */
  raceStart(session) {
    const cfg = session.config;
    if (!this.native || cfg.quiet || cfg.auto || !session.race.players.length) return null;
    return new Counters(session);
  }
  /** The race-only rows for each local kart, from its counters and its line in the results (none if it was left). */
  _raceRows(counters, rows = []) {
    if (!counters || counters.ended) return [];
    counters.ended = true;
    const d = this._data, got = [];
    for (const kart of counters.session.race.players) {
      const run = counters.run(kart, rows.find(r => r.kart === kart) || null);
      for (const id of RACE_ROWS) { try { if (CHECKS[id](d, run)) got.push(id); } catch { /* a check's own problem */ } }
    }
    return got;
  }
  /** A race was left before its results (quit, restart, or the page moved on): what its events earned still counts. */
  raceLeft(counters) {
    this.raceCache = null;   // the race is gone: let it go
    if (!this.native || !counters || counters.ended) return;
    if (this._record(this._raceRows(counters))) this.app.save.write();
  }
  /** A local race finished (App._finishRace, before it writes the save): the racers finished with, every check, and a
      Time Trial's time for the leaderboard. */
  raceDone(session, results) {
    this.raceCache = null;
    if (!this.native) return;
    const cfg = session.config, d = this._data, counters = session.ach;
    if (!counters || !d) return;   // not checked: the attract race, an autopilot
    for (const r of results) if (r.isPlayer && !r.estimated) d.stats[RACER + r.racer.id] = (d.stats[RACER + r.racer.id] || 0) + 1;
    if (cfg.mode === 'timetrial' && !counters.ended) for (const kart of counters.session.race.players)
      if (beatGhost(counters.run(kart, results.find(r => r.kart === kart) || null))) d.stats[GHOST + cfg.trackId] = (d.stats[GHOST + cfg.trackId] || 0) + 1;
    this._record(this._raceRows(counters, results));
    this._saveRows();
    // the leaderboard: a Time Trial at its class, finished just now on this screen, and not faster than anyone could drive
    const floor = TRIAL_FLOOR_MS[cfg.trackId];
    if (cfg.mode === 'timetrial' && (cfg.cc || 150) === LEADERBOARD_CC && Number.isFinite(floor) && has('services') && has('services.leaderboards')) {
      const value = Math.round(Math.min(...results.filter(r => r.isPlayer && !r.estimated && Number.isFinite(r.time)).map(r => r.time)) * 1000);
      if (Number.isFinite(value) && value >= floor) notify('leaderboard.submit', { board: boardId(cfg.trackId), value });
    }
  }
  /** A cup finished (App.gpNext, after the trophy is recorded). */
  cupDone() { this.saveCheck(); }
  /** The results screen said a friend's challenge was beaten. */
  challengeBeaten() {
    if (this.native && this._record(['challenge_beaten'])) this.app.save.write();
  }
  /** An online race reached its results (online.js raceDone): `mine` is this device's lines (one per player on this
      screen), `room` the room. */
  onlineDone(session, mine = [], room) {
    this.raceCache = null;
    if (!this.native) return;
    const counters = session?.ach, d = this._data;
    if (!counters || !d) return;
    const lines = Array.isArray(mine) ? mine : mine ? [mine] : [], rows = [], ids = [];
    for (const line of lines) {
      const k = session.race.karts[line.slot], own = k && session.race.players.includes(k) ? k : null;
      if (own) rows.push({ kart: own, rank: line.rank, time: line.time, estimated: !!line.estimated });
      const run = { online: true, public: !!room?.public, finished: !line.estimated && Number.isFinite(line.time), rank: line.rank, after: line.after };
      for (const id of ONLINE_ROWS) { try { if (CHECKS[id](d, run)) ids.push(id); } catch { /* a check's own problem */ } }
      // a racer finished with online counts as one finished with offline (Diversified Portfolio)
      if (run.finished && own) d.stats[RACER + own.racer.id] = (d.stats[RACER + own.racer.id] || 0) + 1;
    }
    ids.push(...this._raceRows(counters, rows));
    const recorded = this._record(ids), more = this._saveRows();
    if (recorded || more || lines.length) this.app.save.write();
  }

  /* ---------- what the player is doing (app.state, architecture 7.3) ---------- */

  /** The app.state for a menu screen: the screen, the way of playing it belongs to, and the online room. */
  state(screen, scanning = false) {
    const out = { screen }, mode = this._mode(screen);
    if (mode) out.mode = mode;
    if (screen === 'onlineJoin') out.scanning = scanning;
    if (mode === 'online') { const room = this._room(); if (room) out.room = room; }
    return out;
  }
  /** The app.state while a race is on screen: the same object for as long as nothing in it changes (P.state skips it). */
  raceState() {
    const A = this.app, s = A.session, room = s?.net ? A.online?.room || null : null, c = this.raceCache;
    if (c && c.session === s && c.room === room) return c.state;
    this.raceCache = { session: s, room, state: this.state('race') };
    return this.raceCache.state;
  }
  /** Send app.state again for what is on screen now (the online room changed under the same screen). */
  refreshState() {
    if (!this.native) return;
    const A = this.app, name = A.menus?.screen?.spec.name;
    if (A.session && !A.attract && !A.menus.visible) { P.state(this.raceState()); P.backHandling(true); }
    else if (name) { P.state(this.state(name, !!A.menus.screen.isScanning?.())); P.backHandling(name !== 'title'); }
  }
  _mode(screen) {
    const A = this.app, s = A.session && !A.attract ? A.session : null;
    if (s) return s.net ? 'online' : A.gp ? 'grandprix' : s.config.mode === 'timetrial' ? 'timetrial' : 'quick';
    if (screen.startsWith('online') || A.online?.room?.unified) return 'online';
    return FLOW_SCREENS.has(screen) ? FLOW_MODE[A.flow?.mode] : undefined;
  }
  /** The server accounts for room limits, reserved karts, and display-only devices. */
  _room() {
    const o = this.app.online, room = o?.room;
    if (!room || !o.mine?.(room)) return null;
    const joinable = !room.public && Array.isArray(room.members) && !(room.full ?? (room.members.length >= (room.capacity || 8)));
    return joinable ? { joinable, code: String(room.code) } : { joinable };
  }
}
