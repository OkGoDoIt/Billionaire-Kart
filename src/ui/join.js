import { t as translate, locale } from '../i18n/index.js';
/* Who is in: the Join screen where phones can play too (App.canPair). It shows the code to scan and four seats, and
   fills them as phones join and as players press a button on a controller or a driving key. Offline it also lets touch
   players resume a cup. For controllers and keys alone the menus keep their own join list (Menus.s_join).
   The players are kept in app.flow as they come, devices and racers side by side, so a phone can say who it is at once
   (src/pad/screen.js). Phones pick their racer on the phone; everyone else picks here, after Start. */
import { seatName } from '../game/local-names.js';
import { RACERS, RACER_BY_ID } from '../content/racers.js';
import { keyName } from '../core/keyboard.js';
import { hasKeyboard, hasTouchScreen } from '../platform/device.js';
import P from '../platform/platform.js';
import { connectButton } from './phone-rows.js';
import { KINDS } from './symbols.js';

const kindOf = d => KINDS[d === 'touch' || d.startsWith('phone') ? 'phone' : d.startsWith('pad') ? 'pad' : 'kb'];
const hex = n => '#' + n.toString(16).padStart(6, '0');

function codeCard(M, h) {
  const letters = h('div', { class: 'pj-letters' });
  const qr = h('button', { class: 'pj-qr', 'data-f': true, disabled: true, 'aria-label': 'Show the QR code bigger',
    onclick: () => M.showQr(qr.innerHTML, letters.textContent) });
  const el = h('div', { class: 'panel pj-code', hidden: true }, qr, letters);
  let url;
  function show(p) {
    el.hidden = !p;
    const next = p?.url;
    if (url === next) return;
    url = next;
    M.cover?.close();
    qr.disabled = true;
    qr.replaceChildren();
    if (!url) return;
    letters.textContent = p.code;
    p.qr().then(svg => {
      if (next !== url || !svg) return;
      qr.innerHTML = svg; qr.disabled = false;
    });
  }
  return { el, show };
}

// Pair a controller before picking a mode. A single player uses the normal racer picker on this screen.
export function pairScreen(M, h) {
  const A = M.app, head = M.header('Pair a phone as a controller', 'Connecting…'), code = codeCard(M, h);
  const el = h('div', {}, head, code.el), say = head.querySelector('p');
  head.classList.add('pj-pair'); code.el.classList.add('pj-single');
  const sync = p => {
    if (M.screen?.el !== el) return;
    if (p.ids().length) {
      p.seat(p.ids()[0]).chosen = true;
      A.flow = { players: 1, devices: ['any'] };
      A.audio?.ui('select'); M.reset('main'); return;
    }
    p.show(p.link === 'on'); code.show(p.link === 'on' && p);
    say.textContent = p.link === 'on' ? 'Scan with your camera or enter the code in Join a race.' :
      p.link === 'opening' ? 'Connecting…' : 'Can’t connect. Check your connection.';
  };
  return { el, onOpen() {
    A.openPhones().then(p => {
      if (M.screen?.el !== el) { if (!p.onChange && !p.ids().length) p.close(); return; }
      p.limit(1); p.onChange = sync; sync(p);
    }).catch(() => { say.textContent = 'Can’t connect. Try again.'; });
  }, onClose() {
    leavePhones(A);
  } };
}

/** The code to scan, and the seats beside it: `.code(phones, on)` draws the one, `.seats([seat])` the other. A seat is
    { racer, device, name } with somebody in it, { note } that is open, or { name, note } that waits for somebody. */
function table(M, h, colors, full = 4) {
  const code = codeCard(M, h);
  const seats = h('div', { class: 'pj-seats' }), el = h('div', { class: 'pj' }, code.el, seats);
  const long = name => (name.length > 9 ? ' long' : '');
  return {
    el,
    code(p, on) {
      const url = on && p?.link === 'on' ? p.url : null;
      p?.show(!!url); code.show(url && p);
      return !!url;
    },
    seats(list) {
      const n = list.filter(s => s.racer).length;
      el.classList.toggle('full', n === full); el.classList.toggle('alone', n < full && code.el.hidden); el.classList.toggle('two', list.length < 3); el.style.setProperty('--n', list.length);
      seats.replaceChildren(...list.map((s, i) => {
        const r = RACER_BY_ID[s.racer], name = s.name || r?.name;
        return r
          ? h(s.edit ? 'button' : 'div', { class: 'pj-seat in', ...(s.edit && { 'data-f': true, 'aria-label': translate('Change Player {number} name, {name}', { number: i + 1, name }), onclick: s.edit }), style: `--pc:${colors[i]}` }, h('img', { src: r.portrait, alt: '', style: `--rc:${hex(r.color)}`, draggable: 'false' }), h('b', { class: 'pj-n' }, `P${i + 1}`), h('span', { class: 'pj-kind', html: kindOf(s.device) }), h('b', { class: 'pj-name' + long(name) }, s.pencil, name))
          : h('div', { class: 'pj-seat' + (s.next ? ' next' : '') }, h('b', { class: 'pj-n' }, `P${i + 1}`), s.name && h('b', { class: 'pj-name' + long(s.name) }, s.name), h('span', {}, s.note));
      }));
      for (const b of seats.querySelectorAll('.pj-name')) fitName(b);
    },
  };
}
/** A name somebody typed may be of any letters: set smaller, so that it keeps to its one line. (A racer's is sized by the stylesheet.) */
export function fitName(el) {
  el.style.fontSize = '';
  if (!el.clientWidth) return;
  if (el.closest('button.pj-seat')) {
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (size > 9 && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > size * 2.25 + 1)) el.style.fontSize = --size + 'px';
    return;
  }
  const over = el.scrollWidth / el.clientWidth;
  if (over > 1) el.style.fontSize = Math.floor(parseFloat(getComputedStyle(el).fontSize) / over * 10) / 10 + 'px';
}

/** cup: the one that goes on (App.continueCup). Its players take their places again: the racers are settled, each device goes
    to the place it had, and whoever does not come leaves their racer to the CPU. */
export function joinScreen(M, h, colors, { cup = null, icon } = {}) {
  const A = M.app, f = A.flow, phones = () => A.input.phones, places = cup ? cup.racers.length : 4;
  const t = table(M, h, colors, places), pj = t.el;
  const start = M.btn('Start', () => go(), { cls: 'go', def: true }), foot = h('div', { class: 'pj-foot' }, start, connectButton(M));
  const touch = hasTouchScreen() && P.display.touchAvailable ? M.btn('Play by touch', () => {
    const i = f.devices.indexOf('touch');
    if (i < 0) join('touch');
    else if (cup) { f.devices[i] = null; draw(); }
    else { f.devices.splice(i, 1); f.racers.splice(i, 1); if (f.handles) f.handles.push(...f.handles.splice(i, 1)); draw(); }
  }, { cls: 'small' }) : null;
  if (touch) foot.prepend(touch);
  const head = M.header(cup ? 'Continue cup' : 'Join the race', ' '), say = head.querySelector('p'), el = h('div', {}, head, pj, foot);
  head.classList.add('pj-head');

  // whoever is still there from before (Back from a racer's screen, or a phone that never left)
  const there = d => (d === 'touch' ? !!touch : d.startsWith('phone') ? !!phones()?.seat(d) : d.startsWith('pad') ? A.input.pads().includes(d) : !cup || hasKeyboard());
  const before = (f.joined || f.devices || []).map((device, i) => ({ device, racer: f.racers?.[i] })).filter(p => p.device && p.device !== 'any' && there(p.device));
  if (!cup && f.handles) {
    const order = before.map(p => (f.joined || f.devices).indexOf(p.device));
    f.handles = [...order.map(i => f.handles[i]), ...f.handles.filter((_, i) => !order.includes(i))];
  }
  if (cup) { f.devices = cup.racers.map(() => null); f.racers = [...cup.racers]; } else { f.devices = []; f.racers = []; }
  delete f.joined;
  const count = () => f.devices.filter(Boolean).length, next = () => (cup ? f.devices.indexOf(null) : f.devices.length < 4 ? f.devices.length : -1);
  const add = (device, racer) => {
    const held = phones()?.seat(device), own = cup ? cup.devices.indexOf(device) : -1, at = own >= 0 && !f.devices[own] ? own : next();
    if (f.devices.includes(device) || at < 0) return false;
    if (cup) { f.devices[at] = device; if (held) { held.racer = f.racers[at]; held.chosen = true; } return true; }
    const free = RACERS.find(r => !f.racers.includes(r.id)).id, last = A.save.data.last.racer[f.devices.length];
    const want = [held?.racer, racer, last].find(id => RACER_BY_ID[id] && !f.racers.includes(id)) || free;
    f.devices.push(device); f.racers.push(want); if (held) held.racer = want;
    return true;
  };
  for (const p of before) add(p.device, p.racer);

  // a TV with only its remote: no button on that joins
  const remote = () => P.form === 'tv' && !A.input.pads().length;
  const draw = () => {
    const n = count(), full = n === places, url = t.code(phones(), !full), open = next();
    phones()?.limit(places - f.devices.filter(d => d && !d.startsWith('phone')).length);
    foot.classList.toggle('mid', full || !url);
    const K = A.input.keyBinds, keys = hasKeyboard() ? { first: translate(keyName(K.kb1.gas[0])), second: translate(keyName(K.kb2.gas[0])) } : '';
    say.textContent = url ? (keys ? translate('Scan to drive here, or press {first} or {second}.', keys) : translate('Scan to drive here.')) : keys ? translate('On a keyboard, press {first} or {second}.', keys) : ' '; say.hidden = full;
    const how = !url ? 'Press a button to join' : remote() ? 'Scan the code' : 'Scan the code or press a button';
    t.seats(Array.from({ length: places }, (_, i) => (f.devices[i] ? { racer: f.racers[i], device: f.devices[i], name: seatName(A, i),
      ...(phones()?.nameOf(f.devices[i]) ? {} : { pencil: icon('edit'), edit: () => M.open(f.privatePlay && !P.communicationRestricted ? 'privateName' : 'localName', { seat:i, tag:'P' + (i + 1) }) }) }
      : { next: i === open, name: cup && ((!P.communicationRestricted && cup.names[i]) || seatName(A, i)), note: i !== open || (remote() && !url) ? (cup ? '' : 'Open') : how })));
    if (touch) {
      const i = f.devices.indexOf('touch');
      touch.disabled = full && i < 0;
      touch.querySelector('.btn-label').textContent = i < 0 ? 'Play by touch' : translate('Remove touch P{number}', { number: i + 1 });
    }
    start.disabled = !n;
    if (n && (!M.focusEl || M.focusEl.classList.contains('back')) && M.screen?.el === el && !moved) M.focus(start, false);
  };
  let moved = false;   // the player has moved the focus: it stays where they put it
  const join = device => { if (add(device)) { A.audio?.ui('select'); draw(); } };
  /** The phones changed: new ones are in, ones that left are out. */
  const sync = () => {
    if (M.screen?.el !== el) return;
    const p = phones();
    for (let i = f.devices.length - 1; i >= 0; i--) if (f.devices[i] && !there(f.devices[i])) { if (cup) f.devices[i] = null; else { f.devices.splice(i, 1); f.racers.splice(i, 1); if (f.handles) f.handles.push(...f.handles.splice(i, 1)); } }
    for (const d of p?.ids() || []) if (!f.devices.includes(d) && (!cup || p.seat(d).real)) { if (add(d)) A.audio?.ui('select'); }
    draw();
  };

  /** Players without a phone pick their racer here, one after another; then the usual setup. */
  const go = (from = 0) => {
    const n = count();
    if (!n) return;
    for (const s of phones()?.seats || []) if (s) s.chosen = true;   // whoever is still looking races as who they have
    if (cup) return A.resumeCup(cup);
    f.players = n;
    const i = f.devices.findIndex((d, j) => j >= from && !d.startsWith('phone'));
    if (i >= 0) {
      const takenBy = Object.fromEntries(f.racers.map((id, j) => [id, colors[j]]).filter((_, j) => j !== i));
      M.open('racers', { player: i, takenBy, current: f.racers[i], onChoose: () => go(i + 1) });
      return;
    }
    if (n === 1) { f.joined = f.devices; f.devices = ['any']; }   // alone, every device drives, as it always has
    M.open('setup');
  };

  const onPads = A.input.onPads;
  A.input.onPads = () => { onPads?.(); sync(); };
  return {
    el, onNamesChanged: draw,
    onOpen() {
      // with only a remote there is nothing to press until somebody is in. On Back, its Select would leave, and end the code
      if (remote() && !count()) { M.focus(null, false); document.activeElement?.blur(); } else M.focus(head.querySelector('.back'), false);
      draw();
      if (A.canPair()) A.openPhones().then(p => { if (M.screen?.el === el) { p.onChange = sync; sync(); } else if (!p.onChange && !p.ids().length) p.close(); }).catch(() => {});
    },
    onLayout: () => { for (const b of pj.querySelectorAll('.pj-name')) fitName(b); },
    onBack: () => { if (cup) A.gp = null; },
    onClose() {
      A.input.onPads = onPads;
      leavePhones(A);
    },
    /** A driving key on the keyboard: it joins, unless its player is in already, or Enter is there to press Start. */
    joinKey(device, key) {
      if (M.cover || f.devices.includes(device) || next() < 0 || (key === 'Enter' && count())) return false;
      join(device); return true;
    },
    onAction(action, device) {
      if (['up', 'down', 'left', 'right'].includes(action)) { moved = true; return false; }
      if (action !== 'confirm' && action !== 'pause') return false;
      if (device.startsWith('pad') && !f.devices.includes(device) && next() >= 0) { join(device); return true; }
      if (action === 'pause') { if (!start.disabled) start.click(); return true; }   // Start on a controller is Start
      return false;
    },
  };
}
/** The screen with the code goes. */
function leavePhones(A) {
  const p = A.input.phones; if (!p) return;
  p.onChange = null; p.show(false);
  if (!p.ids().length) p.close();   // nobody came with a phone
}

/** Into a game that is under way (App.canAddPhone), from its pause menu and its results: the code, who plays, and who will. */
export function addPhoneScreen(M, h, colors) {
  const A = M.app, f = A.flow, phones = () => A.input.phones, places = A.localCapacity, t = table(M, h, colors, places);
  const done = M.btn('Done', () => M.back(), { cls: 'go', def: true, back: true }), foot = h('div', { class: 'pj-foot' }, done);
  const head = M.header('Phone controller', ' '), say = head.querySelector('p'), el = h('div', {}, head, t.el, foot);
  head.classList.add('pj-head');
  // one player alone: what they hold now
  const held = i => (f.devices[i] !== 'any' ? f.devices[i] : A.input.lastDevice);
  let was = -1;
  const draw = () => {
    if (M.screen?.el !== el) return;
    const p = phones(), coming = p?.waiting() || [], seats = f.racers.map((racer, i) => ({ racer, device: held(i), name: seatName(A, i) }));
    for (const s of coming) if (seats.length < places) seats.push({ racer: s.racer, device: s.device, name: p.nameOf(s.device) || seatName(A, seats.length) });
    p?.limit(Math.max(0, places - seats.length + p.ids().length));
    const url = t.code(p, seats.length < places), names = coming.map(s => p.nameOf(s.device) || translate('Player {number}', { number: p._number(s) })), list = new Intl.ListFormat(locale).format(names);
    say.textContent = names.length ? translate('{names} will be in the next race.', { names: list }) : url ? 'Scan to steer on your phone and race here.' : ' ';
    foot.classList.toggle('mid', !url);
    t.seats(Array.from({ length: places }, (_, i) => seats[i] || { next: i === seats.length, note: i === seats.length && url ? 'Scan the code' : 'Open' }));
    if (was >= 0 && coming.length > was) A.audio?.ui('select');
    was = coming.length;
  };
  return {
    el, onNamesChanged: draw, onLayout: () => { for (const b of t.el.querySelectorAll('.pj-name')) fitName(b); },
    onOpen() { draw(); A.openPhones().then(p => { if (M.screen?.el === el) { p.onChange = draw; draw(); } }).catch(() => {}); },
    onClose: () => leavePhones(A),
  };
}
