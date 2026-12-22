/* The editor owns a draft. Only Save writes it. The picker saves canonical IDs even when the columns change order. */
import { t, canvasFont } from '../i18n/index.js';
import { displayTitle, handlePart, pairOrder } from '../i18n/handles.js';
import { esc } from './symbols.js';
import { words, handleId, handleTitle, validHandle, numberFor } from '../content/handles.js';

// A few deliberate pairings to mix into the deals, alongside free combinations.
const picks = [
  'Self-Made Heir',
  'Unpaid CEO',
  'Stealth Founder',
  'Offshore Yacht',
  'Hostile Intern',
  'Viral Lobbyist',
  'Serial Dropout',
  'Liquid Whale',
  'Insider Bot',
  'Feral Founder',
  'Turbo Tycoon',
  'Angel Investor',
  'Broke Baron',
  'Flashy Donor',
  'Private Pilot',
  'Zombie Startup',
  'Golden Unicorn',
  'Mega Mogul',
  'Rogue Hacker',
  'Paper Shark',
  'Crypto Guru',
  'Nepo Genius',
  'Luxury Clone',
  'Rebel Chair',
  'Stealth Yacht',
  'Unpaid Intern',
  'Feral Unicorn',
  'Nepo Shark',
  'Hostile Investor',
  'Zombie CEO',
  'Broke Genius',
  'Self-Made Bot',
  'Offshore Intern',
  'Silent Founder',
  'Viral Startup',
  'Unpaid Astronaut',
  'Tax-Free Jet',
  'Subprime Unicorn',
  'On-Call Billionaire',
  'Freelance Baron',
  'Interim Genius',
];

const svg = path =>
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  path +
  '"/></svg>';
const shuffle = svg('M3 6h2c5 0 7 12 12 12h4m-3-3 3 3-3 3M3 18h2c2 0 3-1 4.5-3.1M14 8c1-1.4 2-2 3-2h4m-3-3 3 3-3 3');
const check = svg('M4 12l5 5L20 6');
const button = (id, content, cls = 'chip', attrs = '') => `<button data-f data-id="${id}" class="${cls}" ${attrs}>${content}</button>`;
const pick = list => list[Math.floor(Math.random() * list.length)];
const titleOf = n => n.title || n.first + ' ' + n.last;
const full = n => displayTitle(titleOf(n)) + ' #' + n.number;
const parts = n => (n.title ? ['title'] : pairOrder());
const split = title => {
  const [first, last, more] = title.split(' ');
  return !more && words.first.includes(first) && words.last.includes(last) ? { first, last } : null;
};

const wheelBuffer = 8; // Enough wraparound options for the tallest wheel.
const numberLabel = number => t('Roll a different number, currently {number}', { number });
const wordLabel = part => part === 'title' ? t('Title') : pairOrder()[0] === part ? t('First word') : t('Second word');
const changeLabel = (part, name) => part === 'title' ? t('Change title, {name}', { name })
  : pairOrder()[0] === part ? t('Change first word, {name}', { name }) : t('Change second word, {name}', { name });

export function namePicker(M, h, { initial, heading = 'Racer name', taken, save, clock }) {
  const head = M.header(heading),
    status = h('div', { class: 'sr', role: 'status' });
  const error = h('div', { class: 'error', role: 'alert', hidden: true });
  const main = h('div', { class: 'editor' });
  const el = h('div', { class: 'name-picker' }, head, main, status, error);
  const off = clock?.(head);
  const current = validHandle(initial) ? initial : { title: 0, number: 1 };
  const name = handleTitle(current.title);
  const original = { ...(current.title < words.title.length ? { title: name } : split(name)), number: current.number };
  let draft = { ...original };
  let active,
    other,
    timer,
    pending,
    busy = false,
    avoid,
    drag;
  let preferred = current.number;
  const claims = new Map(),
    fullTitles = new Set();
  const idOf = n => handleId(titleOf(n));
  const bankFor = key => (fullTitles.size ? words[key].filter(w => !fullTitles.has(idOf({ ...draft, [key]: w }))) : words[key]);
  function available(n, reroll = false) {
    const used = new Set(claims.get(idOf(n)));
    if (reroll) avoid = draft.number;
    if (avoid) used.add(avoid);
    const number = numberFor(reroll ? draft.number : preferred, used, reroll);
    return { ...n, number: number ?? draft.number };
  }
  function showNumber() {
    const btn = main.querySelector('.number'),
      label = btn.querySelector('span');
    label.textContent = '#' + draft.number;
    btn.setAttribute('aria-label', numberLabel(draft.number));
    fitLabels([label]);
    status.textContent = full(draft);
  }
  // Look up a settled title, never every passing row. A later edit invalidates this reply.
  async function preview() {
    const title = idOf(draft);
    if (pending?.title === title) return;
    const request = (pending = { title });
    try {
      const used = new Set(await taken(title));
      if (request !== pending || !el.isConnected || busy || idOf(draft) !== title) return;
      claims.set(title, used);
      if (used.size >= 9999) return skipFull(title);
      if (used.has(draft.number)) {
        draft = available(draft);
        if (used.has(draft.number)) draft.number = numberFor(draft.number, used);
        showNumber();
      }
    } catch {
      /* Save still arbitrates the claim if the preview was offline. */
    } finally {
      if (pending === request) pending = null;
    }
  }
  function skipFull(title) {
    fullTitles.add(title);
    const key = active || parts(draft)[0];
    const next = bankFor(key)[0];
    if (!next) {
      draft = { ...original };
      preferred = current.number;
      active = other = avoid = null;
    } else draft = available({ ...draft, [key]: next });
    draw(active ? 'wheel' : 'part-' + parts(draft)[0]);
  }
  async function submit() {
    busy = true;
    pending = null;
    error.hidden = true;
    main.inert = true;
    const btn = main.querySelector('[data-id=save]');
    btn.textContent = t('Saving…');
    try {
      const title = idOf(draft);
      const ok = await save({ title, number: draft.number, avoid });
      if (!el.isConnected) return;
      busy = main.inert = false;
      if (ok === false) return skipFull(title);
      active = null;
      M.back();
    } catch {
      if (!el.isConnected) return;
      busy = main.inert = false;
      btn.innerHTML = check + esc(t('Save'));
      error.textContent = t('Couldn’t save. Try again.');
      error.hidden = false;
      M.focus(btn, false);
    }
  }
  function rollAll() {
    const previous = titleOf(draft);
    const [a, b] = previous.split(' ');
    // Include all the authored jokes, plus short pairings and new combinations.
    const fresh = word => word !== previous && !word.startsWith(a + ' ') && (!b || !word.endsWith(' ' + b));
    const kind = Math.random();
    const n =
      kind < 0.5
        ? { title: pick(words.title.filter(fresh)) }
        : kind < 0.75
          ? split(pick(picks.filter(fresh)))
          : { first: pick(words.first.filter(w => w !== a)), last: pick(words.last.filter(w => w !== b)) };
    draft = available(n, true);
    preferred = draft.number;
    active = null;
    other = null;
    draw('all', 'shuffle');
  }
  function shift(to) {
    if ((to === 'title') === !!draft.title) return;
    const old = draft;
    // Keep both selections when crossing over, even if the full title is an indivisible joke.
    const target =
      other ||
      (to === 'pair'
        ? split(draft.title) || split(pick(picks))
        : { title: words.title.includes(titleOf(draft)) ? titleOf(draft) : pick(words.title) });
    draft = available(target);
    other = old;
    active = parts(draft)[0];
    draw('wheel', to === 'pair' ? 'split' : 'join');
  }
  function rollNumber() {
    draft = available(draft, true);
    preferred = draft.number;
    active = null;
    draw('number', 'roll');
  }
  function shifter() {
    const joined = !!draft.title;
    const plate = '<i class="mini"></i>';
    return `<div class="shifter ${joined ? 'joined' : 'pair'}" role="group" aria-label="${esc(t('Choose how to edit your name'))}">
      ${button('title', plate + esc(t('Pick a title')), 'gear', 'aria-pressed="' + joined + '"')}
      ${button('pair', '<i class="mini two"></i>' + esc(t('Customize')), 'gear', 'aria-pressed="' + !joined + '"')}</div>`;
  }
  function draw(focus, effect = '') {
    clearTimeout(timer);
    drag = null;
    error.hidden = true;
    const pieces = parts(draft).map(k =>
      k === active
        ? spool()
        : button(
            'part-' + k,
            '<span translate="no">' + esc(handlePart(k, draft[k])) + '</span>',
            'chip piece ' + k + (!active ? ' sel' : ''),
            `aria-label="${esc(changeLabel(k, handlePart(k, draft[k])))}" aria-expanded="false"`,
          ),
    );
    main.className = 'editor ' + effect;
    main.innerHTML = `
        <div class="rail">${active ? shifter() : ''}</div>
        <div class="plate ${draft.title ? 'whole' : 'double'}" data-part="${active || ''}">
          ${pieces.join('')}
          ${button('number', '<span>#' + draft.number + '</span>' + shuffle, 'chip number', 'aria-label="' + esc(numberLabel(draft.number)) + '"')}
        </div>
        <div class="controls">${button('all', shuffle + esc(t('Shuffle')), 'btn c3')}${button('save', check + esc(t('Save')), 'btn go')}</div>
  `;
    if (!el.isConnected) return;
    if (fullTitles.has(idOf(draft))) return skipFull(idOf(draft));
    fit();
    const target = focus && main.querySelector(focus === 'wheel' ? '.strip' : '[data-id="' + focus + '"]');
    if (target) M.focus(target, false);
    preview();
    status.textContent = full(draft);
  }

  // Extra entries above and below let the wheel wrap in either direction.
  function spool() {
    const bank = bankFor(active);
    const list = Array.from({ length: bank.length + 2 * wheelBuffer }, (_, i) => bank[(((i - wheelBuffer) % bank.length) + bank.length) % bank.length]);
    return `<div class="window"><div class="strip" data-f tabindex="0" role="listbox" aria-label="${esc(wordLabel(active))}" translate="no">
      ${list.map((w, i) => `<div role="option" data-at="${i}" id="opt${i}"><span><b>${esc(handlePart(active, w))}</b></span></div>`).join('')}</div>
      <div class="chip sel piece" aria-hidden="true"><span translate="no">${esc(handlePart(active, draft[active]))}</span></div></div>`;
  }
  function paintWheel(strip) {
    const i = Math.max(0, Math.min(strip.children.length - 1, Math.round(strip.scrollTop / strip.step))),
      old = strip.querySelector('[aria-selected=true]');
    if (old === strip.children[i]) return;
    old?.removeAttribute('aria-selected');
    strip.children[i]?.setAttribute('aria-selected', 'true');
    strip.setAttribute('aria-activedescendant', 'opt' + i);
    const label = strip.nextElementSibling.firstElementChild;
    label.textContent = strip.children[i].textContent;
    fitLabels(main.querySelectorAll('.piece span'));
  }
  function setupWheel(strip) {
    const index = bankFor(active).indexOf(draft[active]) + wheelBuffer;
    const h = strip.clientHeight;
    // Fill both sides with whole choices. Compact screens use closer rows,
    // while a tall wheel keeps comfortable finger targets.
    const plateHeight = strip.nextElementSibling.offsetHeight;
    const side = (h - plateHeight) / 2;
    const target = Math.min(44, Math.max(31, plateHeight * 0.35));
    const rows = Math.max(1, Math.min(wheelBuffer, Math.round(side / target)));
    strip.step = Math.max(1, Math.round(side / rows));
    strip.style.setProperty('--row', strip.step + 'px');
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = canvasFont('700 100px "Fredoka"');
    const width = strip.clientWidth - 13,
      max = Math.min(strip.step * 0.5, width * (active === 'title' ? 0.107 : 0.18));
    for (const option of strip.children) {
      const size = Math.min(max, (width * 100) / ctx.measureText(option.textContent).width);
      option.style.fontSize = Math.max(12, Math.floor(size)) + 'px';
    }
    // Only animate the exposed neighbors, leaving the selected label and hit
    // targets in place. Subsequent swipes use native scrolling.
    for (let n = 1; n <= rows; n++) {
      const distance = (plateHeight - strip.step) / 2 + n * strip.step;
      strip.children[index - n].style.setProperty('--from-tile', distance + 'px');
      strip.children[index + n].style.setProperty('--from-tile', -distance + 'px');
    }
    strip.scrollTop = strip.step * index;
    paintWheel(strip);
    strip.onscroll = () => {
      if (!strip.isConnected || busy) return;
      paintWheel(strip);
      clearTimeout(timer);
      if (!strip.classList.contains('dragging')) timer = setTimeout(() => commit(strip), 105);
    };
  }
  function commit(strip = main.querySelector('.strip')) {
    if (!strip?.isConnected || !strip.step || busy) return;
    clearTimeout(timer);
    const i = Math.max(0, Math.min(strip.children.length - 1, Math.round(strip.scrollTop / strip.step))),
      bank = bankFor(active);
    const at = (((i - wheelBuffer) % bank.length) + bank.length) % bank.length;
    if (bank[at] !== draft[active]) {
      draft = available({ ...draft, [active]: bank[at] });
      showNumber();
      preview();
    }
    if (i !== at + wheelBuffer) strip.scrollTop = (at + wheelBuffer) * strip.step;
  }
  // Measure the text and its available space at the same animation scale.
  // The two words share a size. The kart number fits independently.
  function fitLabels(labels) {
    for (const label of labels) label.style.fontSize = '';
    const range = document.createRange();
    let scale = 1;
    for (const label of labels) {
      range.selectNodeContents(label);
      const width = range.getBoundingClientRect().width;
      const room = label.getBoundingClientRect().width * 0.98; // allow for glyph rounding
      if (width > room && room > 0) scale = Math.min(scale, room / width);
    }
    if (scale < 1) {
      const size = Math.floor(parseFloat(getComputedStyle(labels[0]).fontSize) * scale * 10) / 10;
      for (const label of labels) label.style.fontSize = size + 'px';
    }
  }
  function fit() {
    const strip = main.querySelector('.strip');
    if (strip) {
      commit(strip);
      setupWheel(strip);
    }
    fitLabels(main.querySelectorAll('.piece span'));
    fitLabels(main.querySelectorAll('.number span'));
  }
  function closeWheel() {
    commit();
    const prev = active;
    active = null;
    draw('part-' + prev);
  }
  function act(id) {
    commit();
    if (id.startsWith('part-')) {
      active = id.slice(5);
      return draw('wheel', 'enter');
    }
    if (id === 'title' || id === 'pair') return shift(id);
    if (id === 'all') return rollAll();
    if (id === 'number') return rollNumber();
    if (id === 'save') submit();
  }
  function select(strip, index) {
    strip.scrollTop = strip.step * index;
    paintWheel(strip);
    commit(strip);
  }
  el.addEventListener('click', e => {
    if (!busy && active && e.target === el) closeWheel();
  });
  main.addEventListener('click', e => {
    if (busy) return;
    const option = e.target.closest('[data-at]');
    if (option) {
      const strip = option.parentElement;
      if (option.matches('[aria-selected]')) return closeWheel();
      select(strip, Number(option.dataset.at));
      return;
    }
    const b = e.target.closest('button');
    if (b) act(b.dataset.id);
    else if (active && !e.target.closest('.window,.shifter')) closeWheel();
  });

  // Keep native swipe inertia on touchscreens. On a mouse, capture only after
  // crossing the drag threshold so a normal click still reaches the option.
  main.addEventListener('pointerdown', e => {
    const rail = e.target.closest('.shifter');
    const strip = e.pointerType === 'mouse' && e.target.closest('.strip');
    if ((!rail && !strip) || !e.isPrimary || e.button !== 0 || busy) return;
    drag = { rail, strip, x: e.clientX, y: e.clientY, top: strip?.scrollTop, id: e.pointerId };
  });
  main.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    const { rail, strip, x, y, top } = drag;
    if (!drag.moving && Math.abs(strip ? e.clientY - y : e.clientX - x) < 5) return;
    drag.moving = true;
    (rail || strip).setPointerCapture(e.pointerId);
    if (strip) {
      clearTimeout(timer);
      strip.classList.add('dragging');
      strip.scrollTop = top + y - e.clientY;
      paintWheel(strip);
      return;
    }
    const r = rail.getBoundingClientRect();
    rail.style.setProperty('--shift', Math.min(100, Math.max(0, (200 * (e.clientX - r.left)) / r.width - 50)) + '%');
  });
  function endDrag(e) {
    if (drag?.id !== e.pointerId) return;
    const { rail, strip, moving } = drag;
    // A touch transfers implicit capture from the gear button to its rail.
    if (e.type === 'lostpointercapture' && e.target !== (rail || strip)) return;
    drag = null;
    if (!moving) return;
    if (strip) {
      const at = Math.round(strip.scrollTop / strip.step);
      strip.classList.remove('dragging');
      select(strip, at);
    } else {
      rail.style.removeProperty('--shift');
      const r = rail.getBoundingClientRect();
      if (e.type === 'pointerup') act(e.clientX > r.left + r.width / 2 ? 'pair' : 'title');
    }
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) main.addEventListener(event, endDrag);

  draw();
  const fitScreen = () => {
    if (el.isConnected) fit();
  };
  return {
    el,
    onLayout: fitScreen,
    onOpen() {
      preview();
      status.textContent = full(draft);
      document.fonts.ready.then(fitScreen);
    },
    onClose() {
      pending = null;
      clearTimeout(timer);
      off?.();
    },
    onBack() {
      if (busy) return false;
      if (active) {
        closeWheel();
        return false;
      }
    },
    onAction(action) {
      if (busy) return true;
      const strip = main.querySelector('.strip');
      if (!strip || M.focusEl !== strip) return false;
      if (action === 'confirm') {
        closeWheel();
        return true;
      }
      if (action === 'up' || action === 'down') {
        select(strip, Math.round(strip.scrollTop / strip.step) + (action === 'up' ? -1 : 1));
        M.app.audio?.ui('move');
        return true;
      }
      if (action === 'left' && active === parts(draft)[0]) {
        M.focus(main.querySelector('.gear[aria-pressed=true]'));
        return true;
      }
      return false;
    },
  };
}
