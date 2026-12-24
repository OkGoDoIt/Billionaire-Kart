import { t as translate } from '../i18n/index.js';
import { HANDLING } from '../core/steering.js';
/* Touch controls for phones and tablets, with nothing to aim at: by default
   the left half steers and the right half is the pedal.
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
const TAP_MS = 230, TAP_MOVE = 12;      // a tap is shorter and stiller than this; until a touch is clearly not a tap, it does not steer
/* When the finger touched and lifted, from the events themselves: a busy frame that delays the handlers
   must not stretch a quick tap past TAP_MS (#374). Falls back to the handler's clock where a browser stamps nothing. */
const stamp = e => e.timeStamp > 0 ? e.timeStamp : performance.now();
const BRAKE_PULL = 26;                  // px the pedal thumb must drop to brake
const FLICK_UP = 44, FLICK_MS = 260;    // px upward within this long fires the item
const FLICK_HOME = 10, FLICK_AWAY = 24; // px above where it came down: a thumb is back on the gas within the first, and has left it beyond the second
const FLICK_AGAIN = 0.4;                // seconds before the same thumb can flick a second item
const GAS_GRACE = 0.22;                 // seconds the throttle holds after the thumb lifts, so re-gripping does not stall the kart
const DRIFT_AT = 0.72, DRIFT_HOLD = 0.16, CLASSIC_HOLD = 0.28, DRIFT_KEEP = 0.12;

/** How far the steering thumb slides to full lock, px. A stylesheet that draws the track (--r) needs the same number. */
export const thumbTravel = () => Math.max(46, Math.min(innerWidth, innerHeight) * 0.15);

/** Two short, nearby taps on the race picture. Wait for the second lift so a hold,
    a swipe, or two players touching the screen together never skips the flyover. */
export function watchFlyoverTaps(canvas, ready, skip) {
  let down, first;
  const reset = () => { down = first = null; };
  const distance = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || !e.isPrimary || down || !ready()) return reset();
    down = e;
  });
  canvas.addEventListener('pointermove', e => {
    if (down?.pointerId === e.pointerId && distance(down, e) >= TAP_MOVE) reset();
  });
  canvas.addEventListener('pointercancel', reset);
  canvas.addEventListener('pointerup', e => {
    if (down?.pointerId !== e.pointerId || !ready() || distance(down, e) >= TAP_MOVE || stamp(e) - stamp(down) >= TAP_MS) return reset();
    down = null;
    if (first && stamp(e) - stamp(first) <= 400 && distance(first, e) <= 40) {
      reset();
      skip();
    } else first = e;
  });
  // Safari takes two taps for a zoom as well (src/platform/zoom.js). Nothing on the picture waits for a click.
  canvas.addEventListener('touchend', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  document.addEventListener('visibilitychange', reset);
  return reset;
}

export class TouchControls {
  constructor(parent, input, kart, { onPause, autoGo = false, gasLeft = false, handling, flickReady = () => false, haptics = null, icon = null, keepLabel = false, practice = null } = {}) {
    // what the thumbs do is felt: 'gas', 'brake', and 'item' (Haptics.control). `homed`: a flick is back on the gas, for the TV's controller to pass on
    const feel = this.feel = kind => haptics?.control(kind);
    this.homed = false;
    this.input = input; this.kart = kart; this.autoGo = autoGo; this.flickReady = flickReady; this.icon = icon; const t = this.t = input.touch;
    t.active = true; t.steer = 0; t.drift = false; t.item = false; t.trick = false; t.brake = 0; t.throttle = 0;
    this.practice = practice;
    this.raw = 0; this.pedal = false; this.braking = false; this.gasT = 0; this.itemT = 0; this.trickT = 0; this.flickSeq = input.motion.seq;
    this.vd = 0; this.vdT = 0; this.hardT = 0; this.lowT = 0; this.needCentre = false;
    const root = this.root = el('div', 'tc');
    root.innerHTML = `
      <div class="tc-zone tc-left"><div class="tc-stick"><div class="tc-knob"></div><div class="tc-tap"><img alt=""><b>TAP</b></div></div></div>
      <div class="tc-zone tc-right"><div class="tc-pedal"><i class="tc-up"><img alt=""></i><div class="tc-foot"><span>GO</span></div><i class="tc-down">BRAKE / REVERSE</i></div></div>
      <button class="tc-pause" aria-label="Pause">II</button>`;
    parent.appendChild(root);
    const q = s => root.querySelector(s);
    const $ = this.$ = { steerZone: q('.tc-left'), pedalZone: q('.tc-right'), stick: q('.tc-stick'), knob: q('.tc-knob'), tap: q('.tc-tap'), tapImg: q('.tc-tap img'), pedal: q('.tc-pedal'), foot: q('.tc-foot'), footLabel: q('.tc-foot span'), up: q('.tc-up'), upImg: q('.tc-up img'), pause: q('.tc-pause') };
    this.lastItem = undefined;
    if (icon && !practice) {
      // Keep the item within reach even while a second finger holds the wheel.
      // The phone-as-controller page has its own item label and layout.
      const button = el('button', 'tc-use');
      button.type = 'button'; button.setAttribute('aria-label', 'Use item');
      $.steerZone.append(button);
      button.append($.tap);
      // A non-primary touch (e.g. while holding GO) may never generate click.
      const fire = () => { if (kart.item) this.useItem($.steerZone); };
      button.addEventListener('pointerdown', e => {
        e.stopPropagation();
        if (e.button === 0) { e.preventDefault(); fire(); }
      });
      button.addEventListener('click', e => { if (!e.detail) fire(); });
    }

    // ---- steering, and tap for the item
    const R = practice ? () => Math.min(thumbTravel(), parent.clientWidth * 0.115) : parent.classList.contains('hud')
      ? () => Math.max(46, Math.min(parent.clientWidth, parent.clientHeight) * 0.15)
      : thumbTravel;
    let sid = null, ox = 0, sx = 0, sy = 0, st0 = 0, smax = 0;
    this.tapWatch = null;   // { at, moved }: a touch that may still turn out to be a tap
    // The phone controller reserves space above the artwork for the item. Input always uses the actual touch.
    const placeY = (control, y) => { control.style.top = keepLabel ? `max(var(--min-y, 0px), ${y}px)` : y + 'px'; };
    const placeStick = (x, y) => {
      if (practice) return;
      const r = $.steerZone.getBoundingClientRect(), edge = R() + 8;
      $.stick.style.setProperty('--thumb-x', clamp(x - r.left, this.gasLeft ? 8 : edge, r.width - (this.gasLeft ? edge : 8)) + 'px');
      placeY($.stick, clamp(y - r.top, 40, r.height - 30));
    };
    // Classic follows the thumb past the stop. Linear keeps the touchdown
    // as its centre. Fixed always reads from the visible track's centre.
    const moveStick = e => {
      const r = R();
      let d = e.clientX - ox;
      // In Linear a normal hold, even at the stop, stays a road turn.
      // Push a little farther to ask for a drift.
      this.pastStop = Math.abs(d) >= r * 1.2;
      if (Math.abs(d) > r) {
        if (this.handling !== 'fixed' && this.handling !== 'linear') {
          ox += d - Math.sign(d) * r;
          placeStick(ox, e.clientY);
        }
        d = Math.sign(d) * r;
      }
      this.steer(d / r);
      $.knob.style.transform = `translate(calc(-50% + ${d}px), -50%)`;
    };
    const tapMove = () => this.handling === 'classic' ? TAP_MOVE : 7;
    $.steerZone.addEventListener('pointerdown', e => {
      if (sid != null) return; this.input.lastDevice = 'touch';
      this.pastStop = false; t.center = false;
      sid = e.pointerId; ox = sx = e.clientX; sy = e.clientY; st0 = stamp(e); smax = 0;
      this.tapWatch = { at: performance.now(), moved: false };
      try { $.steerZone.setPointerCapture(sid); } catch { /* pointer already gone */ }
      $.steerZone.classList.add('on');
      if (this.handling === 'fixed') {
        ox = $.stick.getBoundingClientRect().left;
        moveStick(e);
      } else placeStick(sx, sy);
      e.preventDefault();
    });
    $.steerZone.addEventListener('pointermove', e => {
      if (e.pointerId !== sid) return;
      smax = Math.max(smax, Math.hypot(e.clientX - sx, e.clientY - sy));
      if (this.tapWatch && smax >= tapMove()) this.tapWatch.moved = true;
      moveStick(e);
    });
    const endSteer = e => {
      if (e.pointerId !== sid) return; sid = null; this.raw = 0; this.tapWatch = null;
      $.knob.style.transform = 'translate(-50%, -50%)'; $.steerZone.classList.remove('on');
      if (this.handling === 'instant') {
        // Clear the polled input now, even if the next frame runs several steps.
        this.vd = this.hardT = 0;
        t.steer = 0; t.drift = false; t.center = true; this.centerT = 0.12;
      }
      if (keepLabel || t.center || e.type === 'pointercancel') this.rest($.stick);
      if (e.type === 'pointerup' && stamp(e) - st0 < TAP_MS && smax < tapMove()) this.useItem($.steerZone);
    };
    $.steerZone.addEventListener('pointerup', endSteer); $.steerZone.addEventListener('pointercancel', endSteer);

    // ---- the pedal
    // Measure every pull from touchdown, even after a long flick and return.
    let pid = null, py = 0, hist = [], flickAt = -1e9, away = false;
    // keepLabel: never lower than where the stylesheet rests it, which leaves room for the word under it
    const placePedal = (x, y) => {
      if (practice) return;
      const r = $.pedalZone.getBoundingClientRect(), s = $.pedal.style;
      s.setProperty('--thumb-x', clamp(x - r.left, 50, r.width - 50) + 'px');
      if (keepLabel) {
        s.top = '';
        placeY($.pedal, clamp(y - r.top, 60, $.pedal.offsetTop));
      } else {
        // A low grip near the middle could cover the bottom driving hint.
        const inner = this.gasLeft ? x - r.left : r.right - x;
        s.setProperty('--hint-room', inner > r.width * 0.5 ? '60px' : '');
        s.setProperty('--thumb-y', Math.max(60, y - r.top) + 'px');
      }
    };
    const setBrake = on => { if (on === this.braking) return; this.braking = on; $.pedal.classList.toggle('braking', on); $.footLabel.textContent = on ? 'BRAKE' : 'GO'; if (on) feel('brake'); else if (this.pedal) feel('gas'); };
    $.pedalZone.addEventListener('pointerdown', e => {
      if (pid != null) return; this.input.lastDevice = 'touch';
      pid = e.pointerId; py = e.clientY; hist = [{ t: stamp(e), y: py }]; flickAt = -1e9;
      try { $.pedalZone.setPointerCapture(pid); } catch { /* pointer already gone */ }
      setBrake(false); this.pedal = true; away = false; placePedal(e.clientX, e.clientY); $.pedalZone.classList.add('on'); feel('gas'); e.preventDefault();
    });
    $.pedalZone.addEventListener('pointermove', e => {
      if (e.pointerId !== pid) return;
      const dy = e.clientY - py, now = stamp(e);
      setBrake(dy > BRAKE_PULL);
      // back from a flick: the eyes are on the road, so the thumb is told where the gas is, and only then that it went on to the brake
      if (dy < -FLICK_AWAY) away = true;
      else if (away && dy > -FLICK_HOME) { away = false; if (!this.braking) { this.homed = true; feel('gas'); } }
      const travel = practice ? clamp(dy, -16, 16) : clamp(dy, -FLICK_UP, BRAKE_PULL * 1.6);
      $.foot.style.transform = `translate(-50%, calc(-50% + ${travel}px))`;
      // A stationary thumb sends no moves. After a hold the first move may
      // already contain the whole flick. Keep its starting point for this
      // gesture only, and never count travel back up from the brake.
      if (dy > BRAKE_PULL * 0.6) hist = [];
      else {
        const last = hist.at(-1);
        if (last && now - last.t >= FLICK_MS) hist = [{ t: now, y: last.y }];
        else hist = hist.filter(s => now - s.t < FLICK_MS);
        hist.push({ t: now, y: Math.min(py, e.clientY) });
      }
      if (now - flickAt > FLICK_AGAIN * 1000 && hist.length && hist[0].y - e.clientY >= FLICK_UP) { flickAt = now; hist = []; this.useItem($.pedalZone); $.pedal.classList.add('flick'); setTimeout(() => $.pedal.classList.remove('flick'), 220); }
    });
    const endPedal = e => {
      if (e.pointerId !== pid) return; pid = null; this.pedal = away = false; setBrake(false);
      $.foot.style.transform = 'translate(-50%, -50%)'; $.pedalZone.classList.remove('on');
      if (keepLabel || e.type === 'pointercancel') this.rest($.pedal);
    };
    $.pedalZone.addEventListener('pointerup', endPedal); $.pedalZone.addEventListener('pointercancel', endPedal);
    // hidden while a thumb was down, the controls may never hear it lift: the next touch is a new one
    this._forget = () => {
      sid = pid = null; away = false; $.steerZone.classList.remove('on'); $.pedalZone.classList.remove('on');
      setBrake(false); $.knob.style.transform = $.foot.style.transform = '';
    };

    if (practice) $.pause.remove();
    else $.pause.addEventListener('click', () => onPause?.());
    root.addEventListener('contextmenu', e => e.preventDefault());
    // The last thumb positions are pixels in the old orientation. Restore
    // the artwork on rotation without releasing a held pedal or steering.
    this.orientation = matchMedia('(orientation: portrait)');
    this.onRotate = () => this.rest();
    this.orientation.addEventListener('change', this.onRotate);
    this.gasLeft = false;
    this.setGasLeft(gasLeft);
    this.setHandling(handling);
    this.sync(0);
  }

  /** Changing sides while paused releases the old touches. Steering direction stays the same. */
  setGasLeft(left) {
    if (this.gasLeft === left) return;
    this.release(); this.rest();
    this.gasLeft = left;
    this.$.steerZone.className = left ? 'tc-zone tc-right' : 'tc-zone tc-left';
    this.$.pedalZone.className = left ? 'tc-zone tc-left' : 'tc-zone tc-right';
  }

  steer(v) {
    this.axis = v; // The local TV controller forwards the position before the game applies the curve.
    const a = Math.abs(v);
    this.raw = this.handling === 'classic' || this.handling === 'instant'
      ? (a < 0.06 ? 0 : Math.sign(v) * Math.pow((a - 0.06) / 0.94, 1.15))
      : Math.sign(v) * Math.max(0, (a - 0.04) / 0.96);
  }

  /** Raw thumb state from the same device while this view is on the TV. The normal steering
      curve, drift, assist, automatic acceleration, and item timing still run here. */
  fromHandset(d) {
    if (!this.t.active || !Number.isFinite(d.steer)) return;
    this.input.lastDevice = 'touch';
    this.steer(clamp(d.steer, -1, 1));
    this.pastStop = d.pastStop === true;
    if (this.raw) this.t.center = false;
    else if (d.lifted && this.handling === 'instant') {
      this.vd = this.hardT = 0;
      this.t.steer = 0; this.t.drift = false; this.t.center = true; this.centerT = 0.12;
    }
    const gas = d.gas === true, brake = d.brake === true;
    if (brake && !this.braking) this.feel('brake');
    else if (gas && !brake && (!this.pedal || this.braking || d.home === true)) this.feel('gas');
    this.pedal = gas; this.braking = brake;
    if (d.fire === true) this.useItem(this.$.steerZone);
  }

  setHandling(mode) {
    const handling = HANDLING.includes(mode) ? mode : 'classic';
    if (handling === this.handling) return;
    this.release(); this.rest();
    this.handling = handling;
  }

  useItem(zone) {
    if (this.practice) this.practice(zone);
    else this.itemT = 0.09;
    if (this.practice || this.kart.item) this.feel('item');
  }

  /** Once per frame: turn thumbs into driving input, and reflect the kart's state in the controls. */
  sync(dt = 0) {
    const k = this.kart, t = this.t, $ = this.$, race = k.race, tilt = this.input.tilt;
    if (!t.active) return;   // A hardware controller owns acceleration and tricks.
    if (t.center && (this.centerT -= dt) <= 0) t.center = false;
    // pedal
    if (this.pedal && !this.braking) this.gasT = GAS_GRACE; else if (this.braking) this.gasT = 0; else this.gasT -= dt;   // braking is not a lift: no gas leaks out after it
    t.brake = this.braking ? 1 : 0;
    t.throttle = this.braking ? 0 : (this.pedal || this.gasT > 0 || (this.autoGo && race && !race.frozen)) ? 1 : 0;
    if (this.braking) {
      const label = translate(k.fwd < -0.6 ? 'REVERSE' : 'BRAKE');
      if ($.footLabel.textContent !== label) $.footLabel.textContent = label;
    }
    // item: a short press, so the race sees one clean use per tap
    t.item = this.itemT > 0; this.itemT -= dt;
    // trick: each flick of the phone is one short press, carrying the flick's spin; with no flicks
    // coming (turned off, or iOS has not shared motion yet this visit) the kart tricks by itself
    k.autoTrick = !this.flickReady();
    const m = this.input.motion;
    if (m.seq !== this.flickSeq) { this.flickSeq = m.seq; if (m.enabled) { this.trickT = 0.09; t.trickDir = m.dir; } }
    t.trick = this.trickT > 0; this.trickT -= dt;

    // steering, with the drift folded in: hard over hops into a drift, back to the middle lets it go
    // a steering touch that may still be a tap for the item holds the wheel straight, so the tap does not jerk the kart
    const w = this.tapWatch;
    const waiting = w && !w.moved && performance.now() - w.at < TAP_MS;
    const thumb = waiting && this.handling !== 'instant' && (this.handling === 'classic' || k.item) ? 0 : this.raw;
    const raw = tilt.enabled && Math.abs(tilt.value) > Math.abs(thumb) ? tilt.value : thumb, mag = Math.abs(raw);
    t.steering = raw === thumb ? this.handling : 'tilt';
    const classic = t.steering === 'classic';
    const manual = t.steering === 'linear';
    const smooth = t.steering === 'smooth' || t.steering === 'fixed';
    if (mag < 0.5) this.needCentre = false;
    if (!this.vd) {
      const hard = manual ? this.pastStop && mag === 1 : mag >= (smooth ? 0.88 : DRIFT_AT);
      const ready = this.handling !== 'grip' && hard && !this.needCentre && t.throttle > 0 && k.grounded && k.hitT <= 0 && !k.finished && race && !race.frozen && k.speed > k.baseTop * 0.52;
      // A quick correction in the other direction starts a fresh hold.
      const dir = Math.sign(raw);
      this.hardT = ready ? (this.hardDir === dir ? this.hardT : 0) + dt : 0;
      this.hardDir = dir;
      if (this.hardT > (classic ? CLASSIC_HOLD : DRIFT_HOLD)) { this.vd = dir; this.vdT = this.arcT = this.lowT = 0; this.hardT = 0; }
      t.steer = raw; t.drift = false;
    } else {
      this.vdT += dt;
      const dir = k.drifting ? k.driftDir : this.vd, same = raw * dir;
      this.lowT = same < DRIFT_KEEP ? this.lowT + dt : 0;
      const fizzled = this.vdT > 0.6 && !k.drifting;                 // the sim dropped it (too slow, off the road, hit)
      if (this.lowT > (smooth || manual || classic ? 0 : 0.07) || this.braking || fizzled) {
        this.vd = 0; this.needCentre = fizzled; t.drift = false; t.steer = raw;
      } else {
        t.drift = true;
        // inside a drift the thumb's whole travel on that side runs from a wide arc to a tight one
        if (classic && k.drifting) {
          // Start near the road turn rate. Only a sustained hold tightens
          // the arc, so correcting just after landing doesn't swing wide.
          this.arcT += dt;
          const lock = lerp(0.36, 1, Math.min(1, this.arcT / 0.45));
          t.steer = dir * lerp(-0.6, lock, clamp((same - DRIFT_KEEP) / (0.92 - DRIFT_KEEP), 0, 1));
        } else if (smooth) {
          // Full road lock is about 1.3 rad/s. Full drift lock is 2.16.
          // Ease the wheel back during the hop so landing starts at ~1.5,
          // still enough to charge a boost at the full rate (0.4 inward).
          const arc = lerp(-0.6, 0.45, clamp((same - DRIFT_KEEP) / (1 - DRIFT_KEEP), 0, 1));
          // Keep enough input to catch the drift when the wheels touch down.
          const hop = this.vdT > 0.08 ? Math.min(same, Math.max(0.31, arc)) : same;
          t.steer = dir * (k.drifting ? arc : hop);
        } else {
          t.steer = k.drifting ? dir * lerp(-0.6, 1, clamp((same - DRIFT_KEEP) / (0.92 - DRIFT_KEEP), 0, 1)) : raw;
        }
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
  setVisible(v) {
    this.root.classList.toggle('hidden', !v);
    this.flickSeq = this.input.motion.seq;   // a flick before Pause or on the controller belongs to that screen
    if (!v) { this.release(); this.rest(); }
  }
  /** The game is on another screen (Play on TV): no controls on it until it comes back to this one. */
  setAway(away, handset = false) {
    const active = !away || handset;
    if (this.root.classList.contains('away') !== away || this.t.active !== active) this.release();
    this.root.classList.toggle('away', away);
    this.t.active = active;
    this.flickSeq = this.input.motion.seq;
  }
  /** Put the stick and the pedal back where the stylesheet rests them. */
  rest(control) {
    for (const e of control ? [control] : [this.$.stick, this.$.pedal]) {
      e.style.removeProperty('--thumb-x'); e.style.removeProperty('--thumb-y'); e.style.removeProperty('--hint-room'); e.style.top = '';
    }
  }
  /** Let go of everything the thumbs were holding. */
  release() { const t = this.t; t.center = false; this.raw = 0; this.tapWatch = null; this.pedal = false; this.gasT = this.itemT = this.trickT = 0; this.vd = this.hardT = 0; this.needCentre = false; t.steer = 0; t.drift = false; t.item = false; t.trick = false; t.brake = 0; t.throttle = 0; this._forget(); }
  dispose() {
    this.orientation.removeEventListener('change', this.onRotate);
    this.setVisible(false); this.root.remove();
  }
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
