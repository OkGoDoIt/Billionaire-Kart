/* Seat defaults live in the normal device save. A lineup owns a copy, so a cup
   keeps its players even if this device changes its public name between races. */
import { t } from '../i18n/index.js';
import P from '../platform/platform.js';
import { HANDLE_TITLES, validHandle, numberFor } from '../content/handles.js';
import { handleName } from '../i18n/handles.js';

const same = (a, b) => a?.title === b?.title && a?.number === b?.number;
const clean = h => ({ title: h.title, number: h.number });

export function rememberPublic(save, handle) {
  if (!save?.data || !validHandle(handle)) return;
  const names = (save.data.racerNames ||= {});
  if (same(names.online, handle)) return;
  names.online = clean(handle);
  delete names[0];
  save.write();
}

export function lineup(app) {
  const f = app.flow,
    names = (app.save.data.racerNames ||= {});
  const seats = (f.handles ||= []);
  let changed = false;
  for (let i = 0; i < 4; i++) {
    const primary = i === 0 && names.online;
    let h = seats[i] || (f.privatePlay && primary) || names[i] || primary;
    const earlier = seats.slice(0, i);
    if (!validHandle(h) || earlier.some(x => same(x, h))) {
      const options = HANDLE_TITLES.map((_, j) => j).filter(j => !earlier.some(x => x.title === j));
      h = { title: options[Math.floor(Math.random() * options.length)], number: numberFor(null, new Set(earlier.map(x => x.number)), true) };
      names[i] = h;
      changed = true;
    }
    seats[i] = h;
  }
  if (changed) app.save.write();
  return seats;
}

export const namedRoom = name => t('{name}’s room', { name });

// Room ownership is descriptive. It does not grant any extra controls.
export function privateRoomName(online, room) {
  const person = room.members.find(m => !m.local && m.connected !== false);
  return person ? namedRoom(online.nameOf(person.id, room)) : '';
}

// Seat zero shares the existing friends' name with the phone controller.
// Additional people on this device each have a separate saved nickname.
export function privateNickname(save, seat = 0) {
  return (seat ? save.data.racerNames?.private?.[seat] : save.roomName) || '';
}

export function saveNickname(save, seat, name) {
  if (!seat) { save.roomName = name; return; }
  const names = ((save.data.racerNames ||= {}).private ||= {});
  if (name) names[seat] = name;
  else delete names[seat];
  save.write();
}

export function seatName(app, i) {
  const f = app.flow;
  if (!P.communicationRestricted) {
    const name = app.input.phones?.nameOf(f.devices?.[i]) ||
      (f.privatePlay && privateNickname(app.save, f.privateSeats?.[i] ?? i));
    if (name) return name;
  }
  return handleName(lineup(app)[i]);
}

export function localChoice(app, seat) {
  const seats = lineup(app);
  const taken = title => seats.filter((h, i) => i !== seat && h.title === title).map(h => h.number);
  return {
    initial: seats[seat],
    heading: t('Player {number}', { number: seat + 1 }),
    taken,
    save({ title, number }) {
      const h = { title, number: numberFor(number, new Set(taken(title))) };
      seats[seat] = h;
      app.save.data.racerNames[seat] = h;
      app.save.write();
    },
  };
}
