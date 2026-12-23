/* What a controller has in place of a RaceView. A phone that steers a kart on another screen runs the race (its kart is
   its own to drive, docs/online-protocol.md), but nobody looks at it there. It used to build the whole track anyway,
   with every texture and shader, and draw none of it: seconds of waiting, the memory of a full race, and a warm phone.
   This has the parts of a RaceView that a session talks to and nothing to draw. It still hands out the race's events, for
   the readouts and the buzzes in the hand. RaceSession._bringView makes the real one if this phone has to show the race
   after all. */
export class NoView {
  constructor(gfx, race, { players = race.players, onEvent = null } = {}) {
    this.gfx = gfx; this.race = race; this.onEvent = onEvent;
    this.blank = true;
    this.views = players.map(() => ({ rect: [0, 0, 1, 1] }));
    this.cams = players.map(kart => ({ kart, mode: 'chase', t: 0, pullBack: 1, shakeScale: 1, rear: false, snap() {}, addShake() {} }));
    this.karts = []; this.spare = []; this.split = null; this.splitting = false; this.intro = null; this.time = 0;
  }
  update(dt) {
    this.time += dt;
    for (const k of this.race.karts) { for (const e of k.events) this.onEvent?.('kart', e, k); k.events.length = 0; }
    for (const e of this.race.events) this.onEvent?.('race', e);
    this.race.events.length = 0;
  }
  snapshot() {}
  setGhost() {}
  prewarm() {}
  async warm() {}
  dispose() { this.onLayout = null; }
}
