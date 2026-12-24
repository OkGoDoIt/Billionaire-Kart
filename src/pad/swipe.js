/* The whole phone as a trackpad for the menus of another screen, for a player who looks at that screen and not at the
   phone. A swipe that starts anywhere moves the choice, and a short tap anywhere chooses.
     A flick is one step, however fast it is: there is a wide gap before the second. A thumb that travels on moves the
     choice along with it, in even notches. A long swipe that ends fast glides a few steps further, slower and slower, until
     it runs out or a thumb comes down. A thumb that rests does nothing: people leave one on the glass while they look up. */
const SLOP = 10;                       // px a tap may wander
const FIRST = 20, FLICK = 76, STEP = 40;   // px to the first step, from there to the second, and between the ones after it
const TURN = 1.5;                      // a thumb moves in arcs: the other direction has to win by this much to take over
const PACE_MS = 55;                    // steps never come faster than this: each one has to be seen, and felt by itself
const GLIDE_MS = [100, 160, 240];      // the waits between the steps of the longest glide
const GLIDE_SPEED = 0.8;               // px a millisecond at the end of the swipe, for each step of the glide
const TAP_MS = 300;                    // longer than this is a thumb that rests, not a tap
const NEAR = 24;                       // px around the other buttons where a tap is a near miss, not a choice
const SIGN = { left: -1, right: 1, up: -1, down: 1 }, BACK = { left: 'right', right: 'left', up: 'down', down: 'up' };

/** surface: the view. ok: its OK button, which also takes a long press. others(): the buttons that are not part of the surface.
    move('up' | 'down' | 'left' | 'right'): false once there is nothing more that way. choose().
    feel({ x, y } | null): how far the thumb is from where it came down. */
export function trackpad(surface, { ok, others, move, choose, feel }) {
  const thumbs = new Map();
  let run = [], timer = 0, last = -Infinity;   // the steps still to make, as [direction, wait]
  const stop = () => { run = []; clearTimeout(timer); timer = 0; };
  const next = () => {
    timer = 0;
    if (!run.length || !surface.isConnected) return stop();
    const [dir, wait] = run[0], left = last + wait - performance.now();
    if (left > 0) { timer = setTimeout(next, left); return; }
    run.shift(); last = performance.now();
    if (move(dir) === false) return stop();
    next();
  };
  const go = (dir, wait = PACE_MS) => { run.push([dir, wait]); if (!timer) next(); };

  const press = on => ok.classList.toggle('on', on);
  const near = e => others().some(b => { const r = b.getBoundingClientRect(); return e.clientX > r.left - NEAR && e.clientX < r.right + NEAR && e.clientY > r.top - NEAR && e.clientY < r.bottom + NEAR; });
  const onOk = e => { const r = ok.getBoundingClientRect(); return Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) <= r.width / 2; };
  surface.addEventListener('pointerdown', e => {
    if (e.button || others().some(b => b.contains(e.target))) return;
    const { clientX: x, clientY: y, timeStamp: at } = e, held = onOk(e), caught = run.length > 0;
    stop();
    // x, y: where it came down. ax, ay: the last notch. far, fx, fy: how far it has gone on from there, and that point
    thumbs.set(e.pointerId, { x, y, at, ax: x, ay: y, dir: null, steps: 0, far: 0, fx: x, fy: y, swipes: false, held, caught, miss: !held && near(e), trail: [[x, y, at]] });
    press(held);
  });
  surface.addEventListener('pointermove', e => {
    const g = thumbs.get(e.pointerId); if (!g) return;
    const { clientX: x, clientY: y, timeStamp: now } = e;
    g.trail = [...g.trail.filter(p => now - p[2] < 80), [x, y, now]];
    if (!g.swipes && Math.hypot(x - g.x, y - g.y) > SLOP) { g.swipes = true; if (g.held) press(false); }
    if (!g.swipes) return;
    feel({ x: x - g.x, y: y - g.y });
    for (;;) {
      const across = g.dir === 'left' || g.dir === 'right', dx = x - g.ax, dy = y - g.ay;
      let dir = null, need = STEP;
      if (!g.dir) {
        need = FIRST;
        if (Math.max(Math.abs(dx), Math.abs(dy)) >= need) dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
      } else {
        const along = (across ? dx : dy) * SIGN[g.dir];
        if (along > g.far) Object.assign(g, { far: along, fx: x, fy: y });
        if (g.steps === 1) need = FLICK;
        if (along >= need) dir = g.dir;
        else {
          // back, or round a corner: counted from the furthest point, where the thumb turned, and not from the last step
          const bx = x - g.fx, by = y - g.fy, main = Math.abs(across ? bx : by), side = Math.abs(across ? by : bx);
          if (side >= STEP && side > main * TURN) dir = across ? (by < 0 ? 'up' : 'down') : bx < 0 ? 'left' : 'right';
          else if (main >= STEP) dir = BACK[g.dir];
        }
      }
      if (!dir) return;
      const on = dir === g.dir;
      if (!on) stop();   // what is left of the way it went before is over
      // the next notch lies exactly one further on; another way, it starts from the thumb. There the thumb is plainly travelling, so no second gap for a flick
      Object.assign(g, { ax: on && across ? g.ax + need * SIGN[dir] : x, ay: on && !across ? g.ay + need * SIGN[dir] : y, fx: x, fy: y, far: 0, steps: on ? g.steps + 1 : g.dir ? 2 : 1, dir });
      go(dir);
    }
  });
  const end = e => {
    const g = thumbs.get(e.pointerId); if (!g) return;
    thumbs.delete(e.pointerId); feel(null); press(false);
    if (e.type !== 'pointerup') return stop();
    if (!g.swipes) {
      // (a touch that catches a glide only stops it, and two thumbs that tap together choose once)
      if (g.miss || (g.caught && !g.held) || (!g.held && e.timeStamp - g.at >= TAP_MS)) return;
      for (const other of thumbs.values()) other.miss = true;
      return choose();
    }
    if (g.steps < 2) return;
    const [x, y, at] = g.trail.find(p => e.timeStamp - p[2] < 80) || [e.clientX, e.clientY, e.timeStamp];
    const gone = (g.dir === 'left' || g.dir === 'right' ? e.clientX - x : e.clientY - y) * SIGN[g.dir], speed = gone / Math.max(8, e.timeStamp - at);
    for (const wait of GLIDE_MS.slice(0, Math.max(0, Math.floor(speed / GLIDE_SPEED)))) go(g.dir, wait);
  };
  for (const type of ['pointerup', 'pointercancel']) surface.addEventListener(type, end);
}
