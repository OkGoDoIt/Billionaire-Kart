/* A controller's lights say whose it is, where an app can set them ('padLights'): the number of its player, and the color
   the game gives that player. Without this a system counts the controllers itself, which is wrong as soon as a phone or a
   keyboard is Player 1. The app's slots are matched to the page's pads as for rumble (haptics.js). */
import { on, notify } from './bridge.js';
import { nativePadFor, appPads } from './haptics.js';
import { PLAYER_COLORS } from '../ui/menus.js';

const EVERY = 250;   // ms: players join, change controllers, and leave on half a dozen screens, and no light is in a hurry

/** Player numbers by device, from the race that is on, or else from whoever has joined so far: { pad0: 1, … }. */
export function players(app) {
  const racing = app.session && !app.attract;
  const list = racing ? app.input.assign : app.flow?.devices || [];
  // one player alone is Player 1 whatever they hold
  if (!list.length || list[0] === 'any') return Object.fromEntries(app.input.pads().map(d => [d, 1]));
  return Object.fromEntries(list.flatMap((d, i) => /^pad/.test(d) ? [[d, i + 1]] : []));
}

export function startPadLights(app) {
  const told = new Map();   // slot -> player last sent
  on('pads.changed', () => told.clear());   // a controller that is new in a slot shows what the system gave it
  const look = () => {
    if (!appPads().length) return;
    const who = players(app), gps = navigator.getGamepads?.() || [];
    for (const gp of gps) {
      const pad = gp?.connected && nativePadFor(gp.index, gp.id);
      if (!pad) continue;
      const player = who['pad' + gp.index] || null;
      if (told.get(pad.slot) === player) continue;
      told.set(pad.slot, player);
      notify('pad.light', { slot: pad.slot, player, color: player && PLAYER_COLORS[player - 1] });
    }
  };
  setInterval(look, EVERY);
}
