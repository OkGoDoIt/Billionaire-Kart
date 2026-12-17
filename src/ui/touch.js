/* Touch controls for phones and tablets, with nothing to aim at: the left half of
   the screen steers and the right half is the pedal.
     Left thumb:  slide to steer; a quick tap uses the item.
     Right thumb: hold to accelerate; pull down to brake and reverse; flick up to use the item.
     Drifting:    hold the steering hard over and the kart hops into a drift;
                  straighten up to release the boost.
     Tricks:      flick the phone as the kart leaves a ramp (input.motion), when
                  the player has flick to trick; otherwise they are automatic.
   Writes into input.touch. */
import { clamp, lerp } from '../core/util.js';
import { shell } from '../platform/bridge.js';
import { hasTouchScreen, handheldWord as deviceWord } from '../platform/device.js';

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
/* A short buzz under the thumb: the app's tap effect, or the browser's own vibration (app.haptics.tap); nothing with Vibration off. */
const browserBuzz = ms => { if (navigator.vibrate) { try { navigator.vibrate(ms); } catch { /* not allowed here */ } } };

const TAP_MS = 230, TAP_MOVE = 12;      // a tap is shorter and stiller than this; until a touch is clearly not a tap, it does not steer
/* When the finger touched and lifted, from the events themselves: a busy frame that delays the handlers
   must not stretch a quick tap past TAP_MS (#374). Falls back to the handler's clock where a browser stamps nothing. */
const stamp = e => e.timeStamp > 0 ? e.timeStamp : performance.now();
const BRAKE_PULL = 26;                  // px the right thumb must drop to brake
const FLICK_UP = 44, FLICK_MS = 260;    // px upward within this long fires the item
const FLICK_AGAIN = 0.4;                // seconds before the same thumb can flick a second item
const GAS_GRACE = 0.22;                 // seconds the throttle holds after the thumb lifts, so re-gripping does not stall the kart
const DRIFT_AT = 0.72, DRIFT_HOLD = 0.16, DRIFT_KEEP = 0.12;

/** How far the left thumb slides to full lock, px. A stylesheet that draws the track (--r) needs the same number. */
export const thumbTravel = () => Math.max(46, Math.min(innerWidth, innerHeight) * 0.15);

export class TouchControls {
  constructor(parent, input, kart, { onPause, autoGo = false, flickReady = () => false, haptics = null, icon = null, keepLabel = false } = {}) {
    const buzz = this.buzz = ms => haptics ? haptics.tap(ms) : browserBuzz(ms);
    this.input = input; this.kart = kart; this.autoGo = autoGo; this.flickReady = flickReady; this.icon = icon; const t = this.t = input.touch;
    t.active = true; t.steer = 0; t.drift = false; t.item = false; t.trick = false; t.brake = 0; t.throttle = 0;
    this.raw = 0; this.pedal = false; this.braking = false; this.gasT = 0; this.itemT = 0; this.trickT = 0; this.flickSeq = input.motion.seq;
    this.vd = 0; this.vdT = 0; this.hardT = 0; this.lowT = 0; this.needCentre = false;
    const root = this.root = el('div', 'tc');
    root.innerHTML = `
      <div class="tc-zone tc-left"><div class="tc-stick"><div class="tc-knob"></div><div class="tc-tap"><img alt=""><b>TAP</b></div></div></div>
      <div class="tc-zone tc-right"><div class="tc-pedal"><i class="tc-up"><img alt=""></i><div class="tc-foot"><span>GO</span></div><i class="tc-down">BRAKE</i></div></div>
      <button class="tc-pause" aria-label="Pause">II</button>`;
    parent.appendChild(root);
    const q = s => root.querySelector(s);
    const $ = this.$ = { left: q('.tc-left'), right: q('.tc-right'), stick: q('.tc-stick'), knob: q('.tc-knob'), tap: q('.tc-tap'), tapImg: q('.tc-tap img'), pedal: q('.tc-pedal'), foot: q('.tc-foot'), footLabel: q('.tc-foot span'), up: q('.tc-up'), upImg: q('.tc-up img'), pause: q('.tc-pause') };
    this.lastItem = undefined;

    // ---- left thumb: steering, and tap for the item
    const R = parent.classList.contains('hud')
      ? () => Math.max(46, Math.min(parent.clientWidth, parent.clientHeight) * 0.15)
      : thumbTravel;
    let sid = null, ox = 0, sx = 0, sy = 0, st0 = 0, smax = 0;
    this.tapWatch = null;   // { at, moved }: a touch that may still turn out to be a tap
    const placeStick = (x, y) => { const r = $.left.getBoundingClientRect(); $.stick.style.left = clamp(x - r.left, R() + 8, r.width - 8) + 'px'; $.stick.style.top = clamp(y - r.top, 40, r.height - 30) + 'px'; };
    $.left.addEventListener('pointerdown', e => {
      if (sid != null) return; this.input.lastDevice = 'touch';
      sid = e.pointerId; ox = sx = e.clientX; sy = e.clientY; st0 = stamp(e); smax = 0;
      this.tapWatch = { at: performance.now(), moved: false };
      try { $.left.setPointerCapture(sid); } catch { /* pointer already gone */ }
      placeStick(e.clientX, e.clientY); $.left.classList.add('on'); e.preventDefault();
    });
    $.left.addEventListener('pointermove', e => {
      if (e.pointerId !== sid) return;
      smax = Math.max(smax, Math.hypot(e.clientX - sx, e.clientY - sy));
      if (this.tapWatch && smax >= TAP_MOVE) this.tapWatch.moved = true;
      let d = e.clientX - ox; const r = R();
      if (Math.abs(d) > r) { ox += d - Math.sign(d) * r; d = Math.sign(d) * r; placeStick(ox, e.clientY); }   // the stick follows a thumb that slides past its end
      const v = d / r, a = Math.abs(v);
      this.raw = a < 0.06 ? 0 : Math.sign(v) * Math.pow((a - 0.06) / 0.94, 1.15);
      $.knob.style.transform = `translate(calc(-50% + ${d}px), -50%)`;
    });
    const endSteer = e => {
      if (e.pointerId !== sid) return; sid = null; this.raw = 0; this.tapWatch = null;
      $.knob.style.transform = 'translate(-50%, -50%)'; $.left.classList.remove('on');
      if (e.type === 'pointercancel') this._rest();   // the system took the touch (its shade pulled down from the top edge, say): nobody is holding the stick there
      if (e.type === 'pointerup' && stamp(e) - st0 < TAP_MS && smax < TAP_MOVE) this.useItem();
    };
    $.left.addEventListener('pointerup', endSteer); $.left.addEventListener('pointercancel', endSteer);

    // ---- right thumb: the pedal
    let pid = null, py = 0, hist = [], flickAt = -1e9;
    // keepLabel: never lower than where the stylesheet rests it, which leaves room for the word under it
    const placePedal = (x, y) => { const r = $.right.getBoundingClientRect(), s = $.pedal.style; s.left = clamp(x - r.left, 50, r.width - 50) + 'px'; if (keepLabel) s.top = ''; s.top = clamp(y - r.top, 60, keepLabel ? $.pedal.offsetTop : r.height - 50) + 'px'; };
    const setBrake = on => { if (on === this.braking) return; this.braking = on; $.pedal.classList.toggle('braking', on); $.footLabel.textContent = on ? 'BRAKE' : 'GO'; if (on) buzz(30); };
    $.right.addEventListener('pointerdown', e => {
      if (pid != null) return; this.input.lastDevice = 'touch';
      pid = e.pointerId; py = e.clientY; hist = [{ t: stamp(e), y: py }]; flickAt = -1e9;
      try { $.right.setPointerCapture(pid); } catch { /* pointer already gone */ }
      this.pedal = true; setBrake(false); placePedal(e.clientX, e.clientY); $.right.classList.add('on'); buzz(8); e.preventDefault();
    });
    $.right.addEventListener('pointermove', e => {
      if (e.pointerId !== pid) return;
      const dy = e.clientY - py, now = stamp(e);
      setBrake(dy > BRAKE_PULL);
      $.foot.style.transform = `translate(-50%, calc(-50% + ${clamp(dy, -FLICK_UP, BRAKE_PULL * 1.6)}px))`;
      // a flick is judged from recent upward motion that started at or above the touch point, so letting off the brake never fires the item
      if (dy > BRAKE_PULL * 0.6) hist = [];
      else { hist = hist.filter(s => now - s.t < FLICK_MS); hist.push({ t: now, y: e.clientY }); }
      if (now - flickAt > FLICK_AGAIN * 1000 && hist.length && hist[0].y - e.clientY >= FLICK_UP) { flickAt = now; hist = []; this.useItem(); $.pedal.classList.add('flick'); setTimeout(() => $.pedal.classList.remove('flick'), 220); }
      if (dy < -FLICK_UP * 1.5) py = e.clientY + FLICK_UP * 1.5;   // the pedal follows a thumb that drifts up the screen, so braking stays one short pull away
    });
    const endPedal = e => {
      if (e.pointerId !== pid) return; pid = null; this.pedal = false; setBrake(false);
      $.foot.style.transform = 'translate(-50%, -50%)'; $.right.classList.remove('on');
      if (e.type === 'pointercancel') this._rest();
    };
    $.right.addEventListener('pointerup', endPedal); $.right.addEventListener('pointercancel', endPedal);
    // hidden while a thumb was down, the controls may never hear it lift: the next touch is a new one
    this._forget = () => { sid = pid = null; $.left.classList.remove('on'); $.right.classList.remove('on'); };

    $.pause.addEventListener('click', () => onPause?.());
    root.addEventListener('contextmenu', e => e.preventDefault());
    this.sync(0);
  }

  useItem() { this.itemT = 0.09; if (this.kart.item) this.buzz(12); }

  /** Once per frame: turn thumbs into driving input, and reflect the kart's state in the controls. */
  sync(dt = 0) {
    const k = this.kart, t = this.t, $ = this.$, race = k.race, tilt = this.input.tilt;
    // pedal
    if (this.pedal && !this.braking) this.gasT = GAS_GRACE; else if (this.braking) this.gasT = 0; else this.gasT -= dt;   // braking is not a lift: no gas leaks out after it
    t.brake = this.braking ? 1 : 0;
    t.throttle = this.braking ? 0 : (this.pedal || this.gasT > 0 || (this.autoGo && race && !race.frozen)) ? 1 : 0;
    // item: a short press, so the race sees one clean use per tap
    t.item = this.itemT > 0; this.itemT -= dt;
    // trick: each flick of the phone is one short press, carrying the flick's spin; with no flicks
    // coming (turned off, or iOS has not shared motion yet this visit) the kart tricks by itself
    k.autoTrick = !this.flickReady();
    const m = this.input.motion;
    if (m.seq !== this.flickSeq) { this.flickSeq = m.seq; if (m.enabled) { this.trickT = 0.09; t.trickDir = m.dir; } }
    t.trick = this.trickT > 0; this.trickT -= dt;

    // steering, with the drift folded in: hard over hops into a drift, back to the middle lets it go
    // a left touch that may still be a tap for the item holds the wheel straight, so the tap does not jerk the kart
    const w = this.tapWatch, thumb = w && !w.moved && performance.now() - w.at < TAP_MS ? 0 : this.raw;
    const raw = tilt.enabled && Math.abs(tilt.value) > Math.abs(thumb) ? tilt.value : thumb, mag = Math.abs(raw);
    if (mag < 0.5) this.needCentre = false;
    if (!this.vd) {
      const ready = mag >= DRIFT_AT && !this.needCentre && t.throttle > 0 && k.grounded && k.hitT <= 0 && !k.finished && race && !race.frozen && k.speed > k.baseTop * 0.52;
      this.hardT = ready ? this.hardT + dt : 0;
      if (this.hardT > DRIFT_HOLD) { this.vd = Math.sign(raw); this.vdT = 0; this.lowT = 0; this.hardT = 0; }
      t.steer = raw; t.drift = false;
    } else {
      this.vdT += dt;
      const dir = k.drifting ? k.driftDir : this.vd, same = raw * dir;
      this.lowT = same < DRIFT_KEEP ? this.lowT + dt : 0;
      const fizzled = this.vdT > 0.6 && !k.drifting;                 // the sim dropped it (too slow, off the road, hit)
      if (this.lowT > 0.07 || this.braking || fizzled) {
        this.vd = 0; this.needCentre = fizzled; t.drift = false; t.steer = raw;
      } else {
        t.drift = true;
        // inside a drift the thumb's whole travel on that side runs from a wide arc to a tight one
        t.steer = k.drifting ? dir * lerp(-0.6, 1, clamp((same - DRIFT_KEEP) / (0.92 - DRIFT_KEEP), 0, 1)) : raw;
      }
    }

    // the held item rides on the controls, so the gestures that use it are in view
    const id = k.item || '';
    if (id !== this.lastItem) {
      this.lastItem = id; this.root.classList.toggle('has-item', !!id);
      if (id && this.icon) { $.tapImg.src = $.upImg.src = this.icon(id); }
    }
    $.stick.dataset.tier = k.drifting ? k.driftTier : '';
    this.root.classList.toggle('drifting', !!k.drifting);
  }
  setVisible(v) { this.root.classList.toggle('hidden', !v); if (!v) { this._let(); this._rest(); } }
  /** The game is on another screen (Play on TV): no controls on it until it comes back to this one. */
  setAway(away) { this.root.classList.toggle('away', !!away); if (away) this._let(); }
  /** Put the stick and the pedal back where the stylesheet rests them. */
  _rest() { for (const e of [this.$.stick, this.$.pedal]) e.style.left = e.style.top = ''; }
  /** Let go of everything the thumbs were holding. */
  _let() { const t = this.t; this.raw = 0; this.tapWatch = null; this.pedal = false; this.braking = false; this.gasT = 0; this.vd = 0; t.steer = 0; t.drift = false; t.item = false; t.trick = false; t.brake = 0; t.throttle = 0; this._forget(); }
  dispose() { this.setVisible(false); this.root.remove(); }
}
/** Online, someone watching a race has no kart to drive: the pause button alone, where a racer has it. */
export class PauseButton {
  constructor(parent, onPause) {
    this.root = el('div', 'tc tc-watch', '<button class="tc-pause" aria-label="Pause">II</button>');
    this.root.firstChild.addEventListener('click', () => onPause?.());
    parent.appendChild(this.root);
  }
  setVisible(v) { this.root.classList.toggle('hidden', !v); }
  setAway(away) { this.root.classList.toggle('away', !!away); }
  dispose() { this.root.remove(); }
}
/** What the player is holding, for words like "flick your phone": a tablet once its short side is tablet-sized. */
export const handheldWord = () => shell ? deviceWord() : Math.min(screen.width || innerWidth, screen.height || innerHeight) >= 600 ? 'tablet' : 'phone';
/** Is there a touch screen for the on-screen controls? Inside an app the app says (a TV or a Steam Deck has none until touched). */
export const isTouchDevice = () => shell ? hasTouchScreen() : matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
