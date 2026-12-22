/* Buttons that open one of the phone's own screens, for an app that can (docs/native/amendments-android.md). Each is null
   anywhere else, so a menu may name it without asking. */
import P from '../platform/platform.js';
import { request } from '../platform/bridge.js';
import { t } from '../i18n/index.js';
import { h } from './menus.js';

/** Options: where the sound goes (headphones, a speaker, the phone itself). */
export function soundOutputRow(app) {
  if (!P.has('system.soundOutput')) return null;
  return h('button', { class: 'opt', 'data-f': true, onclick: () => { app.audio?.ui('select'); request('system.open', { what: 'soundOutput' }); } }, h('span', {}, 'Sound output'), h('div', { class: 'opt-ctl' }, h('b', {}, 'Choose…')));
}

/** Player count: pair a controller before choosing the number of players. */
export const connectButton = menus => P.has('system.bluetooth') && menus.btn('Connect a controller', () => request('system.open', { what: 'bluetooth' }), { cls: 'small' });

// A tap on a track normally starts the race. Reuse the picker so touch players can choose any track to pin.
export const homeScreenButton = menus => P.has('shortcuts.pin') && menus.btn('Add to Home Screen', () => menus.open('tracks', { pin: true }), { cls: 'small' });
export const pinTrack = async ({ id, name }) => (await request('shortcut.pin', { track: id, name: t(name) })).ok;
