/* A game left open behind other windows holds its picture still (the desktop apps). The race behind the menus, the
   turntable, and the race's flyover wait where they are, and go on from there when the player is back, at once: the frame
   loop, the controllers, and the room's messages never stop. A race that others are in goes on as it is.
   App.run asks holds() at every frame. Loaded only inside an app on a computer (src/main.js): a browser hides its own tabs. */
import P from './platform.js';

const SETTLE_MS = 500;   // looking at another window for a moment changes nothing

export class Quiet {
  constructor(app) {
    this.app = app; this.since = 0; this.stopped = []; this.looked = 0;
    P.on('pause', d => { if (d?.reason === 'blur' && !this.since) this.since = performance.now(); });
    P.on('resume', d => { if (d?.reason === 'blur') this.back(); });
  }
  /** Draw this frame as a picture that stands still (Gfx.still)? */
  holds() {
    if (!this.since) return false;
    const now = performance.now(), s = this.app.session;
    const own = !!s && !this.app.attract;
    // not yet, or a race with others; a screen being changed; a race just over, whose result is still to be saved
    if (now - this.since < SETTLE_MS || s?.net || this.app.wipe?.active || (own && s.race.state === 'done' && !s.reported)) { this.move(); return false; }
    if (now - this.looked > 1000) { this.looked = now; this.rest(); }
    return true;
  }
  /** Things on the page that move for ever ("Press any key") rest too. What plays once is left alone: it may be bringing a friend's row in. */
  rest() {
    for (const a of document.getAnimations()) {
      if (a.playState === 'running' && a.effect?.getTiming().iterations === Infinity) { a.pause(); this.stopped.push(a); }
    }
  }
  move() { for (const a of this.stopped.splice(0)) if (a.playState === 'paused') a.play(); }
  back() { this.since = 0; this.looked = 0; this.move(); }
}
