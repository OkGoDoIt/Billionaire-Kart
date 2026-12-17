/* Who is in: the Join screen where phones can play too (App.canPair). It shows the code to scan and four seats, and
   fills them as phones join and as players press a button on a controller or a driving key. Where phones cannot play,
   the menus keep their own join list (Menus.s_join).
   The players are kept in app.flow as they come, devices and racers side by side, so a phone can say who it is at once
   (src/pad/screen.js). Phones pick their racer on the phone; everyone else picks here, after Start. */
import { RACERS, RACER_BY_ID } from '../content/racers.js';
import { keyName } from '../core/keyboard.js';
import { hasKeyboard, hasTouchScreen } from '../platform/device.js';
import P from '../platform/platform.js';

const svg = inner => `<svg viewBox="0 0 30 20" aria-hidden="true">${inner}</svg>`;
/** What a player holds, drawn. */
export const KINDS = {
  phone: svg('<rect x="1.8" y="1.8" width="26.4" height="16.4" rx="4" fill="none" stroke="currentColor" stroke-width="3.4"/><path d="M23.4 8v4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>'),
  pad: svg('<path d="M8.4 2.2h13.2c3 0 4.6 1.8 5.3 4.6l1.4 6.4c.5 2.4-.5 4.2-2.4 4.6-1.6.3-2.9-.4-3.8-2l-1.4-2.4H9.3l-1.4 2.4c-.9 1.6-2.2 2.3-3.8 2-1.9-.4-2.9-2.2-2.4-4.6l1.4-6.4c.7-2.8 2.3-4.6 5.3-4.6z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><circle cx="9.6" cy="8" r="2" fill="currentColor"/><circle cx="20.6" cy="8" r="2" fill="currentColor"/>'),
  kb: svg('<rect x="1.8" y="2.8" width="26.4" height="14.4" rx="3" fill="none" stroke="currentColor" stroke-width="3"/><path d="M7.5 7.5h.1M12.5 7.5h.1M17.5 7.5h.1M22.5 7.5h.1M10 12.5h10" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>'),
};
const kindOf = d => KINDS[d === 'touch' || d.startsWith('phone') ? 'phone' : d.startsWith('pad') ? 'pad' : 'kb'];
const hex = n => '#' + n.toString(16).padStart(6, '0');

const codeCard = h => h('div', { class: 'panel pj-code', hidden: true }, h('div', { class: 'pj-qr' }), h('div', { class: 'pj-letters' }));
function showCode(card, p) {
  card.hidden = !p;
  if (!p || card.dataset.url === p.url) return;
  card.dataset.url = p.url;
  card.lastChild.textContent = p.code;
  p.qr().then(svg => { card.firstChild.innerHTML = svg; });
}

// Pair a controller before picking a mode. A single player uses the normal racer picker on this screen.
export function pairScreen(M, h) {
  const A = M.app, head = M.header('Pair a phone as a controller', 'Connecting…'), code = codeCard(h);
  const el = h('div', {}, head, code), say = head.querySelector('p');
  head.classList.add('pj-pair'); code.classList.add('pj-single');
  const sync = p => {
    if (M.screen?.el !== el) return;
    if (p.ids().length) {
      p.seat(p.ids()[0]).chosen = true;
      A.flow = { players: 1, devices: ['any'] };
      A.audio?.ui('select'); M.reset('main'); return;
    }
    showCode(code, p.link === 'on' && p);
    say.textContent = p.link === 'on' ? 'Scan with your camera or enter the code in Phone controllers.' :
      p.link === 'opening' ? 'Connecting…' : 'Can’t connect. Check your connection.';
  };
  return { el, onOpen() {
    A.openPhones().then(p => {
      if (M.screen?.el !== el) { if (!p.onChange && !p.ids().length) p.close(); return; }
      p.limit(1); p.onChange = sync; sync(p);
    }).catch(() => { say.textContent = 'Can’t connect. Try again.'; });
  }, onClose() {
    const p = A.input.phones;
    if (p) { p.onChange = null; if (!p.ids().length) p.close(); }
  } };
}

export function joinScreen(M, h, colors) {
  const A = M.app, f = A.flow, phones = () => A.input.phones;
  const code = codeCard(h);
  const seats = h('div', { class: 'pj-seats' }), pj = h('div', { class: 'pj' }, code, seats);
  const start = M.btn('Start', () => go(), { cls: 'go', def: true }), foot = h('div', { class: 'pj-foot' }, start);
  const touch = hasTouchScreen() && P.display.using !== 'external' ? M.btn('Play by touch', () => {
    const i = f.devices.indexOf('touch');
    if (i < 0) join('touch');
    else { f.devices.splice(i, 1); f.racers.splice(i, 1); draw(); }
  }, { cls: 'small' }) : null;
  if (touch) foot.prepend(touch);
  const head = M.header('Join the race', ' '), say = head.querySelector('p'), el = h('div', {}, head, pj, foot);
  head.classList.add('pj-head');

  // whoever is still there from before (Back from a racer's screen, or a phone that never left)
  const there = d => (d.startsWith('phone') ? !!phones()?.seat(d) : d.startsWith('pad') ? A.input.pads().includes(d) : true);
  const before = (f.joined || f.devices || []).map((device, i) => ({ device, racer: f.racers?.[i] })).filter(p => p.device !== 'any' && there(p.device));
  f.devices = []; f.racers = []; delete f.joined;
  const add = (device, racer) => {
    if (f.devices.includes(device) || f.devices.length >= 4) return false;
    const held = phones()?.seat(device), free = RACERS.find(r => !f.racers.includes(r.id)).id, last = A.save.data.last.racer[f.devices.length];
    const want = [held?.racer, racer, last].find(id => RACER_BY_ID[id] && !f.racers.includes(id)) || free;
    f.devices.push(device); f.racers.push(want); if (held) held.racer = want;
    return true;
  };
  for (const p of before) add(p.device, p.racer);

  // a TV with only its remote: no button on that joins
  const remote = () => P.form === 'tv' && !A.input.pads().length;
  const draw = () => {
    const p = phones(), n = f.devices.length, full = n === 4, url = !full && p?.link === 'on' ? p.url : null;
    pj.classList.toggle('full', full); foot.classList.toggle('mid', full || !url); showCode(code, url && p);
    p?.limit(4 - f.devices.filter(d => !d.startsWith('phone')).length);
    pj.classList.toggle('alone', !full && !url);
    const K = A.input.keyBinds, keys = hasKeyboard() ? `press ${keyName(K.kb1.gas[0])} or ${keyName(K.kb2.gas[0])}` : '';
    say.textContent = url ? `Scan to drive here${keys && `, or ${keys}`}.` : keys ? `On a keyboard, ${keys}.` : '\u00a0'; say.hidden = full;
    seats.replaceChildren(...[0, 1, 2, 3].map(i => {
      const r = RACER_BY_ID[f.racers[i]];
      return i < n
        ? h('div', { class: 'pj-seat in', style: `--pc:${colors[i]}` }, h('img', { src: r.portrait, alt: '', style: `--rc:${hex(r.color)}`, draggable: 'false' }), h('b', { class: 'pj-n' }, `P${i + 1}`), h('span', { class: 'pj-kind', html: kindOf(f.devices[i]) }), h('b', { class: 'pj-name' + (r.name.length > 9 ? ' long' : '') }, r.name))
        : h('div', { class: 'pj-seat' + (i === n ? ' next' : '') }, h('b', { class: 'pj-n' }, `P${i + 1}`), h('span', {}, i !== n || (remote() && !url) ? 'Open' : !url ? 'Press a button to join' : remote() ? 'Scan the code' : 'Scan the code or press a button'));
    }));
    if (touch) {
      const i = f.devices.indexOf('touch');
      touch.disabled = full && i < 0;
      touch.querySelector('.btn-label').textContent = i < 0 ? 'Play by touch' : 'Remove touch P' + (i + 1);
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
    for (let i = f.devices.length - 1; i >= 0; i--) if (!there(f.devices[i])) { f.devices.splice(i, 1); f.racers.splice(i, 1); }
    for (const d of p?.ids() || []) if (!f.devices.includes(d)) { if (add(d)) A.audio?.ui('select'); }
    draw();
  };

  /** Players without a phone pick their racer here, one after another; then the usual setup. */
  const go = (from = 0) => {
    const n = f.players = f.devices.length;
    if (!n) return;
    for (const s of phones()?.seats || []) if (s) s.chosen = true;   // whoever is still looking races as who they have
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
    el,
    onOpen() {
      // with only a remote there is nothing to press until somebody is in. On Back, its Select would leave, and end the code
      if (remote() && !f.devices.length) { M.focus(null, false); document.activeElement?.blur(); } else M.focus(head.querySelector('.back'), false);
      draw();
      A.openPhones().then(p => { if (M.screen?.el === el) { p.onChange = sync; sync(); } else if (!p.onChange && !p.ids().length) p.close(); }).catch(() => {});
    },
    onClose() {
      A.input.onPads = onPads;
      const p = phones(); if (!p) return;
      p.onChange = null;
      if (!p.ids().length) p.close();   // nobody came with a phone
    },
    /** A driving key on the keyboard: it joins, unless its player is in already, or Enter is there to press Start. */
    joinKey(device, key) {
      if (f.devices.includes(device) || f.devices.length === 4 || (key === 'Enter' && f.devices.length)) return false;
      join(device); return true;
    },
    onAction(action, device) {
      if (['up', 'down', 'left', 'right'].includes(action)) { moved = true; return false; }
      if (action !== 'confirm' && action !== 'pause') return false;
      if (device.startsWith('pad') && !f.devices.includes(device) && f.devices.length < 4) { join(device); return true; }
      if (action === 'pause') { if (!start.disabled) start.click(); return true; }   // Start on a controller is Start
      return false;
    },
  };
}
