/* Android's Back gesture shows where it leads while the finger is still on its way: the menu screen follows it a little,
   and goes back to its place when the player thinks better of it. The step back itself is the ordinary one ('back').
   Loaded only inside an app that can tell (capability 'backPreview', src/main.js). */
import { on } from './bridge.js';

export function startBackPreview(app) {
  let el = null;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const rest = () => {
    if (!el) return;
    const was = el; el = null;
    was.style.transition = 'translate .18s ease-out, scale .18s ease-out, opacity .18s ease-out';
    was.style.translate = was.style.scale = was.style.opacity = '';
    setTimeout(() => { if (el !== was) was.style.transition = ''; }, 220);
  };
  on('app.backPreview', ({ state, p, edge }) => {
    const M = app.menus, screen = M.visible ? M.screen : null;
    if (state === 'cancel' || !screen?.el || still.matches || !(p >= 0 && p <= 1)) { rest(); return; }
    if (el !== screen.el) { rest(); el = screen.el; el.style.transition = ''; }
    el.style.translate = `${(edge === 'right' ? -1 : 1) * p * 5}% 0`;
    el.style.scale = String(1 - p * 0.06);
    el.style.opacity = String(1 - p * 0.25);
  });
  on('app.back', () => requestAnimationFrame(rest));   // the same screen may still be there
}
