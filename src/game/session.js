/* One race from grid to results: owns the sim, the scene, the HUDs, and the
   fixed-step loop that keeps physics independent of frame rate. */
import { t as translate, screenLabel } from '../i18n/index.js';
import { Race } from '../race/race.js';
import { AIDriver } from '../race/ai.js';
import { RaceView } from '../render/raceview.js';
import { NoView } from '../render/noview.js';
import { fieldHub, hubClearance } from '../render/splitlayout.js';
import { DrivingGuide, HintCard, HINTS, touchWords } from '../ui/driving-guide.js';
import { AfterFinish } from './afterfinish.js';
import { whoIs } from './who.js';
import { Hud, FieldBoard, itemIcon } from '../ui/hud.js';
import { feedLine } from '../ui/symbols.js';
import { TouchControls, PauseButton, isTouchDevice } from '../ui/touch.js';
import { ITEMS, HIT_LINES, isFundingBoost } from '../race/items.js';
import { getTrack, TRACK_BY_ID } from '../content/tracks.js';
import { RACERS, RACER_BY_ID, RIVAL_PASS, HIT_REPLY } from '../content/racers.js';
import { trialKey } from '../core/save.js';
import { GhostRecorder } from '../core/ghost.js';
import { makeRng } from '../core/util.js';
import { RouteCues } from './route-cues.js';
import { RaceTally } from './race-tally.js';
import { hasKeyboard, hasTouchScreen } from '../platform/device.js';
import { kartEffect } from '../platform/haptics.js';
import P from '../platform/platform.js';

/* Online, the stand-in that drives a kart while its player has the pause menu up keeps it in the race without
   making pausing pay: it holds to STAND_IN_PACE of the class's top speed and leaves the player's item alone.
   (Forza Motorsport's pause takeover runs at about 70% of race speed for the same reason.) */
const STAND_IN_PACE = 0.7;
function standIn(ai) {
  const inp = ai.think(STEP), k = ai.kart;
  return { ...inp, item: false, itemBack: false, throttle: k.speed > k.race.cls.top * STAND_IN_PACE ? 0 : inp.throttle, drift: false };
}

/* What a stand-in forgets between turns at the wheel. */
const FRESH = { bestProg: null, progT: 0, stuckT: 0, reverseT: 0, driftPlan: null, cut: null };

export const STEP = 1 / 60;
// Keep a slow foreground race in real time down to 4 fps. Bound catch-up after
// long interruptions, when replaying the last input for seconds would be unfair.
export const MAX_FRAME_TIME = 0.25;
const SCREEN_LATE = 4;      // seconds into the race that a controller waits for a screen which is still loading its picture
const SCREEN_GONE = 1500;   // ms without the other screen before a controller makes a picture of its own
const HINT_AGAIN = 2000, HINT_LASTS = 5000;   // ms: a hint on another screen is said again while it is up, and goes by itself if that stops
const SLOW_MO = 1.1;   // seconds of real time the finish slow motion takes to ease back to full speed

export class RaceSession {
  /**
   * config: { trackId, cc, laps?, players: [{ racerId, device }], level, seed?, mode?, auto?, intro? , grid?: [racerId...] }
   * Online: config.net = { conn, room, me, NetRace } (NetRace is the class from src/net/netrace.js, which the
   * caller loads with import(), so the offline game never fetches it). Track, field, grid, laps, and seed then
   * come from room.race; input is local to the racers on this device, independent of which views are drawn.
   * config.names and config.open say who drives which kart there (setPeople).
   */
  constructor(app, config) {
    this.app = app; this.config = config;
    if (config.net) this._onlineConfig(config);
    const def = this.def = TRACK_BY_ID[config.trackId], track = getTrack(config.trackId);
    const rng = makeRng(config.seed ?? (Date.now() & 0xffff));
    const humans = config.players.map(p => RACER_BY_ID[p.racerId]);
    const count = config.mode === 'timetrial' ? 0 : (config.fieldSize ?? 8) - humans.length;
    // rivals: an explicit grid (Grand Prix keeps the same field all cup) or a random draw
    const pool = config.grid ? config.grid.map(id => RACER_BY_ID[id]) : rng.shuffle(RACERS.filter(r => !humans.includes(r))).slice(0, count);
    // humans start at the back, like a first Grand Prix race
    // steering assist follows the saved option, except that time trials are never assisted
    // (as in Mario Kart, best times stay the player's own work)
    const entries = [...pool.map(racer => ({ racer, player: -1, level: config.level || 'normal' })), ...humans.map((racer, i) => ({ racer, player: i, autoTrick: config.players[i].autoTrick, assist: { steer: config.mode !== 'timetrial' && config.players[i].smartSteer ? 1 : 0 } }))];
    if (config.order) entries.sort((a, b) => config.order.indexOf(a.racer.id) - config.order.indexOf(b.racer.id));
    if (config.net) {
      const { conn, room, me, NetRace } = config.net, ro = NetRace.raceOptions(room, me, RACER_BY_ID, getTrack);
      for (const e of ro.entries) if (e.player >= 0 && config.players[e.player]) {
        const p = config.players[e.player]; e.autoTrick = p.autoTrick; e.assist = { steer: p.smartSteer ? 1 : 0 };
      }
      this.race = new Race(ro);
      this.net = new NetRace({ race: this.race, conn, room, me });   // also narrows race.players to this device's players
      conn.send({ t: 'loaded' });
    } else
    this.race = new Race({ track, cc: config.cc || 150, laps: config.laps, seed: (config.seed ?? 1) + 17, entries, mode: config.mode, countdown: config.countdown });
    this.trialBest = config.mode === 'timetrial' ? app.save?.bestFor(config.trackId, trialKey(config.cc || 150))?.race : null;
    // Additional cameras never grant control of a remote kart. Input, trophies, and haptics stay local.
    const panes = this.panes = this.net ? config.net.NetRace.screenSlots(this.net.room, this.net.me).map(s => this.race.karts[s.slot]) : this.race.players;
    // A phone can join between two local controllers. Its pane has no corresponding local input.
    this.playerPanes = this.race.players.map(k => panes.indexOf(k));
    if (this.net && panes.length && !this.net.room.public) {
      const { room, me, slots } = this.net;
      const screen = room.members?.find(m => m.id === me)?.screen;
      if (screen === me) this.net.shared = new Set(panes.filter(k => !k.isPlayer));
      else if (screen && (slots.some(s => s.member === screen) || room.members.some(m => m.id === screen && m.displayOnly))) this.sharedScreen = screen;
    }
    this.setPeople(config.names, config.open);
    const onEvent = (kind, e, k) => this._onEvent(kind, e, k);
    this._makeView = staged => new RaceView(app.gfx, this.race, def, { staged, players: panes, who: k => this.who(k), onEvent, tv: !!config.tv, trialBest: this.trialBest });
    // A phone that steers on another screen makes no picture of its own, flyover included, until it is asked for one.
    if (this.sharedScreen && P.display.using !== 'external' && this._otherScreen()?.connected) {
      this.view = new NoView(app.gfx, this.race, { players: panes, onEvent });
      config.intro = false;
    } else this.view = this._makeView(config.staged);
    if (this.sharedScreen) {
      this.backdrop = document.createElement('div');
      this.backdrop.className = 'ol-remote'; this.backdrop.hidden = !this.view.blank;
      app.ui.prepend(this.backdrop);
    }
    this.routeCues = def.routeCues?.length && this.race.players.length ? new RouteCues(this.race, def.routeCues,
      (sound, kart) => app.audio?.routeCue(sound, this.view.views[this.playerPanes[kart.playerIndex]].rect, panes.length),
    ) : null;
    if (config.players.length === 1 && !config.auto) app.input.phones?.limit(1);
    if (!config.quiet) app.input.assign = config.players.length === 1 && !this.net?.room.unified ? ['any'] : config.players.map(p => p.device);
    this.autopilots = config.auto ? this.race.players.map(k => new AIDriver(k, 'hard', makeRng(99))) : null;
    // HUD per player
    const n = panes.length;
    this.huds = panes.map((k, i) => new Hud(app.ui, this.race, k, this.view.views[i].rect, { compact: n > 2, showMap: true, trialBest: this.trialBest, who: k => this.who(k) }));
    // At the lights, match each pane to its portrait and control on the Players screen.
    // Only a controller that hides the road keeps this reminder during the race.
    this.showGrid = !!this.net?.room.unified;
    if (this.net && (n > 1 || this.showGrid)) for (const hud of this.huds) {
      const badge = document.createElement('span');
      if (n > 1) badge.className = 'ol-pane-name';
      if (this.showGrid) {
        const face = document.createElement('img');
        face.src = hud.kart.racer.portrait; face.alt = '';
        hud.gridBadge = badge;
        badge.classList.add('ol-grid-driver');
        badge.style.setProperty('--pc', this.who(hud.kart).color);
        badge.append(face);
        hud.root.classList.add('ol-grid');
      }
      hud.paneName = document.createElement('span');
      hud.paneName.textContent = this._paneName(hud.kart);
      badge.append(hud.paneName);
      this._screenHeading(hud, badge);
    }
    // Every driver shown here gets warnings and banners. Only local drivers have controls.
    this.hudOf = new Map(this.huds.map(h => [h.kart, h]));
    // three or four players share one field map and race clock, as in Mario Kart: on the board in the empty cell
    // when the grid leaves one (three on a two-by-two), otherwise small where the panes meet
    this.board = n >= 3 ? new FieldBoard(app.ui, this.race, k => this.boardWho(k), this.net?.room.unified ? panes : this.race.players) : null;
    // the split follows the window's shape, so the HUDs and the board move whenever it is laid out again
    this._lay = view => {
      const W = view.gfx.width, H = view.gfx.height;
      const hub = this.board && !view.spare.length ? fieldHub(view.split, W, H) : null;
      this.board?.setRect(view.spare[0] || null, hub);
      const clear = view.split ? hubClearance(view.split, W, H, hub) : [];
      // with the shared map up, the panes' own minimaps would repeat it; Thiel keeps his, where his special shows rivals' items
      this.huds.forEach((h, i) => { h.setRect(view.views[i].rect); h.setHub(clear[i], !!h.kart.sp?.seeItems); h.root.classList.toggle('hud-nomap', !!this.board && !h.kart.sp?.seeItems); });
    };
    this.view.onLayout = this._lay; this._lay(this.view);
    // One set of touch controls belongs to the person holding this screen, in whichever seat they joined.
    this.touch = null;
    this.refreshControls();
    const touchIndex = this.touchIndex;
    // Viewers on touch and desktop can open the menu to stop watching.
    this.watchPause = null;
    if (this.net && !this.race.players.length) {
      this.watchPause = new PauseButton(app.ui, () => app.pause?.());
      // A spare screen has full race HUDs. Keep pause beside the map, clear of the clock.
      if (n) this.watchPause.root.classList.remove('tc-watch');
      const away = () => this.watchPause.setAway(P.display.using === 'external');
      this.offDisplay = P.on('display', away); away();
    }
    this.guides = app.save && !config.auto ? this.race.players.map((k, i) => new DrivingGuide(this.hudOf.get(k), app.input, app.save, i === touchIndex ? this.touch : null)) : [];
    // The hints of a phone that steers here show where its driver looks: on this screen, in their own pane.
    if (this.net?.shared?.size) { this.sharedHints = new Map(); this.net.onHint = (kart, m) => this._sharedHint(kart, m); }
    if (this.sharedScreen && this.guides[0]) this.guides[0].elsewhere = (skill, c) => this._hintThere(skill, c);
    for (const c of this.view.cams) c.shakeScale = app.shake === false ? 0 : 1;
    // time trial: race your own best run, and record this one
    this.rec = null;
    if (config.mode === 'timetrial' && this.race.players.length === 1) {
      this.view.setGhost(app.save?.ghost(config.trackId, config.cc));
      this.rec = new GhostRecorder(this.race.players[0].racer.id);
    }
    this.after = new AfterFinish(this);
    // a race someone on this screen is driving is counted (not the title's attract race, a spectator's view, or an autopilot)
    this.tally = this.race.players.length && !config.quiet && !config.auto ? RaceTally.begin(this) : null;
    // inside an app, the same races are watched for achievements (src/platform/services.js); null in a browser
    this.ach = app.services?.raceStart(this) ?? null;
    if (!config.staged) this.view.prewarm();   // while the wipe still covers the screen (App#_stage does it in steps)
    this.acc = 0; this.phase = config.intro === false ? 'countdown' : 'intro'; this.paused = false; this.doneT = 0; this.reported = false;
    if (this.phase === 'intro') { this.view.startIntro(); for (const h of this.huds) h.setVisible(false); this.board?.setVisible(false); this.touch?.setVisible(false); app.audio?.event('introStart', def); }
    else if (!config.quiet) app.audio?.event('countdownStart', def);
  }

  refreshControls() {
    const { app, config } = this;
    if (this.touch) {
      this.touch.dispose();
      this.offDisplay?.();
      this.hudOf.get(this.race.players[this.touchIndex]).root.classList.remove('hud-touch');
      this.view.cams[this.playerPanes[this.touchIndex]].pullBack = 1;
      this.touch = null;
    }
    const touchIndex = this.touchIndex = config.quiet ? -1 : app.input.assign[0] === 'any' ? 0 : app.input.assign.indexOf('touch');
    if (touchIndex >= 0 && isTouchDevice() && !config.auto) {
      const S = app.save?.settings || {}, driver = this.race.players[touchIndex], hud = this.hudOf.get(driver);
      // Keep both touch zones inside their own pane. A guest’s view switch shares that pane
      // so its button stays above the pedal when switching between controls and the race.
      const controls = this.panes.length > 1 || this.sharedScreen ? hud.root : app.ui;
      this.touch = new TouchControls(controls, app.input, driver, { onPause: () => app.pause?.(), autoGo: !!S.autoGo, gasLeft: S.gasLeft, handling: S.touchHandling, flickReady: () => !!app.flickReady?.(), haptics: app.haptics, icon: itemIcon });
      this.view.cams[this.playerPanes[touchIndex]].pullBack = 1.24;
      // An external display has no touch controls of its own.
      const away = () => { const a = P.display.using === 'external'; this.touch?.setAway(a, P.display.handset); hud.root.classList.toggle('hud-touch', !a); this.applyDrivingSettings(); };
      this.offDisplay = P.on('display', away); away();
    } else app.input.touch.active = false;
    if (this.paused) this.touch?.setVisible(false);
    this.guides?.forEach((g, i) => { g.touch = i === touchIndex ? this.touch : null; });
  }

  /** Touch starts assisted, keyboards and controllers start unassisted. Each keeps the player's choice
      through pauses, restarts, and moves to and from an external display. */
  applyDrivingSettings() {
    const S = this.app.save?.settings || {};
    for (const kart of this.race.players) {
      const touch = this.touch && kart.playerIndex === this.touchIndex && P.display.touchAvailable;
      kart.autoTrick = touch ? !this.app.flickReady?.() : S.autoTrick;
      kart.assist.steer = this.config.mode !== 'timetrial' && (touch ? S.touchSteer !== false : S.smartSteer) ? 1 : 0;
    }
  }

  /** Who is at the wheel of each kart, for everything that names them. names (online): slot -> { name, color, away } of
      every person in the race; open: a race with strangers. Called again when somebody goes, comes back, or changes their name. */
  setPeople(names = null, open = false) {
    this.names = names; this.open = open;
    const race = { karts: this.race.karts, players: this.config.players, names, open, shared: !!this.net?.shared?.size || !!(this.net?.room.unified && this.panes.length > 1) };
    this.whos = new Map(race.karts.map(k => [k, whoIs(k, race)]));
    // Name tags on the road still show the person's name for the other panes.
    // The grid and boards identify this device's drivers in *input* order.
    if (this.net?.room.unified) {
      const local = this.race.players;
      this.seats = new Map(local.map((k, i) => [k, {
        ...this.who(k), first: local.length === 1 ? translate('You') : 'P' + (i + 1), second: translate(k.racer.name),
      }]));
    }
    for (const v of this.view?.karts || []) v.setWho(this.who(v.kart));
    for (const hud of this.huds || []) if (hud.paneName) hud.paneName.textContent = this._paneName(hud.kart);
    if (this.screenTarget) this.screenTarget.textContent = this._targetName();
  }
  who(k) { return this.whos.get(k); }
  boardWho(k) { return this.seats?.get(k) || this.who(k); }
  _paneName(k) {
    const { first, second } = this.boardWho(k);
    return this.seats && second ? first + ' · ' + second : first;
  }
  /** Whose racer talks: a computer driver's, and a friend's, under the friend's name. Not a stranger's, and not someone's on this screen. */
  _talks(k) { return !k.isPlayer && (!k.human || (!!this.names && !this.open)); }

  /** Online: the session's settings come from the room. */
  _onlineConfig(config) {
    const { room, me, conn } = config.net, rr = room.race, S = this.app.save?.settings || {};
    const mine = config.net.NetRace.localSlots(room, me);
    const keys = mine.map(s => room.members?.find(m => m.id === s.member)?.local || 'p1');
    const assigned = keys.map(key => room.unified ? config.net.devices?.get(key) : null);
    const local = (s, i) => {
      let device = assigned[i];
      if (mine.length === 1) device ||= 'any';
      else if (!device || device === 'any' || assigned.indexOf(device) !== i) {
        // If storage was lost across a reload, keep the surviving bindings and never
        // let one input drive two karts.
        const keyboards = hasKeyboard() && !assigned.includes('kb') ? ['kb1', 'kb2'] : [];
        const touch = hasTouchScreen() && P.display.touchAvailable ? ['touch'] : [];
        const pads = this.app.input?.pads?.() || [];
        assigned[i] = device = [...keyboards, ...touch, ...pads, 'pad0', 'pad1', 'pad2', 'pad3'].find(d => !assigned.includes(d));
      }
      return { racerId: s.racer, key: keys[i], device, autoTrick: !!S.autoTrick, smartSteer: !!S.smartSteer };
    };
    Object.assign(config, {
      trackId: rr.trackId, cc: room.rules?.cc || 150, laps: rr.laps, seed: rr.seed, level: room.rules?.level || 'normal', mode: 'race',
      intro: conn.now() < rr.startAt,
      players: config.players?.length === mine.length ? config.players : mine.map(local),
      tv: false,   // a spectator follows a person with the chase camera; the title uses the TV cameras
    });
  }

  /** Freeze the action briefly (one screen only: in split-screen a pause for one player would stall the others). Never online. */
  _hitStop(sec) { if (this.race.players.length === 1 && !this.net) this.hitStopT = Math.max(this.hitStopT || 0, sec); }
  /** Crossing the line: the race drops to a third of its speed for a beat and eases back (one screen only). Never online. */
  _slowMo() { if (this.race.players.length === 1 && !this.net) this.slowT = SLOW_MO; }

  skipIntro() { if (this.phase === 'intro') { this.view.intro.done = true; } }

  _rivalLine(hud, kart, special, lines, ms) {
    const racer = kart.racer, who = this.who(kart);
    const heard = hud.heardLines || (hud.heardLines = new Set());
    if (special && !heard.has(special)) {
      if (hud.talk(racer, special, ms, who)) heard.add(special);
    } else hud.talk(racer, lines[Math.floor(Math.random() * lines.length)], ms, who);
  }

  /** Split screen, first count: each player hears from the rival nearest them on the grid, a different rival for each
      player where the field allows, so every pane gets its own line from someone actually beside them. */
  _gridLines() {
    const rivals = this.race.karts.filter(k => this._talks(k)), taken = new Set();
    for (const [k, hud] of this.hudOf) {
      const near = rivals.filter(r => r !== k && !taken.has(r)).sort((a, b) => Math.hypot(a.x - k.x, a.z - k.z) - Math.hypot(b.x - k.x, b.z - k.z))[0];
      if (!near) continue;
      taken.add(near); hud.talk(near.racer, near.racer.quote, 3200, this.who(near));
    }
  }

  _onEvent(kind, e, kart) {
    if (this.config.quiet) return;   // The demo behind the menu has no race sounds or haptics.
    this.tally?.event(kind, e, kart);
    this.app.input.phones?.event(kind, e);
    this.ach?.event(kind, e, kart);
    const app = this.app, pick = list => list[Math.floor(Math.random() * list.length)];
    if (kind === 'kart') {
      const hud = this.hudOf.get(kart);
      if (hud) {
        hud.onKartEvent(e);
        if (e.type === 'lap' && app.online?.solo) app.online.soloStatus();
        // a track can have something to say as each lap starts (the reservoir at Datacenter Dash, for one)
        // overtaken: the one who just went by has a word, now and then
        if (e.type === 'rankDown' && this.race.time > 6 && !kart.finished && Math.random() < 0.45) { const passer = this.race.order[kart.rank - 2]; if (passer && this._talks(passer)) this._rivalLine(hud, passer, RIVAL_PASS[passer.racer.id]?.[kart.racer.id], passer.racer.barks.pass, 2600); }
        if (e.type === 'lap' && e.data > 1 && e.data <= this.race.laps && this.def.lapNotes?.[e.data - 2]) hud.feed(this.def.lapNotes[e.data - 2], 4200);
      }
      if (hud && kart.isPlayer) {
        const p = kart.playerIndex;
        if (app.haptics?.native) app.haptics.kart(p, e, kart);
        app.input.phones?.feel(p, kartEffect(e, kart, this.config.mode === 'timetrial'));
        const guide = !this.autopilots && this.guides[p];
        if (guide) {
          if (e.type === 'itemReady') guide.itemReady();
          if (e.type === 'itemUse') guide.learned('item');
          if (e.type === 'driftStart') guide.learned('drift');
          if (e.type === 'miniTurbo') guide.learned('release');
          if (e.type === 'trick' && !kart.autoTrick) guide.learned('trick');
        }
        if (e.type === 'finish') { app.input.stopRumble(p); this._slowMo(); }
        else if (!kart.finished) {
          if (e.type === 'hit') { const big = e.data.kind === 'tumble'; app.input.rumble(p, 1, big ? 1 : 0.8, big ? 520 : 380); this._hitStop(big ? 0.11 : e.data.kind === 'zap' ? 0.06 : 0.08); }
          else if (e.type === 'miniTurbo') app.input.rumble(p, 0.2 + e.data * 0.15, 0.5, 90 + e.data * 40, { right: 0.25 + e.data * 0.2 });
          else if (e.type === 'wall') app.input.rumble(p, Math.min(1, e.data.v / 14), 0.3, 140, { left: Math.min(1, e.data.v / 14) });
          else if (e.type === 'land' && e.data > 9) app.input.rumble(p, 0.5, 0.2, 110);
          else if (e.type === 'boost') app.input.rumble(p, 0.25, 0.6, 180, { right: 0.6 });
          else if (e.type === 'bump') app.input.rumble(p, 0.4, 0.3, 90);
          else if (e.type === 'driftTier' && e.data > 0) app.input.rumble(p, 0.1, 0.5, 70, { right: 0.15 + e.data * 0.1 });
        }
      }
      const heard = !this.menuOpen && this.routeCues?.kartEvent(e, kart);
      if (!heard) app.audio?.kartEvent(e, kart, !!hud && kart.isPlayer);
    } else {
      if (app.haptics?.native) app.haptics.race(e);
      app.input.phones?.feelRace(e);
      if (e.type === 'count') {
        for (const h of this.huds) h.countdown(e.data);
        // on the first count, whoever starts on pole says their piece
        if (!this._poleSpoke) {
          this._poleSpoke = true;
          const pole = this.race.order[0] || this.race.karts[0], hud = this.huds[0];
          if (this.huds.length > 1) this._gridLines();
          else if (hud && pole && pole !== hud.kart && this._talks(pole)) hud.talk(pole.racer, pole.racer.quote, 3200, this.who(pole));
        }
      }
      else if (e.type === 'go') for (const h of this.huds) h.countdown(0);
      else if (e.type === 'kartHit') {
        const { by, victim, with: w } = e.data, name = ITEMS[w]?.name || (w === 'star' ? 'Hype Cycle' : w === 'squash' ? 'a full-size kart' : w);
        const hv = this.hudOf.get(victim), hb = by && this.hudOf.get(by);
        // the one who got hit sees it shouted across the screen, then hears about it from whoever did it
        if (hv) { hv.banner(ITEMS[w]?.hit || HIT_LINES[w] || 'HIT!', 'bad small', 1300, 2); if (by && by !== victim) { hv.feed(feedLine('{name} got you with {item}', this.who(by), name)); if (this._talks(by)) hv.talk(by.racer, pick(by.racer.barks.taunt), 3000, this.who(by)); } }
        if (hb && by !== victim) { if (by.isPlayer) this._hitStop(0.05); hb.feed(feedLine('You got {name} with {item}', this.who(victim), name)); if (this._talks(victim)) this._rivalLine(hb, victim, HIT_REPLY[w]?.[victim.racer.id], victim.racer.barks.hit); }
      } else if (e.type === 'steal') { const h = this.hudOf.get(e.data.by); if (h) h.feed(feedLine('You stole {item} from {name}', this.who(e.data.from), ITEMS[e.data.id].name)); }
      // the suit has arrived over the leader: their feed says so, in terms — the hover is the warning window
      else if (e.type === 'blueArrive') {
        const target = e.data.target, h = this.hudOf.get(target);
        if (h) {
          const row = h.feed(isFundingBoost(target.item) ? '<b>ANTITRUST SUIT</b> · Boost as it dives.' : '<b>ANTITRUST SUIT</b> · Incoming!', 1600);
          h.suitNotice = { row, shot: e.data.shot };
        }
      }
      if (!this.menuOpen) this.routeCues?.raceEvent(e);
      app.audio?.raceEvent(e, this.race);
    }
  }

  _startCountdown() {
    this.phase = 'countdown';
    for (const c of this.view.cams) c.snap();
    for (const h of this.huds) {
      h.setVisible(true);
      if (this.huds.length > 1) h.root.classList.add('hud-enter');
    }
    this.board?.setVisible(true);
    this.board?.root.classList.add('hud-enter');
    this.touch?.setVisible(!this.menuOpen);
    this.app.onCountdown?.();
    this.app.audio?.event('countdownStart', this.def);
  }

  frame(dt) {
    if (this.net) return this._frameOnline(dt);
    const frameTime = dt;
    const { race, view, app } = this;
    // The race clock and countdown must not run while a local player has no picture.
    // Online play above follows the server clock even during graphics recovery.
    if (!app.attract && (app.gfx.contextLost || app.gfx.restoring)) { this.carry = null; return; }
    if (this.paused) { this.carry = null; app.gfx.still(); return; }
    if (this.phase === 'intro') {
      if (view.intro.done && !view.splitting) this._startCountdown();
    } else {
      const inputs = this._withCarry(this._remoteGas(app.inputs && app.inputs.length ? app.inputs : app.input.poll(dt)));
      if (!this.autopilots) this.tally?.drive(inputs);
      let stepped = false;
      // hit pause: the world holds still for a few frames when a hit lands, so it feels heavy
      if (this.hitStopT > 0) { const hold = Math.min(this.hitStopT, dt); this.hitStopT -= hold; dt -= hold; }
      if (this.slowT > 0) { this.slowT -= dt; const f = 1 - Math.max(0, this.slowT) / SLOW_MO; dt *= 0.3 + 0.7 * f * f; }
      this.acc = Math.max(0, this.acc + Math.min(dt, MAX_FRAME_TIME));   // never in debt: a race that owes time would sit frozen until it had paid it back (#103)
      while (this.acc >= STEP) {
        view.snapshot();
        let inp = inputs;
        if (this.autopilots) inp = this.autopilots.map(a => a.think(STEP)); else inp = this._withAway(inputs);
        race.step(STEP, inp);
        this.routeCues?.step();
        this.acc -= STEP; stepped = true;
        if (this.rec && !race.frozen) this.rec.sample(race.time, race.players[0]);
      }
      this._keepCarry(inputs, stepped);
      this._brakeFeel(inputs);
      for (let i = 0; i < view.cams.length && i < race.players.length; i++) view.cams[i].rear = !!inputs[i]?.rear && !this.autopilots;
      if (this.phase === 'countdown' && !race.frozen) this.phase = 'racing';
      if (this.phase === 'racing' && race.state !== 'done') this.tally?.frame(frameTime);
      this.touch?.sync(dt);
      for (const [i, guide] of this.guides.entries()) {
        if (this.autopilots) guide.hide(); else guide.update(dt, inputs[i]);
      }
      this.board?.update(dt);
      for (const h of this.hudOf.values()) h.update(dt);
      this.after?.frame(dt);
      if (race.state === 'done') { this.doneT += dt; if (!this.reported && this.doneT > 1.2) { this.reported = true; const results = race.results(); this.tally?.end('finished', results); app.onRaceDone?.(this, results); } }
    }
    this._render(dt, frameTime, this.acc / STEP);
  }

  _render(dt, frameTime, alpha) {
    const { app, view, race } = this;
    view.update(dt, alpha);
    app.afterUpdate?.(this);
    app.audio?.frame(dt, race, view);
    // Turning a controller still changes the viewport. Do the resize work normally run by render.
    const fit = () => { if (app.gfx.fitStage()) app.gfx.resize(); };
    if (view.blank) {
      if (!this._controlsOnly() && this._wantsView() && !this.menuOpen) this._bringView();
      return fit();
    }
    // The opaque results menu needs no live 3D scene. Keep network and audio updates running.
    if (this.reported && app.menus.screen?.stillBackdrop) app.gfx.still();
    else if (!this._controlsOnly()) app.gfx.render(dt, frameTime);
    else fit();
  }

  /** A TV's remote is one thumb on one button at a time, so with no controller connected the kart accelerates by itself,
      as Automatic accelerate does on touch (src/ui/touch.js): from the start signal, whenever the brake is up. */
  _remoteGas(inputs) {
    const s = inputs[0];
    if (this.race.players.length === 1 && !s.brake && !this.race.frozen && this.app.input.remoteAlone?.()) s.throttle = 1;
    return inputs;
  }

  /** Braking hard from speed is felt in the trigger that does it, on a controller with motors in its triggers. */
  _brakeFeel(inputs) {
    this.race.players.forEach((k, i) => {
      const hard = (inputs[i]?.brake || 0) > 0.6, was = this.braked?.[i];
      if (hard && !was && k.grounded && !k.finished && k.speed > k.baseTop * 0.6) this.app.input.rumble(i, 0, 0, 160, { left: 0.45 }, true);
      (this.braked ||= [])[i] = hard;
    });
  }

  /** Buttons are read once a frame, but a frame can run no race step at all (a display faster than the
      simulation, or the frame after a stall). A press seen only in such a frame is held over to the next step,
      so every tap of item, drift, or a flick lands exactly as a press (#359). */
  _withCarry(inputs) {
    const c = this.carry; if (!c) return inputs;
    // Instant releases even a drift queued between two simulation steps.
    return inputs.map((s, i) => !s || !c[i] ? s : {
      ...s, item: s.item || c[i].item, itemBack: s.item ? s.itemBack : c[i].itemBack,
      drift: s.drift || (!s.center && c[i].drift),
      trick: s.trick || c[i].trick, trickDir: s.trick ? s.trickDir : c[i].trickDir,
    });
  }
  _keepCarry(inputs, stepped) {
    this.carry = stepped ? null : inputs.map(s => s && (s.item || s.drift || s.trick) ? { item: s.item, itemBack: s.itemBack, drift: s.drift, trick: s.trick, trickDir: s.trickDir } : null);
  }

  // Keep the feed below the entire name, including a second line on narrow panes.
  _screenHeading(hud, ...labels) {
    const group = document.createElement('div');
    group.className = 'ol-screen-heading';
    hud.$.feed.replaceWith(group);
    group.append(...labels, hud.$.feed);
  }

  /* Online: step to the shared clock (always catching up; fast-forward without drawing when more than 2 s
     behind), never pause or hit-stop, and take the results from the server when the room reaches results. */
  // The guest can always bring their view back. After a drop or pause, stay here until they choose otherwise.
  _targetName() {
    const label = this.net.room.members?.find(m => m.id === this.sharedScreen)?.label;
    if (label) return translate(this.net.room.unified ? 'on {screen}' : 'On {screen}', { screen: screenLabel(label) });
    const slot = this.net.slots.find(s => s.member === this.sharedScreen);
    const name = this.names?.get(slot?.slot)?.name || this.app.online.nameOf(this.sharedScreen);
    return translate('On {name}’s screen', { name });
  }

  _otherScreen() { return this.net.room.members.find(m => m.id === this.sharedScreen); }

  /** Is this phone's kart on the other screen, for its driver to watch? */
  _shownThere() {
    const { net, sharedScreen, race } = this, host = this._otherScreen();
    if (!net.conn.ready || !host?.connected || host.screen !== sharedScreen || !net.room.members.some(m => m.id === net.me && m.screen === sharedScreen)) return false;
    if (host.showing) { this.wasShown = true; return !host.away; }
    // It has a whole race to build, and this phone has none: give it until just after the start.
    return this.view.blank && !this.wasShown && race.time < SCREEN_LATE;
  }

  /** Asked for here, or this phone has a TV of its own now. Not once the race is over. */
  _wantsView() { return (this.showHere || P.display.using === 'external') && !this.reported && this.net.phase === 'race'; }

  /** This phone was a controller only, and now has to show the race: it was asked to, or the other screen has gone.
      Making the picture holds the page up for a second or more, so the word for it is on the screen first. */
  _bringView() {
    if (this.bringing) return;
    this.bringing = true;
    const note = document.createElement('p');
    note.textContent = translate('Loading the track…'); note.setAttribute('role', 'status');
    this.backdrop.append(note);
    requestAnimationFrame(() => setTimeout(() => {
      this.bringing = false; note.remove();
      if (this.disposed || !this._wantsView()) return;
      const was = this.view.cams, view = this.view = this._makeView(false);
      view.cams.forEach((c, i) => { c.pullBack = was[i].pullBack; c.shakeScale = was[i].shakeScale; });
      view.onLayout = this._lay; this._lay(view);
      view.prewarm();
    }));
  }

  /** A lesson for this phone's driver: on the screen they are watching, if that one can show it. True when it is not for this one. */
  _hintThere(skill, c) {
    const there = this.controlsOnly && this._otherScreen()?.hints && (!c || c.touch) && skill !== 'turn' ? skill : '';
    const m = there && { ...c.words, go: !!this.touch?.autoGo }, key = there && there + JSON.stringify(m), now = performance.now();
    if (key !== (this.hintSaid || '') || (there && now - this.hintAt > HINT_AGAIN)) {
      this.hintSaid = key; this.hintAt = now;
      this.net.hint(this.race.players[0].slot, there, m || undefined);
    }
    // Turning the phone shows no more of a road that is not on it.
    return !!there || (skill === 'turn' && this.controlsOnly);
  }
  /** The same on the screen that shows it. The words are this screen's, in its own language; the message only says which. */
  _sharedHint(kart, m) {
    const hud = this.net.shared.has(kart) && this.hudOf.get(kart);
    if (!hud || (m.id && !HINTS.has(m.id))) return;
    let hint = this.sharedHints.get(kart);
    if (!hint) this.sharedHints.set(kart, hint = { card: new HintCard(hud), until: 0 });
    hint.until = m.id ? performance.now() + HINT_LASTS : 0;
    if (m.id) hint.card.draw(m.id, touchWords({ gasLeft: m.gasLeft === true, handling: m.handling, tilt: m.tilt === true, tablet: m.tablet === true }), { autoGo: m.go === true });
    else hint.card.hide();
  }

  _controlsOnly() {
    const { net, sharedScreen, race } = this, blank = !!this.view.blank;
    if (!sharedScreen || this.phase === 'intro') return false;
    const shown = this._shownThere();
    if (shown) this.goneAt = 0; else this.goneAt ||= performance.now();
    // With a picture of its own ready, the phone shows it at once. Without one, a lost moment is not worth making it for.
    const available = shown || (blank && performance.now() - this.goneAt < SCREEN_GONE);
    const hud = this.huds[0].root;
    if (!this.screenToggle) {
      const toggle = this.screenToggle = document.createElement('button');
      toggle.className = 'ol-view-toggle';
      toggle.onclick = () => { this.showHere = !this.showHere; };
      const label = this.screenTarget = document.createElement('span');
      label.className = 'ol-view-target';
      label.textContent = this._targetName();
      if (this.huds[0].gridBadge) {
        this.huds[0].gridBadge.append(' ', label);
        this.huds[0].$.feed.before(toggle);
      } else this._screenHeading(this.huds[0], label, toggle);
    }
    if (!available && (this.controlsOnly || !race.frozen)) this.showHere = true;
    // A guest may also have a TV. Its picture stays live while the handset carries the controls.
    const enabled = available && P.display.using !== 'external' && (blank || !race.players[0].finished) && net.phase === 'race';
    this.screenToggle.hidden = !enabled || !!this.menuOpen || (blank && race.players[0].finished);
    const only = enabled && !this.showHere && !this.menuOpen;
    if (only !== this.controlsOnly) {
      this.controlsOnly = only;
      this.screenToggle.textContent = only ? 'Show race here' : 'Controls only';
      hud.classList.toggle('ol-controls', only);
      this.touch?.root.classList.toggle('ol-controls', only);
    }
    this.backdrop.hidden = !only && !blank;
    this.app.online?.sound?.();
    return only;
  }

  _frameOnline(dt) {
    const { race, view, app, net } = this;
    if (net.shared?.size && !net.sentScreen && net.conn.ready) {
      net.conn.send({ t: 'loaded', showing: true, hints: true }); net.sentScreen = true;
    }
    if (this.phase === 'intro') {
      // The room owns the countdown. Even after a stall, run the first due step on this frame.
      view.syncIntro((net.startAt - net.conn.now()) / 1000);
      if (!view.intro.done || view.splitting) return this._render(dt, dt, 0);
      this._startCountdown();
    }
    const polled = this._remoteGas(app.inputs && app.inputs.length ? app.inputs : app.input.poll(dt));
    const inputs = this.menuOpen ? [] : this._withCarry(polled);   // the pause menu may be open, but the race goes on
    // with the pause menu up, a stand-in drives each of this screen's karts until the player resumes (a finished kart cruises as usual)
    const stand = !this.autopilots && this.menuOpen, drivers = this.autopilots || (stand ? this._standIns() : null);
    if (!drivers) this.tally?.drive(inputs);
    const think = () => drivers ? drivers.map(a => a.kart.puppet || a.kart.finished ? undefined : stand ? standIn(a) : a.think(STEP)) : this._withAway(inputs);
    let target = net.targetStep();
    if (target - net.n > 120) {
      while (net.n < target) { race.step(STEP, []); for (const k of race.karts) k.events.length = 0; race.events.length = 0; }
      this.routeCues?.step(false);
      for (const c of view.cams) c.snap?.();
      target = net.targetStep();
    }
    const n0 = net.n;
    while (net.n < target) { view.snapshot(); race.step(STEP, think()); this.routeCues?.step(!this.menuOpen); }
    this._keepCarry(inputs, net.n > n0);
    this._brakeFeel(inputs);
    for (const [i, pane] of this.playerPanes.entries()) view.cams[pane].rear = !!inputs[i]?.rear && !this.autopilots;
    if (this.phase === 'countdown' && !race.frozen) this.phase = 'racing';
    if (this.showGrid && race.time > 1) {
      this.showGrid = false;
      for (const h of this.huds) h.root.classList.remove('ol-grid');
    }
    if (this.phase === 'racing' && net.phase === 'race') this.tally?.frame(dt);
    this.touch?.sync(dt);
    for (const [i, guide] of this.guides.entries()) { if (this.autopilots) guide.hide(); else guide.update(dt, inputs[i]); }
    this.board?.update(dt);
    for (const h of this.huds) h.update(dt);
    if (this.sharedHints) for (const [k, hint] of this.sharedHints) if (hint.until && (performance.now() > hint.until || k.finished)) { hint.until = 0; hint.card.hide(); }
    this.after?.frame(dt);
    if (!this.reported && net.phase === 'results' && net.room.last) { this.reported = true; const results = this.onlineResults(); this.tally?.end('finished', results); app.onRaceDone?.(this, results); }
    this._render(dt, dt, net.stepFraction());
  }

  /** The server's results (room.last), shaped like race.results() plus slot, member, and the valuation before and after.
      A row naming no kart in this race is left out, so an unexpected answer cannot break the results screen. */
  onlineResults() {
    const karts = this.race.karts, list = this.net.room.last?.results;
    return (Array.isArray(list) ? list : []).filter(r => r && karts[r.slot]).sort((a, b) => a.rank - b.rank).map(r => {
      const k = karts[r.slot];
      return { kart: k, racer: k.racer, rank: r.rank, time: r.time ?? k.finishTime, bestLap: k.bestLap, points: r.points ?? 0, isPlayer: k.isPlayer, playerIndex: k.playerIndex,
        estimated: !!r.estimated, stats: k.stats, slot: r.slot, member: r.member, before: r.before ?? null, after: r.after ?? null };
    });
  }

  /** A player whose phone has been silent for a few seconds (src/pad/screen.js): the stand-in has the wheel until it is back. Once per step. */
  _withAway(inputs) {
    if (!inputs.some(s => s?.away)) { this.stoodIn = null; return inputs; }
    return inputs.map((s, i) => {
      if (!s?.away) { this.stoodIn?.delete(i); return s; }
      const ai = this._standIns()[i];
      if (!ai || ai.kart.finished || ai.kart.puppet) return s;
      if (!(this.stoodIn ||= new Set()).has(i)) { this.stoodIn.add(i); Object.assign(ai, FRESH); }
      return standIn(ai);
    });
  }

  /** The drivers that take this screen's karts while nobody is at the controls: online while the pause menu is up, and for a phone that dropped out. The room's CPU level online. */
  _standIns() {
    if (!this.standIns) {
      const level = (this.net ? this.net.room.rules?.level : this.config.level) || 'normal', seed = this.net ? this.net.room.race?.seed : this.config.seed;
      // A pause or a disconnected phone must not change anyone's trick setting.
      this.standIns = this.race.players.map((k, i) => new AIDriver(k, level, makeRng((((seed | 0) ^ ((k.slot | 0) * 7919 + i)) >>> 0) || 1), { standIn: true }));
    }
    return this.standIns;
  }

  setPaused(p) {
    if (this.net) {   // online the race never stops: the menu opens over it, a stand-in drives, and the others see this player is away
      if (p === this.menuOpen) return;
      this.menuOpen = p; if (p) this.tally?.paused(); else this.net.wake();
      this.watchPause?.setVisible(!p);
      if (p) { this.app.input.stopRumble(); this.app.audio?.stopRouteCues(); for (const a of this._standIns()) Object.assign(a, FRESH); }
      if (this.race.players.length || this.net.shared?.size) this.net.conn?.send?.({ t: 'away', on: !!p });
      return;
    }
    if (p && !this.paused) this.tally?.paused();
    if (p) this.app.input.stopRumble(); for (const g of this.guides) g.card.hidden = p || !g.active; this.paused = p; this.app.audio?.event(p ? 'pause' : 'resume');
    if (this.app.online?.solo) this.app.online.soloStatus();
  }

  dispose() {
    this.disposed = true; this.backdrop?.remove();
    // Sampled tracks are cached for replays. Release the race that drove the floating decks.
    const track = this.race?.track;
    if (track && track.deckRace === this.race) { track.deckRace = null; track.deckTime = 0; }
    this.offDisplay?.(); this.tally?.end('quit'); this.app.services?.raceLeft(this.ach); this.after?.dispose(); this.net?.dispose(); this.app.input.stopRumble();
    if (this.routeCues) this.app.audio?.stopRouteCues();
    for (const h of this.huds) h.dispose();
    this.board?.dispose(); this.touch?.dispose(); this.watchPause?.dispose();
    return this.view.dispose();
  }
}
