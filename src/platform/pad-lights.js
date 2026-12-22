/* A controller's lights say whose it is, where an app can set them ('padLights'): the number of its player, and the color
   the game gives that player. Without this a system counts the controllers itself, which is wrong as soon as a phone or a
   keyboard is Player 1. The app's slots are matched to the page's pads as for rumble (haptics.js). */
import { on, notify, has } from './bridge.js';
import { nativePadFor, appPads, gamepads } from './haptics.js';
import { PLAYER_COLORS } from '../game/who.js';
import { locale, t } from '../i18n/index.js';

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
  const lights = has('padLights');
  let note;
  // Give drivers a chance to plug in before the start. Only name a seat after it is assigned.
  const battery = low => {
    const screen = app.menus.screen;
    const head = low.length && ['setup', 'cups', 'tracks'].includes(screen?.spec.name) && screen.el.querySelector('.menu-head > div');
    if (!head) { note?.remove(); note = null; return; }
    if (!note) {
      note = document.createElement('p');
      note.setAttribute('role', 'status');
      note.className = 'noted pad-battery';
    }
    const text = low.length > 1 ? t('Low controller batteries for players {players}.', { players: new Intl.ListFormat(locale).format(low.map(String)) })
      : app.flow.players > 1 ? t('Player {number}’s controller battery is low.', { number: low[0] }) : t('Controller battery is low.');
    if (note.textContent !== text) note.textContent = text;
    if (note.parentNode !== head) head.appendChild(note);
  };
  on('pads.changed', () => told.clear());   // a controller that is new in a slot shows what the system gave it
  const look = () => {
    if (!appPads().length || (!lights && !appPads().some(p => p.lowBattery))) { if (note) battery([]); return; }
    const who = players(app), gps = gamepads(), low = new Set();
    for (const gp of gps) {
      const pad = gp?.connected && nativePadFor(gp.index, gp.id);
      if (!pad) continue;
      const player = who['pad' + gp.index] || null;
      if (pad.lowBattery && player) low.add(player);
      if (!lights || told.get(pad.slot) === player) continue;
      told.set(pad.slot, player);
      notify('pad.light', { slot: pad.slot, player, color: player && PLAYER_COLORS[player - 1] });
    }
    battery([...low].sort());
  };
  setInterval(look, EVERY);
}
