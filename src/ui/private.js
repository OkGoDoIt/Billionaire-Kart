/* A local event only becomes a shared room on Add players. The local roster is usable while
   connecting and without a network. Once a room exists its snapshot owns the shared settings. */
import { t as translate, screenLabel } from '../i18n/index.js';
import { h, icon, selected, touchDiagram, padGuide, padPicture } from './menus.js';
import { playersButton, enginePicker, colors, labelColor } from './players.js';
import { RACERS, RACER_BY_ID } from '../content/racers.js';
import { TRACK_BY_ID } from '../content/tracks.js';
import { CUP_BY_ID } from '../content/cups.js';
import { primaryInput, hasKeyboard, hasTouchScreen, smallScreen } from '../platform/device.js';
import { keyLabel } from '../core/keyboard.js';
import { hasServer } from '../core/server.js';
import { lineup, seatName, privateNickname, privateRoomName } from '../game/local-names.js';
import { roomName } from './room-name.js';
import { validHandle } from '../content/handles.js';
import { handleName } from '../i18n/handles.js';
import { connectButton } from './phone-rows.js';
import P from '../platform/platform.js';

export const drivers = room => room.members.filter(m => !m.displayOnly);
export const multiScreen = room => room.unified && room.rules.mode === 'single' ? room.rules.pick === 'vote' : new Set(drivers(room).map(m => m.screen || m.id)).size > 1;
export const localSeat = (O, m) => m.id === O.you || (m.device === O.you && !!m.local);
// A number belongs to a local control, not the join order of network devices.
export function driverTag(O, room, member) {
  if (!room?.unified || room.watching || !member || member.displayOnly || !localSeat(O, member)) return '';
  const local = drivers(room).filter(m => localSeat(O, m));
  return local.length === 1 ? 'You' : 'P' + (local.findIndex(m => m.id === member.id) + 1);
}
export const privateRoom = A => A.online?.room?.unified && !A.online.room.watching ? A.online.room : null;
export const cupTitle = f => f.cup?.name || 'Quick Race';
export const labelOf = (r, m) => r.members.find(x => x.id === m.screen)?.label || m.label || 'This device';
export const roomKind = () => P.display.using === 'external' || P.form === 'tv' ? 'TV' : P.form === 'phone' ? (smallScreen() ? 'phone' : 'tablet')
  : P.form === 'handheld' ? 'handheld' : P.form === 'tablet' ? (/iPad|Macintosh/.test(navigator.userAgent) ? 'iPad' : 'tablet') : /Mac/.test(navigator.platform) ? 'Mac' : 'PC';
export const deviceName = kind => ({ phone:'Phone', tablet:'Tablet', computer:'Computer', browser:'Browser' })[kind] || kind || 'Screen';
export const screenIcon = kind => icon(kind === 'phone' ? 'phone' : /tablet|pad/i.test(kind) ? 'tablet' : kind === 'TV' ? 'tv' : 'display');
const canDisplay = () => !['phone','handheld'].includes(roomKind());
export const offered = (r, me) => r.members.filter(m => m.connected && !m.local && m.screen === m.id && m.id !== me);
export const onScreen = (r, target, except) => drivers(r).filter(m => m.id !== except && !m.reclaimable && m.screen === target);
const sharingScreen = (r, me) => onScreen(r, me).some(m => m.id !== me);
// A driver can always bring their view home, even if their current display dropped out.
function otherScreenAvailable(r, mine) {
  return mine.screen !== mine.id || offered(r, mine.id).some(m => onScreen(r, m.id).length < 4);
}
export function canChangeScreen(r, me) {
  const mine = r?.members.find(m => m.id === me);
  return !!mine && !mine.displayOnly && !sharingScreen(r, me) && otherScreenAvailable(r, mine);
}
const firstInput = A => P.display.handset ? 'touch' : primaryInput() === 'pad' && A.input.pads().length ? A.input.pads()[0] :
  hasTouchScreen() && (primaryInput() === 'touch' || !hasKeyboard()) && P.display.touchAvailable ? 'touch' : hasKeyboard() ? 'kb1' : A.input.pads()[0] || 'any';
const drivingKeys = keys => ['gas', 'left', 'brake', 'right'].map(k => keyLabel(keys[k]?.[0]));
const keyboardLabel = keys => {
  const directions = drivingKeys(keys);
  if (directions.join('') === '↑←↓→') return 'Arrow keys';
  if (directions.every(key => key?.length === 1)) return directions.join('');
  return translate('Keyboard') + ' · ' + translate(directions[0] || 'Custom');
};
const binding = (A, d) => d === 'kb1' || d === 'kb2' ? keyboardLabel(A.input.keyBinds[d])
  : d === 'touch' ? 'Touch' : d?.startsWith('pad') ? translate('Gamepad {number}', { number: Number(d.slice(3)) + 1 }) : d?.startsWith('phone') ? 'Phone' : 'Controller';
// A local controller has a preset of its own even when it does not
// have a player account. Keep a paired phone's nickname separate.
export function roomNickname(save, seat = 0) {
  return P.communicationRestricted ? '' : privateNickname(save, seat);
}
export function localNickname(O, key, device = O.localDevices.get(key)) {
  const seat = Number(key.slice(1)) - 1;
  return O.app.input.phones?.nameOf(device) || roomNickname(O.app.save, O.app.flow.privateSeats?.[seat] ?? seat);
}
export function addLocalSeat(O, key, racer) {
  const handle = lineup(O.app)[Number(key.slice(1)) - 1];
  const name = localNickname(O, key);
  O.conn.send({ t:'local', key, racer, handle, name:name || undefined });
}
const empty = A => !connectedInputs(A).length;
const cupScores = (A, room) => A.editingPlayers && A.gp?.totals || room?.solo?.scores ||
  (room?.phase === 'results' && room.cupState?.totals);
const keyOf = m => m.local || 'p1';
export function beginEvent(M, mode) {
  const A = M.app, last = A.save.data.last;
  A.flow = { mode, privatePlay: true, players: 1, racers: [RACER_BY_ID[last.racer[0]]?.id || RACERS[0].id],
    cc: last.cc, level: last.level, cpus: true, devices: ['any'] };
  if (mode === 'gp') M.open('cups');
  else M.open('racers', { player: 0 });
}

export function privateRules(f) {
  return { mode: f.mode === 'gp' ? 'cup' : 'single', cup: f.cup?.id || null, cc: f.cc, level: f.level, cpus: f.cpus !== false };
}
export function publishSettings(A) {
  const O = A.online, r = privateRoom(A);
  if (!r || r.rules.mode === 'cup' && r.phase === 'results') return;
  const { cc, level, cpus } = privateRules(A.flow);
  const patch = { cc, level, cpus: drivers(r).length < 2 || cpus };
  O.chosen.rules = { patch, code: r.code, at: performance.now() };
  Object.assign(r.rules, patch);
  O.conn.send({ t: 'rules', rules: patch });
}
export function syncLocal(O, r, first) {
  const A = O.app;
  if (first) {
    // A link can open a new lobby just after we resumed a race elsewhere. Each room numbers its races from one.
    if (r.phase === 'lobby') O.startedN = null;
    O.restoreDevices();
    if (!A.flow?.privatePlay || !O.openingGroup) A.flow = { privatePlay: true, players: 1, devices: ['any'], racers: [] };
    O.openingGroup = false;
  }
  const f = A.flow;
  const local = drivers(r).filter(m => localSeat(O, m));
  const { cc, level, mode, cup, cpus } = r.rules;
  Object.assign(f, { cc, level, mode: mode === 'cup' ? 'gp' : 'vs', cup: CUP_BY_ID[cup], privatePlay: true });
  f.cpus = drivers(r).length < 2 || cpus;
  // The seat key survives a driver leaving from the middle of a group.
  for (const m of local) if (validHandle(m.handle)) (f.handles ||= [])[Number(keyOf(m).slice(1)) - 1] = m.handle;
  f.players = local.length;
  if (A.editingPlayers) f.privateSeats = local.map(m => Number(keyOf(m).slice(1)) - 1);
  f.racers = local.map(m => m.racer || RACERS[0].id);
  if (local.some(m => !m.local) && !O.localDevices.has('p1')) O.localDevices.set('p1', 'any');
  if (O.mine(r)?.displayOnly) O.localDevices.delete('p1');
  f.devices = local.map(m => O.localDevices.get(keyOf(m)) || (m.local ? 'kb2' : 'any'));
}
export function roomPeople(A) {
  const r = privateRoom(A), O = A.online;
  // Solo setup only needs the kart. Generate local presets when the roster actually shows names.
  if (!r) return A.flow.racers.map((racer, i) => ({
    get name() { return seatName(A, i); },
    racer, screen: 0, connected: true, id: i, tag: A.flow.players === 1 ? 'You' : 'P' + (i + 1),
  }));
  return drivers(r).map(m => ({ ...m, tag: driverTag(O, r, m), name: O.nameOf(m.id), connected: m.connected && !m.away }));
}
export function peopleButton(M, before) {
  const A = M.app, r = privateRoom(A);
  const button = playersButton(M, roomPeople(A), r?.watchers || 0, () => {
    before?.();
    if (r?.phase === 'track') {
      A.online.editGroup = true;
      A.online.conn.send({t:'back'});
    } else M.open('privateRoom');
  }, r?.code || '');
  button.dataset.command = 'create';
  return button;
}
export function refreshPeople(M, el, before) {
  const prev = el.querySelector('.players-button'), focus = M.focusEl === prev;
  if (!prev) return;
  const b = peopleButton(M, before);
  prev.replaceWith(b);
  if (focus) M.focus(b, false);
}
export function chooseMember(M, m, index = 0) {
  const A = M.app, O = A.online, people = roomPeople(A);
  const i = m?.local ? drivers(O.room).filter(p => localSeat(O, p)).findIndex(p => p.id === m.id) : privateRoom(A) ? 0 : index;
  const takenBy = Object.fromEntries(people.flatMap((p,j) => p.id !== (m?.id ?? i) && p.racer ? [[p.racer, colors[j]]] : []));
  M.open('racers', { player: Math.max(0, i), takenBy, title: 'Change racer', identity: people.find(p => p.id === (m?.id ?? i))?.tag, current: m?.racer || A.flow.racers[i], memberId:m?.id,
    onChoose: racer => {
      if (privateRoom(A)) O.conn.send(m?.local ? { t: 'local', key: m.local, racer: racer.id } : { t: 'racer', id: racer.id });
      M.back();
    } });
}
export function settingsScreen(M, edit = false) {
  const A = M.app, f = A.flow, last = A.save.data.last;
  const next = M.btn('', () => {
    last.cc = f.cc; last.level = f.level; A.save.write();
    if (edit) return M.back();
    if (A.online?.openingGroup) A.online.exit();
    if (privateRoom(A)) { A.online.startPrivate({ t: 'start' }); return; }
    if (f.cup) A.startCup(f.cup);
    else M.open('tracks');
  }, { cls: 'go' });
  const head = M.header(edit ? 'Race rules' : 'Engine class', cupTitle(f));
  const el = h('div', { class: 'screen-setup' }, head);
  const foot = h('div', { class: 'foot engine-actions' }, !edit && peopleButton(M), next);
  const draw = () => {
    const r = privateRoom(A), people = roomPeople(A).filter(p => p.connected);
    next.querySelector('.btn-label').textContent = edit ? 'Done' : f.cup ? 'Start cup' : 'Choose a track';
    const hint = !edit && r && people.length > 1 && (f.cup ? 'Anyone can start the cup.' :
      multiScreen(r) ? 'Anyone can start the vote.' : 'Anyone can open the track picker.');
    head.querySelector('p').textContent = [translate(cupTitle(f)), translate(hint)].filter(Boolean).join(' · ');
    next.disabled = !edit && !people.length;
    const input = { cc: f.cc, level: f.level, cpus: people.length < 2 || f.cpus !== false, humanCount: people.length };
    const key = JSON.stringify(input);
    if (key === el.dataset.state) return;
    el.dataset.state = key;
    const picker = enginePicker(M, { ...input, onChange: state => {
      f.cc = state.cc; f.level = state.level;
      if (people.length > 1) f.cpus = state.cpus;
      el.dataset.state = JSON.stringify({ ...input, ...state });
      publishSettings(A);
    } });
    const old = el.querySelector('.engine-picker');
    if (old) {
      const index = [...old.querySelectorAll('[data-f]')].indexOf(M.focusEl);
      old.replaceWith(picker);
      if (index >= 0) M.focus(picker.querySelectorAll('[data-f]')[index] || next, false);
    } else el.append(picker, foot);
  };
  draw();
  return { el, onRoom() { draw(); if (!edit) refreshPeople(M, el); } };
}

// Both invited drivers and spectators can follow a local race between laps.
export function waitingStatus(O, room) {
  const { owner, trackId, lap, laps, paused, stage } = room.solo;
  const name = O.nameOf(owner, room);
  if (!room.members.find(m => m.id === owner)?.connected) return translate('Waiting for {name} to reconnect…', { name });
  if (stage === 'results') return translate('{name} is checking the results.', { name });
  const track = translate(TRACK_BY_ID[trackId]?.name);
  const progress = lap && laps && translate('Lap {lap} of {total}', { lap, total: laps });
  if (progress || paused) return [name, track, progress, paused && translate('Paused')].filter(Boolean).join(' · ');
  return translate(track ? '{name} is racing on {track}.' : '{name} is racing.', { name, track });
}

// Room codes use four consonants. Keep local players and their controls in view.
const CODE_LINES = [
  ['Bidding on a vowel.', 'Outbid. Consonants it is.'],
  ['Four letters to go.', 'The fifth got laid off.'],
  ['Trying ROOM.', 'Both O’s sold out.'],
  ['Asking for VIP.', 'One letter short.'],
];

// Activated only by pressing Add players. Keys and pads still work if the server can't be reached.
export function groupScreen(M, { guest = false } = {}) {
  const A = M.app, f = A.flow;
  const head = M.header('Players', ' '), status = h('p', { class: 'pr-note', role: 'status' });
  const invitation = h('div', { class: 'pr-invite panel' }), roster = h('div', { class: 'pr-roster' });
  const viewport = h('div', { class:'pr-viewport' }, roster);
  const body = h('div', { class: 'pr-body' }, viewport, invitation);
  // Passes normally have a fixed size. Compact only if the actual names,
  // controls and screen headings don't fit, including after a rotation.
  const remaining = () => roster.scrollHeight - roster.clientHeight;
  const hintScroll = () => {
    roster.classList.toggle('above', roster.scrollTop > 1);
    roster.classList.toggle('below', remaining() - roster.scrollTop > 1);
  };
  const fit = () => {
    if (!roster.isConnected) return;
    const steps = ['snug', 'strip', 'compact', 'dense', 'fold'];
    const singles = roster.querySelector('.pr-singles');
    singles?.classList.toggle('wide', singles.clientWidth >= 410 && !!singles.querySelector('.pr-pane:nth-child(3)'));
    const details = [...roster.querySelectorAll('.pr-pane small b, .pr-set .away .pr-pane:not(.reconnecting) small')];
    for (const detail of details) detail.classList.remove('fits');
    roster.style.removeProperty('--room-gap');
    const topBefore = roster.scrollTop;
    roster.classList.remove(...steps, 'overflowing');
    // A card can fit vertically only because a long word was broken.
    // Set such a name a little smaller, or try the next arrangement if that would be too small.
    const names = [...roster.querySelectorAll('.pr-pane strong')];
    // Returns the smallest of the changed sizes, or Infinity if every name fits as it is.
    const fitNames = () => {
      for (const n of names) n.style.fontSize = '';
      roster.classList.add('measuring');
      const full = names.map(n => parseFloat(getComputedStyle(n).fontSize));
      let sizes = full;
      // Letters don't shrink exactly in step with their size, so look again after a change.
      for (let pass = 0; pass < 4; pass++) {
        const next = names.map((n, i) => {
          const word = n.getBoundingClientRect().width, space = n.parentElement.getBoundingClientRect().width;
          return word > space + .1 ? Math.floor(sizes[i] * (space - .5) / word * 10) / 10 : sizes[i];
        });
        if (next.every((size, i) => size === sizes[i])) break;
        next.forEach((size, i) => { if (size < full[i]) names[i].style.fontSize = Math.max(9, size) + 'px'; });
        sizes = next;
      }
      roster.classList.remove('measuring');
      return Math.min(...sizes.filter((size, i) => size < full[i]));
    };
    let best = null;
    for (const [i, step] of steps.entries()) {
      const smallest = fitNames();
      if (remaining() <= 1) {
        if (smallest >= 13) { best = null; break; }
        if (!best || smallest > best.smallest) best = { i, smallest };
      }
      roster.classList.add(step);
    }
    // No arrangement suits an extreme name, so take the one that treats it best.
    if (best) roster.classList.remove(...steps.slice(best.i));
    fitNames();
    // Once scrolling is necessary, give the names and faces their space back.
    if (remaining() > 1) {
      roster.classList.remove('dense', 'fold');
      roster.classList.add('overflowing');
      fitNames();
      roster.scrollTop = topBefore;
    } else {
      // Spend leftover height between groups, keeping the cards themselves
      // at their natural size. The number of rows changes with the viewport.
      const rows = new Set([...roster.querySelectorAll('.pr-set .pr-label, .pr-personal')].map(b => b.getBoundingClientRect().top));
      if (rows.size && !roster.classList.contains('fold')) {
        const top = roster.firstElementChild.getBoundingClientRect().top;
        const bottom = Math.max(...[...roster.querySelectorAll('.away, .pr-personal')].map(b => b.getBoundingClientRect().bottom));
        const spare = roster.clientHeight - (bottom - top) - 2 * parseFloat(getComputedStyle(roster).paddingTop);
        roster.style.setProperty('--room-gap', Math.max(0, Math.floor((spare - 2) / rows.size)) + 'px');
      }
    }
    // Measure the actual key binding, character name, and font together.
    // An optional name should never push the input onto a second line.
    const fits = details.filter(detail => {
      const line = detail.parentElement;
      const gap = parseFloat(getComputedStyle(line).columnGap) || 0;
      return detail.previousElementSibling.offsetWidth + detail.offsetWidth + gap + 2 <= line.clientWidth;
    });
    for (const detail of fits) detail.classList.add('fits');
    hintScroll();
  };
  let pendingFit;
  const resize = new ResizeObserver(() => {
    cancelAnimationFrame(pendingFit);
    pendingFit = requestAnimationFrame(fit);
  });
  roster.addEventListener('scroll', hintScroll, {passive:true});
  const requests = h('div', { class: 'pr-requests' });
  const prev = M.stack.at(-1)?.name;
  const changed = () => A.editingPlayers && (A.online?.hasGuests() || A.input.phones?.waiting().length ||
    f.racers.join() !== A.editingPlayers.racers.join() || f.devices.length !== A.editingPlayers.devices.length);
  const nextSetup = 'Next · Engine class';
  const voteFromTracks = () => !guest && prev === 'tracks' && privateRoom(A) && multiScreen(privateRoom(A));
  const done = M.btn(guest ? nextSetup : ({ racers:'Choose racer', setup:'Back to engine class', results:'Back to results', onlineResults:'Back to results' }[prev] || 'Done'),
    () => {
      if (prev === 'pause' && changed()) M.open('lineup');
      else if (guest) M.open('setup');
      else if (voteFromTracks()) A.online.conn.send({ t:'start' });
      else M.back();
    }, { cls: 'go', def: true });
  // Only the next seat needs a join target. Keep it inside the grid so
  // a third driver never stretches across the fourth driver's spot.
  const add = h('button', { class:'pr-open', 'data-f':true, 'data-id':'add', onclick:() => M.open('privateInputs') },
    h('span', { class:'menu-icon', 'aria-hidden':'true', html:
      '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="currentColor"/>' +
      '<path d="M7 12h10M12 7v10" stroke="var(--ink)" stroke-width="3.6" stroke-linecap="round"/></svg>' }),
    h('span', { class:'pr-open-label' }, 'Add a player here'));
  const race = M.btn('Race here', () => {
    const device = firstInput(A);
    if (f.devices.includes(device) || device === 'any') M.open('privateInputs');
    else addInput(M, device);
  }, {cls:'small'});
  // The guest lands here already driving. Keep the two ways out of that
  // default within reach even when several screens fill the roster.
  const screen = M.btn('Change screen', () => M.open('privateScreens'), {cls:'small',command:'screens'});
  const watch = M.btn('Watch only', () => A.online.switchToWatch(), {cls:'small',command:'watchOnly'});
  // While waiting, screen selection is still available inside the player's
  // card. Give the primary action to choosing a racer for the next race.
  const change = M.btn('Change racer', () => chooseMember(M, A.online.mine()), {cls:'go',command:'changeRacer'});
  const leave = M.btn('Leave room', () => M.back(), { cls:'small', back:true, command:'leaveRoom' });
  change.hidden = leave.hidden = true;
  let codeTimer, joke = Math.floor(Math.random() * CODE_LINES.length);
  const getCode = () => {
    if (P.multiplayerRestricted || privateRoom(A)) return;
    retry.hidden = true;
    if (M.focusEl === retry) M.focus(defaultFocus(), false);
    const lines = CODE_LINES[joke++ % CODE_LINES.length];
    status.textContent = 'Getting a room code…';
    clearTimeout(codeTimer);
    codeTimer = setTimeout(() => {
      status.textContent = translate('Room code pending.') + ' ' + translate(lines[0]);
      codeTimer = setTimeout(() => { status.textContent = translate('Room code pending.') + ' ' + translate(lines[1]); }, 3500);
    }, 2800);
    A.goOnline({ addPlayers:el });
  };
  const retry = M.btn('Try again', getCode, { cls:'small' });
  retry.hidden = true;
  const tools = h('div', { class:'pr-tools' }, race, connectButton(M), guest && screen, guest && watch, guest && leave, retry);
  const footer = h('div', { class: 'foot pr-foot' }, done, guest && change);
  const el = h('div', { class: 'private-screen' }, head, requests, body, tools, status, footer);
  let offered = null, nearby, pending, qr;
  const input = A.input, oldPads = input.onPads;
  if (f.devices[0] === 'any') {
    const held = A.editingPlayers && input.lastDevice;
    const initial = held && connectedInputs(A).includes(held) ? held : P.display.handset ? 'touch' : input.phones?.ids()[0] || firstInput(A);
    if (!f.devices.includes(initial)) {
      f.devices[0] = initial;
      if (privateRoom(A)) {
        A.online.localDevices.set('p1', initial);
        A.online.rememberDevices();
      }
    }
  }
  if (!A.editingPlayers && !privateRoom(A) && empty(A)) { f.players = 0; f.racers = []; f.devices = []; }
  const defaultFocus = () => footer.querySelector('button:not([hidden])') || roster.querySelector('button.pr-pane') ||
    tools.querySelector('button:not([hidden])') || head.querySelector('.back');
  const closeOffer = () => { nearby?.close(); pending?.close(); qr?.offWays?.(); nearby = pending = qr = null; };
  const draw = () => {
    const O = A.online, room = privateRoom(A), people = roomPeople(A), watchers = room?.watchers || 0, mine = room && O.mine();
    const here = room ? people.filter(p => p.screen === O.you) : people;
    const away = people.filter(p => !here.includes(p));
    const scores = cupScores(A, room);
    const full = scores && people.length >= Object.keys(scores).length || here.filter(p => !p.reclaimable).length >= 4 || (room?.full ?? people.length >= (room?.capacity || 8));
    const locked = room?.phase === 'results' && room.rules.mode === 'cup';
    const noKart = locked && !room.cupState?.available?.length;
    const target = mine?.screen && mine.screen !== O.you ? labelOf(room, mine) : null;
    const label = mine?.label || 'This device';
    const waiting = guest && !!room?.solo && room.solo.owner !== O.you;
    head.querySelector('h1').textContent = waiting ? 'Next race' : people.length + watchers > 1 ? 'Players' : 'Add players';
    const mode = mine?.displayOnly ? 'Display only' : target ? translate('Controller for {screen}', { screen: screenLabel(target) }) : 'Racing here';
    // When everyone drives on their own screen, the roster itself is
    // the screen list. Keep the split grid for displays with shared seats.
    const singles = room && here.length === 1 && (people.length > 1 || mine?.kind === 'phone') &&
      people.every(p => p.screen === p.id && !p.local) ? h('div', {class:'pr-singles'}) : null;
    const personal = here.length === 1 && !target && !mine?.displayOnly;
    if (!personal && (target || mine?.label)) invitation.style.setProperty('--screen', labelColor(target || label));
    else invitation.style.removeProperty('--screen');
    const hint = singles && people.length > 1 ? translate(people.every(p => p.kind === 'phone') ? '{count} racers on {count} phones' : '{count} racers on {count} screens', { count: people.length })
      : room && guest ? room.rules.cc + 'cc · ' + translate(mode) : room && (people.length >= 8 ? 'Scan to watch' : 'Scan to join or watch');
    const line = head.querySelector('p');
    if (waiting) {
      line.setAttribute('aria-live', 'polite');
      const message = waitingStatus(O, room);
      if (line.textContent !== message) line.textContent = message;
    } else line.textContent = [translate(cupTitle(f)), guest && room && privateRoomName(O, room), translate(hint), watchers && translate('{count} watching', { count: watchers })].filter(Boolean).join(' · ');
    // Watching would disconnect anyone still using this display or its controls.
    const sharing = here.some(p => p.id !== O?.you && !p.reclaimable);
    screen.hidden = !mine || mine.displayOnly || sharing;
    watch.hidden = !mine || sharing || locked;
    watch.querySelector('.btn-label').textContent = waiting ? 'Watch next race' : 'Watch only';
    leave.hidden = !waiting;
    change.hidden = !waiting || !mine || mine.displayOnly;
    done.hidden = waiting;
    if (prev === 'pause') done.querySelector('.btn-label').textContent = changed() ? 'Continue' : 'Done';
    // A device is reserved before the server sends its kart. Don't commit a partial roster.
    const pendingSeat = A.editingPlayers && room && O.localDevices.size !== f.racers.length;
    done.disabled = waiting || pendingSeat || !people.length && !locked;
    race.hidden = !mine?.displayOnly || full || noKart || empty(A);
    add.hidden = full || noKart || !!target || !race.hidden;
    if (!guest && prev === 'racers') done.querySelector('.btn-label').textContent = mine?.displayOnly ? nextSetup : 'Choose racer';
    if (!guest && prev === 'tracks') done.querySelector('.btn-label').textContent = voteFromTracks() ? 'Choose a track' : 'Back to tracks';
    screen.hidden ||= !otherScreenAvailable(room, mine);
    if ((M.focusEl === screen || M.focusEl === watch) && M.focusEl.hidden) M.focus(head.querySelector('.back'), false);
    const focused = M.focusEl && roster.contains(M.focusEl) ? M.focusEl.dataset.id : null;
    const cards = [], remote = h('div', {class:'pr-remote'});
    // Only a shared view needs a label and a screen color. For everyone
    // driving independently, the device type belongs on their own pass.
    const individual = h('div', {class:'pr-personal'});
    const section = (name, members, local, single = false) => {
      const list = singles || (!local && single ? individual : h('div', { class:'pr-panes' + (local ? '' : ' away') }));
      const display = room?.members.find(m => m.id === members[0]?.screen);
      const kind = display?.kind || mine?.kind || roomKind();
      if (!singles && single && local) cards.push(list);
      if (!singles && !single) {
        const cap = h('div', { class:room ? 'pr-label named' : 'pr-label' },
          h('b', {role:'heading', 'aria-level':2}, screenIcon(kind), screenLabel(name)), h('span', {}, translate('{count} of 4', { count: members.filter(p => !p.reclaimable).length })));
        if (room) {
          cap.style.setProperty('--screen', labelColor(name));
          if (local && !target) {
            cap.classList.add('current');
            cap.firstChild.setAttribute('aria-label', translate('{screen} (this screen)', { screen: screenLabel(name) }));
          }
        }
        if (local) cards.push(cap, list);
        else remote.append(h('div', {class:'pr-set'}, cap, list));
      }
      for (const p of members) {
        const i = people.indexOf(p), own = !room || localSeat(O, p), d = room ? O.localDevices.get(keyOf(p)) : f.devices[i];
        const who = own ? binding(A, d === 'any' ? firstInput(A) : d) : p.kind === 'phone' ? 'Phone' : p.kind || 'Controller';
        const face = RACER_BY_ID[p.racer];
        const primary = own || local ? who : single ? deviceName(kind) : null;
        const what = !p.connected ? 'Reconnecting…' : primary
          ? [h('i', {}, single && screenIcon(kind), primary), face && h('b', {}, ' · ' + translate(face.name) + (scores ? ' · ' + translate('{count} pts', { count: scores[p.racer] || 0 }) : ''))] : face?.name;
        const tile = h(own ? 'button' : 'div', { class:'pr-pane', 'data-id':p.id, 'data-f':own, style:`--pc:${colors[i]}`,
          onclick: own ? () => M.open('privatePlayer', { id:p.id, locked }) : null },
          face && h('i', {class:'pr-portrait'}, h('img', { src:face.portrait, alt:'', draggable:'false' }),
            p.tag && h('em', {class:'pr-identity'}, p.tag)),
          h('span', {}, h('strong', {translate:'no'}, p.name), h('small', {}, what)));
        if (!local) {
          tile.title = [p.name, translate(p.connected ? face?.name : 'Reconnecting…')].filter(Boolean).join(' · ');
          if (!p.connected) tile.classList.add('reconnecting');
          else if (!single) tile.lastChild.append(h('em', { class:'pr-display', style:'--screen:' + labelColor(name) }, screenIcon(kind), screenLabel(name)));
        }
        list.append(tile);
      }
      if (local && !singles && !add.hidden) list.append(add);
      else if (local && !members.length) list.append(h('p', { class:'pr-empty' }, translate('Scan to drive on {screen}.', { screen: screenLabel(name) })));
    };
    if (target) {
      if (!guest) cards.push(h('p', {class:'pr-controller'}, translate('Steer here. Watch your kart on {screen}.', { screen: screenLabel(target) })));
      section(target, away.filter(p => p.screen === mine.screen), true);
    } else section(label, here, true, personal);
    for (const id of new Set(away.map(p => p.screen))) {
      if (id === mine?.screen) continue;
      const group = away.filter(p => p.screen === id);
      section(labelOf(room, group[0]), group, false, group.length === 1 && group[0].id === id);
    }
    if (individual.childElementCount) {
      const other = h('div', { class:'pr-label pr-others' },
        h('b', { role:'heading', 'aria-level':2 }, icon('people'), 'On other screens'));
      remote.append(other, individual);
    }
    if (singles) {
      cards.push(singles);
      if (!add.hidden) {
        if (people.length >= 3 && people.length % 2) singles.append(add);
        else cards.push(add);
      }
    } else if (remote.childElementCount) cards.push(remote);
    roster.replaceChildren(...cards);
    if (!room && offered) {
      closeOffer(); offered = null;
      invitation.replaceChildren(); requests.replaceChildren();
    }
    if (room && offered !== room.code) {
      clearTimeout(codeTimer);
      closeOffer(); offered = room.code;
      retry.hidden = true;
      status.textContent = '';
      qr = O.invitation(room);
      Object.assign(qr, O.inviteWays(room.code, qr.share, qr.say));
      nearby = O.near.toggle();
      pending = O.near.requests();
      requests.replaceChildren(pending.el);
      invitation.replaceChildren(qr.qr, h('div', { class: 'pr-code' }, h('strong', {}, room.code), P.form !== 'tv' && qr.share, qr.ways, nearby?.el), qr.big);
    }
    invitation.hidden = !room;
    if (!room && !status.textContent) status.textContent = hasKeyboard() ? 'Press a driving key or a gamepad button to join.' : 'Press a gamepad button to join.';
    fit();
    if (focused || M.focusEl?.hidden && el.contains(M.focusEl)) {
      const previous = [...roster.querySelectorAll('button')].find(b => b.dataset.id === focused && b.offsetParent);
      M.focus(previous || defaultFocus(), false);
    }
  };
  // Editable seats take normal focus. Beyond the last one, the D-pad
  // reads the remaining passes. Never leave a hidden seat armed for A.
  const scrollRoster = action => {
    const down = action === 'down', current = M.focusEl;
    if ((!down && action !== 'up') || !current || remaining() <= 1) return false;
    if ((down ? remaining() - roster.scrollTop : roster.scrollTop) <= 1) return false;
    const last = done.hidden ? change : done;
    const below = tools.querySelector('button:not([hidden]):not(:disabled)') || last;
    if (roster.contains(current)) {
      const rect = current.getBoundingClientRect();
      if ([...roster.querySelectorAll('button')].some(b => {
        if (!b.offsetParent || b.disabled) return false;
        const r = b.getBoundingClientRect();
        return down ? r.top >= rect.bottom : r.bottom <= rect.top;
      })) return false;
      if (down) M.focus(below, false);
    } else if (current !== below && current !== last) return false;
    M._scrollBy(roster, (down ? 1 : -1) * Math.max(40, Math.round(roster.clientHeight * .6)));
    return true;
  };
  const join = d => {
    if (f.devices.includes(d) || OHas(A,d)) return false;
    if (add.hidden && race.hidden) return false;
    addInput(M,d); draw(); return true;
  };
  const pads = () => { oldPads?.(); draw(); };
  return { el, onOpen() {
    if (A.editingPlayers) A.online?.clearNote();
    input.onPads = pads; draw();
    // The roster is built after the menu's usual focus restoration.
    const seat = M.screen.spec?.seat;
    if (seat) {
      M.focus([...roster.querySelectorAll('button')].find(b => b.dataset.id === seat) || defaultFocus(), false);
      delete M.screen.spec.seat;
    }
    resize.observe(viewport);
    document.fonts.ready.then(fit);
    // Asking for the code already tests connectivity. A second health probe
    // used to spend five extra seconds and silently give up when offline.
    if (!f.legacyPhones && hasServer()) getCode();
  }, onRoom:draw, showCode:() => qr?.setBig(true), onError: msg => {
    clearTimeout(codeTimer);
    status.textContent = msg;
    retry.hidden = guest || !!privateRoom(A) || P.multiplayerRestricted;
  },
  joinKey(d, key) {
    if (!input.keyBinds[d]?.gas.includes(key) || (qr && !qr.big.hidden)) return false;
    // Arrow Up and W can both be accelerators. Navigation wins while reading a long list.
    if (/^(Arrow|Key[WASD]$)/.test(key) && (remaining() > 1 || M.focusEl?.closest('.near-requests') || M.lastMove?.to === M.focusEl)) return false;
    return join(d);
  },
  onAction(a, d) {
    if (qr && !qr.big.hidden) {
      if (a === 'confirm' || a === 'back' || a === 'pause') qr.setBig(false);
      return true;
    }
    if (scrollRoster(a)) return true;
    if (['confirm','pause'].includes(a) && d?.startsWith('pad') && join(d)) return true;
    return false;
  }, onBack() {
    if (qr && !qr.big.hidden) { qr.setBig(false); return false; }
    // The solo picker is no longer the right destination after another
    // screen joins. Back mustn't start a timed vote for the whole room.
    if (voteFromTracks()) {
      M.stack.pop();
      if (M.stack.at(-1)?.name !== 'setup') {
        M.open('setup', {}, {replace:true});
        return false;
      }
    }
    if (prev==='racers' && privateRoom(A) && A.online.mine()?.displayOnly) {
      M.stack.pop();
      M.open('setup', {}, { replace:true });
      M.stack.push({name:'privateRoom',params:{guest:true}});
      return false;
    }
    if (guest) { A.online?.exit(); M.reset('main'); return false; }
    if (!f.racers.length && !privateRoom(A)) { f.players=1; f.devices=['any']; f.racers=[A.save.data.last.racer[0]]; }
  }, onClose() {
    const prior = M.stack.at(-1);
    if (prior?.name === 'privateRoom' && roster.contains(M.focusEl)) prior.seat = M.focusEl.dataset.id;
    clearTimeout(codeTimer);
    cancelAnimationFrame(pendingFit); resize.disconnect(); closeOffer(); input.onPads = oldPads;
    // Before a code is visible, exiting this panel keeps the event local.
    // A late snapshot must not replace a seat that is already being edited.
    if (A.online?.waitingForGroup === el || (A.online?.openingGroup && !privateRoom(A))) A.online.exit();
  } };
}

function OHas(A,d) { return !!privateRoom(A) && [...A.online.localDevices.values()].includes(d); }
// Count inputs sent since the last snapshot as occupied. A phone may also
// have taken the last spot while someone was choosing a local control.
function seatUnavailable(A) {
  const r = privateRoom(A), O = A.online;
  const scores = cupScores(A, r);
  if (scores && roomPeople(A).length >= Object.keys(scores).length) return 'All karts are taken.';
  if (!r) return A.flow.devices.length >= 4 ? 'This screen is full.' : '';
  const mine = O.mine(), racers = drivers(r).filter(m => !m.reclaimable);
  if (!mine || !O.conn?.ready) return 'Reconnecting…';
  if (mine.screen !== O.you) return 'Switch to this screen to add a player.';
  if (r.phase === 'results' && r.rules.mode === 'cup' && !r.cupState?.available?.length) return 'All karts are taken.';
  if (mine.displayOnly && O.localDevices.has('p1')) return 'Joining…';
  const pending = [...O.localDevices.keys()].filter(k => !racers.some(m => localSeat(O, m) && keyOf(m) === k)).length;
  const capacity = r.capacity || 8;
  if ((r.full ?? racers.length >= capacity) || (pending && racers.length + pending >= capacity)) return 'All karts are taken.';
  return racers.filter(m => m.screen === O.you).length + pending >= 4 ? 'This screen is full.' : '';
}
export function addInput(M, d, preferred) {
  const A = M.app, O = A.online, f = A.flow, r = privateRoom(A);
  if (f.devices.includes(d) || OHas(A,d) || seatUnavailable(A)) return;
  const people = roomPeople(A);
  const scores = cupScores(A, r);
  const free = x => (!scores || x.id in scores) && (!r?.cupState?.available || r.cupState.available.includes(x.id)) && !people.some(p => p.racer === x.id);
  const saved = RACER_BY_ID[preferred || A.save.data.last.racer[f.devices.length]];
  const id = saved && free(saved) ? saved.id : RACERS.find(free)?.id;
  if (!id) return;
  if (!r) {
    if (f.privateSeats) f.privateSeats.push([0,1,2,3].find(i => !f.privateSeats.includes(i)));
    f.devices.push(d); f.racers.push(id); f.players = f.devices.length;
    // A local join can land after Create was sent but before its first snapshot.
    if (O?.openingGroup) {
      const key = 'p' + f.players;
      O.localDevices.set(key, d);
      if (f.players === 1) O.conn.send({ t:'screen', id:'own', racer:id });
      else addLocalSeat(O, key, id);
    }
    return;
  }
  if (O.mine()?.displayOnly) {
    O.localDevices.set('p1', d); O.conn.send({ t:'screen', id:'own', racer:id }); return;
  }
  const key = ['p2','p3','p4'].find(k => !O.localDevices.has(k));
  if (!key) return;
  if (O.localDevices.get('p1') === 'any') {
    const initial = firstInput(A), fallback = [initial, ...connectedInputs(A)].find(k => k!=='any' && k!==d && !OHas(A,k));
    if (!fallback) return;
    O.localDevices.set('p1',fallback);
  }
  O.localDevices.set(key,d); O.rememberDevices();
  addLocalSeat(O, key, id);
}
// The old button index might now point at Watch or Remove.
export function closePicker(M) {
  const previous = M.stack.at(-1);
  if (previous) delete previous.focusAt;
  M.back();
}
function connectedInputs(A) {
  return [
    ...(hasTouchScreen() && P.display.touchAvailable ? ['touch'] : []),
    ...(hasKeyboard() ? ['kb1','kb2'] : []), ...A.input.pads(), ...(A.input.phones?.ids() || []),
  ];
}
function availableInputs(A) {
  return connectedInputs(A).filter(d => !A.flow.devices.includes(d) && !OHas(A, d));
}
function drivingGuide(A, d, pad) {
  if (d === 'touch') return touchDiagram(A, true);
  const key = a => keyLabel(A.input.keyBinds[d][a][0]);
  const b = pad || { steer:key('left') + ' / ' + key('right'), gas:key('gas'), brake:key('brake'), drift:key('drift'), item:key('item') };
  const rows = [['Steer', b.steer], ['Go', b.gas], ['Brake', b.brake], ['Drift', b.drift], ['Use item', b.item]];
  return h('span', {class:'pr-map'}, rows.map(([label, how]) => h('span', {}, h('kbd', {}, how), label)));
}

function controlCard(M, d, { active = false, def, compact, choose }) {
  const A = M.app, phone = d.startsWith('phone'), keyboard = d.startsWith('kb');
  const kind = phone ? 'phone' : keyboard ? 'keyboard' : d === 'touch' ? 'touch' : 'pad';
  const label = translate(binding(A, d)), name = phone && A.input.phones?.nameOf(d);
  const pad = kind === 'pad' && padGuide(A.input, Number(d.slice(3)));
  const art = pad && padPicture(pad.family, A.input.padBinds.accelerate[0]);
  const card = h('button', {class:'card', 'data-f':true, 'data-device':d, 'data-default':def,
    'aria-label':name ? label + ' ' + name : label, onclick:() => active ? M.back() : choose(d)});
  if (compact) {
    const detail = translate(pad ? pad.name : keyboard ? 'Keyboard' : phone ? 'Paired phone' : 'On screen');
    const copy = h('span', {class:'pr-input-copy'}, h('b', {translate:'no'}, name || label), h('span', {}, detail));
    card.append(art || icon(kind), copy);
    if (pad) card.append(h('kbd', {class:'pr-confirm'}, pad.confirm));
    card.setAttribute('aria-description', pad ? detail + ' · ' + translate('Press {button}', { button: translate(pad.confirm) }) : detail);
  } else {
    const guide = phone ? h('span', {class:'pr-phone-name', translate:'no'}, name || translate('Paired phone')) : drivingGuide(A, d, pad);
    guide.id = 'guide-' + d;
    card.setAttribute('aria-describedby', guide.id);
    card.append(h('span', {class:'pr-input-title'}, icon(kind), label));
    if (art) card.append(art);
    card.append(guide);
  }
  selected(card, active);
  const configure = !phone && h('button', {class:'chip pr-configure', 'data-f':true, 'data-configure':d,
    'aria-label':translate('Configure {device}', { device: label }), onclick:() => {
      if (d === 'touch') M.open('gasPedal');
      else if (keyboard) M.open('keyboard', {layout:d});
      else M.open('pad', {device:d});
    }}, icon('edit'), !compact && 'Configure');
  return h('div', {class:'pr-input'}, card, configure);
}

function followInputs(M, draw) {
  const el = M.screen.el, refresh = () => { if (el.isConnected) draw(); };
  const off = M._onHeld(refresh), phones = M.app.input.phones, before = phones?.onChange;
  const changed = () => { before?.(phones); refresh(); };
  if (phones) phones.onChange = changed;
  return () => {
    off();
    if (phones?.onChange === changed) phones.onChange = before;
  };
}

export function inputScreen(M, { change } = {}) {
  const A = M.app, changing = change != null;
  const key = typeof change === 'number' ? 'p' + (change + 1) : change;
  const taken = d => !availableInputs(A).includes(d);
  const blocked = () => !changing && seatUnavailable(A);
  const choose = d => {
    const O = A.online, r = privateRoom(A);
    if (taken(d) || blocked()) return draw();
    if (changing) {
      if (r) {
        if (!drivers(r).some(m => localSeat(O,m) && keyOf(m) === key)) return M.back();
        const nickname = input => localNickname(O, key, input);
        const previous = nickname(O.localDevices.get(key)), next = nickname(d);
        O.localDevices.set(key,d); O.rememberDevices(); syncLocal(O,r,false);
        if (next !== previous) O.renameSeat(key, next);
      } else if (typeof change === 'number') {
        A.flow.devices[change] = d;
        if (O?.openingGroup) O.localDevices.set(key,d);
      }
      A.rebindPlayer(r ? Number(key.slice(1)) - 1 : A.flow.privateSeats?.[change] ?? change, d);
    } else addInput(M,d);
    M.back();
  };
  const head = M.header(changing ? 'Change controls' : 'Join here', ' ');
  const options = h('div', { class:changing ? 'pr-inputs' : 'panel pr-options' });
  const el = h('div', { class:'private-screen' }, head, options);
  let card, stop;
  const draw = () => {
    const reason = blocked();
    const free = reason ? [] : availableInputs(A);
    if (changing) {
      if (!free.length) { if (el.isConnected) closePicker(M); return; }
      const current = privateRoom(A) ? A.online.localDevices.get(key) : A.flow.devices[change];
      const focused = options.contains(M.focusEl) && M.focusEl.dataset;
      const active = connectedInputs(A).includes(current);
      const compact = free.length + Number(active) > 2;
      head.querySelector('p').textContent = compact && free.some(d => d.startsWith('pad'))
        ? 'Pick one or press the button shown.' : 'How do you want to drive?';
      const cards = free.map(d => controlCard(M, d, { def:d === free[0], compact, choose }));
      if (compact) options.replaceChildren(h('div', { class:'pr-spares' }, cards));
      else options.replaceChildren(...cards);
      if (active) options.prepend(controlCard(M, current, {active:true}));
      if (focused) {
        const attr = focused.configure ? 'configure' : 'device';
        M.focus([...options.querySelectorAll('[data-f]')].find(b => b.dataset[attr] === focused[attr]) ||
          options.querySelector('[data-default]'), false);
      }
      return;
    }
    const connect = !reason && connectButton(M), invite = !reason && privateRoom(A);
    const pair = !reason && A.editingPlayers && A.canAddPhone() && M.btn('Pair phone controller', () => M.open('phones', {}, {replace:true}));
    head.querySelector('p').textContent = reason || (free.length ? 'Pick your controls or press confirm on a gamepad.'
      : invite ? 'Use a gamepad or scan with another device.' : 'Connect a gamepad and press confirm.');
    options.classList.toggle('ol-code-card', !!invite && !free.length && !pair);
    if (invite && !free.length && !pair) {
      card ??= A.online.invitation(invite);
      const code = h('div', {class:'ol-code', 'aria-label':translate('Room code {code}', { code: invite.code.split('').join(' ') })}, invite.code);
      options.replaceChildren(card.qr, h('div', {class:'ol-code-side'}, code, connect || (P.form !== 'tv' && card.share)), card.big);
    } else {
      card = null;
      const buttons = free.map(d => M.btn(binding(A,d), () => choose(d)));
      if (pair) buttons.push(pair);
      if (connect) buttons.push(connect);
      if (invite) buttons.push(M.btn('Show room code', () => { M.back(); M.screen?.showCode?.(); }));
      else if (!free.length) buttons.push(M.btn('Back to players', () => M.back(), {cls:'go'}));
      options.replaceChildren(...buttons);
    }
    if (M.screen?.el === el && !M.focusEl?.isConnected) {
      const buttons = [...options.querySelectorAll('[data-f]')];
      M.focus(buttons.find(b => b.textContent === M.focusEl?.textContent) || buttons[0], false);
    }
  };
  draw();
  return { el, onOpen() {
      if (changing && !options.childElementCount) return closePicker(M);
      stop = followInputs(M, draw);
    },
    onBack() { if (card && !card.big.hidden) { card.setBig(false); return false; } },
    onClose() { stop?.(); }, onRoom:draw,
    // On Change controls, Up and W navigate the cards even when they are
    // another driver's gas keys. A fresh pad can still confirm straight away.
    joinKey(d,key) { if (changing || !A.input.keyBinds[d]?.gas.includes(key) || taken(d)) return false; choose(d); return true; },
    onAction(a,d) {
      // A spare pad claims itself on any device row. Configure and Back keep normal focus behavior.
      if (changing && !M.focusEl?.hasAttribute('data-device')) return false;
      if (d?.startsWith('pad') && a === 'confirm' && !taken(d) && !blocked()) {
        choose(d); return true;
      }
    } };
}
export function privateNameScreen(M, { seat = 0, key, tag } = {}) {
  const A = M.app, O = A.online, room = privateRoom(A);
  const index = A.flow.privateSeats?.[seat] ?? seat;
  const members = roomPeople(A);
  const person = room ? members.find(p => localSeat(O,p) && (key ? p.local === key : p.id === O.you)) : members[seat];
  const racer = RACER_BY_ID[person?.racer];
  const row = h('div', { class:'panel pr-edit-name', style:'--pc:' + colors[members.indexOf(person)] });
  const editor = roomName(M, { row, save:A.save, seat:index, read:() => roomNickname(A.save,index),
    onDone:() => { if (row.isConnected) M.back(); }, send(name) {
    if (P.communicationRestricted || !room || room.code !== privateRoom(A)?.code) return;
    O.renameSeat(key || 'p1', name);
  } });
  row.append(h('div', {class:'pr-edit-driver'}, racer && h('img', {src:racer.portrait, alt:''}),
    h('span', {}, h('strong', {}, racer?.name || 'Racer'), h('small', {}, 'Name for private races'))), editor.el, editor.btn);
  const heading = tag && tag !== 'You' ? translate('Player {number}’s name', { number: tag.slice(1) }) : 'Your name';
  const el = h('div', { class:'private-screen' }, M.header(heading, room ? translate('Room {code}', { code: room.code }) : cupTitle(A.flow)),
    row, M.btn('Back to player', () => M.back(), { cls:'go pr-back-player' }));
  return { el, onOpen() { editor.draw(handleName(lineup(A)[seat])); editor.btn.click(); }, onClose:editor.done };
}

export function playerScreen(M, {id,locked}) {
  const A = M.app, f = A.flow, O = A.online, r = privateRoom(A);
  let p = roomPeople(A).find(x => x.id === id);
  if (!p) return { el:h('div'), onOpen:()=>M.back() };
  const main = r ? id===O.you : id===0, local = r ? keyOf(p) : id;
  const remove = () => {
    if (r) {
      if (main && !canDisplay()) return;
      if (!main) { O.localDevices.delete(local); O.rememberDevices(); }
      O.conn.send(main ? { t:'screen', id:'display', kind:roomKind() } : { t:'local', key:local, remove:true });
    } else {
      f.privateSeats ||= f.devices.map((_,i) => i);
      f.devices.splice(id,1); f.racers.splice(id,1); f.handles?.splice(id,1);
      f.privateSeats.splice(id,1); f.players = f.racers.length;
    }
    M.back();
  };
  const seat = r ? Number(local.slice(1)) - 1 : id;
  const head = M.header(p.name, [translate(p.tag), translate(cupTitle(f))].filter(Boolean).join(' · '));
  head.querySelector('h1').setAttribute('translate', 'no');
  const actions = h('div', {class:'pr-actions'});
  const el = h('div', {class:'private-screen'}, head, actions);
  const portrait = h('img', {alt:'', draggable:'false'});
  const fixed = A.editingPlayers && A.gp && A.editingPlayers.racers.includes(p.racer);
  const racer = locked || fixed ? h('div', {class:'pr-driver'}, h('strong')) :
    M.btn('Change racer', () => chooseMember(M, p, id), {cls:'pr-driver', def:true, command:'changeRacer', sub:' '});
  const title = racer.querySelector(locked || fixed ? 'strong' : '.btn-sub');
  racer.prepend(portrait);
  const rename = M.btn('Change name', () => M.open('privateName', {seat, key:r && !main ? local : null, tag:p.tag}),
    {cls:'c1', icon:icon('edit'), command:'roomName'});
  const controls = M.btn('Change controls', () => M.open('privateInputs', {change:local}),
    {cls:'c3', icon:icon('wheel'), sub:' ', command:'changeControls'});
  const screen = M.btn('Change screen', () => M.open('privateScreens'),
    {cls:'go', icon:icon('display'), sub:' ', command:'screens'});
  const watch = M.btn('Watch instead', () => O.switchToWatch(), {icon:icon('watch'), command:'watchOnly'});
  const leave = main && r
    ? M.btn('Use as display only', remove, {icon:icon('tv'), sub:'Show your friends’ karts here'})
    : M.btn('Remove player', remove, {icon:icon('remove'), cls:'danger'});
  const draw = () => {
    const room = privateRoom(A), members = roomPeople(A);
    p = members.find(x => x.id === id);
    if (!p) { if (el.isConnected) M.back(); return; }
    const face = RACER_BY_ID[p.racer];
    head.querySelector('h1').textContent = p.name;
    head.querySelector('p').textContent = [translate(p.tag), translate(cupTitle(f))].filter(Boolean).join(' · ');
    portrait.hidden = !face;
    if (face) portrait.src = face.portrait;
    title.textContent = face?.name || 'Racer';
    racer.style.setProperty('--pc', colors[members.indexOf(p)]);
    const d = room ? O.localDevices.get(local) : f.devices[seat];
    controls.querySelector('.btn-sub').textContent = binding(A, d === 'any' ? firstInput(A) : d);
    const target = room && p.screen !== id && room.members.find(m => m.id === p.screen);
    screen.querySelector('.btn-sub').textContent = target ? screenLabel(labelOf(room, p)) : 'This device';
    screen.querySelector('.btn-ico').replaceChildren(screenIcon(target?.kind || roomKind()));
    const choices = [
      !P.communicationRestricted && !A.input.phones?.nameOf(d) && rename,
      availableInputs(A).length && controls,
      !A.editingPlayers && main && canChangeScreen(room, id) && screen,
      !A.editingPlayers && room && main && !locked && !sharingScreen(room, id) && watch,
      !(A.editingPlayers && main) && !locked && (room ? !main || canDisplay() : f.players > 1) && leave,
    ].filter(Boolean);
    const compact = choices.length >= 4 || locked;
    screen.classList.toggle('go', compact);
    screen.classList.toggle('c3', !compact && !choices.includes(controls));
    racer.classList.toggle('go', !compact);
    actions.classList.toggle('compact', compact);
    const tiles = [racer, ...choices];
    if (actions.childElementCount === tiles.length && tiles.every((b,i) => actions.children[i] === b)) return;
    const focused = actions.contains(M.focusEl) && M.focusEl;
    if (focused) M.focus(null, false);
    actions.replaceChildren(...tiles);
    if (focused) M.focus(tiles.includes(focused) ? focused : actions.querySelector('button') || head.querySelector('.back'), false);
  };
  draw();
  let stop;
  return {el, onRoom:draw, onLayout:draw, onOpen() { stop = followInputs(M, draw); }, onClose() { stop?.(); }};
}
