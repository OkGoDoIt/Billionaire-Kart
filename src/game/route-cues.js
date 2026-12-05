/* Optional one-shot sound cues for specific actions on an authored course. */
export class RouteCues {
  constructor(race, cues, play) {
    this.race = race;
    this.play = play;
    this.pads = new Map();
    this.obstacles = new Map();
    this.coins = new Map();
    this.gates = [];
    const { track } = race;
    for (const cue of cues) {
      if (cue.pad != null) {
        const pad = track.boosts.find(p => p.i0 === track.indexAtCp(cue.pad));
        if (pad) this.pads.set(pad, cue);
      } else if (cue.coins) {
        const [from, to] = cue.coins.map(cp => track.indexAtCp(cp));
        // ItemSystem constructs its live coins in the same order as coinSpots.
        race.items.coins.forEach((coin, i) => {
          const { i: at, lat } = track.coinSpots[i];
          if (from <= at && at <= to && this._inside(cue, lat)) this.coins.set(coin, cue);
        });
      } else if (cue.obstacle) this.obstacles.set(cue.obstacle, cue);
      else if (cue.at != null) this.gates.push({ ...cue, s: track.sAtCp(cue.at) });
    }
    this.players = new Map(race.players.map(kart => [kart, {
      distance: kart.raceDistance, lateral: kart.hit.lat, heard: new Set(), collected: new Map(),
    }]));
  }

  _inside({ lateral }, lat) { return !lateral || lateral[0] <= lat && lat <= lateral[1]; }

  _fire(cue, kart, state = this.players.get(kart)) {
    if (!state || !cue || kart.puppet || kart.finished || state.heard.has(cue)) return false;
    state.heard.add(cue);
    return this.play(cue.sound, kart);
  }

  kartEvent({ type, pad, data }, kart) {
    if (type === 'boost' && data === 'pad') return this._fire(this.pads.get(pad), kart);
    if (type === 'bump' && data.obstacle) return this._fire(this.obstacles.get(data.obstacle.model), kart);
    return false;
  }

  raceEvent({ type, data }) {
    if (type !== 'coinTaken') return;
    const { coin, kart } = data, cue = this.coins.get(coin), state = this.players.get(kart);
    if (!cue || !state || state.heard.has(cue) || kart.puppet || kart.finished) return;
    let collected = state.collected.get(cue);
    if (!collected) state.collected.set(cue, collected = new Set());
    collected.add(coin);
    if (collected.size >= (cue.count ?? 1)) this._fire(cue, kart, state);
  }

  /** Observe every physics step. Paused stand-ins and fast-forward update position only. */
  step(active = true) {
    if (!this.gates.length) return;
    for (const [kart, state] of this.players) {
      const from = state.distance, to = kart.raceDistance, lat = state.lateral;
      state.distance = to; state.lateral = kart.hit.lat;
      if (!active || this.race.frozen || kart.rescueT > 0 || !kart.grounded || !kart.hit.onRoad || to <= from) continue;
      for (const cue of this.gates) {
        if (from < cue.s && cue.s <= to) {
          const at = lat + (kart.hit.lat - lat) * (cue.s - from) / (to - from);
          if (this._inside(cue, at)) this._fire(cue, kart, state);
        }
      }
    }
  }
}
