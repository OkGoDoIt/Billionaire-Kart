/* The same iPhone/iPad that runs the game can drive it while its one game view is on the TV.
   This is local touch input. No room, second kart, synthetic keyboard, or network controller. */
import { locale } from '../i18n/index.js';
import P from './platform.js';
import { notify } from './bridge.js';
import { noteHandset } from './device.js';
import { ITEMS } from '../race/items.js';
import { ROULETTE } from '../ui/hud.js';
import { pickedRacer } from '../game/picked.js';

/** Sizes that have to be read from a sofa (.on-tv in the styles). */
export function markTV() {
  const mark = () => document.documentElement.classList.toggle('on-tv', P.display.using === 'external' || P.form === 'tv');
  P.on('display', mark); mark();
}

export function tvController(app) {
  if (!P.has('display.controller')) return null;
  let last = null;
  const driving = () => !app.attract && !app.staging && !app.menus.visible && app.session;
  const controls = () => P.display.handset ? driving()?.touch : null;
  P.on('displayInput', d => {
    if (P.display.using !== 'external' || app.pad || document.hidden) return;
    if (P.display.handset) {
      noteHandset();
      app.input.lastDevice = 'touch';
    }
    if (d.action) {
      if ((d.action === 'back' || d.action === 'pause') && driving()) { app.haptics.ui('uiConfirm'); return app.onMenu('pause', 'touch'); }
      if (app.menus.visible && ['up', 'down', 'left', 'right', 'confirm', 'back'].includes(d.action)) {
        app.input.onAnyInput?.();
        app.onMenu(d.action, 'touch');
        if (app.menus.felt) app.haptics.ui(app.menus.felt);   // eyes are on the TV: the phone says whether the choice moved
      }
      return;
    }
    const touch = controls();
    if (touch && !app.session.paused && !app.session.menuOpen) touch.fromHandset(d);
  });
  P.on('pause', () => {
    controls()?.release();
    const s = driving();
    if (P.display.using === 'external' && s && !s.net && ['intro', 'countdown'].includes(s.phase)) app.pause();
  });
  P.on('display', () => {
    last = null;
    P.chrome(!!app._racing || P.display.handset);   // swipes over the menus go to the edges, as the thumbs do in a race
    // The first OK must have a visible target, even if transfer was started by tapping.
    if (P.display.using === 'external') {
      app.menus.layer.classList.remove('tapping');
      // Loading the track behind Main can take several seconds. Its buttons already work.
      update();
    }
  });

  // Only update the handset when its contents change, even on a 120 Hz display.
  function update() {
    if (P.display.using !== 'external' || (app.staging && !app.menus.visible)) return;
    const session = app.attract ? null : app.session;
    const touch = controls(), kart = touch?.kart, seat = session?.touchIndex >= 0 ? session.touchIndex : 0;
    const mode = touch ? 'race' : driving() ? 'idle' : 'menu';
    const intro = !!(driving() && !app.session.net && app.session.phase === 'intro');
    const held = ITEMS[kart?.item], item = held?.img || '';
    const racer = pickedRacer(app, seat) || '';   // none yet: the handset shows nobody
    const rank = kart?.rank || 0, uses = kart?.itemUses > 1 ? kart.itemUses : 0;
    const gold = !!(kart?.goldenActive && kart.goldenT > 0), roll = !held && kart?.rouletteT > 0;
    const count = !intro && kart?.race.frozen && kart.race.countdown <= 3 ? Math.ceil(kart.race.countdown) : 0;
    const tier = kart?.drifting ? kart.driftTier : 0;
    const gasLeft = !!touch?.gasLeft, handling = touch?.handling || 'classic';
    if (last && last.mode === mode && last.intro === intro && last.item === item && last.racer === racer &&
        last.gasLeft === gasLeft && last.handling === handling && last.p === seat + 1 && last.rank === rank &&
        last.uses === uses && last.gold === gold && last.roll === roll && last.count === count && last.tier === tier) return;
    last = { mode, intro, item, racer, gasLeft, handling, p: seat + 1, rank, uses, gold, roll, count, tier };
    notify('display.controls', { ...last, language: locale, say: held?.name, desc: held?.desc, rolls: roll ? ROULETTE.map(id => ITEMS[id].img) : undefined });
  }
  return update;
}
