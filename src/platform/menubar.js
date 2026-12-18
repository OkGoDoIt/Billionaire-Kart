/* The menu bar of a Mac app (capability 'menubar', docs/native/amendments.md): the app draws the menus, and this file says
   what can be chosen now (menubar.state) and does what was chosen (menubar.choose). An item does what the same button in
   the game does. It is offered only where that loses nothing the game would have asked about: a race, its results, a cup,
   and an online room each have a way out of their own.
   Loaded only inside an app that has a menu bar (src/main.js). Like links.js, it drives the screens through the App it is given. */
import { on, notify } from './bridge.js';
import P from './platform.js';
import { invites } from './rooms.js';
import { SITE } from '../core/server.js';

/** The main menu's buttons, by their place in it (src/ui/menus.js s_main). */
const MODES = { gp: '.c1', quick: '.c2', trial: '.c3', online: '.c4' };
/** The website's pages about the game. The App Store's edition has no way to the website itself. */
const PAGES = { support: 'support/', privacy: 'privacy/', ...(P.edition === 'store' ? {} : { website: '' }) };
/** Screens another one can be opened over, and come back to, without losing anything. */
const OPEN = new Set(['title', 'main', 'options', 'keyboard', 'pad', 'howto', 'items', 'records', 'players', 'join', 'racers', 'setup', 'cups', 'tracks', 'online', 'onlineJoin', 'onlineBoard', 'pause', 'onlinePause']);

/** The race on screen, past its flyover and not yet over; null for none (the race behind the title is none). */
const raceOn = app => { const s = app.session; return s && !app.attract && s.phase !== 'intro' && s.race.state !== 'done' ? s : null; };

/** What can be chosen now: { items: { <id>: true | false }, paused, sound }. An id that is missing is not in this copy at all. */
export function menuState(app) {
  const M = app.menus, name = M.screen?.spec.name, race = raceOn(app), moving = !!app.wipe?.active;
  const paused = !!race && (race.paused || !!race.menuOpen);
  const free = !moving && !app.online?.room && (!app.session || app.attract) && OPEN.has(name);
  const over = !moving && (free || (!!race && (!M.visible || OPEN.has(name))));   // in a race, Settings pauses it first
  const items = {
    settings: over, gp: free, quick: free, trial: free, online: free && !P.multiplayerRestricted,
    pause: !moving && !!race && (paused || !M.visible), restart: !moving && !!race && !race.net, leave: !moving && !!race,
    records: free, howto: over && !race?.net, sound: true,
  };
  if (free && app.shortcuts?.().cup) items.cup = true;
  if (!P.multiplayerRestricted && P.has('services.friends') && app.services?.signedIn) {
    items.addFriends = free;
    if (invites().some(i => i.kind === 'gamecenter')) items.playTogether = free;
  }
  if (P.has('services')) items.achievements = items.leaderboards = !!app.services?.signedIn;
  for (const id in PAGES) items[id] = true;
  return { items, paused, sound: !app.audio?.muted };
}

/** A main menu button, from any screen without a race: what is open is left as its Back leaves it. */
function mode(app, id) {
  const M = app.menus, name = M.screen?.spec.name;
  const hub = /^online/.test(name);
  if (id === 'online' && hub) return;
  if (hub) app.online?.exit();
  if (name === 'title') app.titleOffers();   // a link's room or challenge is not what was asked for
  if (name !== 'main') M.reset('main');
  if (id === 'cup') return app.continueCup();
  M.screen.el.querySelector(`.main-nav ${MODES[id]}`)?.click();
}

/** One screen, over the menus or over the race, which pauses. Open already, underneath: back to it. */
function open(app, name) {
  const M = app.menus;
  if (!M.visible) app.pause();
  if (M.screen?.spec.name === 'title') M.reset('main');
  for (let n = M.stack.length; n > 0 && M.screen.spec.name !== name && M.stack.some(s => s.name === name); n--) M.back();
  if (M.screen?.spec.name !== name) M.open(name);
}

/** Do what an item says, if it can still be chosen. */
export function choose(app, id) {
  const { items, paused } = menuState(app);
  if (!items[id]) return false;
  if (id in MODES || id === 'cup') mode(app, id);
  else if (id in PAGES) P.openExternal(`https://${SITE}/${PAGES[id]}`);
  else if (id === 'settings') open(app, 'options');
  else if (id === 'howto' || id === 'records') open(app, id);
  else if (id === 'pause') paused ? app.resume() : app.pause();
  else if (id === 'restart') app.restartRace();
  else if (id === 'leave') leave(app);
  else if (id === 'addFriends' || id === 'playTogether') app.services.show(id);
  else if (id === 'achievements') app.services.show('achievements');
  else if (id === 'leaderboards') app.services.show('leaderboard');
  else if (id === 'sound') app.onMenu('mute', 'kb');
  return true;
}

/** Leaving a public race counts as last place, which only its button says: there the pause menu opens on that button. */
function leave(app) {
  const s = app.session;
  if (!s.net) return app.quitToMenu();
  if (!app.online.room?.public || s.race.players.every(k => k.finished)) return app.online.leaveRace();
  if (!app.menus.visible || app.menus.stack.length) { if (app.menus.visible) app.menus.reset('onlinePause'); else app.pause(); }
  app.menus.focus(app.menus.screen.el.querySelector('.btn.danger'));
}

/** Once the title is up. The app hears only of changes; it is asked four times a second, so no screen has to tell. */
export function startMenubar(app) {
  let told = '';
  const tell = () => { const s = menuState(app), text = JSON.stringify(s); if (text !== told) { told = text; notify('menubar.state', s); } };
  on('menubar.choose', d => { choose(app, String(d.id)); tell(); });
  setInterval(tell, 250);
  tell();
}
