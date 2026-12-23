/* The "New version" row of Options, in an app that cannot bring itself up to date (capability 'newVersion': the Linux download):
   BKShell.newVersion and the event app.newVersion say that there is one, and the row opens the Linux download guide.
   The Windows download updates itself (capability 'appUpdates'). A copy from before that never will: there the row opens the
   Windows guide, until the player has installed a newer one by hand.
   In gaming mode a browser would open behind the game, so there the address stands in the row. */
import P from '../platform/platform.js';
import { shell, on } from '../platform/bridge.js';
import { SITE } from '../core/server.js';
import { h } from './menus.js';

const known = v => (typeof v === 'string' && /^\d+(\.\d+){1,3}$/.test(v) ? v : null);
let version = known(shell?.newVersion);
on('app.newVersion', d => { version = d?.version === null ? null : known(d?.version) || version; });

const old = P.os === 'windows' && P.store === 'direct' && !P.has('appUpdates');

/** `offs`: the screen's list of what to stop when it closes. Null in every other app and in a browser. */
export function newVersionRow(app, offs) {
  if (!old && !P.has('newVersion')) return null;
  const say = h('b', {}, P.form === 'handheld' ? SITE : 'Download…');
  const row = P.form === 'handheld'
    ? h('div', { class: 'opt address' }, h('span', {}, 'New version'), h('div', { class: 'opt-ctl' }, say))
    : h('button', { class: 'opt', 'data-f': true, onclick: () => { app.audio?.ui('select'); P.openExternal(`https://${SITE}/download/${old ? 'windows' : 'linux'}/`); } }, h('span', {}, 'New version'), h('div', { class: 'opt-ctl' }, say));
  const draw = () => { row.hidden = !old && !version; };
  draw(); offs.push(on('app.newVersion', draw));
  return row;
}
