/* A private invitation joins the room directly. The screen picker changes an existing seat. */
import { locale, t, screenLabel, screenDevice } from '../i18n/index.js';
import { h, icon, selected } from './menus.js';
import { RACER_BY_ID } from '../content/racers.js';
import { privateRoomName } from '../game/local-names.js';
import { labelColor } from './players.js';
import { offered, onScreen, canChangeScreen, closePicker, drivers, driverTag, roomNickname, roomKind, screenIcon, localSeat, peopleButton, chooseMember, refreshPeople, multiScreen } from './private.js';
import { hasKeyboard, hasTouchScreen } from '../platform/device.js';
import { handleName } from '../i18n/handles.js';
import P from '../platform/platform.js';

const displayLabel = m => screenLabel(m.label) || 'Shared screen';
const memberName = m => !P.communicationRestricted && m.name || handleName(m.handle);
export const noSeat = r => (r.full ?? drivers(r).length >= (r.capacity || 8)) || r.cupState?.available?.length === 0;

// The server resolves a taken racer to a free one, including a continuing kart between cup races.
export function directSeat(O, r, hint) {
  const returning = r.members.some(m => m.id === O.you);
  // A late invitation is still a request to drive. The server checks capacity
  // at the finish, when even a full grid may have room. Reconnects keep their seat.
  const queue = !returning && r.phase === 'race';
  const kind = roomKind(), { input, save } = O.app;
  const displayOnly = kind === 'TV' && !hasKeyboard() && (!hasTouchScreen() || !P.display.touchAvailable) &&
    !input.pads().length && !input.phones?.ids().length;
  if (!returning && !queue && !displayOnly && noSeat(r)) return null;
  // Only a QR carries the originating display. A spectator taking a seat drives here.
  const target = hint && kind === 'phone' && !O.room?.watching &&
    offered(r, O.you).find(m => (m.screenHint || m.label) === hint && (m.kind !== 'phone' || m.displayOnly) && onScreen(r, m.id, O.you).length < 4);
  return { t: queue ? 'watch' : 'join', wait: true, queue: queue || undefined, code: r.code, kind, screen: target?.id || 'own', displayOnly,
    name: roomNickname(save) || undefined, racer: displayOnly ? undefined : save.data.last.racer[0] };
}

export function screenChoices(O) {
  const M = O.menus, me = O.you;
  const head = M.header('Choose a screen', ' '), box = h('div', {class:'pr-picker pr-choices'});
  const el = h('div', {class:'private-screen'}, head, box);
  const draw = r => {
    if (!canChangeScreen(r, me)) { if (el.isConnected) closePicker(M); return; }
    const title = privateRoomName(O, r);
    head.querySelector('p').textContent = (title ? title + ' · ' + r.code : t('Room {code}', { code: r.code })) + ' ' + t('· Keep steering here.');
    const focused = box.contains(M.focusEl) && M.focusEl.dataset.screen;
    const mine = r.members.find(m => m.id === me);
    const displays = offered(r, me);
    const buttons = [mine, ...displays].map(m => {
      const own = m === mine, id = own ? 'own' : m.id, current = mine.screen === m.id;
      const seats = onScreen(r, m.id), full = seats.length >= 4 && !current;
      const personal = !m.displayOnly && seats.length === 1;
      const duplicate = personal && displays.some(other => other !== m && other.kind === m.kind && memberName(other) === memberName(m));
      const name = duplicate ? RACER_BY_ID[m.racer]?.name || memberName(m) : memberName(m);
      const label = own ? 'This device' : personal ? t('{name}’s {device}', { name, device: screenDevice(m.kind || 'screen') }) : displayLabel(m);
      const desc = current ? 'Your screen' : own ? 'See your kart here' : full ? 'Full' :
        seats.length ? 'Split screen' : 'Show your kart here';
      const labelEl = h('span', {class:'btn-label'}, h('span', {class:'btn-ico'}, screenIcon(own ? roomKind() : m.kind)), label);
      const b = h('button', {class:'card', 'data-f':true, 'data-default':current, 'data-screen':id, onclick() {
        if (!current) O.conn.send({t:'screen', id});
        M.back();
      }}, labelEl, h('span', {class:'btn-sub'}, desc));
      selected(b, current);
      if (!own && !personal) b.style.setProperty('--screen', labelColor(m.label));
      b.disabled = full;
      // Preview the resulting split, in the same room order as the race.
      const views = own ? [mine] : r.members.filter(p => seats.includes(p) || (!full && p === mine));
      const preview = h('span', {class:'pr-views'});
      for (const seat of views) {
        const racer = RACER_BY_ID[seat.racer];
        preview.append(h('span', {class:seat === mine ? 'mine' : ''},
          racer && h('img', {src:racer.portrait, alt:seat === mine ? 'You' : memberName(seat), draggable:'false'})));
      }
      b.prepend(preview);
      if (!own && !personal) labelEl.append(h('small', {}, ' · ' + t('{count} of 4', { count: seats.length })));
      return b;
    });
    box.replaceChildren(...buttons);
    if (focused) M.focus(buttons.find(b => b.dataset.screen === focused && !b.disabled) || buttons[0], false);
  };
  draw(O.room);
  return {el, onRoom:draw, onOpen() { if (!box.childElementCount) closePicker(M); },
    onError:msg=>{head.querySelector('p').textContent=msg;}};
}

export function privateFinish(O, container, leave, next) {
  const M=O.menus;
  const replay=M.btn('Replay track',()=>O.startPrivate({t:'ready',replay:true}));
  const racer=M.btn('Change racer',()=>{
    const local=drivers(O.room).filter(m=>localSeat(O,m));
    if(local.length===1) chooseMember(M,local[0]);
    else M.open('privateRoom');
  });
  const rules=M.btn('Race rules',()=>M.open('setup',{edit:true}));
  const footer=container.querySelector('.foot');
  footer.className='foot pr-results';
  footer.replaceChildren(next,peopleButton(M),replay,racer,rules,leave);
  return r=>{
    const cup=r.rules.mode==='cup';
    replay.hidden=cup||multiScreen(r);
    racer.hidden=cup||!drivers(r).some(m=>localSeat(O,m));
    rules.hidden=cup;
    refreshPeople(M,footer);
  };
}

// Keep the photos and portrait dots on screen through the draw. Once this
// device is finished, show just the people who still have a turn.
export function voteProgress(O, grid, heading) {
  const M = O.menus, title = heading.textContent;
  const faces = h('span', { class:'pr-picking' }), names = h('strong');
  const honk = M.btn('Honk', () => {
    if (!honk.disabled && !honk.hidden) O.conn.send({t:'honk'});
  }, { cls:'small share pr-honk', icon:icon('sound') });
  const el = h('div', { class:'pr-ballots', hidden:true }, faces,
    h('span', {class:'pr-who', 'aria-live':'polite'}, h('small', {}, 'Still picking'), names), honk);
  let previous, beepUntil = 0, heard = O.room.honks || 0;
  // Keep every portrait. Fit whole names beside them, leaving room for
  // a count when the last few names would run under the horn.
  let players = [];
  const fitNames = () => {
    if (!names.clientWidth || !players.length) return;
    names.textContent = names.title;
    if (players.length === 1) return;
    for (let n = players.length - 1; n >= 0 && names.scrollWidth > names.clientWidth; n--) {
      names.textContent = n ? players.slice(0,n).join(', ') + ' +' + (players.length - n)
        : t('{count} racers', { count: players.length });
    }
  };
  const size = new ResizeObserver(fitNames);
  size.observe(names);
  const show = (waiting, beep = false) => {
    if (el.hidden === waiting) {
      grid.inert = waiting;
      grid.classList.toggle('pr-locked', waiting);
      el.hidden = !waiting;
    }
    const label = beep ? 'Beep beep!' : waiting ? 'Track picks' : title;
    if (heading.textContent !== label) heading.textContent = label;
    heading.classList.toggle('pr-beep', beep);
  };
  const update = (r, turn, left) => {
    const active = drivers(r).filter(m => m.connected);
    const pending = active.filter(m => !m.track);
    const count = t('{count} of {total} picked', { count: active.length - pending.length, total: active.length });
    const beepNow = (r.honks || 0) > heard;
    heard = r.honks || 0;
    if (!pending.length) { show(false); return 'Drawing a track…'; }
    if (turn && !turn.track) {
      if (beepNow) {
        beepUntil = performance.now() + 2600;
        O.app.audio?.ui('honk');
      }
      const beep = performance.now() < beepUntil;
      show(false, beep);
      const tag = driverTag(O, r, turn);
      const who = tag === 'You' ? t('Your pick') : t('{player} picks', { player: tag });
      if (beep) return tag === 'You' ? t('Pick a track!') : t('{player}, pick a track!', { player: tag });
      return [who, t(RACER_BY_ID[turn.racer]?.name), count].filter(Boolean).join(' · ');
    }
    show(true);
    if (previous !== r) {
      previous = r;
      players = pending.map(m => O.nameOf(m.id, r));
      faces.replaceChildren(...pending.map((m,i) => h('img', {src:RACER_BY_ID[m.racer]?.portrait,
        alt:players[i], title:players[i], style:'--pc:' + O.colorOf(m.id, r)})));
      names.title = new Intl.ListFormat(locale).format(players);
      names.setAttribute('aria-label', names.title);
      names.classList.toggle('single', players.length === 1);
      fitNames();
    }
    const readyAt = O.mine(r)?.honkAt;
    const now = O.now(), resting = readyAt > now && readyAt > r.honkAt;
    honk.hidden = r.watching || readyAt == null;
    honk.disabled = honk.hidden || !(left > 0) || now < readyAt;
    const label = resting ? 'Honked!' : 'Honk';
    if (honk.querySelector('.btn-label').textContent !== label) honk.querySelector('.btn-label').textContent = label;
    honk.title = resting ? 'Reminder sent' : 'Remind friends to pick a track';
    if (grid.contains(M.focusEl)) M.focus(null, false);
    if (!honk.disabled && !M.focusEl && el.isConnected) M.focus(honk, false);
    return count;
  };
  return { el, update, close:() => { size.disconnect(); show(false); } };
}
