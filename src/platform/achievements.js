/* Achievement checks (architecture 7.1, the rows of src/content/achievements.js).
   CHECKS[id](save, run) says whether the achievement is earned: `save` is the save's data (src/core/save.js), `run`
   one local player's race (see Counters.run below) or online result, or nothing for the save-only checks.
   PROGRESS[id](save) is how far along the player is, 0..1, for the counting ones.
   Counters gathers one race's events for the karts driven on this screen. Nothing here touches the race itself, and
   only an app ever runs it (src/platform/services.js). */
import { TRACKS } from '../content/tracks.js';
import { RACERS } from '../content/racers.js';
import { CUPS } from '../content/cups.js';

const frac = (v, of) => Math.max(0, Math.min(1, (Number(v) || 0) / of));
/** A trophy that passes `fn` in this cup (null: in any), at this engine class or a faster one. */
const trophy = (d, cupId, cc, fn) => Object.entries(d.trophies || {}).some(([k, t]) => { const [cup, at] = k.split(':'); return (!cupId || cup === cupId) && +at >= cc && !!t && fn(t); });
const wonCup = (d, cupId, cc = 0) => trophy(d, cupId, cc, t => t.rank === 1);
/** A Time Trial time on this track at any engine class (older saves kept one under '<track>:tt'). */
const trialTime = (d, id) => Object.entries(d.best || {}).some(([k, b]) => (k === id + ':tt' || k.startsWith(id + ':tt:')) && b?.race > 0);
const trials = d => TRACKS.filter(t => trialTime(d, t.id)).length;
/** Tracks where this player has beaten their own ghost, counted as 'ghost:<track>' (Services.raceDone). */
const ghostsBeaten = d => TRACKS.filter(t => d.stats?.['ghost:' + t.id] >= 1).length;
const racersUsed = d => RACERS.filter(r => d.stats?.['racer:' + r.id] >= 1).length;
const cups200 = d => CUPS.filter(c => wonCup(d, c.id, 200)).length;
/** This Time Trial beat the best time it set out against: the player's own ghost. */
export const beatGhost = r => r?.mode === 'timetrial' && !!r.finished && Number.isFinite(r.trialBest) && Math.round(r.time * 1000) < Math.round(r.trialBest * 1000);
const won = r => !!r?.finished && r.rank === 1 && r.field >= 2 && r.mode !== 'timetrial';

export const CHECKS = {
  // the save (retroactive: an existing save earns them the first time an app checks it)
  first_race: d => d.stats.races >= 1,
  first_win: d => d.stats.wins >= 1,
  wins_25: d => d.stats.wins >= 25,
  races_100: d => d.stats.races >= 100,
  coins_1000: d => d.stats.coins >= 1000,
  takeovers_100: d => d.stats.hitsGiven >= 100,
  lawsuits_100: d => d.stats.hitsTaken >= 100,
  cup_seed: d => wonCup(d, 'seed'),
  cup_unicorn: d => wonCup(d, 'unicorn', 100),
  cup_offshore: d => wonCup(d, 'offshore', 150),
  three_stars: d => trophy(d, null, 150, t => t.stars === 3),
  cups_200: d => cups200(d) === CUPS.length,
  trial_every_track: d => trials(d) === TRACKS.length,
  diversified: d => racersUsed(d) === RACERS.length,
  // one race, for one player on this screen
  beat_ghost: d => ghostsBeaten(d) >= 5,
  rocket_start: (d, r) => won(r) && r.rocket,
  stalled: (d, r) => !!r?.stalled,
  purple_sparks: (d, r) => r?.purple >= 3,
  clean_audit: (d, r) => won(r) && r.stats?.hitsTaken === 0,
  monopoly: (d, r) => won(r) && r.led,
  case_dismissed: (d, r) => !!r?.dodged,
  perfectly_legal: (d, r) => !!r?.stole,
  too_big_to_fail: (d, r) => r?.flattened >= 3,
  spin_doctor: (d, r) => r?.spun >= 3,
  hypergrowth: (d, r) => won(r) && r.stats?.overtakes >= 20,
  cloud_native: (d, r) => !!r?.finished && r.stats?.airtime >= 30,
  strategic_review: (d, r) => r?.rescues >= 3,
  long_term_thinking: (d, r) => !!r?.finished && !r.online && r.field >= 4 && r.rank === r.field,
  // challenge_beaten: no check here; the results screen's verdict records it (Services.challengeBeaten)
  board_meeting: (d, r) => !!r?.finished && !r.online && r.players >= 2,
  // an online race's results, for this player
  going_public: (d, r) => !!r?.online && !!r.finished && r.rank === 1,
  unicorn_status: (d, r) => !!r?.online && !!r.public && r.after >= 1e9,
};

export const PROGRESS = {
  wins_25: d => frac(d.stats.wins, 25),
  races_100: d => frac(d.stats.races, 100),
  coins_1000: d => frac(d.stats.coins, 1000),
  takeovers_100: d => frac(d.stats.hitsGiven, 100),
  lawsuits_100: d => frac(d.stats.hitsTaken, 100),
  cups_200: d => cups200(d) / CUPS.length,
  trial_every_track: d => trials(d) / TRACKS.length,
  diversified: d => racersUsed(d) / RACERS.length,
};

/** One race's events for each kart driven on this screen (RaceSession._onEvent hands every event over). */
export class Counters {
  constructor(session) {
    this.session = session;
    this.per = new Map(session.race.players.map(k => [k, { rocket: false, stalled: false, purple: 0, dodged: false, stole: false, ride: 0, flattened: 0, spun: 0, rescues: 0, led: true }]));
    this.shock = null;   // the PR Blitz going off right now: { by, n }
    this.ended = false;
  }

  event(kind, e, kart) {
    try { this._event(kind, e, kart); } catch { /* never the race's problem */ }
  }
  _event(kind, e, kart) {
    if (kind === 'kart') {
      const p = this.per.get(kart);
      if (!p) return;
      switch (e.type) {
        case 'rocketStart': if (e.data >= 1) p.rocket = true; break;
        case 'burnout': p.stalled = true; break;
        case 'driftTier': if (e.data === 3) p.purple++; break;   // reaching purple counts, even if a hit or the finish line cancels the drift
        case 'itemUse': if (e.data === 'bailout') p.ride = 0; break;   // one bailout at a time
        case 'dodged': if (e.data === 'antitrust') p.dodged = true; break;
        case 'rescue': p.rescues++; break;
        case 'lap': if (e.data > 1 && kart.rank !== 1) p.led = false; break;   // a lap completed out of the lead
      }
      return;
    }
    if (e.type === 'steal') { const p = this.per.get(e.data.by); if (p) p.stole = true; }
    else if (e.type === 'shock') this.shock = this.per.has(e.data.by) ? { by: e.data.by, n: 0 } : null;   // its hits follow at once
    else if (e.type === 'kartHit') {
      const { by, victim, with: w } = e.data, p = by && by !== victim && this.per.get(by);
      if (!p) return;
      if (w === 'bailout') p.flattened = Math.max(p.flattened, ++p.ride);
      else if (w === 'pr' && this.shock?.by === by) p.spun = Math.max(p.spun, ++this.shock.n);
    }
  }

  /** What a check sees of one kart's race. `row`: its line in the results, when the race reached them. */
  run(kart, row = null) {
    const s = this.session, cfg = s.config, race = s.race, p = this.per.get(kart);
    const finished = !!row && !row.estimated && Number.isFinite(row.time);
    return {
      ...p, mode: cfg.mode === 'timetrial' ? 'timetrial' : 'race', online: !!s.net, players: race.players.length, field: race.karts.length,
      finished, rank: row?.rank, time: row?.time, stats: kart.stats, trialBest: s.trialBest,
    };
  }
}
