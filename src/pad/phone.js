/* A phone as a controller for a race on another screen: everything but what it looks like. The page (pad/index.html)
   makes one, gives it a root to put controls in, and draws what `state` says; `onChange` tells it when to look again.

     const phone = new PadPhone({ root, layout: 'thumbs', onChange: draw });
     phone.join('KMRT');           // from the address, or typed
     phone.press('confirm');       // a menu button: up, down, left, right, confirm, back, pause
     phone.setLayout('wheel'); phone.controls.bind(button, 'go'); await phone.tilt();
     phone.leave();

   state.link: 'joining' | 'on' | 'lost' (coming back by itself) | 'ended' (it will not: see state.why)
   state.why, when ended: 'no_code' | 'full' | 'closed' | 'tries' | 'ended' | 'expired' | 'dropped' | 'gone' | 'replaced' | 'left'
   state.screen: the other screen is there. state.seat: 0 to 3. state.game: what it last said (src/pad/screen.js `_picture`).
   The page loads no part of the 3D game: keep it so (tools/pad-check.mjs measures it). */
import { Input } from '../core/input.js';
import { makeControls } from './controls.js';
import { RelayLink, onWake } from './link.js';
import { Sender, FLAG, LAYOUTS } from './wire.js';
import { Haptics } from '../platform/haptics.js';
import { has } from '../platform/bridge.js';
import P from '../platform/platform.js';

const RATE_MS = 1000 / 60 - 1, KEEP_MS = 150;   // at most 60 a second, and this often when nothing changes
/* A change is followed by this many frames at full rate even if nothing else changes. A lost packet is sent again as soon as
   three later ones have arrived, but only after a timer of 200 ms or more when nothing follows it. */
const FOLLOW = 3;
const BACK_MS = 25000;                          // how long a phone that had a place tries to get it back: longer than a server update takes
const STORE = 'bk-pad';
const CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/;
/** The code in what was typed or scanned ("kmrt", or the whole address), or null. */
export const codeFrom = text => { const c = String(text || '').split('#').pop().trim().toUpperCase(); return CODE.test(c) ? c : null; };

export class PadPhone {
  constructor({ root, layout = 'thumbs', onChange = () => {} }) {
    this.root = root; this.onChange = onChange;
    this.state = { link: 'ended', why: null, screen: false, seat: null, code: null, game: {} };
    // the game's own input layer, so a keyboard or a controller on the phone drives too, and tilt and flicks are the game's
    this.input = new Input();
    this.input.onMenu = action => this._menu(action);
    this.sender = new Sender(); this.sentAt = 0; this.follow = 0; this.last = performance.now(); this.was = {};
    // what the touch controls ask of the kart, as the screen last told it
    this.kart = { race: { frozen: true }, grounded: true, hitT: 0, finished: false, speed: 0, baseTop: 1, drifting: false, driftDir: 0, driftTier: 0, item: null, autoTrick: true };
    this.haptics = new Haptics(null);
    this.link = new RelayLink({ pingEvery: 500, hello: () => ({ t: 'phone', key: this.key, code: this.ask }), onText: m => this._heard(m),
      onLink: up => { if (!up) { this.lostAt = Date.now(); this._set({ link: 'lost' }); } } });
    this.setLayout(layout);
    onWake(() => { if (this.state.link === 'ended') return; P.keepAwake(true); this.link.wake(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.controls.setVisible(false); this.frame(true); } else this.controls.setVisible(true); });
    // a thumb that lands or lifts goes out at once, not with the next frame
    for (const ev of ['pointerdown', 'pointerup', 'pointercancel']) addEventListener(ev, () => setTimeout(() => this.frame()), { passive: true });
    const loop = () => { this.frame(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    setInterval(() => this.frame(), KEEP_MS);
  }

  _set(change) { Object.assign(this.state, change); this.onChange(this.state); }

  /** Join the screen that shows this code, in the place this phone had there if it had one. */
  join(code) {
    let kept = null; try { kept = JSON.parse(localStorage.getItem(STORE)); } catch { /* none */ }
    this.link.close();
    this.ask = code; this.key = kept?.code === code ? kept.key : undefined; this.lostAt = 0;
    this._set({ link: 'joining', why: null, code, seat: null, game: {} });
    P.keepAwake(true);
    this.link.open();
  }
  /** Give the place up. */
  leave() { this.link.text({ t: 'leave' }); try { localStorage.removeItem(STORE); } catch { /* none */ } this._end('left'); }
  _end(why) { this.link.close(); this.controls.setVisible(false); P.keepAwake(false); this._set({ link: 'ended', why, screen: false }); }

  _heard(m) {
    if (m.t === 'seat') {
      this.key = m.key; this.ask = undefined;   // from here on the key says who this is
      try { localStorage.setItem(STORE, JSON.stringify({ code: m.code, key: m.key })); } catch { /* for this visit */ }
      this.controls.setVisible(true);
      this._set({ link: 'on', seat: m.seat, code: m.code, screen: m.screen });
      this.sender.sent = ''; this.frame();
    } else if (m.t === 'screen') this._set({ screen: m.on });
    else if (m.t === 'game') this._game(m.m);
    else if (m.t === 'fx') this._feel(m.m);
    else if (m.t === 'err') {
      // the server is restarting, or has and the screen is not back yet: the link asks again by itself
      if (m.code === 'busy' || (m.code === 'gone' && this.lostAt && Date.now() - this.lostAt < BACK_MS)) return;
      this._end(m.code);
    }
  }
  _game(g) {
    const k = this.kart, racing = g.phase === 'race';
    k.race.frozen = !racing || !!g.frozen; k.finished = g.phase === 'done'; k.speed = g.ready ? 1 : 0; k.item = g.item || null;
    k.drifting = !!g.drift; k.driftDir = g.drift || 0; k.driftTier = g.tier || 0;
    this._set({ game: g });
  }
  _feel(m) {
    if (m.r) this.buzz(...m.r);
    if (m.hit) this.onHit?.(m.hit);
  }

  /* ---------- feeling it ----------
     Inside our app, the app's own effects; elsewhere the browser's vibration, which Safari on iPhone does not have. */
  get canFeel() { return has('haptics') || !!navigator.vibrate; }
  buzz(strong, weak, ms) {
    if (has('haptics')) { if (ms) this.haptics.play(effect(strong, weak, ms), Math.max(strong, weak)); return; }
    // a phone's motor has one strength: a lighter rumble is a shorter one
    try { navigator.vibrate?.(Math.round(ms * Math.min(1, Math.max(strong, weak * 0.6)))); } catch { /* not allowed here */ }
  }

  /* ---------- controls ---------- */
  setLayout(layout) {
    this.controls?.dispose(); this.layout = layout;
    this.controls = makeControls(layout, { root: this.root, input: this.input, kart: this.kart, haptics: this.haptics, onPause: () => this.press('pause'),
      flickReady: () => this.input.motion.enabled && this.input.motion.available, icon: () => this.state.game.img ? `assets/items/${this.state.game.img}.webp` : '' });
    if (layout !== 'wheel') this.input.disableTilt();
  }
  /** Tilt steering and flicks, from a tap: iPhones ask the player. Resolves to whether tilting steers now. */
  async tilt() { const [on] = await Promise.all([this.input.enableTilt(), this.input.enableMotion()]); return on; }
  /** One press, delivered once. */
  press(name) { this.sender.press(name, performance.now()); this.frame(); }
  /** Keys and a controller's buttons on the phone itself: while driving, only those that mean something then. */
  _menu(action) {
    const g = this.state.game, racing = g.phase && g.phase !== 'menu' && !g.paused;
    if (racing && !(action === 'pause' || action === 'reset' || (action === 'confirm' && g.phase === 'intro'))) return false;
    this.press(action); return true;
  }

  /** Send what the thumbs are doing now, when it is time to and worth it. */
  frame(dark = false) {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000), on = this.state.link === 'on';
    if (!dark && now - this.last < 1) return;
    this.last = now;
    this.controls.sync(dt);
    const s = this.input.poll(dt)[0], was = this.was;
    if (on) {
      if (s.item && !was.item) this.sender.press(s.itemBack ? 'itemBack' : 'item', now);
      if (s.trick && !was.trick) this.sender.press(s.trickDir < 0 ? 'trickLeft' : s.trickDir > 0 ? 'trickRight' : 'trick', now);
      if (s.throttle && !was.throttle && this.state.game.phase === 'intro') this.sender.press('confirm', now);   // GO skips the flyover
    }
    this.was = { item: s.item, trick: s.trick, throttle: s.throttle };
    if (!on) return;
    const flags = (s.drift ? FLAG.drift : 0) | (s.rear ? FLAG.rear : 0) | (this.kart.autoTrick ? FLAG.autoTrick : 0) | (dark || document.hidden ? FLAG.dark : 0);
    const f = this.sender.frame({ steer: s.steer, throttle: s.throttle, brake: s.brake, flags, layout: LAYOUTS.indexOf(this.layout) }, now), since = now - this.sentAt;
    if (!((f.news || this.follow) && !this.link.stalled && since >= RATE_MS) && since < KEEP_MS && !dark) return;
    if (this.link.bytes(f.bytes)) { this.follow = f.news ? FOLLOW : Math.max(0, this.follow - 1); f.did(); this.sentAt = now; this.onSent?.(f.bytes, now); }
  }
}

/** The app's named effect nearest to a controller rumble (the numbers are RaceSession._onEvent's). */
const effect = (strong, weak, ms) => ms >= 300 ? 'hit' : weak > strong ? (ms >= 150 ? 'boost' : 'spark') : ms >= 130 ? 'wall' : ms >= 100 ? 'land' : 'bump';
