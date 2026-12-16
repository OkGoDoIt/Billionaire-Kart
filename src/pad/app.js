/* This phone as a controller, inside our app (App.openPad): the same screen as the website's page (src/pad/page.js), laid over
   the game, with the app's haptics and its flicks, and this copy's own names and pictures. The game stands still under it
   (App.run), hidden and silent, and is there again exactly as it was when the player comes back. */
import { showPad as open } from './page.js';
import { RACER_BY_ID } from '../content/racers.js';
import { ITEMS } from '../race/items.js';
import { track } from '../core/tally.js';
import P from '../platform/platform.js';

let css = null;
/** The page's styles, only while it is up: its `.pad` is another thing in the game's own menus. */
function styles() {
  if (css) { css.disabled = false; return Promise.resolve(); }
  css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('../../styles/pad.css', import.meta.url).href });
  const there = new Promise(done => { css.onload = css.onerror = done; });
  document.head.append(css);
  return there;
}

/** closed(): called once the game is back. Returns { join(code), back() }. */
export function showPad(app, code, closed) {
  const { input, save } = app, ui = app.ui, held = { onMenu: input.onMenu, onJoinKey: input.onJoinKey, assign: input.assign, touch: { ...input.touch } };
  const at = document.createElement('div'), el = document.createElement('div');
  at.className = 'pad-over'; el.className = 'pad plain'; at.append(el); ui.after(at);
  at.style.cssText = 'position:absolute;inset:0;z-index:45;background:#0b1026';
  document.activeElement?.blur?.(); ui.style.visibility = 'hidden'; ui.inert = true;
  input.assign = ['any']; input.onJoinKey = null;
  let over = false, pad = null, told = null;
  const tell = setInterval(() => { const { link, code: c } = pad?.phone.state || {}; if (link === 'on' && c !== told) { told = c; track('page', { name: 'pad', pad: c }); } }, 3000);   // as on the website's page
  const close = () => {
    if (over) return;
    over = true; clearInterval(tell); pad?.close(); at.remove(); css.disabled = true;
    Object.assign(input, { onMenu: held.onMenu, onJoinKey: held.onJoinKey, assign: held.assign }); Object.assign(input.touch, { steer: 0, throttle: 0, brake: 0, drift: false, item: false, itemBack: false, rear: false, trick: false, active: held.touch.active });
    ui.style.visibility = ''; ui.inert = false;
    closed();
    const f = app.menus.focusEl; if (f?.isConnected) f.focus({ preventScroll: true });
  };
  P.state({ screen: 'pad' }); P.backHandling(true); P.chrome(true); P.orientation('any');
  let want = code;
  styles().then(() => {
    if (over) return;
    pad = open({
      el, code: want, name: save.data.online?.nameAt ? save.roomName : save.roomName || suggested(), onName: name => { save.roomName = name; },
      home: close, input, haptics: app.haptics,
      names: { racer: id => { const r = RACER_BY_ID[id]; return r && [r.id, r.name, '#' + r.color.toString(16).padStart(6, '0')]; }, item: id => ITEMS[id]?.name },
    });
  });
  return { join: c => { want = c; pad?.join(c); }, back: () => (pad ? pad.back() : close()) };
}
/** The name the app knows its player by (Game Center's, or the system's), for somebody who has never typed one. */
const suggested = () => { const n = globalThis.BKShell?.suggestedName; return typeof n === 'string' ? n.replace(/\s+/g, ' ').trim().slice(0, 16) : ''; };
