/* A phone as a controller for a race on another screen: everything but what it looks like (src/pad/page.js).

     const phone = new PadPhone({ onChange: draw });
     phone.drive(element);         // put the game's touch controls in an element; null takes them away
     phone.join('KMRT');           // from the address, or typed
     phone.press('confirm');       // a menu button: up, down, left, right, confirm, back, pause
     phone.say({ racer: 'dario' });// a choice made here: { racer }, { act: n }, or { resume: 1 } (Phones `_said`)
     phone.rename('Sam');          // what the screen calls this player; kept by the caller
     phone.leave();
     phone.dispose();              // in our app: this phone is a game again

   state.link: 'joining' | 'on' | 'lost' (coming back by itself) | 'ended' (it will not: see state.why)
   state.why, when ended: 'no_code' | 'full' | 'closed' | 'tries' | 'ended' | 'expired' | 'dropped' | 'gone' | 'replaced' | 'left' | 'timeout'
   state.screen: the other screen is there. state.game: what it last said (src/pad/screen.js `_picture`). state.roster:
   the racers to choose from, [id, name, color]. state.rolls: the pictures an item box rolls through.
   The page loads no part of the 3D game: keep it so (tools/pad-check.mjs measures it). */
import { Input } from '../core/input.js';
import { TouchControls } from '../ui/touch.js';
import { RelayLink, onWake } from './link.js';
import { Sender, FLAG } from './wire.js';
import { Haptics, rumbleOn, vibrate, vibrateStop } from '../platform/haptics.js';
import { has } from '../platform/bridge.js';
import P from '../platform/platform.js';

const RATE_MS = 1000 / 60 - 1, KEEP_MS = 150;   // at most 60 a second, and this often when nothing changes
/* A change is followed by this many frames at full rate even if nothing else changes. A lost packet is sent again as soon as
   three later ones have arrived, but only after a timer of 200 ms or more when nothing follows it. */
const FOLLOW = 3;
const PAIR_MS = 10000;                          // one deadline through the first usable picture from the screen
const BACK_MS = 25000;                          // how long a phone that had a place tries to get it back: longer than a server update takes
const SAME_MS = 60;                             // a rumble this soon after a named effect is the same event, for phones that know no names
const EDGE_MS = 700;                            // how long the end of a list is remembered after the screen last said so
const STORE = 'bk-pad';
const CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/;
/** The code in what was typed or scanned ("kmrt", or the whole address), or null. */
export const codeFrom = text => { const c = String(text || '').split('#').pop().trim().toUpperCase(); return CODE.test(c) ? c : null; };

// Shared by phones paired to another player and the local AirPlay controller.
export function mountControls(phone, root) {
  phone.controls?.dispose();
  root?.classList.toggle('gas-left', phone.gasLeft);
  phone.controls = root && new TouchControls(root, phone.input, phone.kart, { haptics: phone.haptics, icon: phone.itemIcon, keepLabel: true, gasLeft: phone.gasLeft, handling: phone.handling, flickReady: () => phone.input.motion.enabled && phone.input.motion.available });
}

export class PadPhone {
  /** input, haptics: the running game's own, when this is opened inside our app (src/pad/app.js). */
  constructor({ onChange = () => {}, input = null, haptics = null, gasLeft = false, handling, name = '' }) {
    this.onChange = onChange; this.name = name; this.gasLeft = gasLeft; this.handling = handling;
    this.state = { link: 'ended', why: null, screen: false, code: null, game: {}, roster: [], rolls: [] };
    // the game's own input layer, so a keyboard or a controller on the phone drives too, and flicks are the game's
    this.input = input || new Input();
    this.input.onMenu = action => this._menu(action);
    if (!input) this.input.enableMotion();   // where the browser asks the player first (iPhone) this does nothing: tricks then come by themselves
    this.sender = new Sender(); this.sentAt = 0; this.follow = 0; this.last = performance.now(); this.was = {}; this.controls = null;
    // what the touch controls ask of the kart, as the screen last told it
    this.kart = { race: { frozen: true }, grounded: true, hitT: 0, finished: false, speed: 0, baseTop: 1, drifting: false, driftDir: 0, driftTier: 0, item: null, autoTrick: true };
    this.haptics = haptics || new Haptics(null);
    this.link = new RelayLink({ pingEvery: 500, hello: () => ({ t: 'phone', key: this.key, code: this.ask }), onText: m => this._heard(m),
      onLink: up => { if (!up && !this.link.closed) { this.lostAt = Date.now(); this._set({ link: 'lost' }); } } });
    const gone = this.gone = new AbortController(), heard = (target, names, fn, o) => { for (const ev of names) target.addEventListener(ev, fn, { ...o, signal: gone.signal }); };
    onWake(() => { if (this.state.link === 'ended') return; P.keepAwake(true); this.link.wake(); }, gone.signal);
    heard(document, ['visibilitychange'], () => { this._syncMotion(); this.controls?.setVisible(!document.hidden); if (document.hidden) this.frame(true); });
    // a thumb that lands or lifts goes out at once, not with the next frame
    heard(window, ['pointerdown', 'pointerup', 'pointercancel'], () => setTimeout(() => this.frame()), { passive: true });
    // Safari keeps the screen on only when asked in a press: the page asks as it opens, and again with every one until it may
    heard(window, ['pointerup', 'touchend', 'click'], () => { if (this.state.link !== 'ended') P.keepAwake(true); }, { passive: true });
    const loop = () => { if (gone.signal.aborted) return; this.frame(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    this.timer = setInterval(() => this.frame(), KEEP_MS);
  }
  /** Stop for good, and give the place up if there still is one. */
  dispose() {
    if (this.state.link !== 'ended') this.leave();
    this.gone.abort(); clearInterval(this.timer); this.drive(null);
  }

  _set(change) {
    const s = Object.assign(this.state, change);
    // A seat at the relay is only half a pairing. Once the controls work, a dropped link
    // or a screen reload uses normal race recovery without any new pairing deadline.
    if (s.pairing && s.link === 'on' && s.screen && s.game.phase && s.roster.length) {
      clearTimeout(this.pairTimer);
      s.pairing = false;
    }
    this.onChange(s);
  }

  /** Join the screen that shows this code, in the place this phone had there if it had one. */
  join(code, deadline = performance.now() + PAIR_MS) {
    clearTimeout(this.pairTimer);
    if (this.state.link !== 'ended' && code !== this.state.code) this.link.text({ t: 'leave' });
    let kept = null; try { kept = JSON.parse(localStorage.getItem(STORE)); } catch { /* none */ }
    this.link.close(); this.sender = new Sender();   // a new place: what was pressed in the last one is over
    this.ask = code; this.key = kept?.code === code ? kept.key : undefined; this.lostAt = 0;
    this._set({ link: 'joining', why: null, code, pairing: true, screen: false, game: {}, roster: [], rolls: [], store: false });
    this.pairTimer = setTimeout(() => this.leave('timeout'), deadline - performance.now());
    P.keepAwake(true);
    this.link.open();
  }
  /** Give the place up. */
  leave(why = 'left') {
    this.link.text({ t: 'leave' });
    try { if (JSON.parse(localStorage.getItem(STORE))?.key === this.key) localStorage.removeItem(STORE); } catch { /* none */ }
    this._end(why);
  }
  /** The name goes along whenever there is a screen to tell, and a screen that comes back has to be told again. */
  rename(name) { this.name = name; this._tellName(); }
  _tellName() { if (this.state.link === 'on' && this.state.screen && (this.name || this.told)) { this.told = this.name; this.say({ name: this.name }); } }
  _end(why) {
    clearTimeout(this.pairTimer);
    this.link.close(); P.keepAwake(false);
    this._set({ link: 'ended', why, pairing: false, screen: false });
  }

  _heard(m) {
    if (m.t === 'seat') {
      this.key = m.key; this.ask = undefined;   // from here on the key says who this is
      try { localStorage.setItem(STORE, JSON.stringify({ code: m.code, key: m.key })); } catch { /* for this visit */ }
      this._set({ link: 'on', code: m.code, screen: m.screen });
      this.sender.sent = ''; this.frame(); this._tellName();
    } else if (m.t === 'screen') { this._set({ screen: m.on }); this._tellName(); }
    else if (m.t === 'game' && m.m?.phase) this._game(m.m);
    else if (m.t === 'fx' && m.m) { if (Array.isArray(m.m.h)) this._told(...m.m.h); else if (m.m.r) this.buzz(...m.m.r); if (Array.isArray(m.m.roster) && m.m.roster.length) this._set({ roster: m.m.roster, rolls: m.m.rolls || [], store: !!m.m.store }); }
    else if (m.t === 'err') {
      // the server is restarting, or has and the screen is not back yet: the link asks again by itself
      if (m.code === 'busy') return;
      if (m.code === 'gone' && this.lostAt) {
        if (Date.now() - this.lostAt < BACK_MS) return;
        // away for longer than its place is kept: take a new one at the same screen
        this.lostAt = 0; this.key = undefined; this.ask = this.state.code; return;
      }
      this._end(m.code);
    }
  }
  _game(g) {
    const k = this.kart;
    k.race.frozen = g.phase !== 'race' || !!g.frozen; k.finished = g.phase === 'done'; k.speed = g.ready ? 1 : 0; k.item = g.item || null;
    k.drifting = !!g.drift; k.driftDir = g.drift || 0;
    const pauseChanged = !!this.state.game.paused !== !!g.paused;
    this._set({ game: g });
    if (pauseChanged) this._syncMotion();
  }

  /* ---------- feeling it ----------
     Inside our app, the app's own effects; elsewhere the browser's vibration, which Safari on iPhone does not have. */
  feel(fx, k, hard) { if (has('haptics')) this.haptics.play(fx, k, hard); else if (rumbleOn(this.haptics.app)) vibrate(fx, k, hard); }
  /** An effect by name, from the screen. */
  _told(fx, k, hard) {
    this.toldAt = performance.now();
    if (fx === 'uiEdge') this.edge = { dir: this.moved, until: this.toldAt + EDGE_MS };
    this.feel(fx, k, hard);
  }
  /** One step through the menus. It is felt at once, not when the screen has answered. Once the screen has said that there is
      nothing that way, going on is not felt as a move, and a glide ends (false). */
  step(dir) {
    const now = performance.now(), edge = this.edge?.dir === dir && now < this.edge.until;
    if (edge) this.edge.until = now + EDGE_MS; else { this.edge = null; this.feel('uiMove'); }
    this.moved = dir; this.press(dir);
    return !edge;
  }
  buzz(strong, weak, ms) {
    if (performance.now() - this.toldAt < SAME_MS) return;   // the same moment, already felt by its name. (Over the line, the old rumble ends as the finish is felt)
    if (has('haptics')) { if (ms) this.haptics.play(effect(strong, weak, ms), Math.max(strong, weak)); return; }
    if (!ms) return vibrateStop();
    // a phone's motor has one strength: a lighter rumble is a shorter one
    try { navigator.vibrate?.(Math.round(ms * Math.min(1, Math.max(strong, weak * 0.6)))); } catch { /* not allowed here */ }
  }

  /* ---------- controls ---------- */
  setGasLeft(left) {
    this.gasLeft = left;
    this.controls?.setGasLeft(left);
    this.controls?.root.parentElement.classList.toggle('gas-left', left);
  }
  _syncMotion() { this.input.setMotionActive(!!this.controls && !this.state.game.paused && !document.hidden); }
  drive(root) {
    mountControls(this, root);
    this._syncMotion();
  }
  say(m) { this.link.text({ t: 'say', m }); }
  /** One press, delivered once. */
  press(name) { this.sender.press(name, performance.now()); this.frame(); }
  /** Keys and a controller's buttons on the phone itself: while driving, only those that mean something then. */
  _menu(action) {
    if (this.state.pairing || this.state.link === 'ended') return false;
    const g = this.state.game, racing = g.phase && g.phase !== 'menu' && !g.paused;
    if (racing && !(action === 'pause' || action === 'reset' || (action === 'confirm' && g.phase === 'intro'))) return false;
    if (!racing && !g.lead) return false;
    this.press(action); return true;
  }

  /** Send what the thumbs are doing now, when it is time to and worth it. */
  frame(dark = false) {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000), on = this.state.link === 'on';
    if (this.gone.signal.aborted || (!dark && now - this.last < 1)) return;
    this.last = now;
    this.controls?.sync(dt);
    const s = this.input.poll(dt)[0], was = this.was;
    if (on) {
      if (s.item && !was.item) this.sender.press(s.itemBack ? 'itemBack' : 'item', now);
      if (s.trick && !was.trick) this.sender.press(s.trickDir < 0 ? 'trickLeft' : s.trickDir > 0 ? 'trickRight' : 'trick', now);
      if (s.throttle && !was.throttle && this.state.game.phase === 'intro') this.sender.press('confirm', now);   // GO skips the flyover
    }
    this.was = { item: s.item, trick: s.trick, throttle: s.throttle };
    if (!on) return;
    const flags = (s.drift ? FLAG.drift : 0) | (s.rear ? FLAG.rear : 0) | (this.kart.autoTrick ? FLAG.autoTrick : 0) | (dark || document.hidden ? FLAG.dark : 0) | (this.gasLeft ? FLAG.gasLeft : 0);
    // Keep the guide consistent with the stick while the thumb is up. A
    // keyboard or gamepad driving through the phone has no touch profile.
    const profile = s.steer ? s.steering : this.controls?.handling;
    const handling = this.shareHandling?.() ? profile : undefined;
    const f = this.sender.frame({ steer: s.steer, throttle: s.throttle, brake: s.brake, flags, center: s.center, handling }, now), since = now - this.sentAt;
    if (!((f.news || this.follow) && !this.link.stalled && since >= RATE_MS) && since < KEEP_MS && !dark) return;
    if (this.link.bytes(f.bytes)) { this.follow = f.news ? FOLLOW : Math.max(0, this.follow - 1); f.did(); this.sentAt = now; this.onSent?.(f.bytes, now); }
  }
}

/** The app's named effect nearest to a controller rumble (the numbers are RaceSession._onEvent's). */
const effect = (strong, weak, ms) => ms >= 300 ? 'hit' : weak > strong ? (ms >= 150 ? 'boost' : 'spark') : ms >= 130 ? 'wall' : ms >= 100 ? 'land' : 'bump';
