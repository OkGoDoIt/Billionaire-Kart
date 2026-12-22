/* Private race setup. The button is also the room summary. Only a player's
   actual view counts as a screen, regardless of where their input comes from. */
import { t as translate } from '../i18n/index.js';
import { RACER_BY_ID } from '../content/racers.js';
import { PLAYER_COLORS } from '../game/who.js';
import { h, icon, selected, sectionTitle, engineCard, LEVELS, CC_LIST } from './menus.js';

export const colors = [...PLAYER_COLORS, '#a66bff', '#ff9f43', '#ff8ad8', '#b4f05a'];

// The first word of a shared display label identifies its color.
const screenPalette = new Map(Object.entries({
  Blue: 'var(--sky)', Gold: 'var(--gold)', Green: 'var(--mint)', Red: '#ff657c',
  Purple: '#bc93ff', Orange: '#ffab54', Pink: '#ff9dda', Silver: '#d5ddef',
}));
export const labelColor = name => screenPalette.get(name?.split(' ')[0]) || 'var(--muted)';

export function playersButton(M, people, watchCount, onOpen, code = '') {
  const n = people.length, solo = n + watchCount <= 1;
  const button = M.btn(solo ? 'Add players' : 'Players', onOpen, { cls: 'players-button' });
  const room = code && h('span', { class: 'players-code' }, h('small', {}, 'Room'), code);
  if (solo) {
    button.classList.add('add');
    button.prepend(icon('people'));
    if (room) button.append(room);
    return button;
  }

  const screens = new Map(), away = people.filter(p => p.connected === false);
  const names = people.map(p => p.name || translate(RACER_BY_ID[p.racer]?.name || 'Player'));
  people.forEach((p, i) => {
    if (!screens.has(p.screen)) screens.set(p.screen, []);
    const racer = RACER_BY_ID[p.racer];
    screens.get(p.screen).push(h('span', {
      class: 'player-face' + (p.tag === 'You' ? ' mine' : '') + (p.connected === false ? ' away' : ''),
      style: `--pc:${colors[i]};--rc:#${(racer?.color ?? 0x12142b).toString(16).padStart(6, '0')}`,
    }, racer ? h('img', { src: racer.portrait, alt: '', draggable: 'false' }) : icon('people')));
  });
  const groups = [...screens.values()], split = groups.length >= 2 && groups.length <= 3;
  const count = translate(n === 1 ? '{count} racer' : '{count} racers', { count: n }) + (groups.length > 1 ? ' · ' + translate('{count} screens', { count: groups.length }) : '');
  const watching = translate('{count} watching', { count: watchCount });
  const description = away.length ? translate('{who} reconnecting', { who: away.length === 1 && names[people.indexOf(away[0])].length <= 10 ? names[people.indexOf(away[0])] : away.length })
    : watchCount ? `${count} · ${watching}`
    : groups.length > 1 ? count
    : n < 4 && names.join(' · ').length <= 23 ? names.join(' · ') : count;
  const label = h('span', { class: 'players-label' }, button.querySelector('.btn-label'),
    h('small', { class: away.length ? 'reconnecting' : '' }, !away.length && watchCount && groups.length > 1
      ? [count, h('br'), watching] : description));
  const faces = groups.flat();
  if (!split && n > 6) {
    const own = faces.findIndex(f => f.classList.contains('mine'));
    if (own >= 4) faces.unshift(...faces.splice(own, 1));
    faces.splice(4, n - 4, h('b', { class: 'player-face more' }, '+' + (n - 4)));
  }
  const portraits = h('span', { class: 'players-portraits', 'aria-hidden': 'true' },
    split ? groups.map(group => h('span', { class: 'players-screen' }, group)) : faces);
  button.classList.toggle('split', split);
  button.classList.toggle('crowded', n >= 5);
  button.classList.toggle('dense', split && n + groups.length >= 9);
  button.setAttribute('aria-label', [translate('Players'), ...names.map((name, i) => people[i].tag ? name + ' (' + translate(people[i].tag) + ')' : name), description, code && translate('Room {code}', { code })].filter(Boolean).join(', '));
  button.replaceChildren(...(split ? [label, portraits] : [portraits, label]));
  if (room) button.append(room);
  return button;
}

// The eyes distinguish the models even without color.
const expressions = {
  easy:   'M10 15q2-4 4 0m4 0q2-4 4 0',
  normal: 'M12 12v4m8-4v4',
  hard:   'M9 12l5 3m4 0 5-3',
  off:    'M10 12l4 4m0-4-4 4m8-4 4 4m0-4-4 4',
};
function botFace(id) {
  return h('span', { class:'cpu-face', html:`<svg viewBox="0 0 32 26" aria-hidden="true" fill="currentColor">
    <path d="M15 7V4a2 2 0 1 1 2 0v3M3 12H2a2 2 0 0 0-2 2v3q0 2 3 2m26-7h1q2 0 2 2v3q0 2-3 2"/>
    <rect x="4" y="6" width="24" height="17" rx="5"/>
    <rect x="6.5" y="9" width="19" height="10.5" rx="3.5" fill="#10162e"/>
    <path d="${expressions[id]}" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/>
  </svg>` });
}

/* Off belongs to this race. Preserve the last real difficulty for solo play. */
export function enginePicker(M, { cc, level, cpus = true, humanCount, onChange }) {
  const descriptions = ['Gentle pace', 'The standard', 'Fast and frantic', 'Growth at all costs'];
  const cards = CC_LIST.map((value, i) => {
    const card = engineCard(value, () => {
      cc = value;
      refresh();
      const next = picker.parentElement?.querySelector('.engine-actions .go');
      if (next) M.focus(next);
      onChange({ cc, level, cpus });
    }, descriptions[i]);
    if (cc === value) card.dataset.default = '';
    return card;
  });
  if (humanCount < 2) cpus = true;
  const choices = humanCount < 2 ? LEVELS : [...LEVELS, ['off', 'Off']];
  const levels = choices.map(([id, name]) => h('button', {
    class: 'chip', 'data-f': true, 'data-lv': id,
    onclick: () => {
      cpus = id !== 'off';
      if (cpus) level = id;
      refresh();
      onChange({ cc, level, cpus });
    },
  }, botFace(id), id === 'off' ? h('span', {class:'model-name model-off'}, name) : h('span', {class:'model-name'}, 'KartGPT ', h('b', {}, name.split(' ')[1]))));
  const hint = h('p', { class: 'lv-desc', 'aria-live': 'polite' });
  const picker = h('div', { class: 'engine-picker' },
    h('div', { class: 'cards four', role: 'group', 'aria-label': 'Engine class' }, cards),
    h('div', { class: 'engine-cpus' }, sectionTitle('cpu', 'AI racers'),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'AI difficulty' }, levels), hint));
  function refresh() {
    for (const card of cards) selected(card, +card.dataset.cc === cc);
    for (const b of levels) selected(b, b.dataset.lv === (cpus ? level : 'off'));
    hint.textContent = cpus ? LEVELS.find(([id]) => id === level)[2]
      : humanCount === 2 ? 'Head-to-head. Just the two of you.' : translate('Humans only. Just the {count} of you.', { count: humanCount });
  }
  refresh();
  return picker;
}
