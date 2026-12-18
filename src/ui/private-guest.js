/* A private invitation joins the room directly. The screen picker changes an existing seat. */
import { h, icon } from './menus.js';
import { RACER_BY_ID } from '../content/racers.js';
import { privateRoomName } from '../game/local-names.js';
import { labelColor } from './players.js';
import { drivers, driverTag, roomNickname, roomKind, screenIcon, localSeat, peopleButton, chooseMember, refreshPeople, multiScreen } from './private.js';
import { hasKeyboard, hasTouchScreen } from '../platform/device.js';
import { handleName } from '../content/handles.js';
import P from '../platform/platform.js';

const displayLabel = m => m.label || 'Shared screen';
const memberName = m => !P.communicationRestricted && m.name || handleName(m.handle);
const natural = new Intl.ListFormat('en-US', {type:'conjunction', style:'long'});
const offered = (r, me) => r.members.filter(m => m.connected && !m.local && m.screen === m.id && m.id !== me);
const onScreen = (r, target, me) => drivers(r).filter(m => m.id !== me && !m.reclaimable && m.screen === target);
const description = (r, m, me, personal) => {
  const friends = onScreen(r, m.id, me).map(memberName);
  const who = P.form === 'phone' ? 'phone' : P.form === 'tablet' ? 'tablet' : 'device';
  if (friends.length >= 4) return 'All four spots are taken.';
  if (personal) return `Use your ${who} as a controller. Share the screen with ${friends[0]}.`;
  return `Use your ${who} as a controller. ` + (friends.length
    ? `Share ${displayLabel(m)} with ${natural.format(friends)}.` : `See your kart on ${displayLabel(m)}.`);
};
const following = (r, me) => r.members.some(m => m.id !== me && !m.reclaimable && m.screen === me);
export const noSeat = r => (r.full ?? drivers(r).length >= (r.capacity || 8)) || r.cupState?.available?.length === 0;

// The server resolves a taken racer to a free one, including a continuing kart between cup races.
export function directSeat(O, r, hint) {
  const returning = r.members.some(m => m.id === O.you);
  // A late invitation is still a request to drive. The server checks capacity
  // at the finish, when even a full grid may have room. Reconnects keep their seat.
  const queue = !returning && r.phase === 'race';
  const kind = roomKind(), { input, save } = O.app;
  const displayOnly = kind === 'TV' && !hasKeyboard() && (!hasTouchScreen() || P.display.using === 'external') &&
    !input.pads().length && !input.phones?.ids().length;
  if (!returning && !queue && !displayOnly && noSeat(r)) return null;
  // Only a QR carries the originating display. A spectator taking a seat drives here.
  const target = hint && kind === 'phone' && !O.room?.watching &&
    offered(r, O.you).find(m => (m.screenHint || m.label) === hint && (m.kind !== 'phone' || m.displayOnly) && onScreen(r, m.id, O.you).length < 4);
  return { t: queue ? 'watch' : 'join', wait: true, queue: queue || undefined, code: r.code, kind, screen: target?.id || 'own', displayOnly,
    name: roomNickname(save) || undefined, racer: displayOnly ? undefined : save.data.last.racer[0] };
}

export function screenChoices(O) {
  const M=O.menus, r=O.room, me=O.you;
  const select = id => { O.conn.send({t:'screen',id}); M.back(); };
  const head=M.header('Choose a screen','Room ' + r.code), box=h('div',{class:'panel pr-picker'});
  const make = (id, kind, title, desc, disabled=false, accent=null) => {
    const b=M.btn(title,()=>select(id),{sub:desc,icon:screenIcon(kind),def:id==='own'});
    if (accent) b.style.setProperty('--screen', labelColor(accent));
    b.dataset.screen = id;
    b.disabled=disabled; box.append(b);
    return b;
  };
  const draw = r => {
    const title = privateRoomName(O, r);
    head.querySelector('p').textContent = (title ? title + ' · ' : 'Room ') + r.code;
    const focused = box.contains(M.focusEl) && M.focusEl.dataset.screen;
    box.replaceChildren();
    const own = make('own',roomKind(),'This device','Drive and see your kart here.');
    const displays = offered(r,me);
    for (const m of displays) {
      const n=onScreen(r,m.id).length;
      const current = r.members.some(p => p.id === me && p.screen === m.id);
      const locked=following(r,me);
      const personal = !m.displayOnly && n === 1;
      const duplicate = personal && displays.some(other => other !== m && other.kind === m.kind && memberName(other) === memberName(m));
      const name = duplicate ? RACER_BY_ID[m.racer]?.name || memberName(m) : memberName(m);
      const title = personal ? name + '’s ' + (m.kind || 'screen') : m.label + ' · ' + n + ' of 4';
      const desc = locked ? 'Others are still using your screen.' :
        description(r, m, me, personal);
      make(m.id, m.kind, title, desc, (!current && n>=4)||locked, personal ? null : m.label);
    }
    if (focused) M.focus([...box.children].find(b => b.dataset.screen === focused && !b.disabled) || own, false);
  };
  draw(r);
  return {el:h('div',{class:'pr-guest'},head,box), onRoom:draw,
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
        : players.length + ' racers';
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
    const count = (active.length - pending.length) + ' of ' + active.length + ' picked';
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
      const who = tag === 'You' ? 'Your pick' : tag + ' picks';
      if (beep) return tag === 'You' ? 'Pick a track!' : tag + ', pick a track!';
      return [who, RACER_BY_ID[turn.racer]?.name, count].filter(Boolean).join(' · ');
    }
    show(true);
    if (previous !== r) {
      previous = r;
      players = pending.map(m => O.nameOf(m.id, r));
      faces.replaceChildren(...pending.map((m,i) => h('img', {src:RACER_BY_ID[m.racer]?.portrait,
        alt:players[i], title:players[i], style:'--pc:' + O.colorOf(m.id, r)})));
      names.title = natural.format(players);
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
