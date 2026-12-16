/* The ways to hold a phone that is a controller. Each writes the same driving input the game's own touch controls write
   (input.touch), so everything after this point is one road, whichever look the page wears.
     'thumbs'   the game's touch controls as they are (src/ui/touch.js): they draw themselves into `root`
     'wheel'    the phone is tilted to steer, with buttons held for go (pull down to brake) and drift, and one for the item
     'buttons'  left and right, the kart goes by itself, both together brake, and a flick up uses the item
   For the last two the page draws its own buttons and says what each is: controls.bind(element, 'go'). */
import { TouchControls } from '../ui/touch.js';
import { clamp } from '../core/util.js';

const PULL = 40, FLICK = 44, FLICK_MS = 260;   // px down on GO to brake; px up within this long to use the item

export function makeControls(layout, { root, input, kart, onPause, haptics, flickReady, icon }) {
  const opts = { onPause, haptics, flickReady, icon };
  return layout === 'thumbs' ? new TouchControls(root, input, kart, opts) : new HeldControls(layout, input, kart, opts);
}

class HeldControls {
  constructor(layout, input, kart, opts) {
    // the game's touch controls, never shown, turn raw steering into driving: a drift on hard steering, throttle that
    // holds for a moment, one clean press of the item
    this.core = new TouchControls(document.createElement('div'), input, kart, { ...opts, autoGo: layout === 'buttons' });
    this.layout = layout; this.input = input; this.onPause = opts.onPause;
    this.held = { left: false, right: false, go: false, drift: false, pulled: false };
    this.steer = 0; this.off = [];
  }
  /** Make an element of the page a control: 'left', 'right', 'go', 'drift', 'item', or 'pause'. */
  bind(el, role) {
    const h = this.held, flicks = role === 'left' || role === 'right';
    let id = null, y0 = 0, t0 = 0;
    const set = on => { el.classList.toggle('on', on); if (role in h) h[role] = on; if (role === 'go' && !on) h.pulled = false; };
    const at = { pointerdown: e => {
      if (id != null) return;
      id = e.pointerId; y0 = e.clientY; t0 = performance.now(); e.preventDefault();
      try { el.setPointerCapture(id); } catch { /* already gone */ }
      set(true); this.core.buzz(8);
      if (role === 'item') this.core.useItem(); else if (role === 'pause') this.onPause?.();
    }, pointermove: e => {
      if (e.pointerId !== id) return;
      if (role === 'go') h.pulled = e.clientY - y0 > PULL;
      if (!flicks) return;
      if (performance.now() - t0 > FLICK_MS || e.clientY > y0) { y0 = e.clientY; t0 = performance.now(); }
      else if (y0 - e.clientY >= FLICK) { this.core.useItem(); y0 = -1e9; }   // once, until the thumb comes back down
    }, pointerup: e => { if (e.pointerId === id) { id = null; set(false); } } };
    at.pointercancel = at.pointerup;
    for (const [ev, fn] of Object.entries(at)) el.addEventListener(ev, fn);
    this.off.push(() => { for (const [ev, fn] of Object.entries(at)) el.removeEventListener(ev, fn); });
  }
  sync(dt = 0) {
    const h = this.held, c = this.core, t = this.input.touch;
    if (this.layout === 'buttons') {
      // eased toward full lock like the keyboard's keys (core/input.js _kb), so a tap makes a small correction
      const both = h.left && h.right, want = both ? 0 : (h.right ? 1 : 0) - (h.left ? 1 : 0), cur = this.steer;
      const rate = !want ? 9 : cur && Math.sign(want) !== Math.sign(cur) ? 14 : 5.5;
      c.raw = this.steer = cur + clamp(want - cur, -rate * dt, rate * dt);
      c.braking = both;
      c.sync(dt);
    } else {
      c.pedal = h.go; c.braking = h.pulled;
      c.sync(dt);
      t.steer = this.input.tilt.value; t.drift = h.drift;   // here drifting has a button of its own
    }
  }
  setVisible(on) { if (!on) this._let(); }
  _let() { for (const k in this.held) this.held[k] = false; this.steer = 0; this.core._let(); }
  dispose() { this._let(); for (const f of this.off) f(); this.core.dispose(); }
}
