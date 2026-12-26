/* What one race tells the tally (src/core/tally.js): a race_start when it begins, a lap as each local player
   completes one, and a race_end with how it went. A race that is neither finished nor left (the tab was closed)
   has no race_end; its checkpoints and last away event say how far it got. The fields are listed in docs/analytics.md. */
import { context, nextRaceNumber, track } from '../core/tally.js';
import { step } from '../core/flight.js';
import { onTV, raceBegan, raceEnded } from './tv-tally.js';

const r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;
const bump = (map, key) => { if (key != null) map[key] = (map[key] || 0) + 1; };
const total = (list, key) => list.reduce((n, p) => n + (p[key] || 0), 0);
const combine = (prev, mode) => !prev || prev === mode ? mode : 'mixed';
const checkpoints = [0, .05, .25, .5, .75];   // GO, actually driving, then quarters of the full course

export class RaceTally {
  /** A tally for this race, or null if making one failed: a race never fails to start over its analytics. */
  static begin(session) { try { return new RaceTally(session); } catch { return null; } }

  constructor(session) {
    const app = session.app, cfg = session.config, race = session.race, net = cfg.net, S = app.save?.settings || {};
    this.session = session; this.over = false;
    this.checkpoint = 0; this.nextCheck = 0;
    this.frames = 0; this.slow = 0; this.clock = 0; this.pauses = 0;
    this.lapSteering = [];
    this.per = new Map(race.players.map(k => [k, { rescues: 0, walls: 0, tricks: 0, used: {}, hit_by: {}, hit_with: {}, ranks: [] }]));
    const cup = net ? (net.room.rules?.mode === 'cup' ? net.room.rules.cup : null) : app.gp?.cup.id ?? null;
    const cupRace = net ? net.room.cupState?.index : app.gp?.index;
    // what the player holds: the touch screen, or whichever of keyboard and controller they last used
    const solo = race.players.length === 1, pad = d => (/^(pad|phone|touch)/.exec(d)?.[0] || 'keyboard');
    this.base = {
      race: nextRaceNumber(), track: cfg.trackId, mode: cfg.mode === 'timetrial' ? 'timetrial' : cup ? 'cup' : 'race', online: !!net,
      cc: cfg.cc || 150, level: cfg.level || 'normal', laps: race.laps, players: race.players.length,
      cup: cup || undefined, cup_race: cup && Number.isInteger(cupRace) ? cupRace + 1 : undefined,
      guide: cfg.quick || undefined,
      public: net ? !!net.room.public : undefined,
      room: net ? net.room.code : undefined,
      challenge: !net && app.flow?.challenge?.id || undefined,
    };
    // online: the other people in the race, by the ids the room gives its members
    const me = app.online?.you, others = net ? (net.room.members || []).map(m => m.id).filter(id => id && id !== me).slice(0, 7) : undefined;
    const touch = solo && session.touch && app.input.touch?.active && !app.input.phones;
    if (touch && S.steeringGiven) context({ steering_given: S.steeringGiven });   // only who really steers by touch is in the test
    track('race_start', {
      ...this.base,
      action: cfg.quickAction,
      racers: race.players.map(k => k.racer.id), field: race.karts.length,
      humans: net ? race.karts.filter(k => k.isPlayer || k.human).length : race.players.length,
      with: others, host: net ? net.room.host === me : undefined,
      career: app.save?.data?.stats?.races,   // races this save had finished before this one
      controls: solo ? [touch ? 'touch' : pad(app.input.lastDevice)] : cfg.players.map(p => pad(p.device)),
      settings: { quality: app.gfx.qualityName, steering: app.input.touch?.active ? session.touch?.handling : undefined, tilt: !!S.tilt, auto_go: !!S.autoGo, flick: !!app.flickReady?.(), smart_steer: race.players.some(k => !!k.assist?.steer), auto_trick: !!S.autoTrick, shake: S.shake !== false, map: S.hudMap !== false, portrait: innerHeight > innerWidth },
      tv: onTV(),
    });
    raceBegan();
  }

  // Record the source that won the input poll, not menu taps or the last
  // preset saved on a device. No events or steering samples leave per frame.
  drive(inputs) {
    if (this.over || this.session.race.frozen) return;
    const players = this.session.race.players;
    for (let i = 0; i < players.length; i++) {
      const k = players[i], state = inputs[i], p = this.per.get(k);
      if (!p || k.finished || !state || Math.abs(state.steer) < 0.04) continue;
      const mode = state.steering || 'other';
      p.steering = combine(p.steering, mode);
      this.lapSteering[i] = combine(this.lapSteering[i], mode);
    }
  }

  /** Every race event the session hears (RaceSession._onEvent). */
  event(kind, e, kart) {
    if (this.over) return;
    try {
      if (kind === 'kart') {
        const p = this.per.get(kart);
        if (!p) return;
        if (e.type === 'rescue') p.rescues++;
        else if (e.type === 'wall') p.walls++;
        else if (e.type === 'trick') p.tricks++;
        else if (e.type === 'itemUse') bump(p.used, e.data);
        else if (e.type === 'lap' && e.data > 1) {
          const i = this.session.race.players.indexOf(kart), steering = this.lapSteering[i];
          (p.lap_steering ||= []).push(steering || null);
          this.lapSteering[i] = undefined;
          p.ranks.push(kart.rank);
          track('lap', { ...this.base, racer: kart.racer.id, steering, lap: e.data - 1, time: r3(kart.lapTimes.at(-1)), rank: kart.rank, at: r1(kart.race.time), tv: onTV() });
        }
      } else if (e.type === 'kartHit') {
        const { by, victim, with: w } = e.data, hurt = this.per.get(victim), hitter = by && by !== victim && this.per.get(by);
        if (hurt) bump(hurt.hit_by, w);
        if (hitter) bump(hitter.hit_with, w);
      }
    } catch { /* never the race's problem */ }
  }

  // Match the race summary: the furthest local player represents the screen.
  distance() {
    const { race } = this.session;
    let far = 0;
    for (const k of race.players) far = Math.max(far, k.raceDistance);
    return Math.min(1, far / race.distance);
  }

  snapshot() {
    if (this.over) return;
    return { race: this.base.race, phase: this.session.phase, progress: r3(this.distance()), race_time: r1(this.session.race.time) };
  }

  /** One drawn frame of racing, for the frame rate. */
  frame(dt) {
    if (!this.frames++) setTimeout(() => { if (!this.over) step('racing', { track: this.base.track, online: this.base.online || undefined }); });
    this.clock += dt; if (dt > 0.034) this.slow++;
    // No event per frame. Poll only four times a second, once per milestone even after a rescue.
    if (this.checkpoint >= checkpoints.length || this.session.race.time < this.nextCheck) return;
    this.nextCheck = this.session.race.time + .25;
    const progress = this.distance();
    while (this.checkpoint < checkpoints.length && progress >= checkpoints[this.checkpoint]) {
      const percent = checkpoints[this.checkpoint++] * 100;
      track('race_progress', { race: this.base.race, track: this.base.track, percent, steering: this.per.get(this.session.race.players[0])?.steering, race_time: r1(this.session.race.time), tv: onTV() });
    }
  }
  paused() { this.pauses++; }

  /** The race is over for this screen: 'finished', 'quit' (left for the menus), or 'restart'. Only the first call counts. */
  end(outcome, results = null) {
    if (this.over) return; this.over = true;
    try {
      const s = this.session, race = s.race;
      const players = race.players.map(k => {
        const row = results?.find(r => r.kart === k), finished = !!k.finished && !k.dnfEstimate && !row?.estimated, st = k.stats;
        return {
          racer: k.racer.id, rank: row?.rank ?? k.rank, finished, time: finished && isFinite(row?.time ?? k.finishTime) ? r3(row?.time ?? k.finishTime) : null,
          best_lap: isFinite(k.bestLap) ? r3(k.bestLap) : null, lap_times: k.lapTimes.map(r3), progress: r3(Math.max(0, Math.min(1, k.raceDistance / race.distance))),
          hits_given: st.hitsGiven, hits_taken: st.hitsTaken, drifts: st.drifts, boosts: st.boosts, coins: st.coins, items: st.items, overtakes: st.overtakes,
          top_speed: r1(st.topSpeed), airtime: r1(st.airtime), rating_change: row?.after != null && row?.before != null ? row.after - row.before : undefined,
          ...this.per.get(k),
        };
      });
      // the screen's best player stands for the race in the summary fields
      const best = players.reduce((a, b) => (a && a.rank <= b.rank ? a : b), null);
      // how close it was: seconds behind the winner, or for the winner, seconds ahead of second (as a negative)
      let gap;
      if (results && best?.finished && best.time != null) {
        const other = results.find(r => r.rank === (best.rank === 1 ? 2 : 1)), t = other && !other.estimated ? other.time : null;
        if (isFinite(t) && t != null) gap = r3(best.time - t);
      }
      track('race_end', {
        ...this.base, outcome, race_time: r1(race.time),
        rank: best?.rank, finished: !!best?.finished, time: best?.time ?? null, best_lap: best?.best_lap ?? null, progress: best?.progress, gap,
        rescues: total(players, 'rescues'), walls: total(players, 'walls'), hits_taken: total(players, 'hits_taken'), hits_given: total(players, 'hits_given'),
        fps: this.clock > 1 ? Math.round(this.frames / this.clock) : undefined, slow_frames: this.frames ? r3(this.slow / this.frames) : undefined,
        pauses: this.pauses, quality: s.app.gfx.qualityName, tv: onTV(), p: players,
        ...(s.view?.blank ? { steers_only: true } : s.app.gfx.renderWidth ? { drawn: [s.app.gfx.renderWidth, s.app.gfx.renderHeight] } : null),
      });
      raceEnded(outcome);
    } catch { /* never the race's problem */ }
  }
}
