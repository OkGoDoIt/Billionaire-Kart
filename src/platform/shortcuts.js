/* What an app's icon menu, taskbar, and Dock menu can offer besides the fixed ways in (capability 'shortcuts',
   docs/native/amendments-rooms.md): back to the room, the cup that was left half way, and the last Time Trial. Each is
   opened by a link (go.js). Loaded only inside an app that has such a menu (src/main.js). */
import { notify } from './bridge.js';
import { roomTitle, roomMatters, onRoom } from './rooms.js';
import { t } from '../i18n/index.js';

/** A room that only the Players screen opened is nothing to go back to (rooms.js).
    { room: { code, title } | null, cup: { title, race, races } | null, track: { id, name, best } | null } */
export function shortcutState(app) {
  const room = app.online?.room, { cup = null, track = null } = app.shortcuts?.() || {};
  return {
    room: room && !room.watching && !room.public && roomMatters() ? { code: room.code, title: roomTitle(app.online, room) } : null,
    cup: cup && { ...cup, title: t(cup.title) },
    track: track && { ...track, name: t(track.name) },
  };
}

/** Once the title is up: now, and whenever the room (rooms.js) or what can be gone on with (App#onShortcuts) changes. */
export function startShortcuts(app) {
  let told = '';
  const tell = () => {
    const state = shortcutState(app), text = JSON.stringify(state);
    if (text !== told) { told = text; notify('shortcuts.state', state); }
  };
  onRoom(tell); app.onShortcuts = tell;
  tell();
}
