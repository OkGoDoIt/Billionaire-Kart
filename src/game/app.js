/* The app shell: owns the renderer, input, saved data, and menus, and moves
   between the title's attract race, the showroom, races, and results. */
import { Gfx, detectQuality, breath } from '../render/gfx.js';
import { Input } from '../core/input.js';
import { isTouchDevice } from '../ui/touch.js';
import { keyboardBindings } from '../core/keyboard.js';
import { Save, trialKey } from '../core/save.js';
import { Menus } from '../ui/menus.js';
import { handleInstallAction, takeRoom, announceApp } from '../ui/install.js';
import { Wipe } from '../ui/wipe.js';
import { Showroom } from '../render/showroom.js';
import { RaceSession, MAX_FRAME_TIME } from './session.js';
import { AudioEngine } from '../audio/audio.js';
import { TRACKS, TRACK_BY_ID, trackReady, loadTrack } from '../content/tracks.js';
import { RACERS, RACER_BY_ID } from '../content/racers.js';
import { CUPS, cupTracks, GP_POINTS, cupStars, cupOrder } from '../content/cups.js';
import { makeRng } from '../core/util.js';
import { track, context, whenLeaving, share, savedChoice } from '../core/tally.js';
import { step } from '../core/flight.js';
import { watchPicture, watchOnline } from './troubles.js';
import { hasServer, api, goQuery, freshFiles, lastMove, keptAt } from '../core/server.js';
import { installContext } from '../ui/install.js';
import P from '../platform/platform.js';
import { smallScreen } from '../platform/device.js';
import { Haptics } from '../platform/haptics.js';
import { Services } from '../platform/services.js';
import { installBring } from '../ui/bring.js';

/* The online protocol this build speaks (the same number as PROTO in src/net/conn.js, which is only loaded on demand). */
const ONLINE_PROTO = 1;
/* While the race server does not answer: ask again after these waits, then once a minute while the main menu is up (App#checkOnline). */
const ONLINE_RETRY_MS = [2000, 5000, 10000, 20000];
/* Inside an app the first title goes on to the main menu by itself this long after it is drawn (App#titleUp). The loading
   screen takes the first half second to lift, which leaves two to read it. */
const TITLE_MS = 2500;
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

export class App {
  constructor(canvas, ui, { quality = null } = {}) {
    this.ui = ui; this.save = new Save();
    // the App Store's edition: the save, which the app keeps, remembers that statistics are off even if the web view's storage was emptied
    savedChoice(this.save.settings.statistics);
    const q = quality || (this.save.settings.quality === 'auto' ? detectQuality() : this.save.settings.quality);
    this.gfx = new Gfx(canvas, { quality: q });
    // automatic quality: a device that cannot hold its frame rate even at the smallest picture drops a tier
    this.gfx.onStruggle = () => { const order = ['ultra', 'high', 'medium', 'low'], i = order.indexOf(this.gfx.qualityName); if (this.save.settings.quality === 'auto' && !quality && i >= 0 && i < order.length - 1) { this.autoQuality = order[i + 1]; this.gfx.scale = 1; this.gfx.applyQuality(this.autoQuality, { live: true }); track('quality_drop', { from: order[i], to: order[i + 1], track: this.session?.config.trackId, attract: this.attract }); } };
    this._describeVisit();
    // what the game was doing each time it left the screen, and the drawing surface being taken away (a phone under memory pressure)
    whenLeaving(() => ({ screen: this.menus?.screen?.spec.name, racing: !!this.session && !this.attract, track: this.session && !this.attract ? this.session.config.trackId : undefined }));
    watchPicture(this, canvas);
    this.input = new Input();
    this.input.keyBinds = keyboardBindings(this.save.settings.keyBinds);
    this.menus = new Menus(this);
    // what the apps add (src/platform/): device haptics, game services, and the confirm screen for brought-in progress
    this.haptics = new Haptics(this);
    this.services = P.services = new Services(this);
    this.services.bootCheck();   // inside an app: what the save has already earned (nothing in a browser)
    installBring(this.menus, this);
    this.audio = new AudioEngine(this.save);
    this.session = null; this.showroom = null; this.attract = false; this.flow = {}; this.gp = null; this.inputs = []; this._racing = false;
    this.wipe = new Wipe(canvas.parentElement);
    this.wipe.onSound = k => this.audio?.play?.('wipe_' + k);
    this.rng = makeRng(Date.now() & 0xffff);
    this.input.onMenu = (a, d) => this.onMenu(a, d);
    this.input.onSystemKey = e => this._systemKey(e);
    this.input.onJoinKey = (device, code) => this.menus.screen?.spec.name === 'join' && device !== 'kb' && (this.menus.screen.joinKey ? this.menus.screen.joinKey(device, code) : this.menus.handle('confirm', device));
    this.input.onAnyInput = () => this.audio?.unlock?.();
    this.padsLost = [];   // local players whose controller dropped out mid-race (#353)
    this.input.onPadLost = i => this._padLost('pad' + i);
    this.input.onPadFound = i => this._padFound('pad' + i);
    try { if (sessionStorage.getItem('bk-pad-screen')) this.openPhones(); } catch { /* no storage */ }   // this page was reloaded with phones paired: they carry on
    // sound may only start from a gesture, and which gestures count differs by browser: listen for all of them
    for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(ev, () => this.audio?.unlock?.(), { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.audio?.suspend?.(); else if (!P.has('audioMix') && !this.blurred) this.audio?.resumeIfAllowed?.(); });   // (that app first says whether something else is playing, then 'resume')
    this.input.onHeld = () => this._turnScreen();
    document.addEventListener('visibilitychange', () => { if (document.hidden) this._pauseRacing(); });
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
    P.on('resume', d => { if (d.reason === 'blur') this.blurred = false; if (!this.blurred) this.audio?.resumeIfAllowed?.(); });
    P.on('back', () => this.onMenu('back', 'kb'));
    if (P.has('window')) P.window.get();   // a desktop app may start in full screen: the full-screen key starts from the truth
    this.applySettings(true);
    this._motionStart();
    this.checkOnline();
    // the network came back, or the game came back to the front: ask again now, and start the retries over
    const recheck = () => { this._onlineTries = 0; this.checkOnline(); };
    addEventListener('online', recheck);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) recheck(); });
    // an installed copy opened by a room link (Chrome on Android and computers): the manifest's launch_handler
    // keeps the running game, which takes the link here; the launch that started the page is the title's (?room=)
    const bootUrl = location.href;
    let firstLaunch = true;
    window.launchQueue?.setConsumer?.(p => {
      const url = p?.targetURL, wasFirst = firstLaunch; firstLaunch = false;
      if (!url || (wasFirst && url === bootUrl)) return;
      const room = new URL(url).searchParams.get('room');
      if (room) this.openRoomLink(room);
    });
    // the installed game: a room link opened in the browser a moment ago left its room for us (src/ui/install.js);
    // look when the game starts and whenever it comes back to the front
    // the App Store's app is a guest until it goes online: it leaves the server no note that this device has it
    const claim = () => { if (P.edition !== 'store') announceApp(); takeRoom().then(room => { if (room) this.openRoomLink(room); }); };
    claim();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) claim(); });
  }

  /** Share play statistics, the App Store edition's switch in Options (src/core/tally.js). */
  shareStatistics(on) { this.save.set('statistics', on); share(on); if (on) this._describeVisit(); }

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
  openRoomLink(room) {
    if (this.session && !this.attract) { if (P.native) import('../platform/links.js').then(m => m.routeLink(this, { room })).catch(() => {}); return; }
    if (!this.menus.screen || this.menus.screen.spec.name === 'title') { this.titleOffers({ room }); this.menus.screen?.onRoomLink?.(); return; }
    if (this.online?.room?.code === room) return;
    this.titleOffers();
    this.goOnline({ room });
  }
  /** What the title's tap leads to: the room or the friend's challenge of the last link ({ room } or { c }, kept in the
      address), or neither once another link was taken. */
  titleOffers(offer = {}) {
    const u = new URL(location.href);
    for (const k of ['room', 'c']) if (offer[k]) u.searchParams.set(k, offer[k]); else u.searchParams.delete(k);
    history.replaceState(history.state, '', u);
    this.challengeAsk = null;
  }

  /* ---------- loop ---------- */
  run() {
    let last = performance.now();
    const frame = now => {
      // Clamped both ways. The frame clock can step backwards (a GPU process restart, a tab frozen and restored, and the
      // very first frame, whose timestamp can predate `last`); a negative step would put the simulation in debt (#103).
      const dt = Math.max(0, Math.min(MAX_FRAME_TIME, (now - last) / 1000)); last = now;
      const began = performance.now();
      this.inputs = this.input.poll(dt);
      if (this.staging) { /* the next scene is being made (_stage): nothing is drawn until it is whole */ }
      else if (this.quiet?.holds()) this.gfx.still();   // behind another window (src/platform/quiet.js)
      else if (this.session) {
        if (P.native && !this.attract && !this.menus.visible) { P.state(this.services.raceState()); P.backHandling(true); }   // a race on screen (the app only hears of changes)
        this.session.frame(dt);
        if (this.blurred && !this.session?.net) this._pauseRacing();
      } else if (this.showroom) { this.showroom.update(dt); this.gfx.render(dt); }
      else this.gfx.render(dt);
      this.gfx.worked?.(performance.now() - began);   // dynamic resolution needs to know whose time a slow frame was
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
    const want = S.quality === 'auto' ? (this.autoQuality || detectQuality()) : S.quality;
    if (!initial && want !== this.gfx.qualityName) this.gfx.applyQuality(want);
    this.input.setPadBindings(S.padBinds, S.padSteer);
    if (this.session?.touch) this.session.touch.autoGo = S.autoGo;
    if (!S.tilt) this.input.disableTilt(); else if (!initial && !this.input.tilt.enabled) this.input.enableTilt().then(ok => { if (!ok) { S.tilt = false; this.save.write(); this._redrawOptions(); } });
    // flick to trick: turning it on in Options is a tap, so iOS can ask right there
    if (!S.flickTrick) this.input.disableMotion();
    else if (!initial && !this.input.motion.enabled && isTouchDevice()) {
      S.motionAsked = true; this.save.write();
      this.input.enableMotion().then(r => { if (r === 'denied' || r === 'unavailable') { S.flickTrick = false; this.save.write(); this._redrawOptions(); } else if (r === 'retry') this._askOnFirstTap(); });
    }
    if (this._racing) this._turnScreen();
    this.audio?.setVolumes?.(S.music, S.sfx);
    this.shake = S.shake;
    const session = this.session;
    if (session) {
      for (const cam of session.view.cams) cam.shakeScale = S.shake === false ? 0 : 1;
      for (const kart of session.race.players) {
        const touch = !!session.touch && kart.playerIndex === session.touchIndex;
        kart.autoTrick = touch ? !this.flickReady() : S.autoTrick;
        kart.assist.steer = session.config.mode !== 'timetrial' && (touch || S.smartSteer) ? 1 : 0;
      }
    }
  }

  _redrawOptions() { if (this.menus.screen?.spec.name === 'options') this.menus.open('options', {}, { replace: true }); }

  /* ---------- flick to trick (touch) ----------
     On by default. On load it simply starts where the browser shares motion without a
     tap (Android, or iOS that already said yes this visit). iOS otherwise asks, and only
     from a tap: the first time, a card before the first touch race explains it and asks
     (s_flick in src/ui/menus.js); after that the first tap of each visit asks again,
     because iOS may forget between visits. Until motion is flowing, touch tricks stay
     automatic, and so do the hints.
     Tilt to steer starts the same way, if it is on.
     An app with 'motionGranted' answers for the player: no card and no question. The iPhone's
     app says when the page may ask ('motion'), so there it does not even take a tap. An app
     listens with flicks off too: the sensor also says how the phone is held (_turnScreen). */
  /** The touch player's tricks come from flicks right now. */
  flickReady() { const m = this.input.motion; return !!this.save.settings.flickTrick && m.enabled && m.available; }
  /** The touch player is set up to flick (it may still be waiting for this visit's first tap). */
  flickChosen() { const m = this.input.motion; return !!this.save.settings.flickTrick && Input.motionSupported() && (m.available || !m.enabled); }
  _motionStart() {
    const S = this.save.settings;
    if (!isTouchDevice() || !Input.motionSupported()) return;
    const app = P.has('motionGranted');
    if (app && !S.motionAsked) { S.motionAsked = true; this.save.write(); }   // an earlier app grants only what the save says was answered
    if (S.tilt) this.input.enableTilt().then(ok => { if (!ok) this._askOnFirstTap(); });
    if (!S.flickTrick && !app) return;
    this.input.enableMotion().then(r => {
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
      const flick = !input.motionHeard && (S.flickTrick || P.has('motionGranted')) || S.flickTrick && !input.motion.enabled, tilt = S.tilt && !input.tilt.enabled;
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
  /** A race starts or ends: the screen's turning, and inside an app the system's bars out of the way. */
  _lockLandscape(on) { this._racing = on; this._turnScreen(); P.chrome(on); }
  /** A race goes either way up, and the screen turns with the phone. It is held sideways, where the app or the browser can
      (Android's, in full screen), while tilt steers, because then the phone is turned like a wheel; and on a phone that is
      held sideways, because the system's rotation lock would show the race upright there. */
  _turnScreen() {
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
    const player = this.input.assign.length === 1 ? (this.input.lastDevice === device ? 0 : -1) : this.input.assign.indexOf(device);
    const k = s.race.players[player];
    if (!k || k.finished || this.padsLost.includes(player)) return;
    this.padsLost.push(player);
    if (s.phase !== 'intro') this._showPadNotice();   // over the flyover it waits for the countdown (onCountdown)
  }
  _padFound(device) {
    if (!this.padsLost.length) return;
    const a = this.input.assign, solo = a.length === 1;
    // the same controller back in its old slot, or any controller nobody is using: it goes to the first player without one
    const back = solo ? 0 : a.indexOf(device), player = back >= 0 ? back : this.padsLost[0];
    if (!this.padsLost.includes(player)) return;
    if (!solo && back < 0) {
      a[player] = device;
      const cfg = this.session?.config?.players?.[player]; if (cfg) cfg.device = device;   // a restart keeps the new pairing
      if (this.flow.devices?.[player] != null) this.flow.devices[player] = device;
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
    const names = lost.map(p => `Player ${p + 1}`);
    if (names.length === 1) return [`${names[0]}’s controller disconnected`, 'Reconnect it to keep racing.'];
    const list = names.length === 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`;
    return [`Controllers disconnected for ${list}`, 'Reconnect them to keep racing.'];
  }

  /** Keep the screen awake while racing (phones dim otherwise, especially with tilt steering). */
  _wake(on) { return P.keepAwake(on); }   // the browser's wake lock, or the app's (which, unlike the browser's, is never let go by itself)

  /** Checker wipe: cover the screen, swap the scene, reveal. */
  async transition(fn) { await this.wipe.through(fn, { sound: true }); }
  /** Take down what is on the stage. Its memory is free when `this.freed` resolves. */
  _clearScene() {
    this.staging = null;
    if (this.session || this.showroom) this.freed = Promise.all([this.freed, this.session?.dispose(), this.showroom?.dispose()]);
    this.session = null; this.attract = false; this.padsLost = [];
    this.showroom = null;
    this.trackCard?.remove(); this.trackCard = null;
  }
  /** Put a race on the stage in place of what is there, in steps: take the old scene down, wait until its memory is free,
      `build` the new one (it returns the session, or null for none), then send it to the graphics card bit by bit. Two
      scenes at once, and a whole race made in one go, took more memory than an iPhone gives a page. Nothing is drawn
      meanwhile, so it belongs under the wipe, which stays until this resolves: to the session, or to null when something
      else has taken the stage. */
  async _stage(build) {
    const had = this.session || this.showroom;
    this._clearScene();
    if (this._racing && this.online?.room?.phase === 'race' && this.online.room.race) watchOnline(this.online);
    const turn = this.staging = {};
    if (had) { await this.freed; await breath(50); }
    if (this.staging !== turn) return null;
    try {
      const session = this.session = build();
      if (!session) return null;
      await breath();
      await session.view.warm();
      return this.staging === turn ? session : null;
    } finally { if (this.staging === turn) this.staging = null; }
  }

  /* ---------- title and attract race ---------- */
  /** grid: the racers on it, or any eight. */
  toTitle(grid) { const up = this._attract(grid); this.menus.reset('title'); this.audio?.music?.('menu'); return up; }
  /** The first title will go on by itself: in an app nothing waits for a tap, sound included. Not where a controller or a
      remote drives, whose press says which one it is (a TV, a Steam Deck, a controller that is connected), and not for a
      link, which may have something to ask there. */
  get titlePasses() { return P.native && !this.titled && !P.openedByLink && ['phone', 'tablet', 'desktop'].includes(P.form) && !this.input.hasPad(); }
  /** The first title has been drawn (src/main.js). */
  titleUp() {
    const title = this.menus.screen;
    setTimeout(() => {
      const go = this.titlePasses; this.titled = true;
      if (title && this.menus.screen === title) title.pass?.(go);   // no screen: a link or a test went straight into a race
    }, TITLE_MS);
  }
  _attract(grid) {
    return this._stage(() => this._attractRace(grid));
  }
  _attractRace(grid) {
    const ready = TRACKS.filter(t => trackReady(t.id)), id = ready[Math.floor(this.rng() * ready.length)].id;   // just after the title comes up, only some have arrived
    const session = new RaceSession(this, { staged: true, trackId: id, grid, cc: 150, level: 'hard', players: [], intro: false, seed: Math.floor(this.rng() * 1e5), laps: 3, quiet: true, countdown: 0.4, tv: true });
    this.attract = true;
    return session;
  }
  /** The title or the main menu came up. Picking a racer put the turntable in the race's place: start a race behind the
      menus again, under the wipe that brings the menu in. */
  raceBehind() {
    if (this.session || this.staging) return;
    this.wipe.through(() => { const s = this.menus.screen; if (!this.session && !this.staging && s && !s.stage) return this._attract(); }, { cover: 200, reveal: 240 });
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
  async goOnline(opts) {
    if (!opts?.controller && this.onlineState === 'old' && P.mode !== 'bundled' && !keptAt) {   // an app's copy updates itself on the way in (Online#_old)
      await freshFiles(); location.reload(); return;
    }
    try { if (!this.online) this.online = new (await import('../ui/online.js')).Online(this); }
    catch {
      if (keptAt) { location.replace('/' + goQuery({ go: 'menu' })); return; }   // a kept version with no way online is no use: back to the game as it is now
      const say = text => { const sub = this.menus.screen?.el.querySelector('.btn.c4 .btn-sub'); if (sub) sub.textContent = text; };
      // the server answers, so the file is there but does not fit this page, open since before a deploy: move to the
      // version the site serves now and carry on, once, as Online#_old does
      const h = P.mode !== 'bundled' && await api('/healthz', { cache: 'no-store', signal: AbortSignal.timeout(5000) }).then(r => r.json()).catch(() => null), race = h?.race || 'files';
      if (!h?.ok || lastMove.get() === race) { lastMove.set(null); say('Can’t reach the online server.'); return; }
      say('Updating the game…');
      lastMove.set(race); await freshFiles(); location.replace(location.pathname + goQuery(opts)); return;
    }
    if (opts?.controller) {
      // Reuse the code keypad and camera without entering a room or opening a race connection.
      await this.online.css;
      if (this.menus.screen?.spec.name === 'phoneOptions') this.menus.open('onlineJoin', { controller: true });
      return;
    }
    this.online.enter(opts);
  }

  /* ---------- showroom ---------- */
  showRoomFor(racers, opts) {
    if (!this.showroom) { this._clearScene(); this.showroom = new Showroom(this.gfx); }
    this.showroom.setRacers(racers, opts);
  }

  /* ---------- starting races ---------- */
  _players() {
    const f = this.flow;
    return f.racers.map((racerId, i) => ({ racerId, device: f.devices[i] || 'any', autoTrick: this.save.settings.autoTrick || this.input.touch.active, smartSteer: this.save.settings.smartSteer }));
  }
  startSingle(trackId) {
    if (this._askFlick(() => this.startSingle(trackId))) return;
    const f = this.flow; this.gp = null; this.input.phones?.lineup();
    this._race({ trackId, cc: f.cc || this.save.data.last.cc, level: f.level || 'normal', players: this._players(), mode: f.mode === 'timetrial' ? 'timetrial' : 'race' });
  }
  /** A friend's challenge (ui/challenge.js), once the racer is picked: its track, or its cup. */
  startChallenge() { const c = this.flow.challenge; if (c.mode === 'cup') this.startCup(c.cupDef); else this.startSingle(c.trackDef.id); }
  startCup(cup, grid = null) {
    if (this._askFlick(() => this.startCup(cup, grid))) return;
    if (!grid) this.input.phones?.lineup();
    const f = this.flow, tracks = cupTracks(cup), humans = f.racers.map(id => RACER_BY_ID[id]);
    const rivals = grid || this.rng.shuffle(RACERS.filter(r => !humans.includes(r))).slice(0, 8 - humans.length).map(r => r.id);
    const field = [...rivals, ...f.racers];
    // places: each racer's finish in every race so far, for the countback on a tie (cupOrder in content/cups.js)
    this.gp = { cup, tracks, index: 0, grid: rivals, totals: Object.fromEntries(field.map(id => [id, 0])), places: Object.fromEntries(field.map(id => [id, []])), order: null, cc: f.cc, level: f.level };
    track('cup_start', { cup: cup.id, cc: f.cc, level: f.level, players: f.racers.length, racers: f.racers, challenge: f.challenge?.id });
    this._gpRace();
  }
  _gpRace() {
    const g = this.gp;
    this._race({ trackId: g.tracks[g.index], cc: g.cc, level: g.level, players: this._players(), grid: g.grid, order: g.order, mode: 'race' }, `${g.cup.name} · Race ${g.index + 1} of ${g.tracks.length}`);
  }
  /** A track picked before it has arrived (seconds after the first ever visit's title, on a slow connection): say so,
      and start the race when it is in, unless the player has moved on to something else. */
  async _awaitTrack(config, cupLine) {
    const from = this.menus.screen, waiting = this._waitingFor = config, still = () => this._waitingFor === waiting && this.menus.screen === from;
    const slow = setTimeout(() => still() && this._note('Loading the track…'), 250);
    const ok = await loadTrack(config.trackId).then(() => true, () => false);
    clearTimeout(slow);
    if (this._waitingFor === waiting) { this._waitingFor = null; this._note(null); }
    if (this.menus.screen !== from || this._waitingFor) return;
    if (ok) return this._race(config, cupLine);
    this._note('The track didn’t load. Check your connection, then try again.');
    setTimeout(() => { if (!this._waitingFor) this._note(null); }, 5000);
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

  _race(config, cupLine = '') {
    if (!trackReady(config.trackId)) return this._awaitTrack(config, cupLine);
    this._note(null);
    this.lastConfig = config; this.lastCupLine = cupLine;
    step('race', { track: config.trackId, mode: config.mode, cc: config.cc, players: config.players?.length, tv: config.auto || undefined });   // the trail: from here the next race is being made
    this.menus.close(); this._wake(true); this._lockLandscape(true);
    return this.transition(async () => {
      const session = await this._stage(() => {
        config.seed = Math.floor(this.rng() * 1e6); config.staged = true;
        return new RaceSession(this, config);
      });
      if (!session) return;
      const def = TRACK_BY_ID[config.trackId];
      const card = this.trackCard = el('div', 'track-card');
      card.innerHTML = `${cupLine ? `<div class="cup-line">${cupLine}</div>` : ''}<h1>${def.name}</h1><p>${def.tagline || ''}</p>`;
      this.ui.appendChild(card);
      if (session.phase !== 'intro') setTimeout(() => this.onCountdown(), 1400);
      this.audio?.music?.(def.music || def.id);
      this.audio?.say?.('track_' + def.id, { force: true, delay: 0.7 });
    });
  }
  /** Called by the session when the flyover ends. */
  onCountdown() { const c = this.trackCard; if (c) { c.classList.add('out'); setTimeout(() => c.remove(), 450); this.trackCard = null; } this._showPadNotice(); }

  restartRace() {
    const config = this.lastConfig;
    if (!config) return;
    if (this.input.phones && !this.gp && !this.flow.challenge) { this.input.phones.lineup(); config.players = this._players(); }
    this.session?.tally?.end('restart');
    const { autoTrick, smartSteer } = this.save.settings;
    const players = config.players.map(player => ({ ...player, autoTrick, smartSteer }));
    this._race({ ...config, players }, this.lastCupLine);
  }
  /* Run the finished cup again from race 1: same cup, class, level, racer picks, and rival grid; the
     standings start empty. The recorded result in the save is untouched — a better run replaces it. */
  restartCup() { const g = this.gp; if (g) this.startCup(g.cup, g.grid); }
  backToRacers() { this.gp = null; this._wake(false); this._lockLandscape(false); this.transition(() => { const up = this._attract(); this.menus.reset('main'); this.menus.open('racers', { player: 0 }); return up; }); }
  backToTracks() { if (P.native) this._wake(false); this.transition(() => { const up = this._attract(); this.menus.reset('main'); this.menus.open('tracks'); return up; }); }
  quitToMenu() { this.gp = null; this._wake(false); this._lockLandscape(false); this.transition(() => { const up = this._attract(); this.menus.reset('main'); this.audio?.music?.('menu'); return up; }); }

  /* ---------- pause ---------- */
  /** Nobody is at the game any more: a race that is being driven stops here. */
  _pauseRacing() { const s = this.session; if (s && !this.attract && s.phase === 'racing' && !s.paused && !this.menus.visible) this.pause(); }
  pause() { if (!this.session || this.attract || this.session.paused || this.session.menuOpen) return; this.session.setPaused(true); this.session.touch?.setVisible(false); this.menus.reset(this.session.net ? 'onlinePause' : 'pause'); }
  resume() {
    this.menus.close(); this.session?.setPaused(false); this.session?.touch?.setVisible(this.session.phase !== 'intro');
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
    }
    for (const h of session.huds) h.setVisible(false);
    session.touch?.setVisible(false); this._lockLandscape(false);
    if (P.native) this._wake(false);   // an app's keep-awake holds until told (a browser's lock lasts while the results show, as it always has)
    // a single race gets the cup's finish framing on the one results screen (#243)
    if (!gp && cfg.mode === 'race') this._raceFinish({ results, track: def, records });
    else this.menus.reset('results', { results, gp, track: def, records, trialCc: cfg.mode === 'timetrial' ? cfg.cc : null, trialBest: session.trialBest });
    this.audio?.event?.('results', cfg.mode === 'timetrial' ? null : mine?.rank);
    this.audio?.music?.('results');
  }
  /* A Quick Race's one final screen (#243): the showroom podium stands behind the full
     results table, which wears the podium framing — no separate podium step any more,
     and no "Full results" detour behind it. */
  _raceFinish({ results, track, records }) {
    const top3 = [...results].sort((a, b) => a.rank - b.rank).slice(0, 3);
    const mine = results.filter(r => r.isPlayer);
    const best = mine.length ? Math.min(...mine.map(r => r.rank)) : 1;
    this.menus.close();
    this.transition(() => {
      this._clearScene();
      this.showroom = new Showroom(this.gfx);
      this.showroom.setPodium(top3.map(r => r.racer));
      this.menus.reset('results', { results, gp: null, track, records, best });
    });
  }
  /** The cup's standings, best first, ties settled by countback (cupOrder). */
  cupStandings() {
    const g = this.gp, humans = new Set(this.flow.racers);
    return cupOrder(g.totals, g.places).map(id => ({ racer: RACER_BY_ID[id], points: g.totals[id], isPlayer: humans.has(id) }));
  }
  gpNext() {
    const g = this.gp; if (!g) return;
    if (g.index < g.tracks.length - 1) { g.index++; this._gpRace(); return; }
    // final standings and podium
    const standings = this.cupStandings();
    const playerRanks = standings.map((s, i) => (s.isPlayer ? i + 1 : 99)).filter(r => r < 99);
    const best = Math.min(...playerRanks), bestPts = standings[best - 1].points, stars = cupStars(best, bestPts, g.tracks.length);
    this.save.recordCup(g.cup.id, g.cc, best, bestPts, stars);
    this.services?.cupDone();
    track('cup_end', { cup: g.cup.id, cc: g.cc, level: g.level, players: playerRanks.length, rank: best, points: bestPts, stars });
    this.menus.close();
    this.transition(() => {
      this._clearScene();
      this.showroom = new Showroom(this.gfx); this.showroom.setPodium(standings.slice(0, 3).map(s => s.racer));
      this.menus.reset('cupResults', { cup: g.cup, standings, playerRanks, stars });
      this.audio?.event?.('podium', best);
    });
  }
}
export { CUPS };
