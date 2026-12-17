/* Buttons that open one of the phone's own screens, for an app that can (docs/native/amendments-android.md). Each is null
   anywhere else, so a menu may name it without asking. */
import P from '../platform/platform.js';
import { request } from '../platform/bridge.js';
import { h } from './menus.js';

/** Options: where the sound goes (headphones, a speaker, the phone itself). */
export function soundOutputRow(app) {
  if (!P.has('system.soundOutput')) return null;
  return h('button', { class: 'opt', 'data-f': true, onclick: () => { app.audio?.ui('select'); request('system.open', { what: 'soundOutput' }); } }, h('span', {}, 'Sound output'), h('div', { class: 'opt-ctl' }, h('b', {}, 'Choose…')));
}

/** The Join screen: pair a controller. */
export const connectButton = menus => P.has('system.bluetooth') && menus.btn('Connect a controller', () => request('system.open', { what: 'bluetooth' }), { cls: 'small' });

/** The track list: the track with the ring, on the home screen. Android asks the player itself. */
export const homeScreenButton = (menus, track) => P.has('shortcuts.pin') && menus.btn('Add to Home Screen', () => { const t = track(); request('shortcut.pin', { track: t.id, name: t.name }); }, { cls: 'small' });
