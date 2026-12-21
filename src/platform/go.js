/* Where a ?go= link leads: the ways into the game from outside it, such as an app's icon menu, Siri, the taskbar, and the
   website's own buttons. The same in a browser's address (src/main.js) and in a link that an app hands over (links.js).
   goLink in src/core/server.js reads the address and has the list. Like links.js, it drives the screens through the App it is given. */
import { TRACKS } from '../content/tracks.js';

/** Those that lead online, as Online#enter knows them. */
const ONLINE = { friends: 'create', create: 'create', find: 'find', join: 'join', online: 'online' };

/** Start a private Quick Race from a shortcut or a closed invitation. */
export function startFriends(M) {
  if (M.screen?.spec.name !== 'main') M.reset('main');
  M.beginEvent('vs');
  M.open('privateRoom');
}

/** Open what a link names, from the menus. `link` is what goLink gives: { go, room?, party?, track?, cc? }. */
export function goTo(app, link) {
  const M = app.menus, { go } = link;
  if (/^online/.test(M.screen?.spec.name || '')) app.online?.exit();
  if (ONLINE[go] === 'create' && !link.room && !link.party) return startFriends(M);
  if (M.screen?.spec.name !== 'main') M.reset('main');
  if (ONLINE[go]) { app.goOnline({ ...link, go: ONLINE[go] }); return; }
  if (go === 'cup') app.continueCup?.();   // the cup that was left half way; with none, the main menu is the place
  else if (go === 'tv' || go === 'howto' || go === 'options' || go === 'records') M.open(go);
  else if (go === 'steering') M.open('steering', { shortcut: true });
  else if (go === 'items') { M.open('howto'); M.open('items'); }
  else if (go === 'pair') M.open(app.input.phones?.ids().length ? 'phoneOptions' : 'pair');
  else if (go === 'gp' || go === 'quick') M.beginEvent(go === 'quick' ? 'vs' : 'gp');
  else if (go === 'trial') {
    const track = TRACKS.find(t => t.id === link.track)?.id;   // with a track: choose a racer, then race it, in the class named or the one last raced
    app.flow = { mode: 'timetrial', players: 1, devices: ['any'], ...(track && { track }), ...((track || link.cc) && { cc: link.cc || app.save.data.last.trialCc }) };
    M.open('racers', { player: 0 });
  }
}
