/* Back in a browser, during a race. On a phone it is a slide from the side of the screen, and steering starts there: one
   slip took the player off the page, and the race with it. So while a race is on, the page holds a history entry of its
   own. Back takes that entry instead of the page, and the race pauses. From the pause menu, or anywhere outside a race,
   Back leaves as it always has. Our apps have their own way (P.on('back') in src/game/app.js), and the phone controller
   has one like this (src/pad/main.js). */
import P from './platform.js';

/** `racing()`: a race is on and the pause menu is not up. `pause()`: Back was pressed in it. Returns `hold()`, to call
    when a race begins or goes on, or a screen opens over it; every press and key asks again. */
export function guardBack({ racing, pause }) {
  // A game on an iPhone's Home Screen has no Back at all until the page has an entry to go back to.
  if (P.native || navigator.standalone) return () => {};
  let held = !!history.state?.bkRace, pressed = !!navigator.userActivation?.hasBeenActive, here = location.href;
  const hold = () => {
    here = location.href;
    // A browser skips over a page that adds entries before anybody has touched it.
    if (held || !pressed || !racing()) return;
    try { history.pushState({ ...history.state, bkRace: true }, ''); held = true; } catch { /* Back leaves, as before */ }
  };
  const press = () => { pressed = true; hold(); };
  addEventListener('pointerup', press, true);
  addEventListener('keydown', press, true);
  addEventListener('popstate', () => {
    if (history.state?.bkRace) { held = true; return; }   // Forward, onto our own entry
    if (!held) return;
    held = false;
    if (!racing()) return history.back();   // our entry was all that stood in the way
    try { history.replaceState(history.state, '', here); } catch { /* the older address stays */ }   // it may have changed since the race began
    pause();
  });
  return hold;
}
