/* A solo race, for its result picture and local replay. Only kart motion survives
   the race. Don't retain the session, track, controls, or any player names. */
import { clamp, lerp, wrapAngle } from '../core/util.js';

// At 60 simulation steps/s, keep every fifth pose and the exact last pose.
// A ring keeps the last four minutes even if the driver parks for an hour.
const RATE = 60, TICKS = 5, HZ = RATE / TICKS, CAP = 240 * HZ;
// The finish shot, up to 4.5 s waiting for the field, and 1.5 s of previous crossings.
const RECENT = 10 * RATE;
const MOTION = ['x', 'y', 'z', 'gy', 'yaw', 'pitch', 'roll', 'speed', 'steer', 'fwd', 'vx', 'vy', 'vz'];
const TIMERS = ['boostT', 'trickSpin', 'hitT', 'hitDur', 'rescueT', 'starT', 'shrinkT', 'squashT', 'ghostT', 'bulletT'];
const FLOATS = [...MOTION, ...TIMERS];
const STATE = ['rank', 'driftDir', 'driftTier', 'trickDir', 'drifting', 'grounded', 'trick'];
const WIDTH = STATE.length + 2;

// RaceView drains each queue after drawing, sometimes after several ticks.
// Read new events exactly once without mutating either the queue or its entries.
function firstNew(queue, cursor) {
  const start = cursor.length && queue[cursor.length - 1] === cursor.tail ? cursor.length : 0;
  cursor.length = queue.length;
  cursor.tail = queue[queue.length - 1];
  return start;
}

function near(a, b) {
  return b && !b.rescueT && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 14;
}

// Include the boundary despite floating-point noise from subtracting race times.
function close(gap) { return gap > 0 && gap <= .30 + 1e-9; }

// The live gap is how long ago the kart ahead crossed the trailing kart's
// current track coordinate. Use only a short, uninterrupted forward run.
// Pass scalars so the replay cannot keep a result row (and its race) alive.
function finishDuel(distances, count, start, player, slot, mine, theirs) {
  const line = Math.min(mine, theirs), gap = Math.min(.30, Math.abs(mine - theirs));
  const winner = mine < theirs ? player : slot;
  const read = (tick, who) => distances[tick % RECENT * count + who];
  function distance(tick, time, who, finish) {
    const a = read(tick, who), b = read(tick + 1, who);
    if (!(b > a)) return NaN;
    // The last physics step ends at the interpolated crossing, before the
    // clock on that tick. raceDistance stays at the stripe from then on.
    const until = Math.min((tick + 1) / RATE, finish);
    return lerp(a, b, (time - tick / RATE) / (until - tick / RATE));
  }
  return { slot, winner, gap, line, margin(time) {
    if (!Number.isFinite(time) || time < start) return null;
    if (time >= line) return winner === player ? gap : -gap;
    const tick = Math.floor(time * RATE);
    const a = distance(tick, time, player, mine), b = distance(tick, time, slot, theirs);
    if (!Number.isFinite(a + b)) return null;
    if (a === b) return 0;
    const ahead = a > b ? player : slot, target = Math.min(a, b);
    let later = Math.max(a, b), end = time;
    const previous = time - tick / RATE < 1e-9 ? tick - 1 : tick;
    for (let i = previous; i >= 0 && i >= (time - 1.5) * RATE; i--) {
      const earlier = read(i, ahead);
      if (!(earlier < later)) return null;
      if (earlier <= target) {
        const crossed = lerp(i / RATE, end, (target - earlier) / (later - earlier));
        return ahead === player ? time - crossed : crossed - time;
      }
      end = i / RATE; later = earlier;
    }
    return null;
  } };
}

export class Highlights {
  constructor(race) {
    if (race.net || race.players.length !== 1) return;
    const k = race.players[0];
    this.slot = k.slot;
    this.racers = race.karts.map(other => other.racer.id);
    this.trial = race.mode === 'timetrial';
    this.top = k.baseTop;
    this.rank = k.rank;
    this.since = 0;
    this.hit = -Infinity;
    this.events = [];
    this.driver = {};
    this.field = {};
    this.kinds = [''];
    const size = CAP * this.racers.length;
    this.data = new Float32Array(size * FLOATS.length);
    this.state = new Int8Array(size * WIDTH);
    if (this.racers.length > 1) this.distances = new Float32Array(RECENT * this.racers.length).fill(NaN);
    this.last = this.duration = -1;
  }

  _kind(value) {
    if (!value) return 0;
    const i = this.kinds.indexOf(value);
    return i < 0 ? this.kinds.push(value) - 1 : i;
  }

  _sample(race, frame) {
    this.duration = race.time;
    this.last = frame;
    const base = frame % CAP * this.racers.length;
    for (const k of race.karts) {
      if (!Number.isFinite(k.x + k.y + k.z + k.yaw)) { this.invalid = true; return; }
      const f = (base + k.slot) * FLOATS.length, s = (base + k.slot) * WIDTH;
      for (let i = 0; i < FLOATS.length; i++) {
        const value = k[FLOATS[i]];
        this.data[f + i] = i < MOTION.length ? value : Math.max(0, value);
      }
      for (let i = 0; i < STATE.length; i++) this.state[s + i] = k[STATE[i]];
      this.state[s + STATE.length] = this._kind(k.boostKind);
      this.state[s + STATE.length + 1] = this._kind(k.hitKind);
    }
  }

  /** Read a pose into a reusable object. All times are race seconds since GO. */
  pose(slot, time, out = {}) {
    if (this.last < 1 || !this.data || !Number.isInteger(slot) || !this.racers[slot] || !Number.isFinite(time)) return null;
    const t = clamp(time, this.start, this.duration);
    const frame = Math.min(this.last - 1, Math.floor(t * HZ));
    const dt = frame + 1 === this.last ? this.duration - frame / HZ : 1 / HZ;
    const u = clamp((t - frame / HZ) / dt, 0, 1);
    const a = (frame % CAP * this.racers.length + slot) * FLOATS.length;
    const b = ((frame + 1) % CAP * this.racers.length + slot) * FLOATS.length;
    for (let i = 0; i < FLOATS.length; i++) {
      const key = FLOATS[i], x = this.data[a + i], y = this.data[b + i];
      // Don't spread a fresh hit, trick, or boost over the preceding interval.
      if (key === 'yaw' || key === 'pitch' || key === 'roll') out[key] = x + u * wrapAngle(y - x);
      else if (i >= MOTION.length && Math.abs(y - x) > .1) out[key] = u < .5 ? x : y;
      else out[key] = lerp(x, y, u);
    }
    const s = ((u < .5 ? frame : frame + 1) % CAP * this.racers.length + slot) * WIDTH;
    for (let i = 0; i < STATE.length; i++) out[STATE[i]] = this.state[s + i];
    out.drifting = !!out.drifting; out.grounded = !!out.grounded; out.trick = !!out.trick;
    out.boostKind = this.kinds[this.state[s + STATE.length]];
    out.hitKind = this.kinds[this.state[s + STATE.length + 1]];
    return out;
  }

  get start() { return Math.max(0, this.last - CAP + 1) / HZ; }

  _remember(event) {
    if (this.events.length === 512) this.events.shift();
    this.events.push(event);
  }

  /** After each physics tick. The clock stops at the end even as karts cruise on. */
  step(race) {
    if (!this.driver || this.invalid || race.frozen || race.time <= this.duration) return;
    const at = race.time, k = race.karts[this.slot], tick = Math.round(at * RATE);
    if (this.distances) {
      if (tick !== this.distanceTick + 1) this.sinceTick = tick;
      this.distanceTick = tick;
      const base = tick % RECENT * this.racers.length;
      for (const car of race.karts) this.distances[base + car.slot] = car.rescueT ? NaN : car.raceDistance;
    }
    if (race.state === 'done' || tick % TICKS === 0) this._sample(race, Math.ceil(tick / TICKS));
    if (k.finished && at - k.finishTime > 1 / 60) return;

    for (let i = firstNew(race.events, this.field); i < race.events.length; i++) {
      const e = race.events[i];
      if (e.type !== 'kartHit' || e.data.by !== k) continue;
      // An old hazard hitting someone behind us isn't visible in the chase shot.
      const other = e.data.victim;
      if (other === k || !near(k, other)) continue;
      const ahead = (other.x - k.x) * Math.sin(k.yaw) + (other.z - k.z) * Math.cos(k.yaw);
      if (ahead >= -1) this._remember({ kind: 'attack', at, score: 6 });
    }
    if (!k.grounded && this.takeoff == null) this.takeoff = at;
    for (let i = firstNew(k.events, this.driver); i < k.events.length; i++) {
      const e = k.events[i];
      if (e.type === 'hit') this.hit = at;
      if (e.type === 'boost' && (e.data === 'draft' || e.data === 'mushroom' || e.data === 'mini'))
        this._remember({ kind: 'boost', at, score: e.data === 'mini' ? 3 : 4 });
      if (e.type === 'trickLand' && this.takeoff != null && !k.rescueT && k.hitT <= 0) {
        const air = at - this.takeoff;
        // In a time trial a long flight gets its own headline. An ordinary
        // jump yields to the driver's boost, pass, or attack on the ground.
        if (air >= .7) this._remember({ kind: 'jump', at: at - air / 2, air,
          score: this.trial && air >= 1.5 ? 4 + air : 1 + Math.min(air, 1.5) });
      }
    }
    if (k.grounded || k.rescueT) this.takeoff = null;
    if (k.rank !== this.rank) {
      const pass = k.rank < this.rank && !k.rescueT && k.hitT <= 0 && near(k, race.order[k.rank]);
      const kind = !pass ? 'break' : k.rank === 1 ? 'lead' : at - this.hit < 2.5 ? 'recovery' : 'pass';
      this._remember({ kind, at, since: this.since, from: this.rank,
        score: kind === 'lead' ? 8 : kind === 'recovery' ? 7 : 5 });
      this.rank = k.rank;
      this.since = at;
    }
  }

  _clearShot(at) {
    const k = this.pose(this.slot, at);
    return !k.rescueT && !k.hitT && !k.ghostT && (k.grounded || k.trick || k.vy > -4);
  }

  _hasRescue(start, end) {
    // Leave a little room after the cut. A fall can start before rescueT.
    const k = {};
    for (let t = start; t <= end + .5; t += 1 / HZ) if (this.pose(this.slot, t, k).rescueT) return true;
    return false;
  }

  /** Pick distinct action that reads on camera, then always show the line.
      A finish alone gives the poster a photograph, never a one-shot reel. */
  finish(results) {
    this.driver = this.field = null;   // even an event cursor can point back to the race
    const me = results.find(r => r.isPlayer);
    if (!this.data || this.invalid || !me || me.estimated || !Number.isFinite(me.time) || me.time < this.start + 3 || me.time > this.duration) return null;
    const story = {}, actions = [], finish = { kind: 'finish', at: me.time,
      start: me.time - 2.4, end: Math.min(this.duration, me.time + .55) };
    const duel = results.filter(r => !r.estimated && Number.isFinite(r.time) &&
      Math.abs(r.rank - me.rank) === 1 && close((r.time - me.time) * (r.rank - me.rank)))
      .sort((a, b) => Math.abs(a.time - me.time) - Math.abs(b.time - me.time))[0];
    if (me.rank === 1 && duel && duel.time > me.time) story.gap = Math.min(.30, duel.time - me.time);

    // Walking backward gives each pass the time to the next loss of position.
    // Only an uninterrupted late climb from a settled rank earns the comeback.
    let lost = Infinity;
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i], { kind, at } = e;
      if (kind === 'break') { lost = at; continue; }
      if (at < Math.max(6, this.start + 2) || at > me.time) continue;
      if (e.from) {
        if (lost - at < 1.5) continue;
        if (lost === Infinity && me.time - at <= 3 && at - e.since >= .7) {
          if (e.from >= me.rank + 2) story.from = e.from;
          finish.start = Math.min(finish.start, at - .65);
        }
      }
      if (kind === 'boost') {
        const boost = this.pose(this.slot, at + .4);
        if (!boost.boostT || boost.speed < this.top * 1.06) continue;
      }
      if (kind === 'jump') {
        const landing = this.pose(this.slot, at + e.air / 2 + .4);
        if (!landing.grounded || landing.hitT || landing.rescueT) continue;
      }
      const lead = kind === 'recovery' ? 2.6 : e.air ? e.air / 2 + .5 : 1.1;
      const tail = e.air ? e.air / 2 + .5 : 1.1;
      actions.push({ ...e, start: at - lead, end: at + tail });
    }
    const rival = duel?.kart?.slot ?? duel?.slot;
    const first = Math.max(0, Math.floor((finish.start - 1.5) * RATE));
    if (this.distances && first >= this.sinceTick && this.distanceTick - first < RECENT &&
        Number.isInteger(rival) && this.racers[rival] && rival !== this.slot && duel.time <= this.duration)
      finish.duel = finishDuel(this.distances, this.racers.length, finish.start, this.slot, rival, me.time, duel.time);
    const clips = [finish];
    const before = [.15, .30, .05, .55].find(offset => this._clearShot(finish.at - offset));
    let photoTime = before && finish.at - before;
    for (const e of actions.sort((a, b) => b.score - a.score)) {
      if (e.start < this.start || clips.some(c => c.kind === e.kind || (e.start < c.end + 1 && e.end > c.start - 1))) continue;
      const shot = e.at + (e.kind === 'boost' ? .4 : e.kind === 'attack' ? .15 : 0);
      if (!this._clearShot(shot) || this._hasRescue(e.start, e.end)) continue;
      if (clips.length === 1 && (!before || (!duel && !story.from))) {
        photoTime = shot;
        if (this.trial && e.kind === 'jump') story.air = e.air;
      }
      clips.push({ kind: e.kind, at: e.at, start: e.start, end: e.end });
      if (clips.length === 4) break;
    }
    if (photoTime == null) return null;
    this.story = story;
    this.photoTime = photoTime;
    this.clips = clips.sort((a, b) => a.at - b.at);
    return this;
  }
}
