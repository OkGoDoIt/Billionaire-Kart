/* This phone as a controller, inside our app (App.openPad): the same screen as the website's page (src/pad/page.js), laid over
   the game, with the app's haptics and its flicks, and this copy's own names and pictures. The game stands still under it
   (App.run), hidden and silent, and is there again exactly as it was when the player comes back. */
import { showPad as open } from './page.js';
import { RACER_BY_ID } from '../content/racers.js';
import { ITEMS } from '../race/items.js';
import { ROULETTE } from '../ui/hud.js';
import { track, sharing } from '../core/tally.js';
import P from '../platform/platform.js';

/** closed(): called once the game is back. Returns { join(code), back() }. */
export function showPad(app, code, closed, deadline) {
  const { input, save } = app, ui = app.ui, held = { onMenu: input.onMenu, onJoinKey: input.onJoinKey, assign: input.assign, touch: { ...input.touch } };
  const at = document.createElement('div'), el = document.createElement('div');
  at.className = 'pad-over'; el.className = 'pad plain'; at.append(el); ui.after(at);
  at.style.cssText = 'position:absolute;inset:0;z-index:45;background:#0b1026';
  document.activeElement?.blur?.(); ui.style.visibility = 'hidden'; ui.inert = true;
  input.assign = ['any']; input.onJoinKey = null;
  let over = false, pad = null, told = null;
  const tell = setInterval(() => { const { link, code: c } = pad?.phone.state || {}; if (link === 'on' && c !== told) { told = c; track('page', { name: 'pad', pad: c }); } }, 3000);   // as on the website's page
  const close = failed => {
    if (over) return;
    over = true; clearInterval(tell); pad?.close(); at.remove();
    Object.assign(input, { onMenu: held.onMenu, onJoinKey: held.onJoinKey, assign: held.assign }); Object.assign(input.touch, { steer: 0, center: false, throttle: 0, brake: 0, drift: false, item: false, itemBack: false, rear: false, trick: false, active: held.touch.active });
    ui.style.visibility = ''; ui.inert = false;
    closed(failed);
    const f = app.menus.focusEl; if (f?.isConnected) f.focus({ preventScroll: true });
  };
  try {
    P.state({ screen: 'pad' }); P.backHandling(true); P.chrome(true); P.orientation('any');
    pad = open({
      el, code, deadline, gasLeft: save.settings.gasLeft, handling: save.settings.touchHandling, name: P.communicationRestricted ? '' : save.roomName, onName: name => { save.roomName = name; },
      home: () => close(), input, haptics: app.haptics,
      names: {
        racer: id => { const r = RACER_BY_ID[id]; return r && r.id === id && [id, r.name, '#' + r.color.toString(16).padStart(6, '0')]; },
        item: id => ITEMS[id]?.id === id ? ITEMS[id] : null,
        rolls: ROULETTE.map(id => ITEMS[id].img),
      },
    });
    pad.phone.shareHandling = sharing;
  } catch (e) { close(true); throw e; }
  return { refreshName: pad.refreshName, join: pad.join, back: pad.back };
}
