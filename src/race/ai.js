/* AI drivers. They use the same kart physics and inputs as players: steer toward a
   point on the racing line, drift through real corners, avoid traffic and hazards,
   and use items with a little judgement. Rubber-banding only nudges top speed.
   Every race also deals the field a spread of form (see assignFieldForm): some
   drivers are simply quicker today than others, like Mario Kart's assigned CPU
   performance order, so the field strings out instead of touring in one pack.
   Tracks may list shortcuts (def.shortcuts); skilled rivals take them now and then. */
import { clamp, lerp, wrapAngle, mod, loopDelta } from '../core/util.js';
import { TUNE } from './kart.js';

// cuts: chance per lap of taking a shortcut the driver qualifies for (the easiest level never does)
// startChance: grid position and an individual reaction decide which drivers nail the lights.
// Let front runners launch well on Easy and leave a few ordinary starts on Hard.
// form: fastest per-race pace advantage. The slower end has a wider range (see assignFieldForm).
export const AI_LEVELS = {
  easy:   { skill: 0.45, speed: 0.93, band: 0.05, driftChance: 0.35, startChance: 0.40, itemDelay: [1.5, 5], line: 0.5, cuts: 0, form: 0.025 },
  normal: { skill: 0.7,  speed: 0.975, band: 0.045, driftChance: 0.7,  startChance: 0.45, itemDelay: [0.8, 3.5], line: 0.75, cuts: 0.45, form: 0.04 },
  hard:   { skill: 0.92, speed: 1.0,  band: 0.04, driftChance: 0.95, startChance: 0.64,  itemDelay: [0.4, 2.2], line: 0.95, cuts: 0.8, form: 0.045 },
};

/* Per-race form for a whole AI field, dealt at race setup. Mario Kart has never run its
   computer drivers at one uniform level: Super Mario Kart assigns them a performance
   order (one very fast, one fast, one medium, the rest slow), and from Mario Kart 64 on,
   one or two randomly chosen opponents are designated rivals of much greater skill. The
   equivalent here: pace offsets (top-speed fractions) stratified from +form to -2.5×form with
   a little jitter, the best draw reserved for one randomly chosen designated rival — the
   race's pace-setter — and the rest shuffled, so every race has a front, a middle, and a
   tail instead of a single touring pack. Draws come from the race RNG, so a race and its
   form are reproducible from the race seed. Returns { forms, rival } indexed like the
   field's AI drivers. */
export function assignFieldForm(aiCount, maxForm, rng) {
  if (aiCount <= 0) return { forms: [], rival: -1 };
  const rival = Math.floor(rng() * aiCount);
  if (aiCount === 1) return { forms: [maxForm * 0.7], rival: 0 };
  // Keep the pace-setter beatable. Spread the midfield and tail by giving
  // the slower draws more room, instead of making pole disappear up the road.
  const step = 3.5 * maxForm / (aiCount - 1);
  const draws = [];
  for (let i = 0; i < aiCount; i++) draws.push(maxForm - i * step + rng.range(-0.3, 0.3) * step);
  draws.sort((a, b) => b - a);
  const rest = draws.slice(1);                       // everyone but the rival gets a shuffled remaining draw
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  const forms = new Array(aiCount);
  forms[rival] = draws[0];
  let p = 0;
  for (let i = 0; i < aiCount; i++) if (i !== rival) forms[i] = rest[p++];
  return { forms, rival };
}
const BOOST_ITEMS = new Set(['boost', 'boost3', 'golden']);

/* Shortcuts from the track definition, resolved once per track: entry and rejoin distances,
   and the waypoints with the rejoin point on the racing line appended. */
export function trackShortcuts(tr) {
  if (tr._aiCuts) return tr._aiCuts;
  const P = { x: 0, y: 0, z: 0 };
  return (tr._aiCuts = (tr.def.shortcuts || []).map((c, n) => {
    const s0 = tr.sAtCp(c.from), s1 = tr.sAtCp(c.to), i1 = tr.indexAtCp(c.to);
    tr.pointAt(s1, tr.lineLat[i1] * 0.6, P);
    const pts = [...c.path.map(([x, z]) => ({ x, z })), { x: P.x, z: P.z }];
    let len = 0; tr.pointAt(s0, 0, P); for (let k = 0, x = P.x, z = P.z; k < pts.length; x = pts[k].x, z = pts[k].z, k++) len += Math.hypot(pts[k].x - x, pts[k].z - z);
    return { ...c, name: c.name || `shortcut ${n + 1}`, s0, s1, pts, len, skill: c.skill ?? 0.6, chance: c.chance ?? 1 };
  }));
}
/** No water along the path (a draining lake, def.lake): never wade in, and never risk the deep-water rescue. */
function dryPath(c, race) {
  const tr = race.track, lake = tr.def.lake;
  if (!lake || race.lakeY == null) return true;
  for (let k = 1; k < c.pts.length; k++) {
    const a = c.pts[k - 1], b = c.pts[k], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3);
    for (let j = 0; j <= n; j++) { const x = lerp(a.x, b.x, j / n), z = lerp(a.z, b.z, j / n); if (lake.inside(x, z) && race.lakeY - tr.terrainHeight(x, z) > -0.35) return false; }
  }
  return true;
}

const P = { x: 0, y: 0, z: 0 };

export class AIDriver {
  constructor(kart, level, rng, personality = {}) {
    this.kart = kart; this.rng = rng;
    this.lv = { ...AI_LEVELS[level] || AI_LEVELS.normal };
    // per-race form (assignFieldForm): race setup hands each driver its draw in the
    // personality; a driver built standalone (tests, stand-in pilots) draws its own.
    // Form moves pace and skill together — a driver having a good or a bad day.
    this.form = personality.form != null ? personality.form : rng.range(-1, 1) * (this.lv.form ?? 0.04);
    this.paceMul = 1 + this.form;
    this.rival = !!personality.rival;
    this.lane = personality.lane || 0;
    this.skill = clamp(this.lv.skill + (personality.skill || 0) + rng.range(-0.08, 0.08) + this.form * 1.5, 0.2, 1);
    this.aggr = clamp(0.5 + (personality.aggression || 0) + rng.range(-0.2, 0.2), 0, 1);
    this.bias = rng.range(-1, 1) * 1.6 * (1 - this.skill * 0.6);       // habitual lateral offset
    this.wanderPhase = rng() * 10; this.wanderRate = rng.range(0.25, 0.6);
    this.input = { steer: 0, throttle: 1, brake: 0, drift: false, item: false };
    this.driftPlan = null; this.stuckT = 0; this.reverseT = 0; this.bestProg = null; this.progT = 0; this.itemT = rng.range(...this.lv.itemDelay);
    // Front rows have clean road; the rear rows have traffic in both lanes.
    // A good or bad individual reaction can still change the launch.
    const reactionDraw = rng();
    const launch = lerp(reactionDraw, personality.gridDepth ?? reactionDraw, 0.6);
    this.willRocket = launch < this.lv.startChance;
    // A practiced launch can hit either rocket tier. The rest react to green
    // and roll onto the gas at their own pace during the opening seconds.
    this.launchAt = this.willRocket ? lerp(0.95, 2, launch / this.lv.startChance) : 0;
    this.reaction = this.willRocket ? 0 : lerp(0.08, 0.72, (launch - this.lv.startChance) / (1 - this.lv.startChance));
    this.avoid = 0; this.mistakeT = rng.range(6, 20); this.wobble = 0;
    kart.autoTrick = rng() < 0.55 + this.skill * 0.45;
    this.cut = null; this.cutPlan = null; this._cutLap = {};
  }

  think(dt) {
    const k = this.kart, race = k.race, tr = race.track, inp = this.input;
    inp.item = false;
    // countdown: skilled drivers time a rocket start
    if (race.frozen) {
      inp.steer = 0; inp.brake = 0; inp.drift = false;
      inp.throttle = this.willRocket && race.countdown < this.launchAt ? 1 : 0;
      return inp;
    }
    // A tow can move the kart back a full ramp approach. Take a new progress
    // reading on landing so driving that stretch again never requests another tow.
    if (k.rescueT > 0) {
      this.bestProg = null; this.progT = 0; this.stuckT = 0; this.reverseT = 0; this.driftPlan = null;
      inp.steer = 0; inp.throttle = 0; inp.brake = 0; inp.drift = false;
      return inp;
    }
    // stuck recovery
    if (k.speed < 2.5 && k.hitT <= 0) this.stuckT += dt; else this.stuckT = Math.max(0, this.stuckT - dt * 2);
    if (this.stuckT > 1.6 && this.reverseT <= 0) { this.reverseT = 1.0; }
    if (this.stuckT > 5 && !k.finished) { k.startRescue(); this.stuckT = 0; }
    // past the line: a cool-down lap. Keep the stuck recovery above (a kart parked on a wall backs off it, and
    // keeps backing off and steering out until it is clear: past the line a rescue would show on screen for
    // nothing), but not the progress watch below, which counts race distance, and that stops at the finish.
    if (k.finished && this.reverseT <= 0) return this._follow(dt, 0.6);
    // progress rescue: the speed timer above limit-cycles against a bump obstacle (reverse,
    // roll forward, bump again — stuckT drains while moving and never reaches 5), so also
    // watch the kart's best distance. No gain of 2 m in 6 s of live racing means it is
    // wedged somewhere; rescue it outright.
    if (!k.finished) {
      const prog = k.raceDistance;
      if (this.bestProg === null) this.bestProg = prog;
      if (prog > this.bestProg + 2) { this.bestProg = prog; this.progT = 0; }
      else this.progT += dt;
      if (this.progT > 6) { k.startRescue(); this.progT = 0; this.stuckT = 0; }
    }
    if (this.reverseT > 0) {
      this.reverseT -= dt; inp.throttle = 0; inp.brake = 1; inp.drift = false;
      const ang = wrapAngle(tr.yaw[k.hit.i] - k.yaw); inp.steer = clamp(ang * 2, -1, 1); // reversed steering points the nose back
      return inp;
    }

    this._shortcuts();
    if (this.cut) this._cutFollow(dt); else this._follow(dt, 1);
    if (!this.willRocket && race.time < 4) {
      if (race.time < this.reaction) inp.throttle = 0;
      else inp.throttle *= 1 - this.reaction * (4 - race.time) / 4;
    }
    this._items(dt);
    return inp;
  }

  /* Shortcuts: decide once per shortcut per lap, a little before the entry, so a boost item can be
     saved for it; at the entry, take it if still able (and fire the boost there), then follow the
     waypoints until back on the road. */
  _shortcuts() {
    const k = this.kart, race = k.race, tr = race.track;
    if (this.cut || !tr.def.shortcuts || !this.lv.cuts || k.lap < 1) return;
    const cuts = trackShortcuts(tr);
    this.cutPlan = null;
    for (const c of cuts) {
      const ahead = loopDelta(k.s, c.s0, tr.length);
      if (ahead < -3 || ahead > 160) continue;
      const key = c.name + ':' + k.lap;
      if (this._cutLap[key] == null) this._cutLap[key] = this.skill >= c.skill && this.rng() < this.lv.cuts * c.chance;
      if (!this._cutLap[key]) continue;
      this.cutPlan = c;
      if (ahead > 2) return;
      // at the entry: still able?
      const boostItem = BOOST_ITEMS.has(k.item);
      const ok = k.hitT <= 0 && k.airT < 0.4 && k.speed > k.top * 0.55 && (!c.boost || boostItem || k.boostT > 0.6 || k.starT > 0)
        && (!c.when || c.when(race, k)) && dryPath(c, race);
      this._cutLap[key] = false;
      if (!ok) { this.cutPlan = null; return; }
      // a boost item in hand goes on the way in, as soon as the kart points down the path
      const fire = boostItem && k.boostT < 0.6 && k.starT <= 0;
      this.cut = { c, n: 0, t: 0, poly: [{ x: k.x, z: k.z }, ...c.pts], fire, ang: 0 }; this.cutPlan = null;
      k.stats.shortcuts = (k.stats.shortcuts || 0) + 1;
      k.emit('shortcut', { name: c.name, boost: fire });
      return;
    }
  }

  /* On a shortcut: chase a point a little way along the path (pure pursuit), so corners are taken
     early and smoothly; sidestep traffic, obstacles, and solid scenery. */
  _cutFollow(dt) {
    const k = this.kart, inp = this.input, cut = this.cut, c = cut.c, tr = k.race.track, poly = cut.poly;
    cut.t += dt;
    // which leg are we on: move on once past the end of this one, or nearer the next
    const proj = (n, out) => {
      const a = poly[n], b = poly[n + 1], ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1;
      const t = ((k.x - a.x) * ex + (k.z - a.z) * ez) / l2, tc = clamp(t, 0, 1);
      out.t = t; out.x = a.x + ex * tc; out.z = a.z + ez * tc; out.d = Math.hypot(k.x - out.x, k.z - out.z); return out;
    };
    const A = this._pa || (this._pa = {}), B = this._pb || (this._pb = {});
    while (cut.n < poly.length - 1) {
      proj(cut.n, A);
      if (A.t >= 1 || (cut.n < poly.length - 2 && proj(cut.n + 1, B).d < A.d && B.t > 0)) { cut.n++; continue; }
      break;
    }
    const back = loopDelta(c.s1, k.s, tr.length);
    // done: at the end of the path, or back on the road beyond the rejoin; give up if it is going badly
    if (cut.n >= poly.length - 1 || (k.hit.onRoad && back > 0 && back < 40) || A.d > 25 || cut.t > 3 + c.len / 9) { this.cut = null; return this._follow(dt, 1); }
    // walk the look-ahead distance along the path from where we are
    let look = 7 + k.speed * 0.45, n = cut.n, px = A.x, pz = A.z;
    while (n < poly.length - 1) {
      const b = poly[n + 1], l = Math.hypot(b.x - px, b.z - pz);
      if (l >= look) { px += (b.x - px) / l * look; pz += (b.z - pz) / l * look; break; }
      look -= l; px = b.x; pz = b.z; n++;
    }
    const sy = Math.sin(k.yaw), cy = Math.cos(k.yaw);
    this.avoid = lerp(this.avoid, clamp(this._wantAvoid(k.speed), -1, 1) * 3.4, 1 - Math.exp(-5 * dt));
    const side = this.avoid * Math.max(1, Math.hypot(px - k.x, pz - k.z) / 12);   // sidestep along the kart's left (+), as sharply at speed as at 12 m
    const tx = px + cy * side, tz = pz - sy * side;
    const ang = this._dodgeSolids(wrapAngle(Math.atan2(tx - k.x, tz - k.z) - k.yaw)), Ld = Math.hypot(tx - k.x, tz - k.z);
    inp.steer = clamp(-ang * 2.4, -1, 1); inp.drift = false;
    // the arc to the chase point needs yaw rate 2 v sin(a) / Ld: lift or brake if that is more than the kart can turn
    const vMax = TUNE.turnRate * TUNE.turnHighSpeed * k.handling * Ld / Math.max(0.05, 2 * Math.sin(Math.min(Math.abs(ang), 1.5)));
    inp.throttle = k.speed > vMax * 1.05 || (Math.abs(ang) > 1.25 && k.speed > 9) ? 0.2 : 1;
    inp.brake = k.speed > vMax * 1.3 ? 0.6 : 0;
    cut.ang = Math.abs(ang);
    if (cut.fire && cut.ang < 0.2 && k.boostT < 0.3) { cut.fire = false; inp.item = true; this.itemT = this.rng.range(...this.lv.itemDelay) * 0.3; }
    return inp;
  }

  /** Off the road: trees, tents, transformers. Given the wanted heading (radians from the nose, + = left), return one that
      clears the nearest trunk in the way, passing it on whichever side the wanted heading already favours. */
  _dodgeSolids(ang) {
    const k = this.kart, tr = k.race.track;
    if (!tr.colliderCount) return ang;
    const sy = Math.sin(k.yaw), cy = Math.cos(k.yaw), reach = 6 + k.speed * 0.6;
    let best = null, bd = Infinity;
    tr.eachCollider(k.x + sy * reach * 0.5, k.z + cy * reach * 0.5, o => {
      const dx = o.x - k.x, dz = o.z - k.z, f = dx * sy + dz * cy, d = Math.hypot(dx, dz);
      if (f < 0.3 || d > reach || d >= bd) return;
      const bear = Math.atan2(dx * cy - dz * sy, f), half = Math.asin(Math.min(1, (o.r + k.radius * 0.8 + 1.2) / d));
      if (Math.abs(wrapAngle(ang - bear)) < half) { bd = d; best = { bear, half }; }
    });
    if (!best) return ang;
    return ang >= best.bear ? best.bear + best.half : best.bear - best.half;
  }

  /** Sideways push away from karts, obstacles, and dropped hazards ahead. + = go left. */
  _wantAvoid(sp) {
    const k = this.kart, race = k.race;
    const otherFloor = o => race.track.lapLines && Math.abs(o.y - k.y) > 3;
    let want = 0;
    const sy = Math.sin(k.yaw), cy = Math.cos(k.yaw);
    for (const o of race.karts) {
      if (o === k || o.rescueT > 0 || otherFloor(o)) continue;
      const dx = o.x - k.x, dz = o.z - k.z, f = dx * sy + dz * cy;
      if (f < 1 || f > 14 + sp * 0.3) continue;
      const l = dx * cy - dz * sy; if (Math.abs(l) > 2.6) continue;
      if (o.speed > sp + 1 && o.hitT <= 0) continue; // not catching it
      if (k.starT > 0 && o.vulnerable) { want += l > 0 ? 0.6 : -0.6; continue; } // hunt with a star
      want += (l >= 0 ? -1 : 1) * (1 - f / 30);
    }
    for (const o of race.obstacles || []) {
      if ((!o.active && !o.warn) || otherFloor(o)) continue;
      const dx = o.x - k.x, dz = o.z - k.z, f = dx * sy + dz * cy;
      if (f < 0.5 || f > 14 + sp * 0.5) continue;
      const l = dx * cy - dz * sy; if (Math.abs(l) > o.radius + 1.6) continue;
      if (this.skill < 0.5 && (o.id + k.id) % 3 === 0) continue;       // weaker drivers miss some
      want += (l >= 0 ? -1.5 : 1.5);
    }
    for (const h of race.hazards || []) {
      if ((h.owner === k && h.age < 1) || otherFloor(h)) continue;
      const dx = h.x - k.x, dz = h.z - k.z, f = dx * sy + dz * cy;
      if (f < 0.5 || f > 12 + sp * 0.45) continue;
      const l = dx * cy - dz * sy; if (Math.abs(l) > (h.radius || 1.2) + 1.4) continue;
      if (this.rng() > this.skill * 0.9 + 0.08 && !h._seen?.has(k.id)) { (h._seen || (h._seen = new Set())).add(k.id); h._blind = (h._blind || new Set()).add(k.id); }
      if (h._blind?.has(k.id)) continue;
      (h._seen || (h._seen = new Set())).add(k.id);
      want += (l >= 0 ? -1.4 : 1.4);
    }
    return want;
  }

  /** Past the line: where across the road the cruise aims, given where it would like to be. Racing, the aim is
      held inside the narrower half of the road, and a static obstacle is a sideways nudge; on the racing line that
      is enough. But the cruise starts wherever the player crossed the line, and from the far side of a fork's
      island (Silicon Valley's VC office) that aim pointed straight across the island's tip. So here the road is
      its full width on each side, less every island post, cone, and crate (padded by the kart's size), and the
      kart follows one free stretch of it from where it is now. Where the road splits, that is the side it is on or
      heading for, unless the wanted line's side is as near; and the aim is set so the straight run to it stays
      inside the stretch all the way. */
  _clearLat(want, look) {
    const k = this.kart, race = k.race, tr = race.track, L = tr.length, N = tr.N, pad = k.radius + 1.1, edge = 1.4, STEP = 2.5;
    const obs = this._clearObs || (this._clearObs = []);
    obs.length = 0;
    for (const o of race.obstacles) {
      if (o.kind !== 'static' || o.hidden || !o.active || o.lift > 2) continue;
      const w = o.radius + pad, ds = loopDelta(k.s, o.a.s, L);
      if (ds > -w && ds < look + w) obs.push(ds, o.a.lat, w);
    }
    // the free stretches of road d metres ahead, as [lo, hi, lo, hi, ...]
    const free = d => {
      const i = mod(Math.round((k.s + d) / tr.ds), N);
      let out = [-tr.hwR[i] + edge, tr.hwL[i] - edge];
      for (let n = 0; n < obs.length; n += 3) {
        const dd = Math.abs(obs[n] - d), w = obs[n + 2];
        if (dd >= w) continue;
        const half = Math.sqrt(w * w - dd * dd), b0 = obs[n + 1] - half, b1 = obs[n + 1] + half, next = [];
        for (let m = 0; m < out.length; m += 2) {
          const a = out[m], b = out[m + 1];
          if (b0 >= b || b1 <= a) { next.push(a, b); continue; }
          if (b0 > a) next.push(a, b0);
          if (b1 < b) next.push(b1, b);
        }
        out = next;
      }
      return out;
    };
    const off = (x, a, b) => (x < a ? a - x : x > b ? x - b : 0);
    const l0 = k.hit.lat, slope = Math.tan(clamp(wrapAngle(k.yaw - tr.yaw[k.hit.i]), -1.2, 1.2));   // + = the nose points left
    // the stretch the kart is in now (inside an obstacle's padding, the nearer side of it)
    let f = free(0), cLo = 0, cHi = 0, best = Infinity;
    for (let m = 0; m < f.length; m += 2) {
      const c = off(l0, f[m], f[m + 1]) + 0.25 * off(want, f[m], f[m + 1]);
      if (c < best) { best = c; cLo = f[m]; cHi = f[m + 1]; }
    }
    if (best === Infinity) return clamp(want, -tr.hwR[k.hit.i] + edge, tr.hwL[k.hit.i] - edge);
    let lo = -Infinity, hi = Infinity;
    for (let d = STEP; d <= look; d += STEP) {
      f = free(d); best = Infinity;
      let a = 0, b = 0;
      const ahead = l0 + slope * d;
      for (let m = 0; m < f.length; m += 2) {
        if (f[m + 1] < cLo - 1 || f[m] > cHi + 1) continue;   // not reachable from the stretch it is in
        const c = off(ahead, f[m], f[m + 1]) + 0.5 * off(want, f[m], f[m + 1]);
        if (c < best) { best = c; a = f[m]; b = f[m + 1]; }
      }
      if (best === Infinity) break;
      // the straight run from the kart to the aim passes this station inside [a, b]
      const nLo = Math.max(lo, l0 + (a - l0) * look / d), nHi = Math.min(hi, l0 + (b - l0) * look / d);
      if (nLo > nHi) break;   // the near stations come first: they decide
      lo = nLo; hi = nHi; cLo = a; cHi = b;
    }
    const iA = mod(Math.round((k.s + look) / tr.ds), N);
    return clamp(clamp(want, lo, hi), -tr.hwR[iA] + edge, tr.hwL[iA] - edge);
  }

  _follow(dt, throttleMul) {
    const k = this.kart, race = k.race, tr = race.track, inp = this.input, N = tr.N;
    const sp = k.speed, hit = k.hit;
    // a smear across the windscreen: they read the road late, swerve, cannot see traffic, and ease off
    const blind = k.inkT > 0;
    const look = (8 + sp * (0.5 + 0.12 * this.skill)) * (blind ? 0.7 : 1);
    const iAhead = mod(Math.round((k.s + look) / tr.ds), N);

    // desired lateral position: racing line blended with habit, wander, and avoidance
    this.wanderPhase += dt * this.wanderRate;
    const hwA = Math.min(tr.hwL[iAhead], tr.hwR[iAhead]) - 1.6;
    let lat = tr.lineLat[iAhead] * this.lv.line + this.bias + Math.sin(this.wanderPhase) * 1.2 * (1 - this.skill * 0.5);
    // Spread out on broad straights. On an apex, a narrow bridge, or a yacht
    // deck, tuck back onto the authored line so the pass does not miss a landing.
    if (this.lane && k.grounded && !tr.bridge[iAhead] && tr.respawn[iAhead] === iAhead) {
      const bend = Math.max(Math.abs(tr.curv[hit.i]), Math.abs(tr.curv[iAhead]));
      let room = clamp(1 - bend * 40, 0, 1);
      for (const r of tr.ramps) {
        const ahead = loopDelta(k.s + look, r.s0, tr.length);
        if (ahead >= -r.len - 3 && ahead < 25) room = Math.min(room, clamp((ahead - 4) / 21, 0, 1));
      }
      lat += this.lane * Math.min(4.8, hwA * 0.65) * room;
    }
    // occasional small mistakes keep them human
    this.mistakeT -= dt;
    if (this.mistakeT <= 0) { this.wobble = this.rng.range(-1, 1) * (1.15 - this.skill) * 5; this.mistakeT = this.rng.range(7, 22); this.wobbleT = 1.2; }
    if (this.wobbleT > 0) { this.wobbleT -= dt; lat += this.wobble; }
    // smeared: they weave on the straights and ease off. Never near a ramp, a bridge, a deck, or a hairpin,
    // where missing the line costs far more than the smear should.
    this._calm = 1;
    if (blind) {
      let calm = k.grounded && !tr.bridge[iAhead] && tr.respawn[iAhead] === iAhead ? 1 : 0;
      for (const r of tr.ramps) { const ahead = loopDelta(k.s + look * 2, r.s0, tr.length); if (ahead >= -r.len - 3 && ahead < 40) calm = 0; }
      this._calm = calm;                                            // the gas lift waits for the ramp, not the corner
      calm *= clamp(1.4 - Math.max(Math.abs(tr.curv[hit.i]), Math.abs(tr.curv[iAhead])) * 30, 0, 1);
      lat += Math.sin(this.wanderPhase * 3.1 + k.inkT * 2.3) * 2.6 * calm;
    }
    // traffic and hazard avoidance
    const want = this._wantAvoid(sp) * (blind ? 0.5 : 1);
    this.avoid = lerp(this.avoid, clamp(want, -1, 1) * 3.4, 1 - Math.exp(-5 * dt));
    lat = k.finished ? this._clearLat(lat + this.avoid, look) : clamp(lat + this.avoid, -hwA, hwA);

    tr.pointAt(k.s + look, lat, P);
    let ang = wrapAngle(Math.atan2(P.x - k.x, P.z - k.z) - k.yaw); // + = target is to the left
    if (k.finished) ang = this._dodgeSolids(ang);                  // the cruise can be put off the road: round the trees, not into them
    let steer = clamp(-ang * 2.4, -1, 1);

    // corner speed and drifting
    let kMax = 0, kSign = 0;
    const span = Math.round((10 + sp * 0.9) / tr.ds);
    for (let j = 2; j < span; j += 2) { const c = tr.curv[mod(hit.i + j, N)]; if (Math.abs(c) > Math.abs(kMax)) kMax = c; }
    kSign = Math.sign(kMax);
    const omegaMax = TUNE.turnRate * TUNE.turnHighSpeed * k.handling;      // no-drift turn rate at speed
    const need = Math.abs(kMax) * sp;                                        // yaw rate needed for the corner ahead
    let throttle = 1, brake = 0, drift = false;

    // At some tight entries the inside line is already an apex. Hopping
    // further inward there carries the kart into the rail before it can unwind.
    const cp = tr.cp[hit.i];
    const skipInsideDrift = tr.def.driftEntries?.some(entry =>
      cp >= entry.from && cp < entry.to && hit.lat * entry.side > entry.inside);
    if (k.drifting) {
      // steer the drift to hold the line: into the corner tightens, out widens
      drift = true;
      const plan = this.driftPlan;
      const remaining = plan ? loopDelta(k.s, plan.endS, tr.length) : -99;
      const offLine = Math.abs(hit.lat) > Math.min(hit.hwL, hit.hwR) - 0.6 && Math.sign(hit.lat) === Math.sign(-k.driftDir) * -1;
      if (remaining < 3 && k.driftTier >= 1) drift = false;                    // corner done, cash in the turbo
      else if (remaining < -10) drift = false;                                // overshot the corner
      else if (k.driftTier >= (plan?.wantTier || 1) + 1) drift = false;       // plenty charged
      else if (offLine || skipInsideDrift) drift = false;
      if (!drift) this.driftPlan = null;
    } else if (this.driftPlan) {
      // button is down and we are mid-hop: keep holding until the drift catches
      const plan = this.driftPlan; plan.wait = (plan.wait || 0) + dt;
      drift = true; steer = plan.steer;
      if (plan.wait > 0.7 || k.hitT > 0 || skipInsideDrift) { this.driftPlan = null; drift = false; }
    } else if (!skipInsideDrift && !k.finished && k.grounded && sp > k.top * 0.62 && k.hitT <= 0 && !k.surface.offroad && !(this.cutPlan && loopDelta(k.s, this.cutPlan.s0, tr.length) < 70)) {   // no mini-turbo into a shortcut, nor on the cool-down lap (a hop into a corner off a stray line ends on the wall)
      // find a corner we are about to enter
      for (const c of tr.corners) {
        const d = loopDelta(k.s, c.i0 * tr.ds, tr.length);
        if (d > -6 && d < 5 + sp * 0.28 && c.len > 26) {
          if (this._lastCorner !== c) { this._lastCorner = c; this._driftRoll = this.rng() < this.lv.driftChance * (0.6 + this.skill * 0.5); }
          if (this._driftRoll) {
            // a left turn (dir +1) means steering left (-1)
            this.driftPlan = { endS: c.i1 * tr.ds, steer: -c.dir, wantTier: c.len > 70 ? 2 : 1, wait: 0 };
            drift = true; steer = -c.dir; this._driftRoll = false;
          }
          break;
        }
      }
    }
    if (!drift && !k.drifting && need > omegaMax * 1.02) {
      // cannot make the corner at this speed without drifting: lift, and brake if it is bad
      const vSafe = omegaMax / Math.max(1e-4, Math.abs(kMax));
      if (sp > vSafe * 1.05) throttle = 0.35;
      if (sp > vSafe * 1.3) { throttle = 0; brake = 0.7; }
    }
    void kSign;
    if (Math.abs(ang) > 1.25 && sp > 9) { throttle = 0.2; }
    if (k.wrongWayT > 0.8) { steer = clamp(-wrapAngle(tr.yaw[hit.i] - k.yaw) * 2, -1, 1); }

    if (blind && this._calm && sp > k.top * 0.84) throttle = 0;         // cannot see far, so they coast rather than flat out
    inp.steer = steer; inp.throttle = throttle * throttleMul; inp.brake = brake; inp.drift = drift;
    return inp;
  }

  _items(dt) {
    const k = this.kart, race = k.race, inp = this.input;
    if (!k.item) { this.itemT = Math.max(this.itemT, 0.3); return; }
    this.itemT -= dt;
    if (this.itemT > 0) return;
    if (this.cutPlan && BOOST_ITEMS.has(k.item) && !k.goldenActive) return;   // saving it for the shortcut
    if (this.cut && BOOST_ITEMS.has(k.item) && (this.cut.fire || this.cut.ang > 0.2)) return;   // on it: only boost when lined up
    const use = race.items ? race.items.aiShouldUse(k, this) : true;
    if (use) { inp.item = true; this.itemT = this.rng.range(...this.lv.itemDelay) * (k.itemUses > 1 ? 0.35 : 1); }
    else this.itemT = 0.25;
  }
}

/** Rubber band: nudge AI top speed by how far they are from the lead human.
    Each driver's per-race form (paceMul) rides underneath the band: the band still
    keeps the field in reach of the human, but it no longer irons them flat. */
export function rubberBand(race) {
  const humans = (race.humans || race.players).filter(k => !k.finished);   // online: race.humans counts the humans on other devices too
  if (!humans.length) { for (const k of race.karts) k.aiSpeedMul = k.ai ? k.ai.lv.speed * (k.ai.paceMul || 1) * (race.cls.ai || 1) : 1; return; }
  let lead = humans[0];
  for (const h of humans) if (h.raceDistance > lead.raceDistance) lead = h;
  const leadP = lead.raceDistance;
  for (const k of race.karts) {
    if (!k.ai) continue;
    const d = k.raceDistance - leadP;        // + = ahead of the human
    const band = k.ai.lv.band;
    // A couple of seconds of clean air is a race lead, not a reason to tow
    // the rest of the field toward the player. Distant rivals still ease up.
    const adj = d > 0 ? -band * clamp((d - 42) / 100, 0, 1) : band * clamp((-d - 42) / 155, 0, 1);
    k.aiSpeedMul = k.ai.lv.speed * (k.ai.paceMul || 1) * (1 + adj) * (race.cls.ai || 1);
  }
}
