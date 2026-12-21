/* The menu bar of a desktop app (capability 'menubar', docs/native/amendments.md): the app draws the menus, and this file says
   what can be chosen now (menubar.state) and does what was chosen (menubar.choose). An item does what the same button in
   the game does. It is offered only where that loses nothing the game would have asked about: a race, its results, a cup,
   and an online room each have a way out of their own.
   Loaded only inside an app that has a menu bar (src/main.js). Like links.js, it drives the screens through the App it is given. */
import { on, notify } from './bridge.js';
import P from './platform.js';
import { invites } from './rooms.js';
import { SITE } from '../core/server.js';

/** Destinations that wait for the online connection in Online._carryOn. */
const ONLINE = ['find', 'join', 'watchMenu', 'onlineName', 'onlineBoard'];
/** The main menu's buttons, by their place in it (src/ui/menus.js s_main). */
const MODES = { gp: '.c1', quick: '.c2', trial: '.c3', online: '.c4' };
/** The website's pages about the game. The App Store's edition has no way to the website itself. */
const PAGES = { support: 'support/', privacy: 'privacy/', ...(P.edition === 'store' ? {} : { website: '' }) };
/** Screens another one can be opened over, and come back to, without losing anything. */
const OPEN = new Set(['title', 'main', 'options', 'keyboard', 'pad', 'tv', 'howto', 'items', 'records', 'players', 'join', 'racers', 'setup', 'cups', 'tracks', 'online', 'onlineJoin', 'onlineBoard', 'onlineWatch', 'pause', 'onlinePause']);

/** The race on screen, past its flyover and not yet over; null for none (the race behind the title is none). */
const raceOn = app => { const s = app.session; return s && !app.attract && s.phase !== 'intro' && s.race.state !== 'done' ? s : null; };

/** Room and results actions belong to the screen. Use its current button, including countdown locks,
    full rooms, pending readiness, and the share sheet's anchor. Never select by translated text. */
function buttons(M) {
  const current = new Map();
  for (const b of M.screen?.el?.querySelectorAll?.('button[data-command]') || []) {
    if (!b.closest('[hidden], [inert], [aria-disabled="true"]') && !b.disabled) current.set(b.dataset.command, b);
  }
  return current;
}

/** A missing id isn't part of this edition or mode. False keeps a familiar command in place but dimmed. */
export function menuState(app) {
  const M = app.menus, name = M.screen?.spec.name, race = raceOn(app), online = app.online;
  const blocked = !!(app.wipe?.active || M.cover || M.screen?.el?.querySelector?.('.ol-qr-big:not([hidden]), .ol-standings, .ol-member.typing'));
  const paused = !!race && !!(race.paused || race.menuOpen);
  const free = !blocked && !online?.room && !online?.updating && !online?.joining && !online?.asked &&
    (!app.session || app.attract) && OPEN.has(name);
  const driving = !blocked && !!race && (!M.visible || OPEN.has(name));
  const over = free || driving, net = !!race?.net, watching = net ? !race.race.players.length && !online?.mine?.()?.displayOnly : !!online?.room?.watching;
  // Pairing a first phone returns to Main and replaces the lineup. During setup the Join screen owns it.
  const home = name === 'title' || name === 'main' || (name === 'options' && M.stack.at(-1)?.name === 'main');
  const items = {
    localName: free && (home || name === 'players'),
    settings: over, keyboard: over, pad: over, pair: free && home && !!(app.canPair?.() || app.input?.phones?.ids().length),
    gp: free, quick: free, trial: free, online: free && !P.multiplayerRestricted,
    pause: driving, rescue: driving && !!app.canRescue?.(), restart: driving && !net, leave: driving,
    phones: driving && !net && !!app.canManagePlayers?.(), raceSettings: driving, raceHelp: driving && !net,
    records: free, tv: over && !net, howto: over && !net, items: over && !net, sound: true,
  };
  items.create = items.online;
  for (const id of ONLINE) items[id] = items.online;
  if (!P.multiplayerRestricted) {
    for (const id of ['shareRoom', 'qr', 'changeRacer', 'rules', 'start', 'leaveRoom']) items[id] = false;
    items.leaveRoom = !blocked && !!online?.room && ['onlineRoom', 'onlinePublic', 'onlineWatching'].includes(name);
  }
  if (free && ['setup', 'tracks', 'cups'].includes(name) && M.stack.some(s => s.name === 'racers')) items.changeRacer = true;
  if (!blocked && !online?.updating) {
    for (const id of buttons(M).keys()) items[id] = true;
    if (name === 'privateRoom' && M.screen.spec.params?.guest && online?.room) items.leaveRoom = true;
  }
  if (free && app.shortcuts?.().cup) items.cup = true;
  if (!P.multiplayerRestricted && P.has('services.friends') && app.services?.signedIn) {
    items.addFriends = free;
    if (invites().some(i => i.kind === 'gamecenter')) items.playTogether = free;
  }
  if (P.has('services')) items.achievements = items.leaderboards = !!app.services?.signedIn;
  for (const id in PAGES) items[id] = true;
  return { items, paused, net, watching, sound: !app.audio?.muted };
}

/** A main menu button, from any screen without a race: what is open is left as its Back leaves it. */
function mode(app, id) {
  const M = app.menus, name = M.screen?.spec.name;
  const hub = /^online/.test(name) || M.stack.some(s => s.name === 'online');
  if (hub && (id === 'online' || ONLINE.includes(id))) {
    open(app, 'online');
    if (id !== 'online') app.goOnline({ go: id });
    return;
  }
  if (hub) app.online?.exit();
  if (name === 'title') app.titleOffers();   // a link's room or challenge is not what was asked for
  if (name !== 'main') M.reset('main');
  if (id === 'create') {
    // The same Players panel hosts local seats and friends with a room code.
    M.beginEvent('vs');
    return buttons(M).get('create')?.click();
  }
  if (ONLINE.includes(id)) return app.goOnline({ go: id });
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
  if (items[id] !== true) return false;
  const button = buttons(app.menus).get(id);
  if (button) button.click();
  else if (id in MODES || id === 'create' || id === 'cup' || ONLINE.includes(id)) mode(app, id);
  else if (id in PAGES) P.openExternal(`https://${SITE}/${PAGES[id]}`);
  else if (id === 'localName') {
    if (app.menus.screen.spec.name === 'title') app.menus.reset('main');
    app.menus.open('localName', { seat: 0, defaults: true });
  }
  else if (id === 'pair') open(app, app.input.phones?.ids().length ? 'phoneOptions' : 'pair');
  else if (id === 'changeRacer') open(app, 'racers');
  else if (id === 'leaveRoom') app.menus.back();
  else if (id === 'rescue') { if (paused) app.resume(); app.rescue(0); }
  else if (id === 'raceHelp') open(app, 'howto');
  else if (id === 'settings' || id === 'raceSettings') open(app, 'options');
  else if (id === 'phones') { open(app, 'pause'); app.editPlayers(); }
  else if (['howto', 'records', 'tv', 'items', 'keyboard', 'pad'].includes(id)) open(app, id);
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
