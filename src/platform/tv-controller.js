/* The same iPhone/iPad that runs the game can drive it while its one game view is on the TV.
   This is local touch input. No room, second kart, synthetic keyboard, or network controller. */
import P from './platform.js';
import { notify } from './bridge.js';
import { ITEMS } from '../race/items.js';

export function tvController(app) {
  if (!P.has('display.controller')) return null;
  let last = null;
  const driving = () => !app.attract && !app.staging && !app.menus.visible && app.session;
  const controls = () => P.display.handset && driving()?.touch;
  P.on('displayInput', d => {
    if (P.display.using !== 'external' || app.pad || document.hidden) return;
    if (d.action) {
      if (app.menus.visible && ['up', 'down', 'left', 'right', 'confirm', 'back'].includes(d.action)) {
        app.input.onAnyInput?.();
        app.onMenu(d.action, 'touch');
      } else if (d.action === 'pause' && driving()) app.onMenu('pause', 'touch');
      return;
    }
    const touch = controls();
    if (touch && !app.session.paused && !app.session.menuOpen) touch.fromHandset(d);
  });
  P.on('pause', () => { const t = controls(); if (t) t.release(); });
  P.on('display', () => {
    last = null;
    // The first OK must have a visible target, even if transfer was started by tapping.
    if (P.display.using === 'external') app.menus.layer.classList.remove('tapping');
  });

  // Only update the handset when its contents change, even on a 120 Hz display.
  return () => {
    if (P.display.using !== 'external' || app.staging) return;
    const touch = controls(), kart = touch?.kart;
    const mode = touch ? 'race' : driving() ? 'idle' : 'menu';
    const intro = !!(driving() && !app.session.net && app.session.phase === 'intro');
    const item = ITEMS[kart?.item]?.img || '', racer = kart?.racer.id || '';
    const gasLeft = !!touch?.gasLeft, handling = touch?.handling || 'classic';
    if (last && last.mode === mode && last.intro === intro && last.item === item && last.racer === racer &&
        last.gasLeft === gasLeft && last.handling === handling) return;
    last = { mode, intro, item, racer, gasLeft, handling };
    notify('display.controls', last);
  };
}
