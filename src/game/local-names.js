/* Seat defaults live in the normal device save. A lineup owns a copy, so a cup
   keeps its players even if this device changes its public name between races. */
import { HANDLE_TITLES, handleName, validHandle, numberFor } from '../content/handles.js';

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
    let h = seats[i] || names[i] || (i === 0 && names.online);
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

export function seatName(app, i) {
  return app.input.phones?.nameOf(app.flow.devices?.[i]) || handleName(lineup(app)[i]);
}

export function localChoice(app, seat) {
  const seats = lineup(app);
  const taken = title => seats.filter((h, i) => i !== seat && h.title === title).map(h => h.number);
  return {
    initial: seats[seat],
    heading: 'Player ' + (seat + 1),
    taken,
    save({ title, number }) {
      const h = { title, number: numberFor(number, new Set(taken(title))) };
      seats[seat] = h;
      app.save.data.racerNames[seat] = h;
      app.save.write();
    },
  };
}
