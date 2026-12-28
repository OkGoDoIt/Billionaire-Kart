/* The app shell: owns the renderer, input, saved data, and menus, and moves
   between the title's attract race, the showroom, races, and results. */
import { t as translate, locale } from '../i18n/index.js';
import { seatName, lineup } from './local-names.js';
import { makeReel } from '../render/reel.js';
import { Gfx, detectQuality, breath } from '../render/gfx.js';
import { Input } from '../core/input.js';
import { isTouchDevice, watchFlyoverTaps } from '../ui/touch.js';
import { keyboardBindings, readLayout } from '../core/keyboard.js';
import { Save, trialKey } from '../core/save.js';
import { setSpeedUnit } from '../core/units.js';
import { Menus } from '../ui/menus.js';
import { handleInstallAction, takeRoom, announceApp } from '../ui/install.js';
import { Wipe } from '../ui/wipe.js';
import { Showroom } from '../render/showroom.js';
import { GuideRace, quickGrid } from './guide-race.js';
import { RaceSession, MAX_FRAME_TIME } from './session.js';
import { AudioEngine } from '../audio/audio.js';
import { TRACKS, TRACK_BY_ID, trackReady, loadTrack } from '../content/tracks.js';
import { RACERS, RACER_BY_ID } from '../content/racers.js';
import { CUPS, cupTracks, GP_POINTS, cupStars, cupOrder } from '../content/cups.js';
import { makeRng } from '../core/util.js';
import { track, context, whenLeaving, share, bindStatistics, controller } from '../core/tally.js';
import { step } from '../core/flight.js';
import { watchPicture, watchOnline } from './troubles.js';
import { tvTally } from './tv-tally.js';
import { hasServer, api, CONNECT_MS, goQuery, freshFiles, lastMove, keptAt, roomOf, screenIn } from '../core/server.js';
import { installContext } from '../ui/install.js';
import P from '../platform/platform.js';
import { guardBack } from '../platform/browser-back.js';
import { smallScreen, hasKeyboard } from '../platform/device.js';
import { tvController, markTV } from '../platform/tv-controller.js';
import { Haptics } from '../platform/haptics.js';
import { Services } from '../platform/services.js';
import { installBring } from '../ui/bring.js';
import { giveSteering } from './steering-given.js';
import { keepCup, dropCup, keptCup, cupNow, watchRoom, roomBefore } from './resume.js';

// Cupertino Circuit remains a normal race choice. The Store edition never promotes it in a demo or shortcut.
export const FEATURED_TRACKS = TRACKS.filter(t => P.edition !== 'store' || t.id !== 'apple-park');

/* The online protocol this build speaks (the same number as PROTO in src/net/conn.js, which is only loaded on demand). */
const ONLINE_PROTO = 1;
/* While the race server does not answer: ask again after these waits, then once a minute while the main menu is up (App#checkOnline). */
const ONLINE_RETRY_MS = [2000, 5000, 10000, 20000];
// The track module itself is still on the way. Keep these available before it arrives.
const TRACK_WAITS = {
  'silicon-valley': ['Pivoting the hairpin to AI.', 'Buying the competition for parts.'],
  'bliss-hills': ['Installing hill 1 of 1.', 'The paperclip would like to drive.'],
  'crypto-cove': ['Nailing down the rug.', 'Inflating the tires and the token.'],
  'datacenter-dash': ['Refilling the lake. Again.', 'Plugging in a second power grid.'],
  'capitol-hill': ['Gerrymandering the hairpin.', 'The starting flag is in committee.'],
  'burning-circuit': ['Flying in the self-reliance coach.', 'Valet parking the art cars.'],
  'mars-colony': ['Terraforming the parking lot.', 'Packing air for the pit crew.'],
  'singularity-speedway': ['Selecting all squares with karts.', 'Teaching the AI to count down from 3.'],
  davos: ['Flying in the climate panel.', 'Checking the mountain’s credentials.'],
  'international-waters': ['Listing the yacht as a home office.', 'Registering the finish line offshore.'],
  'wework-memorial': ['Leasing one desk to eight drivers.', 'Subletting the starting grid.'],
  'boring-tunnel': ['Reinventing traffic underground.', 'Boring a hole in the budget.'],
  'apple-park': ['Finding the steering wheel adapter.', 'Charging the mouse upside down.'],
};
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

export class App {
  constructor(canvas, ui, { quality = null, quick = false } = {}) {
    this.ui = ui; this.save = new Save(); giveSteering(this.save);
    // the App Store's edition: the save, which the app keeps, remembers that statistics are off even if the web view's storage was emptied
    bindStatistics(this.save, () => this._describeVisit());
    const q = quality || (this.save.settings.quality === 'auto' ? detectQuality() : this.save.settings.quality);
    this.gfx = new Gfx(canvas, { quality: q });
    // automatic quality: a device that cannot hold its frame rate even at the smallest picture drops a tier
    this.gfx.onStruggle = () => {
      if (this.save.settings.quality !== 'auto' || quality) return;
      const from = this.gfx.qualityName, to = { ultra: 'high', high: 'medium', medium: 'low' }[from];
      if (!to) return;
      // A busy menu or showroom can shed work without deciding the quality
      // of every race to come. Remember any earlier drop earned while driving.
      if (this.attract || !this.session) this.menuQuality = to;
      else this.autoQuality = to;
      this.gfx.scale = 1;
      this.gfx.applyQuality(to, { live: true });
      track('quality_drop', { from, to, track: this.session?.config.trackId, attract: this.attract });
    };
    this._describeVisit();
    // what the game was doing each time it left the screen, and the drawing surface being taken away (a phone under memory pressure)
    whenLeaving(() => this.pad ? { screen: 'pad' } : ({ screen: this.menus?.screen?.spec.name, racing: !!this.session && !this.attract, track: this.session && !this.attract ? this.session.config.trackId : undefined, ...this.session?.tally?.snapshot() }));
    watchPicture(this, canvas);
    this.input = new Input();
    this.input.keyBinds = keyboardBindings(this.save.settings.keyBinds); readLayout();
    this.menus = new Menus(this);
    // what the apps add (src/platform/): device haptics, game services, and the confirm screen for brought-in progress
    this.haptics = new Haptics(this);
    this.services = P.services = new Services(this);
    this.services.bootCheck();   // inside an app: what the save has already earned (nothing in a browser)
    installBring(this.menus, this);
    this.audio = new AudioEngine(this.save);
    this.session = null; this.showroom = null; this.attract = false; this.flow = quick ? { quick: true } : {}; this.gp = null; this.inputs = []; this._racing = false;
    this.wipe = new Wipe(canvas.parentElement);
    this.wipe.onSound = k => this.audio?.play?.('wipe_' + k);
    this.rng = makeRng(Date.now() & 0xffff);
    markTV();
    this.updateHandset = tvController(this);
    this.input.onMenu = (a, d) => this.onMenu(a, d);
    // One local race clock, even with paired phones. Nearby rooms still use the online clock.
    this.resetFlyoverTaps = watchFlyoverTaps(canvas, () => {
      const s = this.session;
      return s?.phase === 'intro' && !s.net && !s.config.auto && !s.view.intro.done && !s.paused &&
        !this.attract && !this.staging && !this.wipe.active && !this.menus.visible && !this.pad;
    }, () => this.session.skipIntro());
    this.input.onSystemKey = e => this._systemKey(e);
    this.input.onJoinKey = (device, code) => (this.menus.screen?.joinKey || this.menus.screen?.spec.name === 'join') && device !== 'kb' && (this.menus.screen.joinKey ? this.menus.screen.joinKey(device, code) : this.menus.handle('confirm', device));
    this.input.onAnyInput = () => { if (!this.pad) this.audio?.unlock?.(); };
    tvTally(this);
    this.padsLost = [];   // local players whose controller dropped out mid-race (#353)
    this.input.onPadLost = i => this._padLost('pad' + i);
    this.input.onPadFound = i => this._padFound('pad' + i);
    try { if ((P.native ? localStorage : sessionStorage).getItem('bk-pad-screen')) this.openPhones(); } catch { /* no storage */ }   // this page was reloaded, or the app started again, with phones paired: they carry on (STORE in src/pad/screen.js)
    // sound may only start from a gesture, and which gestures count differs by browser: listen for all of them
    for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(ev, () => { if (!this.pad) this.audio?.unlock?.(); }, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.audio?.suspend?.(); else if (!this.pad && !P.has('audioMix') && !this.blurred) this.audio?.resumeIfAllowed?.(); });   // (that app first says whether something else is playing, then 'resume')
    document.addEventListener('visibilitychange', () => { if (!document.hidden && (this._raceAwake || this.input.phones?.busy)) this.keepAwake(); });   // a browser lets its wake lock go when the page is hidden
    this.input.onHeld = () => this._turnScreen();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this._pauseRacing();
      if (!this.pad) this._syncMotion();
    });
    // inside an app (none of these fire in a browser): the app going to the background, losing focus, or covered by
    // the system pauses a race as a hidden page does; coming back resumes the sound only (the race waits for Resume);
    // the system Back button is Escape
    // headphones pulled out: an online race goes on without sound, until the next press
    // while another window has the keyboard on a computer (reason 'blur'), only its return brings the sound back: the
    // computer waking up, or the window coming into view, does not. A race that begins meanwhile pauses there (run())
    this.blurred = false;
    P.on('pause', d => {
      if (d.reason === 'blur') this.blurred = true;
      if (!(d.reason === 'headphones' && this.session?.net)) this._pauseRacing();
      this.audio?.suspend?.(); this.input.stopRumble();
    });
    P.on('resume', d => { if (d.reason === 'blur') this.blurred = false; if (!this.pad && !this.blurred) this.audio?.resumeIfAllowed?.(); });
    P.on('back', () => (this.pad ? this.pad.back() : this.onMenu('back', 'kb')));
    this.holdBack = guardBack({ racing: () => this._backPauses(), pause: () => this.onMenu('back', 'kb') });   // and a browser's Back
    if (P.has('window')) P.window.get();   // a desktop app may start in full screen: the full-screen key starts from the truth
    this.applySettings(true);
    if (!quick) this._motionStart();
    this.checkOnline();
    // the network came back, or the game came back to the front: ask again now, and start the retries over
    const recheck = () => { this._onlineTries = 0; this.checkOnline(); };
    addEventListener('online', recheck);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) recheck(); });
    // An installed web app keeps its running game on a second launch.
    // A course that arrives mid-race waits for the menus, as in the native app.
    const bootUrl = location.href;
    let firstLaunch = true;
    window.launchQueue?.setConsumer?.(p => {
      const url = p?.targetURL, wasFirst = firstLaunch; firstLaunch = false;
      if (!url || (wasFirst && url === bootUrl)) return;
      const target = new URL(url), room = roomOf(url);
      if (room) this.openRoomLink(room, screenIn(target.searchParams));
      else if (target.origin === location.origin && target.searchParams.has('race')) {
        import('../platform/links.js').then(({ parseGameLink, routeLink }) => {
          const link = parseGameLink(url);
          if (link?.race) routeLink(this, link);
        }).catch(() => {});
      }
    });
    // The Store app gets its own universal links. A browser handoff can belong to
    // another phone on the same Wi-Fi, even when the OS versions match.
    if (P.edition !== 'store') {
      const claim = () => {
        announceApp();
        takeRoom().then(link => {
          if (link && !roomOf(location.href) && !this.online?.room && !this.online?.pendingJoin && !this.online?.joining)
            this.openRoomLink(link.room, link.screen);
        });
      };
      claim();
      document.addEventListener('visibilitychange', () => { if (!document.hidden) claim(); });
    }
    watchRoom(this);
  }

  /** Once the title is up (src/main.js): straight back into the online room this player was in when the game was closed, as
      long as the server still holds the seat. `asked`: the address, or the app, asks for something else. */
  comeBack(asked) {
    const room = roomBefore();
    if (!room || asked || P.openedByLink || /[?&](room|c)=/.test(location.search)) return;
    this.menus.reset('main'); this.goOnline({ room, back: true });
  }

  /** Share diagnostics, the App Store edition's switch in Options (src/core/tally.js). */
  shareStatistics(on) { P.setStatistics(on); this.save.set('statistics', on); share(on); if (on) this._describeVisit(); }

  /** What the tally (src/core/tally.js) knows about this visit beyond the browser's own facts: how the game is
      installed, the picture it is drawing, and how far the save has come. */
  _describeVisit() {
    try {
      const c = installContext(), d = this.save.data, S = d.settings, gl = this.gfx.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
      context({
        platform: c.platform, browser: c.browser, standalone: !!c.standalone, in_app: !!c.inApp || undefined,
        quality: this.gfx.qualityName, quality_setting: S.quality, gpu: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '').slice(0, 120),
        progress: { races: d.stats.races, wins: d.stats.wins, trophies: Object.keys(d.trophies).length, bests: Object.keys(d.best).length },
        music: S.music, sfx: S.sfx,
        ...P.context(),   // in an app: which app, device, and copy of the game (nothing in a browser)
      });
    } catch { /* the tally goes without */ }
  }

  /** A room link arrived (or was left for the installed game): on the title it waits for the tap; mid-race it is
      dropped in a browser and, inside an app, kept until the player is back in the menus (src/platform/links.js);
      anywhere else in the menus it opens the room. */
  openRoomLink(room, screen) {
    if (P.multiplayerRestricted) return;
    if (this.session && !this.attract) { if (P.native) import('../platform/links.js').then(m => m.routeLink(this, { room, screen })).catch(() => {}); return; }
    if (!this.menus.screen || this.menus.screen.spec.name === 'title') { this.titleOffers({ room, screen }); this.menus.screen?.onRoomLink?.(); return; }
    if (this.online?.room?.code === room) return;
    this.titleOffers();
    this.goOnline({ room, screen });
  }
  /** What the title's tap leads to: the room or the friend's challenge of the last link ({ room } or { c }, kept in the
      address), or neither once another link was taken. */
  titleOffers(offer = {}) {
    const u = new URL(location.href);
    for (const k of ['room', 'c', 'screen']) if (offer[k]) u.searchParams.set(k, offer[k]); else u.searchParams.delete(k);
    history.replaceState(history.state, '', u);
    this.challengeAsk = null;
  }

  /* ---------- loop ---------- */
  run() {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let last = performance.now();
    const frame = now => {
      // Clamped both ways. The frame clock can step backwards (a GPU process restart, a tab frozen and restored, and the
      // very first frame, whose timestamp can predate `last`); a negative step would put the simulation in debt (#103).
      const dt = Math.max(0, Math.min(MAX_FRAME_TIME, (now - last) / 1000)); last = now;
      if (this.pad) { requestAnimationFrame(frame); return; }   // this phone is a controller for another screen: the game under it stands still
      const began = performance.now();
      this.inputs = this.input.poll(dt);
      if (this.staging) { /* the next scene is being made (_stage): nothing is drawn until it is whole */ }
      // Give the TV camera a frame to find the grid before holding the menu backdrop still.
      else if (this.attract && reduced.matches && this.session.view.time > 0) this.gfx.still();
      else if (this.quiet?.holds()) this.gfx.still();   // behind another window (src/platform/quiet.js)
      else if (this.session) {
        if (P.native && !this.attract && !this.menus.visible) { P.state(this.services.raceState()); P.backHandling(true); }   // a race on screen (the app only hears of changes)
        this.session.frame(dt);
        if (this.blurred && !this.session?.net) this._pauseRacing();
      } else if (this.finishView || this.gfx.cover && !this.showroom) { if (this.gfx.fitStage()) this.gfx.resize(); }   // a picture stands in for the scene (toRoom)
      else if (this.menus.screen?.stillBackdrop) this.gfx.still();
      else if (this.showroom) { this.showroom.update(dt); this.gfx.render(dt); }
      else this.gfx.render(dt);
      this.updateHandset?.();
      const end = performance.now();
      this.meter?.frame(began, end);
      this.gfx.worked?.(end - began);   // dynamic resolution needs to know whose time a slow frame was
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  onMenu(action, device) {
    if (action === 'mute') { this.audio?.toggleMute?.(); return; }
    if (action === 'fullscreen') { this.fullscreen(!P.fullscreen.isOn()); return; }
    if (handleInstallAction(action)) return true;
    if (action === 'mediaPause') {   // a remote's Play/Pause (inside an app): pauses a race and resumes it, never leaves a menu
      const s = this.session, onPause = !!s?.paused && !this.menus.stack.length && ['pause', 'onlinePause'].includes(this.menus.screen?.spec.name);
      if (!s || this.attract || (this.menus.visible && !onPause)) return false;
      action = 'pause';
    }
    if (this.menus.visible) return this.menus.handle(action, device);
    const s = this.session; if (!s || this.attract) return;
    if (action === 'pause' || (action === 'back' && device.startsWith('kb'))) { if (s.phase !== 'intro' && s.race.state !== 'done') this.pause(); else s.skipIntro(); }
    else if (action === 'confirm' && s.phase === 'intro') s.skipIntro();
    else if ((action === 'left' || action === 'right') && s.after) s.after.step(s.after.paneFor(device), action === 'left' ? -1 : 1);   // after the line, online: who to watch
    else if (action === 'reset') this.rescue(this.playerFor(device));
  }

  /** Cmd+W in the Mac app closes the window, and with it the game. W also drives, so while a race is on the game's own
      question comes first; Cancel goes back to the paused race. */
  _systemKey(e) {
    if (e.code !== 'KeyW' || !P.has('quit') || !this.session || this.attract || this.session.race.state === 'done') return;
    e.preventDefault();
    if (e.repeat || this.menus.screen?.spec.name === 'quit') return;
    this.pause();
    if (this.menus.visible) this.menus.open('quit');
  }
  /** The local player a device drives: in solo play every device drives player 0; in split screen, whoever joined with it. -1 for nobody. */
  playerFor(device) { const a = this.input.assign; return a.length === 1 && a[0] === 'any' ? 0 : a.indexOf(device); }
  /** Rescue one local player's kart, under the kart's own guards (once per rescue, never past the line or before the start). */
  rescue(player) {
    const s = this.session, k = s?.race.players[player];
    if (!s || this.attract || !k || k.finished || s.race.frozen || k.rescueT > 0) return false;
    k.startRescue(); return true;
  }
  /** The pause menu offers a rescue in solo play, where the player's device has no rescue button of its own (touch). */
  canRescue() { const s = this.session, k = s?.race.players[0]; return !!s && !this.attract && this.input.assign.length === 1 && !!k && !k.finished && !s.race.frozen && s.race.state !== 'done' && !(k.rescueT > 0); }

  applySettings(initial = false) {
    const S = this.save.settings;
    setSpeedUnit(S.speedUnit);
    if (S.quality !== 'auto') this.menuQuality = null;
    const want = S.quality === 'auto' ? (this.menuQuality || this.autoQuality || detectQuality()) : S.quality;
    if (!initial && want !== this.gfx.qualityName) {
      const { session, showroom } = this;
      // an online race goes on while its picture is held: there a higher quality begins with the next race
      if (session?.net && !this.attract) this.gfx.applyQuality(want, { live: true });
      else if (session || showroom) this.gfx.changeQuality(want, () => session ? session.view.warm(true) : this.gfx.ready(showroom.root)).catch(e => console.warn('quality:', e));
      else this.gfx.applyQuality(want);
    }
    this.input.setPadBindings(S.padBinds, S.padSteer);
    if (this.session?.touch) {
      this.session.touch.autoGo = S.autoGo;
      this.session.touch.setGasLeft(S.gasLeft);
      this.session.touch.setHandling(S.touchHandling);
    }
    if (!S.tilt) this.input.disableTilt();
    else if (this.flow.quick && this.input.tilt.available) this.input.tilt.enabled = true;
    else if (!initial && !this.flow.quick && !this.input.tilt.enabled) this.input.enableTilt().then(ok => { if (!ok) { S.tilt = false; this.save.write(); this._redrawOptions(); } });
    // flick to trick: turning it on in Options is a tap, so iOS can ask right there
    if (!S.flickTrick) this.input.disableMotion();
    else if (this.flow.quick && this.input.motion.available) this.input.motion.enabled = true;
    else if (!initial && !this.flow.quick && !this.input.motion.enabled && isTouchDevice()) {
      S.motionAsked = true; this.save.write();
      this.input.enableMotion().then(r => { if (r === 'denied' || r === 'unavailable') { S.flickTrick = false; this.save.write(); this._redrawOptions(); } else if (r === 'retry') this._askOnFirstTap(); });
    }
    if (this._racing) this._turnScreen();
    this.audio?.setVolumes?.(S.music, S.sfx);
    this.shake = S.shake;
    const session = this.session;
    if (session) {
      for (const cam of session.view.cams) cam.shakeScale = S.shake === false ? 0 : 1;
      session.applyDrivingSettings();
    }
  }

  _redrawOptions() { if (this.menus.screen?.spec.name === 'options') this.menus.open('options', {}, { replace: true }); }

  /* ---------- flick to trick (touch) ----------
     On by default. On load it gets permission where the browser shares motion without a
     tap (Android, or iOS that already said yes this visit). iOS otherwise asks, and only
     from a tap: the first time, a card before the first touch race explains it and asks
     (s_flick in src/ui/menus.js); after that the first tap of each visit asks again,
     because iOS may forget between visits. Until motion is flowing, touch tricks stay
     automatic, and so do the hints.
     Tilt to steer starts the same way, if it is on.
     An app with 'motionGranted' answers for the player: no card and no question. The iPhone's
     app says when the page may ask ('motion'), so there it does not even take a tap. An app
     listens during a race with flicks off too: gravity says how the phone is held (_turnScreen). */
  /** The touch player's tricks come from flicks right now. */
  flickReady() { const m = this.input.motion; return !!this.save.settings.flickTrick && m.enabled && m.available; }
  /** Until the first race there has been no chance to check for a sensor. */
  canFlick() {
    const m = this.input.motion;
    return Input.motionSupported() && (m.available || !this.flow.quick && (!m.enabled || !m.tried));
  }
  flickChosen() { return !!this.save.settings.flickTrick && this.canFlick(); }

  _syncMotion() {
    const active = this._racing && !this.menus.visible && !this.pad && !document.hidden;
    this.input.setMotionActive(active, P.has('motionGranted') && smallScreen());
    this.stopQuickMotion?.();
    this.stopQuickMotion = null;
    if (active && this.flow.quick) this._quickMotion();
  }

  // A guide race never asks for access. An embedded browser can send empty
  // samples before (or instead of) a reading. Wait for the first usable one.
  _quickMotion() {
    if (!isTouchDevice() || !Input.motionSupported()) return;
    const S = this.save.settings;
    const tilt = e => {
      if (e.beta == null) return;
      removeEventListener('deviceorientation', tilt);
      if (this.flow.quick && S.tilt) this.input.enableTilt({ sample: e });
    };
    const motion = e => {
      if (e.rotationRate?.beta == null && e.acceleration?.x == null) return;
      removeEventListener('devicemotion', motion);
      if (this.flow.quick && S.flickTrick) this.input.enableMotion({ sample: e });
    };
    this.stopQuickMotion = () => {
      removeEventListener('deviceorientation', tilt);
      removeEventListener('devicemotion', motion);
    };
    if (S.tilt && !this.input.tilt.enabled) addEventListener('deviceorientation', tilt);
    if (S.flickTrick && !this.input.motion.enabled && (S.motionAsked || this.save.data.stats.races)) addEventListener('devicemotion', motion);
  }

  _motionStart(defer = false) {
    const S = this.save.settings;
    if (!isTouchDevice() || !Input.motionSupported()) return;
    const app = P.has('motionGranted');
    if (app && !S.motionAsked) { S.motionAsked = true; this.save.write(); }   // an earlier app grants only what the save says was answered
    if (S.tilt && !this.input.tilt.enabled) this.input.enableTilt({ defer }).then(ok => { if (!ok) this._askOnFirstTap(); });
    if (this.input.motion.enabled || (!S.flickTrick && !app)) return;
    this.input.enableMotion({ defer }).then(r => {
      if (!S.flickTrick) this.input.disableMotion();
      if (r === 'granted' || r === 'unavailable') return;
      this.motionNeedsTap = true;               // only a tap may ask (iOS)
      if (S.motionAsked) this._askOnFirstTap(); // the first time, the card before the first touch race asks
    });
  }
  _askOnFirstTap() {
    if (this._tapAsk) return; this._tapAsk = true;
    const S = this.save.settings, input = this.input;
    let busy = false;
    const off = () => { this._tapAsk = false; offApp(); for (const ev of ['touchend', 'click']) removeEventListener(ev, ask, true); };
    const ask = () => {
      if (busy) return;
      const flick = !input.motionGranted && (S.flickTrick || P.has('motionGranted')) || S.flickTrick && !input.motion.enabled, tilt = S.tilt && !input.tilt.enabled;
      if (!flick && !tilt) { off(); return; }
      busy = true;
      Promise.all([flick ? input.enableMotion() : 'granted', tilt ? input.enableTilt() : true]).then(([r, tilts]) => {
        busy = false;
        if (!S.flickTrick) input.disableMotion();
        if (r === 'denied') { S.flickTrick = false; this.save.write(); this._redrawOptions(); }
        if (r !== 'retry' && tilts) off();
      });
    };
    const offApp = P.on('motion', ask);
    for (const ev of ['touchend', 'click']) addEventListener(ev, ask, { capture: true, passive: true });
  }
  /** Before the first race on an iPhone or iPad, the flick card asks for motion. True when it took over. */
  _askFlick(go) {
    const S = this.save.settings;
    if (S.motionAsked || !S.flickTrick || !this.motionNeedsTap || !isTouchDevice() || (this.flow.racers?.length || 1) !== 1 || this.input.motion.enabled) return false;
    this.menus.open('flick', { go });
    return true;
  }
  /** The player's answer on the flick card. Called from its buttons, so iOS can ask. */
  answerFlick(on, go) {
    const S = this.save.settings;
    S.motionAsked = true;
    if (!on) { S.flickTrick = false; this.save.write(); go(); return; }
    this.save.write();
    this.input.enableMotion().then(r => { if (r === 'denied' || r === 'unavailable') S.flickTrick = false; else if (r === 'retry') this._askOnFirstTap(); this.save.write(); go(); });
  }

  /** Enter or leave full screen. Must be called from a user gesture. */
  fullscreen(on) { P.fullscreen.set(on); }   // the browser's Fullscreen API, or the app's window where it has one
  /** Any screen can host phones. Pairing uses the server but is independent of the online race version. */
  canPair() { return hasServer() && (this.onlineState === 'ok' || this.onlineState === 'old'); }
  /** Phones as controllers (src/pad/screen.js), fetched the first time they are wanted: opens a code for them to join with. */
  openPhones() { return (this._phones ||= import('../pad/screen.js').then(m => new m.Phones(this))).then(p => p.open()); }
  /** This phone, in the app, is a controller for another screen now (src/pad/app.js): a /pad/ link brought its code. What was
      on this screen waits under it and is there again afterwards, a race of its own paused. False while the player is in an
      online room, which waits for nobody. */
  openPad(code) {
    if (this.online?.room || this.session?.net || this.input.phones?.ids().length) return false;
    // A phone pairing link needs the touch screen, even if this game was on a TV.
    if (P.display.using === 'external') P.display.use('device');
    this.menus.screen?.stopScan?.();   // A controller deep link covers the menu without unmounting it.
    if (this.pad) { this.pad.join(code); return true; }
    const s = this.session;
    if (s && !this.attract && s.phase !== 'intro' && s.race.state !== 'done' && !this.menus.visible) this.pause();
    // Keep the current screen visible and Back usable while the controller loads.
    // A second scan changes the destination without starting the clock over.
    const deadline = performance.now() + CONNECT_MS, screen = this.menus.screen, onClose = screen?.onClose;
    const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', media: 'not all', href: new URL('../../styles/pad.css', import.meta.url).href });
    const styled = new Promise((resolve, reject) => { css.onload = resolve; css.onerror = reject; });
    const pending = this.pad = { join: c => { code = c; }, back: () => cancel() };
    this._syncMotion();   // the controller takes over the same input while driving
    this.audio?.suspend?.(); this.input.stopRumble(); controller(true);
    const close = failed => {
      css.remove();
      this.pad = null; this._syncMotion(); controller(false); if (!document.hidden && !this.blurred) this.audio?.resumeIfAllowed?.(); this._turnScreen(); this.keepAwake(); P.chrome(this._racing); this.services.refreshState();
      if (failed && this.menus.screen === screen) this.menuNotice('Controller stalled. Give it another spin.');
    };
    let clearHint;
    const hint = setTimeout(() => { clearHint = this.menuNotice('Warming up your thumbs…'); }, 500);
    const timeout = setTimeout(() => cancel(true), deadline - performance.now());
    const leaving = () => { cancel(); onClose?.(); };
    const stop = () => {
      clearTimeout(timeout); clearTimeout(hint); clearHint?.();
      if (screen?.onClose === leaving) screen.onClose = onClose;
    };
    const cancel = failed => {
      if (this.pad !== pending) return;
      stop(); close(failed);
    };
    if (screen) screen.onClose = leaving;
    document.head.append(css);
    Promise.all([import('../pad/app.js'), styled]).then(([m]) => {
      if (this.pad !== pending) return;
      if (performance.now() >= deadline) return cancel(true);
      stop(); css.media = 'all';
      this.pad = m.showPad(this, code, close, deadline);
    }).catch(() => cancel(true));
    return true;
  }
  // The editor owns a separate lineup. Until the next grid, driver indexes
  // in the simulation, HUD, results and saved cup still refer to this race.
  canManagePlayers() {
    const f = this.flow;
    return !this.session?.net && !f.challenge && f.mode !== 'timetrial' && !!f.racers?.length;
  }
  editPlayers() {
    if (!this.canManagePlayers() || this.editingPlayers) return;
    const current = this.flow;
    this.editingPlayers = current;
    this.flow = this.nextPlayers || { ...current, privatePlay: true, cup: this.gp?.cup,
      racers: [...current.racers], devices: [...current.devices], handles: [...(current.handles || [])],
      privateSeats: current.racers.map((_, i) => current.privateSeats?.[i] ?? i) };
    this.online?.editLocalRace();
    this.menus.open('privateRoom');
  }
  savePlayers() {
    if (!this.editingPlayers) return;
    const draft = this.flow, live = this.editingPlayers;
    // Looking at the room code shouldn't change a solo race or its results.
    this.nextPlayers = draft.racers.join() !== live.racers.join() || this.online?.hasGuests() ||
      draft.devices.some((device, i) => live.devices[i] !== 'any' && live.devices[i] !== device) ? draft : null;
    this.flow = live;
    this.editingPlayers = null;
  }
  // Control changes take effect on the existing kart, even if another
  // device is still deciding whether to race next.
  rebindPlayer(seat, device) {
    const live = this.editingPlayers, s = this.session;
    if (!live || !s?.paused) return;
    const index = live.racers.findIndex((_, i) => (live.privateSeats?.[i] ?? i) === seat);
    if (index < 0 || this.input.assign.some((d, i) => i !== index && d === device)) return;
    live.devices[index] = device;
    this.input.assign[index] = device;
    s.config.players[index].device = device;
    this.padsLost = this.padsLost.filter(i => i !== index);
    s.refreshControls();
  }
  // Start on the shared clock only when somebody is on another device.
  // A keyboard and a gamepad on the same screen can still pause together.
  preparePlayers() {
    if (this.online?.solo && this.online.hasGuests()) {
      this.online.shareRace();
      return false;
    }
    this.savePlayers();
    const f = this.nextPlayers;
    if (f) {
      this.flow = f;
      this.nextPlayers = null;
      if (this.gp) this.gp.grid = Object.keys(this.gp.totals).filter(id => !f.racers.includes(id));
    }
    return true;
  }
  get localCapacity() { return this.gp ? Math.min(4, this.flow.racers.length + this.gp.grid.length) : 4; }
  /** Somebody can still come into this game with a phone, for its next race: there is a place, and a next race to be in. */
  canAddPhone() {
    const f = this.flow, s = this.attract ? null : this.session;
    return this.canPair() && !s?.net && !f.challenge && f.mode !== 'timetrial' && !!f.racers?.length && f.racers.length + (this.input.phones?.waiting().length || 0) < this.localCapacity;
  }
  /** A phone can supply a private name. Otherwise use the local preset in split screen and leave solo as You. */
  playerName(i) {
    if (this.flow.players > 1) return seatName(this, i);
    return this.input.phones?.nameOf(this.flow.devices?.[i]) || '';
  }
  /** A race starts or ends: the screen's turning, and inside an app the system's bars out of the way. */
  _lockLandscape(on) {
    this._racing = on;
    if (!on) this.input.heldSideways = null;
    this._syncMotion(); this._turnScreen(); P.chrome(on || P.display.handset);
  }
  /** A race goes either way up, and the screen turns with the phone. It is held sideways, where the app or the browser can
      (Android's, in full screen), while tilt steers, because then the phone is turned like a wheel; and on a phone that is
      held sideways, because the system's rotation lock would show the race upright there. */
  _turnScreen() {
    if (this.pad) return;
    const held = smallScreen() ? this.input.heldSideways : null;
    P.orientation(this._racing && (this.save.settings.tilt || held) ? 'landscape' : 'any', held === false);
  }
  /* ---------- a controller drops out mid-race (#353) ----------
     Like switching away, losing a controller pauses the race, and the pause panel
     says whose it was. Online the race cannot stop, so the panel shows without pausing. Plugging a controller back
     in hands it to that player; the race waits for a press of Resume, as any pause does. */
  _padLost(device) {
    const s = this.session;
    if (!s || this.attract || s.race.state === 'done' || this.menus.screen?.spec.name === 'results') return;
    // solo play merges every device: the pad only matters when it was the one driving
    const lastTVPad = !P.display.touchAvailable && !this.input.pads().some(pad => pad !== device);
    const player = this.input.assign[0] === 'any' ? (this.input.lastDevice === device || lastTVPad ? 0 : -1) : this.input.assign.indexOf(device);
    const k = s.race.players[player];
    if (!k || k.finished || this.padsLost.includes(player)) return;
    this.padsLost.push(player);
    if (s.phase !== 'intro') this._showPadNotice();   // over the flyover it waits for the countdown (onCountdown)
  }
  _padFound(device) {
    if (!this.padsLost.length) return;
    const a = this.input.assign, solo = a[0] === 'any';
    // the same controller back in its old slot, or any controller nobody is using: it goes to the first player without one
    const back = solo ? 0 : a.indexOf(device), player = back >= 0 ? back : this.padsLost[0];
    if (!this.padsLost.includes(player)) return;
    if (!solo && back < 0) {
      a[player] = device;
      const cfg = this.session?.config?.players?.[player]; if (cfg) cfg.device = device;   // a restart keeps the new pairing
      if (cfg?.key && this.session.net?.room?.unified) {
        this.online.localDevices.set(cfg.key, device);
        this.online.rememberDevices();
      }
      const live = this.editingPlayers || this.flow;
      if (live.devices?.[player] != null) live.devices[player] = device;
      const draft = this.editingPlayers ? this.flow : this.nextPlayers;
      const seat = live.privateSeats?.[player] ?? player;
      const pending = draft?.privateSeats?.indexOf(seat);
      if (pending >= 0) draft.devices[pending] = device;
      if (this.online?.solo) {
        this.online.localDevices.set('p' + (seat + 1), device);
        this.online.rememberDevices();
      }
    }
    this.padsLost = this.padsLost.filter(p => p !== player);
    this._redrawPause();
  }
  _showPadNotice() {
    const s = this.session;
    if (!s || this.attract || !this.padsLost.length) return;
    if (s.paused || s.menuOpen) this._redrawPause(); else this.pause();
  }
  /** Redraw the pause panel in place when what it should say has changed (but not over a screen opened from it). */
  _redrawPause() {
    const name = this.menus.screen?.spec.name;
    if ((name === 'pause' || name === 'onlinePause') && !this.menus.stack.length) this.menus.reset(name);
  }
  /** The pause panel's notice for a lost controller: a heading and one line, or null. */
  padNotice() {
    const lost = this.padsLost;
    if (!lost.length || !this.session || this.attract) return null;
    if (this.input.assign.length === 1) return ['Controller disconnected', this.input.remoteAlone() ? 'Reconnect it, or race with the remote.' : 'Reconnect it to keep racing.'];
    const names = lost.map(p => translate('Player {number}', { number: p + 1 }));
    if (names.length === 1) return [translate('{name}’s controller disconnected', { name: names[0] }), 'Reconnect it to keep racing.'];
    const list = new Intl.ListFormat(locale).format(names);
    return [translate('Controllers disconnected for {names}', { names: list }), 'Reconnect them to keep racing.'];
  }

  /** Keep the screen awake while racing (phones dim otherwise, especially with tilt steering). */
  _wake(on) { this._raceAwake = !!on; return this.keepAwake(); }   // the browser's wake lock, or the app's (which, unlike the browser's, is never let go by itself)

  /** A race, or phones that are being played with (Phones.busy): a screen that only hears from phones would think nobody is there. */
  keepAwake() { if (!this.pad) return P.keepAwake(!!this._raceAwake || !!this.input.phones?.busy); }

  /** Checker wipe: cover the screen, swap the scene, reveal. */
  async transition(fn) { await this.wipe.through(fn, { sound: true }); }
  /** Take down what is on the stage. Its memory is free when `this.freed` resolves. */
  _clearScene(keepView = false) {
    this.resetFlyoverTaps();
    this.staging = null;
    if (this.session || this.showroom || this.finishView) {
      // A second change can supersede one still releasing its scene. Wait for both,
      // then drop the chain of completed disposals instead of retaining it for every race.
      const free = Promise.all([this.freed, this.session?.dispose(keepView), this.showroom?.dispose(), this.finishView?.dispose()])
        .finally(() => { if (this.freed === free) this.freed = null; });
      this.freed = free;
    }
    this.finishView = keepView ? this.session.view : null;
    this.session = null; this.attract = false; this.padsLost = [];
    this.showroom = null;
    this.trackCard?.remove(); this.trackCard = null;
  }
  /** Put a race on the stage in place of what is there, in steps: take the old scene down, wait until its memory is free,
      `build` the new one (it returns the session, or null for none), then send it to the graphics card bit by bit. Two
      scenes at once, and a whole race made in one go, took more memory than an iPhone gives a page. Nothing is drawn
      meanwhile, so it belongs under the wipe, which stays until this resolves: to the session, or to null when something
      else has taken the stage. */
  async _stage(build, prepare, { demo = false } = {}) {
    this._clearScene();
    if (this._racing && this.online?.room?.phase === 'race' && this.online.room.race) watchOnline(this.online);
    const turn = this.staging = {};
    try {
      const release = this.freed;
      if (release) await Promise.all([release.then(() => breath(50)), prepare]);
      else if (prepare) await prepare;
      if (this.staging !== turn) return null;
      // Restore under the wipe, before either a local or an online race
      // builds its scenery and warms its shaders. A new demo stays cheap.
      if (!demo && this.menuQuality) {
        // Too much for the menu's demo on a TV is too much for a race there: starting over at the higher tier only made
        // the first race choppy until it had found out again.
        if (P.display.using === 'external') this.autoQuality = this.menuQuality;
        this.menuQuality = null;
        if (this.save.settings.quality === 'auto') this.gfx.startRaceQuality(this.autoQuality || detectQuality());
      }
      const meter = this.meter, began = meter && performance.now();
      const session = this.session = build();
      if (meter) meter.build = Math.max(meter.build, performance.now() - began);
      if (!session) return null;
      await breath();
      if (this.staging !== turn) return null;
      if (session.view.pending) {
        await session.view.buildDemo(breath);
        if (this.staging !== turn) return null;
      }
      await session.view.warm();
      if (this.staging !== turn) return null;
      if (session.touch) this.haptics.prepare();
      if (!demo) this.holdBack?.();
      return session;
    } finally { if (this.staging === turn) this.staging = null; }
  }

  /* ---------- title and attract race ---------- */
  /** grid: the racers on it, or any eight. */
  toTitle(grid, track, prepare) {
    const up = this._attract(grid, track, prepare);
    this.menus.reset('title'); this.audio?.music?.('menu');
    return up;
  }
  /** A picture behind the menus in place of a race: for a phone that only steers, which has nothing to draw. */
  stillScene() { this._clearScene(); this.gfx.preview('assets/bridge-wide.webp', 'assets/bridge-portrait.webp'); }
  /** A room's link, with no race behind the menus (src/main.js). `screen`: the scanned display, which leads straight in. */
  async toRoom(room, screen) {
    this.audio?.music?.('menu');
    if (!screen) { this.menus.reset('title', { still: true }); return; }
    this.titled = true;
    this.menus.reset('main', { still: true });
    // full screen may only start from a touch: the first one does it, as the title's would have
    if (P.fullscreen.supported) addEventListener('pointerup', () => this.fullscreen(true), { once: true, capture: true });
    this.goOnline({ room, screen });
  }
  /** The first title will go on by itself: in an app nothing waits for a tap, sound included. Not where a controller or a
      remote drives, whose press says which one it is (a TV, a Steam Deck, a controller that is connected), and not for a
      link, which may have something to ask there. */
  get titlePasses() { return P.native && !this.titled && !this.pad && !this.checkingChallenge && !P.openedByLink && ['phone', 'tablet', 'desktop'].includes(P.form) && !this.input.hasPad(); }
  /** Decide as the start lights lift. A controller or an invitation may have arrived during loading. */
  titleUp(title) {
    const go = this.titlePasses;
    this.titled = true;
    if (title && this.menus.screen === title) title.pass?.(go);
  }
  _attract(grid, track, prepare) {
    // Release the old grid now. A demo that finishes loading later must not clear controllers
    // assigned while the menu was already up.
    if (this.flow.quick) {
      delete this.flow.quick;
      delete this.flow.pickedRacer;
      // Returning to Main is not consent. Resume the normal flick card or
      // next-tap path without invoking a permission API on this action.
      this._motionStart(true);
    }
    this.input.assign = [];
    return this._stage(() => this._attractRace(grid, track), prepare, { demo: true });
  }
  _attractRace(grid, first) {
    const ready = FEATURED_TRACKS.filter(t => trackReady(t.id));
    const id = ready.find(t => t.id === first)?.id || ready[Math.floor(this.rng() * ready.length)].id;
    const session = new RaceSession(this, { staged: true, trackId: id, grid, cc: 150, level: 'hard', players: [], intro: false, seed: Math.floor(this.rng() * 1e5), laps: 3, quiet: true, countdown: 0.4, tv: true });
    this.attract = true;
    return session;
  }
  /** Restart the demo behind Main. A shortcut can pass through Main and
      open a picker before the wipe reaches its midpoint. Check again there. */
  raceBehind() {
    if (this.session || this.staging) return;
    // a room's link did without a race behind the title, and its tracks may still be on their way
    if (!FEATURED_TRACKS.some(t => trackReady(t.id))) { loadTrack(FEATURED_TRACKS[0].id).then(() => { if (['title', 'main'].includes(this.menus.screen?.spec.name)) this.raceBehind(); }, () => {}); return; }
    this.wipe.through(() => {
      const s = this.menus.screen;
      if (!this.session && !this.staging && s && !s.stage && !s.stillBackdrop) return this._attract();
    }, { cover: 200, reveal: 240 });
  }
  onRaceDone(session, results) {
    if (this.attract) { setTimeout(() => { if (this.attract && this.session === session) this._attract(); }, 2500); return; }
    if (session.net) { this.online?.raceDone(session); return; }   // online results come from the server: nothing goes in the save
    this._finishRace(session, results);
  }

  /* ---------- online ---------- */
  /** Online play is its own module (src/ui/online.js), fetched the first time the player goes online, so the offline game never loads it. */
  /** Is the race server there, and does it speak this build's protocol? 'ok', 'old' (this build is too old: reload), or 'down'.
      Asked at start, whenever the main menu opens, when the device comes back online or to the front, and, while the
      answer is 'down', again and again (ONLINE_RETRY_MS, then once a minute while the main menu is up), so one slow
      answer never hides Online for the visit. Only "this address has no race server" stops the asking. Each new answer
      goes to onOnlineState (the main menu redraws its Online button in place), whichever of the game and the server a
      deploy reached first. */
  checkOnline() {
    if (this._onlineBusy) return this._onlineAsk;
    clearTimeout(this._onlineRetry);
    const ask = async () => {
      if (!hasServer()) return 'none';   // a plain file server or the old address: no race server to ask
      try {
        const r = await api('/healthz', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
        if (r.status === 404) return 'none';
        const h = r.ok ? await r.json() : null;
        if (!h?.ok || !Number.isInteger(h.protocol)) return 'down';
        return ONLINE_PROTO > h.protocol ? 'down' : ONLINE_PROTO < (h.minProtocol ?? h.protocol) ? 'old' : 'ok';
      } catch { return 'down'; }
    };
    this._onlineBusy = true;
    return this._onlineAsk = ask().then(answer => {
      this._onlineBusy = false;
      const state = answer === 'none' ? 'down' : answer, was = this.onlineState;
      this.onlineState = state;
      this._onlineTries = state === 'down' ? (this._onlineTries || 0) + 1 : 0;
      if (answer === 'down') {
        const n = this._onlineTries - 1, wait = ONLINE_RETRY_MS[n] ?? 60000;
        this._onlineRetry = setTimeout(() => { if (n < ONLINE_RETRY_MS.length || this.menus.screen?.spec.name === 'main') this.checkOnline(); }, wait);
      }
      if (state !== was) this.onOnlineState?.(state);
      return state;
    });
  }
  /** An account or Screen Time change may arrive while connecting, naming a driver, or racing.
      Close the old session before another player can see or send a name from it. */
  restrictionsChanged() {
    this.onOnlineState?.(this.onlineState);
    this.pad?.refreshName?.();
    const online = this.online, spec = this.menus.screen?.spec;
    // Until a code arrives, Players belongs to the local event. Cancel a
    // request carrying the old name and rebuild the invitation under the
    // new limits. The same seats and cup stay on the stack.
    if (!online?.room && spec?.name === 'privateRoom') {
      this.openingOnline = null;
      if (online?.conn || online?.state === 'connecting') online.exit();
      this.menus.open(spec.name, spec.params, { replace: true });
      return;
    }
    if (!online || (!online.room && !online.conn && online.state === 'idle')) {
      // A local roster and split-screen name tags can outlive a Screen Time change.
      const local = !this.attract && this.session;
      if (local && !local.net && local.config.players.length === this.flow.players) {
        local.config.players.forEach((player, i) => { player.name = this.playerName(i); });
        local.setPeople();
      }
      this.menus.refreshLocalNames();
      return;
    }
    if (!(P.multiplayerRestricted || P.communicationRestricted)) return;
    if (online.solo) {
      online.exit();
      this.menus.refreshLocalNames();
      return;
    }
    const racing = online.inRace() || !!online.room && this._racing;
    online.exit();
    if (racing) online.toScene(() => this.menus.reset('main'));
    else this.menus.reset('main');
  }

  async goOnline(opts) {
    if (P.multiplayerRestricted && !opts?.controller) return;
    // Import and CSS can stall on a first visit. The same tap owns the
    // deadline through welcome. A late import must never reopen a menu.
    const from = this.menus.screen, pending = this.openingOnline;
    if (opts?.addPlayers && this.editingPlayers && this.onlineState === 'old') {
      from.onError?.('Update after this race to invite other devices.');
      return;
    }
    const reload = !opts?.controller && this.onlineState === 'old' && P.mode !== 'bundled' && !keptAt;
    if (reload && pending?.reload && pending.from === from) return;
    const started = pending && pending.from === from ? pending.started : performance.now();
    const remaining = () => Math.max(1, Math.ceil(started + CONNECT_MS - performance.now()));
    const request = this.openingOnline = { from, started, reload };
    const stale = () => this.openingOnline !== request || this.menus.screen !== from || (P.multiplayerRestricted && !opts?.controller);
    let timeout, hint, clearHint;
    const expired = !reload && new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new DOMException('Online', 'TimeoutError')), remaining());
    });
    if (!opts?.addPlayers) hint = setTimeout(() => {
      if (!stale()) clearHint = this.menuNotice(reload ? 'Updating the game…' : 'Calling the race server…');
    }, 500);
    try {
      if (reload) {
        await freshFiles();
        if (!stale()) location.reload();
        return;
      }
      if (!this.online) {
        const { Online } = await Promise.race([import('../ui/online.js'), expired]);
        if (stale()) return;
        this.online = new Online(this);
      }
      if (!opts?.addPlayers) await Promise.race([this.online.css, expired]);
      if (stale()) return;
    } catch (err) {
      if (stale()) return;
      if (err.name === 'TimeoutError') {
        track('online_connect', { ok:false, was:'connecting', why:'modules_timeout', ms:Math.round(performance.now() - started) });
      }
      if (opts?.addPlayers) {
        if (from?.el === opts.addPlayers) from.onError?.('No room code. The server missed the start.');
        return;
      }
      if (err.name === 'TimeoutError') { this.menuNotice('Can’t connect. Give it another spin.'); return; }
      if (keptAt) { location.replace('/' + goQuery({ go: 'menu' })); return; }   // a kept version with no way online is no use: back to the game as it is now
      // the server answers, so the file is there but does not fit this page, open since before a deploy: move to the
      // version the site serves now and carry on, once, as Online#_old does
      const h = P.mode !== 'bundled' && await api('/healthz', { cache: 'no-store', signal: AbortSignal.timeout(Math.min(5000, remaining())) }).then(r => r.json()).catch(() => null), race = h?.race || 'files';
      if (stale()) return;
      if (!h?.ok || lastMove.get() === race) { lastMove.set(null); this.menuNotice('Can’t connect. Give it another spin.'); return; }
      this.menuNotice('Updating the game…');
      await freshFiles();
      if (!stale()) { lastMove.set(race); location.replace(location.pathname + goQuery(opts)); }
      return;
    } finally {
      clearTimeout(timeout); clearTimeout(hint); clearHint?.();
      if (this.openingOnline === request) this.openingOnline = null;
    }
    if (opts?.addPlayers) {
      if (this.menus.screen?.el === opts.addPlayers) this.online.openGroup(opts.addPlayers, started);
      return;
    }
    if (opts?.controller) {
      // Reuse the code keypad and camera without entering a room or opening a race connection.
      if (this.menus.screen?.spec.name === 'phoneOptions') this.menus.open('onlineJoin', { controller: true });
      return;
    }
    this.online.enter(opts, started);
  }

  /* ---------- showroom ---------- */
  showRoomFor(racers, opts) {
    if (!this.showroom) { this._clearScene(); this.showroom = new Showroom(this.gfx); }
    this.showroom.setRacers(racers, opts);
  }

  /* ---------- starting races ---------- */
  _players() {
    const f = this.flow;
    return f.racers.map((racerId, i) => ({ racerId, device: f.devices[i] || 'any', name: this.playerName(i), autoTrick: this.save.settings.autoTrick || this.input.touch.active, smartSteer: f.quick || this.save.settings.smartSteer }));
  }
  // A lineup pick follows the player to the next course. Track links let
  // each course pick its own host. Only the first grid is behind the loader.
  startQuick(trackId, firstGrid, pickedRacer = this.flow.pickedRacer) {
    if (P.native || !TRACKS.some(t => t.id === trackId)) return;
    if (!trackReady(trackId)) return this._awaitTrack(trackId, () => this.startQuick(trackId, firstGrid, pickedRacer));
    // A guest can join after the podium appears, even while the new track
    // loads. Honor their seat and any new driver pick before building the grid.
    const last = this.lastConfig;
    if (!firstGrid && this.flow.quick && last?.quick && this.flow.racers?.length &&
        (this.input.phones?.waiting().length || this.flow.racers.length > 1 || this.flow.racers[0] !== last.players[0].racerId)) {
      this.input.phones?.lineup();
      this.flow.track = trackId;
      return this._race({ ...last, trackId, quickAction: 'next', grid: undefined, players: this._players() });
    }
    const field = firstGrid || quickGrid(trackId, this.rng, pickedRacer);
    this.flow = { quick: true, pickedRacer, mode: 'vs', players: 1, devices: ['any'], racers: [field.at(-1)], track: trackId, cc: 150, level: 'easy' };
    this.gp = null;
    return this._race({ quick: true, quickAction: firstGrid ? 'entry' : 'next', guideAssist: true, mode: 'race', trackId, cc: 150, level: 'easy', intro: false,
      grid: field.slice(0, -1), players: this._players() }, '', !!firstGrid);
  }

  startSingle(trackId) {
    if (this._askFlick(() => this.startSingle(trackId))) return;
    const f = this.flow; this.gp = null; this.input.phones?.lineup();
    if (f.mode === 'timetrial') { this.save.data.last.trialTrack = trackId; /* (a field of `last` that the save only carries) */ this.save.write(); this.onShortcuts?.(); }
    this._race({ trackId, cc: f.cc || this.save.data.last.cc, level: f.level || 'normal', players: this._players(), ...(f.cpus === false && f.players > 1 && { grid: [] }), mode: f.mode === 'timetrial' ? 'timetrial' : 'race' });
  }
  /** A friend's challenge (ui/challenge.js), once the racer is picked: its track, or its cup. */
  startChallenge() { const c = this.flow.challenge; if (c.mode === 'cup') this.startCup(c.cupDef); else this.startSingle(c.trackDef.id); }
  startCup(cup, grid = null) {
    if (this._askFlick(() => this.startCup(cup, grid))) return;
    const tracks = cupTracks(cup);
    // A failed start must not overwrite another cup's saved standings.
    if (!trackReady(tracks[0])) return this._awaitTrack(tracks[0], () => this.startCup(cup, grid));
    if (!grid) { this.gp = null; this.input.phones?.lineup(); }
    const f = this.flow, humans = f.racers.map(id => RACER_BY_ID[id]);
    const rivals = grid || (f.cpus === false && humans.length > 1 ? [] : null) || this.rng.shuffle(RACERS.filter(r => !humans.includes(r))).slice(0, 8 - humans.length).map(r => r.id);
    const field = [...rivals, ...f.racers];
    // places: each racer's finish in every race so far, for the countback on a tie (cupOrder in content/cups.js)
    this.gp = { cup, tracks, index: 0, grid: rivals, totals: Object.fromEntries(field.map(id => [id, 0])), places: Object.fromEntries(field.map(id => [id, []])), order: null, cc: f.cc, level: f.level };
    track('cup_start', { cup: cup.id, cc: f.cc, level: f.level, players: f.racers.length, racers: f.racers, challenge: f.challenge?.id });
    this._gpRace();
  }
  _gpRace() {
    const g = this.gp;
    keepCup(this, false); this.onShortcuts?.();
    if (this.online?.solo && this.online.room.solo?.trackId !== g.tracks[g.index])
      this.online.conn.send({ t:'soloTrack', id:g.tracks[g.index] });
    this.online?.publishGrid();
    this._race({ trackId: g.tracks[g.index], cc: g.cc, level: g.level, players: this._players(), grid: g.grid, order: g.order, mode: 'race' }, translate(g.cup.name) + ' · ' + translate('Race {race} of {total}', { race: g.index + 1, total: g.tracks.length }));
  }
  /** Go on with the cup that was under way when the game was closed or left (src/game/resume.js): the standings as they
      were, and the race that was interrupted from its grid again. Players who shared the screen take their places first
      (the Join screen), unless all of them are there. False when there is no such cup. */
  continueCup() {
    const c = keptCup();
    if (!c) return false;
    const M = this.menus, n = c.racers.length;
    if (M.screen?.spec.name === 'title') M.reset('main');
    this.flow = { mode: 'gp', players: n, handles: c.handles, racers: [...c.racers], devices: n > 1 ? [...c.devices] : ['any'], cc: c.cc, level: c.level };
    if (c.privateSeats) Object.assign(this.flow, { privatePlay: true, privateSeats: c.privateSeats, cup: c.cup, cpus: c.grid.length + n === 8 });
    const ch = c.challenge;
    if (ch && ch.cup === c.cup.id && Number.isFinite(ch.points)) this.flow.challenge = { ...ch, cupDef: c.cup };
    const there = d => (d.startsWith('phone') ? this.input.phones?.seat(d) : d.startsWith('pad') ? this.input.pads().includes(d) : d.startsWith('kb') && hasKeyboard());
    if (n === 1 || (new Set(c.devices).size === n && c.devices.every(there))) this.resumeCup(c);
    else { this.gp = this._cupOf(c, c.grid); M.open('join', { n, cup: c }); }   // (the phones see a cup under way: everybody keeps their racer)
    return true;
  }
  /** The kept cup's next race, or its final standings when all have been run. A player who is not here any more (no device)
      leaves their racer to the CPU. */
  resumeCup(c) {
    if (this._askFlick(() => this.resumeCup(c))) return;
    // The last driver can leave the Join screen while the track is arriving.
    if (!this.flow.devices.some(Boolean)) return;
    const next = c.tracks[c.next];
    if (next && !trackReady(next)) return this._awaitTrack(next, () => this.resumeCup(c));
    const f = this.flow, here = f.devices.map(d => !!d), grid = [...c.grid, ...f.racers.filter((_, i) => !here[i])];
    if (f.players > 1) f.handles = lineup(this).filter((_, i) => here[i]);
    if (f.privateSeats) f.privateSeats = f.privateSeats.filter((_, i) => here[i]);
    f.racers = f.racers.filter((_, i) => here[i]); f.devices = f.devices.filter(Boolean); f.players = f.racers.length;
    if (f.devices.length === 1) f.devices = ['any'];
    this.gp = this._cupOf(c, grid);
    track('cup_resume', { cup: c.cup.id, race: c.next + 1, cc: c.cc, players: f.players });
    if (c.raced) this.gpNext(); else { this.input.phones?.lineup(); this._gpRace(); }
  }
  _cupOf(c, grid) { return { cup: c.cup, tracks: c.tracks, index: c.index, grid, totals: c.totals, places: c.places, order: c.order || null, cc: c.cc, level: c.level }; }
  /** For the icon menus of the apps (shortcuts.state in docs/native/architecture.md): the cup to continue, and the last Time Trial. onShortcuts() is called when either changes. */
  shortcuts() {
    const c = cupNow(), last = this.save.data.last, t = FEATURED_TRACKS.find(t => t.id === last.trialTrack);
    return { cup: c && { title: c.title, race: c.race, races: c.races }, track: t ? { id: t.id, name: t.name, best: this.save.bestFor(t.id, trialKey(last.trialCc))?.race ?? null } : null };
  }
  /** Local picks and online race starts both wait on the same track file. The
      menu remains usable, and leaving it disarms even a request that never settles. */
  waitForTrack(id, { current, leave } = {}) {
    this.cancelTrackWait?.();
    const screen = this.menus.screen, close = screen?.onClose, back = screen?.onBack;
    const plain = P.edition === 'store' && id === 'apple-park';
    const name = !plain && TRACK_BY_ID[id]?.name, lines = !plain && TRACK_WAITS[id];
    return new Promise(resolve => {
      let note = this.note, message, retry, shown = false;
      const done = result => {
        if (this.cancelTrackWait !== cancel) return;
        this.cancelTrackWait = null;
        clearTimeout(message); clearTimeout(retry); clearTimeout(deadline);
        if (screen) { screen.onClose = close; screen.onBack = back; }
        if (shown && this.note === note) this._note(null);
        resolve(result);
      };
      const cancel = this.cancelTrackWait = () => done(null);
      if (screen) {
        screen.onClose = () => { done(current ? null : false); close?.(); };
        if (leave) screen.onBack = () => { cancel(); leave(); return false; };
      }
      const deadline = setTimeout(() => done(false), 10000);
      const show = i => {
        if (!screen || this.menus.screen !== screen || this.note !== note || (shown && note?.el.textContent !== note?.text)) return;
        const loading = name ? translate('Loading {track}…', { track: translate(name) }) : translate('Loading the track…');
        this._note(loading + (lines ? ' ' + translate(lines[i]) : ''));
        note = this.note; shown = true;
        if (!i && lines) message = setTimeout(() => show(1), 4000);
      };
      message = setTimeout(() => show(0), 250);
      const load = () => {
        if (current && !current()) return cancel();
        loadTrack(id).then(() => done(true), () => {
          // Online the race has already started. Retry until the deadline.
          if (!current) done(false);
          else if (this.cancelTrackWait === cancel) retry = setTimeout(load, 1000);
        });
      };
      load();
    });
  }
  /** A track picked before it has arrived (seconds after the first ever visit's title, on a slow connection): say so,
      and start the race when it is in, unless the player has moved on to something else. */
  async _awaitTrack(trackId, start) {
    const from = this.menus.screen, ok = await this.waitForTrack(trackId);
    if (ok == null) return;
    if (ok && this.menus.screen === from) return start();
    // Cancelling a first download releases the lobby. Between courses the
    // standings still own it, so a retry can safely continue the same cup.
    if (this.online?.solo && !this.gp) this.online.finishSolo();
    if (this.menus.screen !== from) return;
    this.menuNotice('Track didn’t load. Give it another spin.');
  }
  /** A retry may clear its own message early, without erasing a newer one. */
  menuNotice(text) {
    this._note(text);
    let note = this.note;
    const clear = () => { if (note && this.note === note) this._note(null); note = null; };
    setTimeout(clear, 5000);
    return clear;
  }
  /** One line on the menu screen that is up: under its heading, or at the top of a screen without one. null puts back what was there. */
  _note(text) {
    const was = this.note; this.note = null;
    if (was) { if (was.line == null) was.el.remove(); else if (was.el.textContent === was.text) was.el.textContent = was.line; was.el.classList.remove('noted'); }
    const screen = this.menus.screen?.el;
    if (!text || !screen) return;
    const head = screen.querySelector('.menu-head h1'), line = head && head.parentElement.querySelector('p');
    const p = line || el(head ? 'p' : 'div', head ? '' : 'menu-note');
    this.note = { el: p, text, line: line ? line.textContent : null };
    p.setAttribute('role', 'status'); p.classList.add('noted'); p.textContent = text;
    if (!line) (head ? head.parentElement : screen).appendChild(p);
  }

  _race(config, cupLine = '', booting = false) {
    if (!trackReady(config.trackId)) return this._awaitTrack(config.trackId, () => this._race(config, cupLine, booting));
    this.cancelTrackWait?.();
    this._note(null);
    this.lastConfig = config; this.lastCupLine = cupLine; this.flow.raced = true;
    step('race', { track: config.trackId, mode: config.mode, cc: config.cc, players: config.players?.length, tv: config.auto || undefined });   // the trail: from here the next race is being made
    this.menus.close(); this._wake(true); this._lockLandscape(true);
    const stage = async () => {
      const session = await this._stage(() => {
        config.seed = Math.floor(this.rng() * 1e6); config.staged = true;
        return config.quick ? new GuideRace(this, config) : new RaceSession(this, config);
      }, booting ? this.gfx.prepareTitle() : undefined);
      if (!session) return;
      if (this.online?.solo) this.online.soloStatus();
      const def = TRACK_BY_ID[config.trackId];
      if (config.quick) { this.audio?.music?.(def.music || def.id); return; }
      const card = this.trackCard = el('div', 'track-card');
      card.innerHTML = `${cupLine ? `<div class="cup-line">${cupLine}</div>` : ''}<h1>${def.name}</h1><p>${def.tagline || ''}</p>`;
      this.ui.appendChild(card);
      if (session.phase !== 'intro') setTimeout(() => { if (this.session === session) this.onCountdown(); }, 1400);
      this.audio?.music?.(def.music || def.id);
      this.audio?.say?.('track_' + def.id, { force: true, delay: 0.7 });
    };
    return booting ? stage() : this.transition(stage);
  }
  /** Called by the session when the flyover ends. */
  onCountdown() { const c = this.trackCard; if (c) { c.classList.add('out'); setTimeout(() => c.remove(), 450); this.trackCard = null; } this._showPadNotice(); }

  restartRace() {
    if ((this.editingPlayers || this.nextPlayers || this.online?.solo && this.online.hasGuests()) && !this.flow.challenge) {
      if (!this.preparePlayers()) return;
      this.session?.tally?.end('restart');
      this.input.phones?.lineup();
      if (this.gp) return this._gpRace();
      const config = this.lastConfig;
      return this._race({ ...config, players: this._players(), grid: this.flow.cpus === false && this.flow.players > 1 ? [] : undefined,
        quickAction: config.quick ? 'again' : undefined });
    }
    const config = this.lastConfig;
    if (!config) return;
    if (this.input.phones && !this.gp && !this.flow.challenge) {
      const previous = config.players[0]?.racerId;
      this.input.phones.lineup(); config.players = this._players();
      // A phone can also pick a driver who was one of the preloaded rivals.
      if (config.quick && (config.players.length > 1 || config.players[0]?.racerId !== previous)) delete config.grid;
    }
    this.session?.tally?.end('restart');
    const { autoTrick, smartSteer } = this.save.settings;
    const players = config.players.map(player => ({ ...player, autoTrick, smartSteer: config.guideAssist ?? smartSteer }));
    this._race({ ...config, players, quickAction: config.quick ? 'again' : undefined }, this.lastCupLine);
  }
  /* Run the finished cup again from race 1: same cup, class, level, racer picks, and rival grid; the
     standings start empty. The recorded result in the save is untouched — a better run replaces it. */
  restartCup() { const g = this.gp; if (g) { this.input.phones?.lineup(); this.startCup(g.cup, g.grid); } }
  /** Out of a race, its results, or a cup. A cup with a race behind it can be gone on with later (Continue cup). */
  _leave() { this.nextPlayers = this.editingPlayers = null; if (this.gp && !this.gp.index && !keptCup()?.raced) dropCup(); this.gp = null; this.flow.raced = false; this.input.phones?.settle(); this.onShortcuts?.(); }
  backToRacers() {
    this._leave(); this._wake(false); this._lockLandscape(false);
    this.transition(() => {
      const up = this._attract();
      this.online?.finishSolo();
      this.menus.reset('racers', { player: 0 });
      this.menus.stack.push({ name:'main', params:{} });
      return up;
    });
  }
  backToTracks() { if (P.native) this._wake(false); this.transition(() => { const up = this._attract(); this.menus.reset('main'); this.menus.open('tracks'); return up; }); }
  quitToMenu() { this._leave(); this._wake(false); this._lockLandscape(false); this.transition(() => { const up = this._attract(); this.menus.reset('main'); this.audio?.music?.('menu'); return up; }); }

  /* ---------- pause ---------- */
  /** Nobody is at the game any more: a race that is being driven stops here. */
  _pauseRacing() { const s = this.session; if (s && !this.attract && s.phase === 'racing' && !s.paused && !this.menus.visible) this.pause(); }
  /** A browser's Back belongs to the race while one is on, and to the page again once the pause menu is up. */
  _backPauses() {
    const s = this.session, M = this.menus;
    if (!s || this.attract || this.pad || s.race.state === 'done') return false;
    return !(M.visible && !M.stack.length && ['pause', 'onlinePause'].includes(M.screen?.spec.name));
  }
  pause() {
    if (!this.session || this.attract || this.session.paused || this.session.menuOpen) return;
    this.session.setPaused(true); this.session.touch?.setVisible(false);
    this.menus.reset(this.session.net ? 'onlinePause' : 'pause'); this._syncMotion();
  }
  resume() {
    this.savePlayers();
    this.menus.close(); this._syncMotion(); this.session?.setPaused(false); this.session?.touch?.setVisible(this.session.phase !== 'intro');
    this.holdBack?.();
  }

  /* ---------- results ---------- */
  _finishRace(session, results) {
    const cfg = session.config, def = TRACK_BY_ID[cfg.trackId];
    const humans = results.filter(r => r.isPlayer).sort((a, b) => a.rank - b.rank), mine = humans[0];
    let records = null;
    if (mine) {
      // Every local player's run is up for the track's bests: the fastest finish and the fastest lap, whoever set them.
      // The race counts once in the stats, and as a win when any of them won; coins and hits are each kart's own, so they add up.
      const fastest = humans.filter(r => !r.estimated && isFinite(r.time)).reduce((b, r) => (b && b.time <= r.time ? b : r), null);
      const lapper = humans.filter(r => isFinite(r.bestLap)).reduce((b, r) => (b && b.bestLap <= r.bestLap ? b : r), null);
      const saved = this.save.recordRace(cfg.trackId, cfg.mode === 'timetrial' ? trialKey(cfg.cc) : cfg.cc, fastest ? fastest.time : NaN, lapper ? lapper.bestLap : NaN, (fastest || mine).racer.id, cfg.mode !== 'timetrial' && mine.rank === 1);
      // who set each, so the results screen names the right player
      records = { ...saved, raceBy: saved.newBestRace ? fastest.playerIndex : null, lapBy: saved.newBestLap ? lapper.playerIndex : null, players: humans.length };
      if (cfg.mode === 'timetrial' && session.rec && saved.newBestRace && fastest.kart === session.race.players[0]) this.save.setGhost(cfg.trackId, cfg.cc, session.rec.ghost(fastest.time));
      const st = this.save.data.stats;
      for (const r of humans) { st.coins += r.stats.coins; st.hitsGiven += r.stats.hitsGiven; st.hitsTaken += r.stats.hitsTaken; }
      this.services?.raceDone(session, results, saved.newBestRace ? fastest : null);   // inside an app: achievements and the Time Trial board
      this.save.write();
    }
    let gp = null;
    if (this.gp) {
      const g = this.gp;
      for (const r of results) { const id = r.racer.id; g.totals[id] = (g.totals[id] || 0) + (GP_POINTS[r.rank - 1] || 0); (g.places[id] ||= [])[g.index] = r.rank; }
      g.order = results.map(r => r.racer.id);
      gp = { totals: g.totals, index: g.index, count: g.tracks.length, last: g.index === g.tracks.length - 1 };
      keepCup(this, true); this.onShortcuts?.();
      if (this.online?.solo) {
        this.online.soloStatus();
        if (!gp.last) this.online.publishGrid();
      }
    }
    for (const h of session.huds) h.setVisible(false);
    session.touch?.setVisible(false); this._lockLandscape(false);
    if (P.native) this._wake(false);   // an app's keep-awake holds until told (a browser's lock lasts while the results show, as it always has)
    // a single race gets the cup's finish framing on the one results screen (#243)
    if (!gp && cfg.mode === 'race') this._raceFinish({ results, track: def, records, session });
    else this.menus.reset('results', { results, gp, track: def, records, reel: makeReel(session, results), trialCc: cfg.mode === 'timetrial' ? cfg.cc : null, trialBest: session.trialBest });
    this.audio?.event?.('results', cfg.mode === 'timetrial' ? null : mine?.rank);
    this.audio?.music?.('results');
  }
  /* The finish uses the menu's kart portraits. Retire the race under the wipe
     without building another 3D scene behind the opaque results. */
  _raceFinish({ results, track, records, session }) {
    // A new lineup can replace or remove a seat. Credit the driver who finished.
    const names = this.flow.racers.map((_, i) => this.playerName(i));
    if (names.length > 1) results = results.map(r => r.isPlayer ? { ...r, alias:names[r.playerIndex] } : r);
    this.menus.close();
    this.transition(() => {
      // Keep the finished scene for the reel only until the next stage.
      const reel = makeReel(session, results);
      this._clearScene(!!reel?.playable);
      if (this.nextPlayers || this.online?.solo && this.online.friendsWaiting()) {
        if (this.nextPlayers) this.flow = this.nextPlayers;
        this.nextPlayers = null;
        this.flow.privatePlay = true;
      }
      if (!this.flow.privatePlay && this.online?.solo) this.online.exit();
      // The room can change the rules for the next race and return to this one.
      this.menus.reset('results', { results, gp: null, track, records, names, reel, raceCc: session.config.cc });
      // Let guests advance only once a late podium wipe can't steal their picker.
      this.online?.finishSolo();
    });
  }
  /** The cup's standings, best first, ties settled by countback (cupOrder). */
  cupStandings() {
    const g = this.gp, humans = new Set(this.flow.racers);
    return cupOrder(g.totals, g.places).map(id => ({ racer: RACER_BY_ID[id], points: g.totals[id], isPlayer: humans.has(id) }));
  }
  gpNext() {
    const g = this.gp; if (!g) return;
    const next = g.tracks[g.index + 1];
    if (next) {
      // Results stay interactive while loading. A retry must ask for the same race.
      if (!trackReady(next)) return this._awaitTrack(next, () => this.gpNext());
      if (!this.preparePlayers()) return;
      g.index++; this.input.phones?.lineup(); this._gpRace(); return;
    }
    // final standings and podium
    const standings = this.cupStandings();
    const playerRanks = standings.map((s, i) => (s.isPlayer ? i + 1 : 99)).filter(r => r < 99);
    const best = Math.min(...playerRanks), bestPts = standings[best - 1].points, stars = cupStars(best, bestPts, g.tracks.length);
    this.save.recordCup(g.cup.id, g.cc, best, bestPts, stars);
    this.services?.cupDone();
    dropCup(); this.onShortcuts?.();
    track('cup_end', { cup: g.cup.id, cc: g.cc, level: g.level, players: playerRanks.length, rank: best, points: bestPts, stars });
    this.menus.close();
    this.transition(() => {
      this._clearScene();
      this.menus.reset('cupResults', { cup: g.cup, standings, playerRanks, stars });
      this.audio?.event?.('podium', best);
    });
  }
}
export { CUPS };
