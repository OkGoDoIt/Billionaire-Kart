/* Which touch steering works best: every new player is given one of these at random and can change it in Options. The
   first race by touch puts what they were given on record (src/game/race-tally.js), and the admin compares the people
   by it (docs/analytics.md). To test fewer, take some out; with none in it the test is over, and new players get the
   default. Whoever has a mode already keeps it.
   No game file may be called something-test.js: the desktop apps' own tests would run it. */
import { HANDLING } from '../core/steering.js';

const TESTED = HANDLING;
const COOKIE = 'bk_steering';   // set by the server (Web/Tally.cs), so it outlives a browser that forgets the save, and goes along to the Home Screen

/** Gives somebody who has never played here their steering. Automated browsers keep the default. */
export function giveSteering(save, pick = Math.random) {
  if (!save.fresh || !TESTED.length || navigator.webdriver) return;
  let before; try { before = document.cookie.split('; ').find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1); } catch { /* cookies off */ }
  const mode = HANDLING.includes(before) ? before : TESTED[Math.floor(pick() * TESTED.length)];
  save.settings.touchHandling = save.settings.steeringGiven = mode;
  save.write();
}
