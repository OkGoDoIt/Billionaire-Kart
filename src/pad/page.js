/* showPad(): what a phone shows while it is a controller, on the page a QR code opens (src/pad/main.js) and inside our app
   (src/pad/app.js): one view for each thing the screen says is going on (PadPhone's
   state.game, made by `_picture` in src/pad/screen.js). A view is built when it changes; what moves inside it (place,
   item, the count) is updated in place, so a thumb never loses the control under it. Styles: styles/pad.css. */
import { t, locale, trackInSentence } from '../i18n/index.js';
import { validHandle } from '../content/handles.js';
import { handleName } from '../i18n/handles.js';
import { PadPhone, codeFrom } from './phone.js';
import { trackpad } from './swipe.js';
import { thumbTravel } from '../ui/touch.js';
import { has } from '../platform/bridge.js';
import { ordinalSuffix } from '../core/util.js';
import P from '../platform/platform.js';

const COLORS = ['#ff4d6d', '#38b6ff', '#ffd23c', '#2ee6a6'];   // PLAYER_COLORS in src/ui/menus.js
const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids.flat(9)) if (k != null && k !== false) e.append(k); return e; };
const svg = d => { const s = document.createElement('i'); s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`; return s.firstChild; };
const CHEVRON = { left: 'M15 4.5 7.5 12l7.5 7.5' };
const long = text => (text.length > 9 ? ' long' : '');
const out = text => h('h1', 'pad-out', text);
const btn = (label, act, cls = '') => { const b = h('button', 'btn ' + cls, h('span', 'btn-label', label)); b.onclick = act; return b; };
const named = (b, label, act) => { b.setAttribute('aria-label', label); b.onclick = act; return b; };
const back = act => h('div', 'pad-back', named(h('button', 'back', svg(CHEVRON.left)), 'Back', act));
const NAME = 16;   // characters, as in a friends' room
const logo = () => h('div', 'logo', h('div', 'logo-top', 'BILLIONAIRE'), h('div', 'logo-main', ...'KART'.split('').map(c => h('span', '', c))));

const PHONE = '<svg viewBox="0 0 30 20" aria-hidden="true"><rect x="1.8" y="1.8" width="26.4" height="16.4" rx="4" fill="none" stroke="currentColor" stroke-width="3.4"/><path d="M23.4 8v4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';   // KINDS.phone in src/ui/symbols.js
const SETTLE_MS = 500;
const PITCHES = [
  ['Turning a $1,000 phone into a $20 controller.', 'Calling it a company car.', 'Writing off both thumbs.'],
  ['Taking your thumbs public.', 'Left thumb buys out right thumb.', 'Regulators demand a hands-off approach.'],
  ['Giving your thumbs stock options.', 'Vesting starts at the finish line.', 'The pit crew gets exposure.'],
];

/** el: the `.pad` element that is there now; views take its place. code: the screen's, or null to ask for one.
    name, onName(name): what this player is called, and the way to keep it. onCode(code): another screen was joined.
    onEnd(): a place was given up. home(): the way back to the game this runs inside, if it does.
    names: that game's own words and art, { racer(id), item(id), rolls }, used in place of the screen's.
    local: the input adapter for a game on this device with an external display.
    input, haptics: that game's. Returns { phone, join(code), ended(), back(), close() }. */
export function showPad({ el, local = null, code = null, deadline, gasLeft = false, handling, name = '', onName = () => {}, onCode = () => {}, onEnd = () => {}, home = null, names = null, input = null, haptics = null }) {
let view = '', roster = null, ahead = null, picking = false, looking = null, leaving = false, naming = false, shownLost = 0;
let pitch = Math.floor(Math.random() * PITCHES.length), nextLine;
const phone = window.BKPad = local || new PadPhone({ onChange: draw, input, haptics, gasLeft, handling, name });
// The screen may be newer than a bundled controller. Keep a new racer selectable by ID,
// without borrowing its name from a different edition or requesting art the app lacks.
const racerOf = id => {
  if (!names) return phone.state.roster.find(x => x[0] === id);
  const local = names.racer(id);
  if (local) return local;
  const i = phone.state.roster.findIndex(x => x[0] === id);
  return [id, i < 0 ? t('Racer') : t('Racer {number}', { number: i + 1 }), phone.state.roster[i]?.[2]];
};
/** This player. g.nobody: no racer is theirs yet, and g.racer is only where the picker starts. */
const me = () => { const g = phone.state.game, r = g.nobody ? null : racerOf(g.racer); return { p: g.p || 1, id: g.nobody ? '' : g.racer, name: r?.[1] || '', color: r?.[2] || '#333' }; };
/* A game from the App Store has its own portraits. The website keeps a copy of them beside the normal ones; inside our app the portraits are its own. */
const picture = path => (P.mode !== 'bundled' && !names && phone.state.store && path.startsWith('assets/portraits/') ? 'editions/store/files/' : '') + path;
const portrait = id => { const i = h('img'); i.alt = ''; i.draggable = false; i.src = names && !names.racer(id) ? 'assets/icons/icon-192.png' : picture(`assets/portraits/${id}.webp`); return i; };

/* ---------- how a phone is composed: the racer's card, and the item in a place of its own ---------- */
/** The seat the Join screen shows for this player: number, portrait, and name, and while racing the place. */
const card = () => {
  const r = me(), kind = h('span', 'pad-kind'); kind.innerHTML = PHONE;
  if (!r.id) return h('div', 'pad-card nobody', h('b', 'pad-pn pad-out', `P${r.p}`), kind);
  const face = portrait(r.id); face.className = 'pad-face';
  const preset = phone.state.game.handle;
  const label = validHandle(preset) ? h('b', 'pad-name preset', handleName(preset)) : h('b', 'pad-name' + long(r.name), r.name);
  return h('div', 'pad-card', h('b', 'pad-pn pad-out', `P${r.p}`), kind, face, label);
};
/** The race screen's item slot (src/ui/hud.js), here by the thumb that uses it. update() fills it. */
const slot = () => { const i = h('img'); i.alt = ''; return h('div', 'pad-item empty', i); };
const pad = (cls, ...kids) => { const r = me(), e = h('div', 'pad ' + cls + (local ? ' local' : ''), ...kids); e.style.setProperty('--pc', COLORS[r.p - 1]); e.style.setProperty('--rc', r.color); return e; };
const rank = n => { const e = h('b', 'pad-rank pad-out', String(n), locale === 'en' && h('span', '', ordinalSuffix(n).toUpperCase())); e.dataset.r = n; return e; };

/* ---------- views ---------- */
const plain = (...kids) => h('div', 'pad plain', home && back(home), ...kids);
const again = () => phone.join(phone.state.code);
const ask = (title, note) => {
  const input = h('input', 'pad-code'), form = h('form', '', input, btn('Pair', null, 'go'));
  Object.assign(input, { maxLength: 4, autocomplete: 'off', spellcheck: false }); input.setAttribute('autocapitalize', 'characters'); input.setAttribute('aria-label', 'Code');
  form.onsubmit = e => { e.preventDefault(); const c = codeFrom(input.value); if (c) go(c); else input.focus(); };
  return plain(out(title), note && h('p', '', note), form);
};
/** What the screen calls this player: asked for nowhere, changed here. */
const nameView = () => {
  const field = h('input', 'pad-code pad-called'), done = () => { if (!naming) return; naming = false; field.blur(); keep(field.value); draw(); }, form = h('form', '', field, btn('Done', null, 'go'));
  // a search field, which Safari never offers the contact card for (src/ui/room-name.js)
  Object.assign(field, { type: 'search', name: 'search', maxLength: NAME, value: phone.name, autocomplete: 'off', spellcheck: false, enterKeyHint: 'done' }); field.setAttribute('autocapitalize', 'words'); field.setAttribute('autocorrect', 'off'); field.setAttribute('aria-label', 'Your name');
  field.dataset.ready = '';
  field.addEventListener('keydown', e => e.stopPropagation());   // letters, not steering
  form.onsubmit = e => { e.preventDefault(); done(); };
  return h('div', 'pad plain called', back(() => { naming = false; draw(); }), out('Your name'), form);
};
const keep = text => { if (P.communicationRestricted) return; const to = [...text.replace(/\s+/g, ' ').trim()].slice(0, NAME).join(''); if (to === phone.name) return; phone.rename(to); onName(to); };
const ENDED = {
  code: () => ask('Controller code'),
  timeout: () => {
    const another = () => { onCode(null); phone.state.why = 'code'; phone.state.code = null; draw(); el.querySelector('input').focus(); };
    const e = plain(out('Couldn’t pair'), h('p', '', 'The big screen left us on read.'), btn('Try again', again, 'go'), btn('Enter a new code', another));
    e.classList.add('pad-timeout');
    return e;
  },
  room_code: () => plain(out('That’s a room code'), h('p', '', 'Join to race on this device.'),
    btn(t('Join room {code}', { code: phone.state.code }), () => location.replace((P.mode === 'bundled' ? '/' : '/play') + '?go=online&room=' + phone.state.code), 'go')),
  dropped: () => plain(out('No open spots'), btn('Try again', again)),
  no_code: () => ask('Code not found', 'Check the four letters under the QR code.'),
  full: () => plain(out('No open spots'), btn('Try again', again)),
  tries: () => plain(out('Too many wrong codes'), h('p', '', 'Try again in a few minutes.')),
  left: () => plain(out('You left the race'), btn('Join again', again)),
  replaced: () => plain(out('Open in another tab'), btn('Play here', again)),
  ended: () => ask('That race has ended', 'Enter a new code, or scan one.'),
};
/** The card, and beside it the one or two things there are to do; `aside` has a way out as well. */
const beside = (...kids) => pad('aside', card(), h('div', 'pad-side', ...kids));
const askLeave = () => { leaving = true; draw(); };
const aside = (...kids) => { const e = beside(...kids); e.append(back(askLeave)); return e; };
const rename = () => btn(phone.name ? 'Change name' : 'Add your name', () => { naming = true; draw(); el.querySelector('input').focus(); });
const change = () => btn('Change racer', () => { picking = true; looking = null; draw(); });
const acts = g => (g.acts || []).map((source, i) => {
  const label = i === 0 && g.nextTrack ? t('Race {track}', { track: trackInSentence(g.nextTrack) }) : t(source);
  return btn(label, () => phone.say({ act: i }), i ? '' : 'go' + (label.length > 10 ? ' long' : ''));
});
function waiting(g) {
  const player = (!P.communicationRestricted && g.first) || t('Player 1');
  const note = h('p', '', g.start ? t('Waiting for {player} to start.', { player }) : t('{player} is choosing the next race.', { player }));
  note.translate = false; // A player's typed name might itself be a word in the dictionary.
  return note;
}
const tvPanel = race => {
  const action = race ? t('Pause') : t('Back');
  return h('header', 'pad-tv',
    named(h('button', 'btn pad-disconnect', t('Play here')), t('Play here'), () => phone.press('mirror')),
    h('strong', 'pad-out', t('Playing on TV')),
    named(h('button', 'btn ' + (race ? 'pad-pause' : 'pad-back'), action), action, () => phone.press(race ? 'pause' : 'back')));
};
const VIEWS = {
  connecting: () => {
    const lines = PITCHES[pitch];
    pitch = (pitch + 1) % PITCHES.length;
    let i = 0;
    const line = h('p', 'pad-pitch', lines[i]);
    const advance = () => {
      line.textContent = lines[++i];
      if (i + 1 < lines.length) nextLine = setTimeout(advance, 3300);
    };
    nextLine = setTimeout(advance, 3300);
    const status = h('div', 'pad-pairing', out('Connecting…'), line);
    status.setAttribute('role', 'status');
    return plain(logo(), status);
  },
  pick: g => {
    if (!phone.state.roster.some(r => r[0] === looking)) looking = g.racer;
    const choose = btn('', () => { picking = false; phone.say({ racer: looking }); Object.assign(phone.state.game, { chosen: true, nobody: false, racer: looking }); draw(); }, 'go');
    const tiles = phone.state.roster.map(r => racerOf(r[0])).map(([id, name, color]) => { const t = h('button', 'racer-tile' + long(name) + (long(name) && !name.includes(' ') ? ' word' : ''), portrait(id), h('span', '', name)); t.style.setProperty('--rc', color); t.dataset.id = id; t.onclick = () => { looking = id; update(); }; return t; });
    const grid = h('div', 'pad-grid', tiles); grid.style.setProperty('--across', Math.ceil(tiles.length / 2));
    return pad('picking', h('div', 'pad-pick', h('header', '', back(askLeave), h('b', 'pad-out', `P${me().p}`), out('Pick your racer'), innerWidth > innerHeight && choose), grid, innerWidth <= innerHeight && choose));
  },
  wait: g => aside(g.acts ? acts(g) : (g.out || !g.lead) && (g.out ? h('p', '', 'You’re in the next race.') : waiting(g)), !g.fixed && change(), !P.communicationRestricted && rename()),
  name: nameView,
  done: g => {
    const won = g.rank === 1 && h('h2', 'pad-out', g.cup ? 'Champion!' : 'You win!');
    const e = aside(g.acts ? h('div', 'pad-won', rank(g.rank), won) : [rank(g.rank), won], g.acts ? acts(g) : g.next && !g.lead && waiting(g), g.next && !g.fixed && change());
    e.querySelector('.pad-side').classList.add(g.acts ? 'won' : 'told');
    return e;
  },
  paused: () => beside(out('Paused'), btn('Resume', () => phone.say({ resume: 1 }), 'go'), btn('Leave race', askLeave, 'danger')),
  leave: () => beside(out('Leave the race?'), btn('Leave', () => { leaving = false; phone.leave(); }, 'danger'), btn('Cancel', () => { leaving = false; draw(); })),
  nav: () => swiped(pad('nav', card(), local ? tvPanel(false) : [back(() => phone.press('back')), named(h('button', 'pad-disconnect', 'Leave'), 'Leave', askLeave)],
    h('div', 'pad-swipe', h('i', 'pad-knob'), h('b', '', t('SWIPE'))), arrows(), h('button', 'pad-ok', h('b', 'pad-out', 'OK')))),
  road: () => {
    const e = pad('road', card(), slot(), local ? tvPanel(true) : named(h('button', 'pad-pause', 'II'), 'Pause', () => phone.press('pause')));
    phone.drive(e);
    e.querySelector('.tc-up')?.setAttribute('data-flick', t('FLICK UP'));
    return e;
  },
};
const pressOk = () => { phone.feel('uiConfirm'); phone.edge = null; phone.press('confirm'); };
/** For a screen reader, which keeps swipes for itself: the four directions as buttons nobody sees. */
const arrows = () => h('div', 'pad-keys', ['up', 'left', 'right', 'down'].map(k => { const b = named(h('button'), k[0].toUpperCase() + k.slice(1), () => phone.step(k)); b.dataset.k = k; return b; }));
/** The view with the menus of the other screen in it, as a trackpad (swipe.js). */
function swiped(e) {
  const q = s => e.querySelector(s), ok = q('.pad-ok'), knob = q('.pad-knob');
  // pointers are the trackpad's; what is left is a key, a screen reader, or a script
  ok.onclick = c => { if (!c.detail) pressOk(); };
  /* An iPhone's browser has no vibration. A finger that presses a switch of its own is the one thing that ticks there
     (iOS 26.5 ended it for presses made by a script), so an invisible one lies over OK. */
  if (!has('haptics') && !navigator.vibrate && 'switch' in HTMLInputElement.prototype) {
    const tick = h('input', 'pad-tick'); tick.type = 'checkbox'; tick.setAttribute('switch', ''); tick.tabIndex = -1; tick.setAttribute('aria-hidden', 'true');
    e.append(tick);
  }
  trackpad(e, { ok, others: () => [...e.querySelectorAll('button:not(.pad-ok):not([data-k]), .pad-tv')], move: k => phone.step(k), choose: pressOk,
    feel: at => { const far = at ? Math.min(1, 30 / Math.hypot(at.x, at.y)) : 0; knob.style.transform = at ? `translate(${at.x * far}px, ${at.y * far}px)` : ''; e.classList.toggle('swiping', !!at); } });
  return e;
}

/** Only a race that is running has anything drive the kart: not a paused one, and not one whose screen has gone. */
const driven = s => s.screen && s.game.phase === 'race' && !s.game.paused;
const lost = () => h('div', 'pad-ask', out('Reconnecting…'), driven(phone.state) && h('p', '', 'Your kart is on autopilot.'));

/** Which view this state asks for, whether the link is down, and, in a race, the question that stands in front of it. */
function choose(s) {
  const g = s.game;
  if (s.link === 'ended') { if (view && !ENDED[view.split('|')[0]]) onEnd(); picking = leaving = naming = false; return [ENDED[s.why] ? s.why : 'ended']; }
  if (s.pairing || !g.phase || !s.roster.length) return ['connecting'];
  const free = g.phase === 'menu' || g.phase === 'done', away = s.link !== 'on' || !s.screen;
  if (!free || g.fixed) picking = false;
  if (!free) naming = false;
  if (!free && !g.paused) leaving = false;   // somebody else pressed Resume: the race is on again
  // a moment without the link is nobody's business: the card waits for half a second
  if (!away) shownLost = 0; else if (!shownLost) { shownLost = Date.now(); setTimeout(() => draw(), 520); }
  const over = away && Date.now() - shownLost >= 500;
  if (!free) return ['road', over, leaving ? 'leave' : g.paused ? 'paused' : ''];
  const name = leaving ? 'leave' : naming ? 'name' : picking ? 'pick' : g.phase === 'done' ? 'done' : !g.chosen && !g.fixed ? 'pick' : g.nav ? 'nav' : 'wait';
  return [name, over && name !== 'name'];   // (a name can be typed without the screen)
}

function draw(s = phone.state) {
  const [name, over = false, front = ''] = choose(s), g = s.game, r = me();
  if (name === 'name' && view.startsWith('name|')) return;   // nothing moves under the keyboard
  // everything a view is built from; the rest is update()'s
  const key = name === 'connecting' ? name + '|' + s.code : [name, over, over && driven(s), front, r.p, name === 'pick' ? innerWidth > innerHeight : r.id, r.name, g.handle?.title, g.handle?.number, g.lead, g.start, g.out, g.next, g.fixed, g.first, name === 'wait' && !!phone.name, g.acts, name === 'done' && g.rank].join('|');
  if (key !== view || (name === 'pick' && roster !== s.roster)) {
    clearTimeout(nextLine);
    view = key; roster = s.roster;
    P.chrome((name === 'road' || name === 'nav') && !front);   // the thumbs go to the edges in both
    if (name !== 'road') phone.drive(null);
    const keep = name === 'road' && el.classList.contains('road') && el.dataset.who === r.p + r.id ? el : null;   // only the card changes: the thumbs keep their controls
    const next = keep || (VIEWS[name] || ENDED[name])(g);
    next.dataset.who = r.p + r.id;
    next.querySelector(':scope > .pad-ask')?.remove();
    next.classList.toggle('away', over);
    if (next !== el) { el.replaceWith(next); el = next; }
    if (name === 'timeout') el.querySelector('.go').focus({ preventScroll: true });
    // a pause stands in front of the controls and does not take them away: a thumb still on GO goes on when the race does
    ahead?.remove(); ahead = front ? VIEWS[front](g) : null;
    // held upright, its buttons come up where the thumb on GO is: a thumb that lets go and presses again at once means GO
    if (front === 'paused') { const e = ahead; e.inert = true; setTimeout(() => { e.inert = false; }, SETTLE_MS); }
    el.style.visibility = ahead ? 'hidden' : ''; if (ahead) { ahead.classList.toggle('away', over); el.before(ahead); }
    if (over) (ahead || el).append(lost());
  }
  update();
}
/** What changes many times within a view. */
function update() {
  const g = phone.state.game;
  if (el.classList.contains('picking')) {
    const taken = g.taken || {}; if (taken[looking]) looking = g.racer;
    const not = id => g.only && !g.only.includes(id);   // within a cup: only a rival can be taken over
    for (const t of el.querySelectorAll('.racer-tile')) {
      const by = taken[t.dataset.id]; t.disabled = !!by || not(t.dataset.id); t.classList.toggle('taken', t.disabled); t.classList.toggle('sel', t.dataset.id === looking);
      let chip = t.querySelector('em'); if (by && !chip) t.append(chip = h('em')); if (!by) chip?.remove(); else { chip.textContent = `P${by}`; chip.style.background = COLORS[by - 1]; }
    }
    el.querySelector('.btn-label').textContent = t('Choose {racer}', { racer: t(racerOf(looking)?.[1] || '') });
    return;
  }
  if (!el.classList.contains('road')) return;
  // the place, where the Join screen's card says what this player holds
  if (local) {
    const pause = el.querySelector('.pad-pause'), intro = g.phase === 'intro';
    if (intro !== pause.classList.contains('skip')) {
      pause.classList.toggle('skip', intro);
      pause.textContent = intro ? t('Skip') : t('Pause');
      pause.setAttribute('aria-label', intro ? t('Skip') : t('Pause'));
    }
  }
  const at = el.querySelector('.pad-card').children[1];
  if (g.rank && !g.frozen && g.phase === 'race' && at.dataset.r !== String(g.rank)) at.replaceWith(rank(g.rank));
  const box = el.querySelector('.pad-item'), img = box.firstChild, key = g.count ? 'c' + g.count : g.item ? g.item + ':' + (g.uses || '') : g.roll ? 'roll' : '';
  box.classList.toggle('golden', !!g.gold);
  if (key === box.dataset.key) return;
  const came = g.item && !(box.dataset.key || '').startsWith(g.item + ':');   // a new item lands; one fewer of the same does not
  box.dataset.key = key; box.className = 'pad-item ' + (g.count ? 'counting' : g.item ? 'has' : g.roll ? 'rolling' : 'empty'); box.classList.toggle('golden', !!g.gold);
  box.classList.remove('pop'); if (came || g.count) { void box.offsetWidth; box.classList.add('pop'); }
  for (const e of el.querySelectorAll('.pad-uses, .pad-count, .pad-info')) e.remove();
  if (g.count) box.append(h('b', 'pad-count pad-out', String(g.count)));
  if (g.item && !g.count) {
    const item = names ? names.item(g.item) : { img: g.img, name: g.say, desc: g.desc };
    if (item?.img) img.src = art(item.img);
    else { box.classList.add('counting'); box.append(h('b', 'pad-count pad-out', '?')); }
    el.append(h('div', 'pad-info', h('div', 'pad-said pad-out', item?.name || 'Item'), item?.desc && h('p', 'pad-effect', item.desc)));
    if (g.uses) box.append(h('b', 'pad-uses pad-out', `×${g.uses}`));
  }
  clearInterval(rolling);
  if (box.classList.contains('rolling')) {
    const all = names?.rolls || phone.state.rolls;
    if (!all.length) return;
    const turn = () => { if (!box.isConnected) return clearInterval(rolling); img.src = art(all[(at0 = (at0 + 1 + Math.floor(Math.random() * 3)) % all.length)]); };
    turn(); rolling = setInterval(turn, 70);
  }
}
let rolling = 0, at0 = 0;
const art = name => picture(`assets/items/${name}.webp`);
// A paired host can have a newer catalog. Use the same local art for both
// gestures as for the item slot, including when the two editions differ.
phone.itemIcon = id => {
  const img = names ? names.item(id)?.img : phone.state.game.img;
  return img ? art(img) : picture('assets/icons/icon-48.png');
};

/* ---------- start ---------- */
const root = document.documentElement.style, size = () => { root.setProperty('--r', thumbTravel() + 'px'); phone.controls?.rest(); if (view) draw(); };
addEventListener('resize', size); size();
const still = e => e.preventDefault();
document.addEventListener('contextmenu', still);
/** The phone's own buttons. OK and the thumbs' controls answer for themselves. */
const pressed = e => {
  const b = e.target.closest?.('button');
  if (!b || b.disabled || b.closest('.tc') || b.matches('.pad-ok, [data-k]') || !(el.contains(b) || ahead?.contains(b))) return;
  phone.feel(b.matches('.racer-tile') ? 'uiMove' : b.closest('.pad-back') ? 'uiBack' : 'uiConfirm');
};
document.addEventListener('click', pressed, true);
function go(code, until) { onCode(code); picking = leaving = naming = false; looking = null; phone.join(code, until); }
/** The device's own Back, inside an app: what the button on the view does, and in a race a pause. */
function backOut() {
  const s = phone.state, g = s.game;
  if (s.link === 'ended' || s.pairing || !g.phase) return home?.();
  if (leaving || naming || (picking && g.chosen)) { leaving = naming = picking = false; return draw(); }
  if (g.phase === 'race' || g.phase === 'intro') { if (!g.paused) return phone.press('pause'); }
  else if (g.nav) return phone.press('back');
  leaving = true; draw();
}
if (local) local.draw = draw;
else if (code) go(code, deadline); else { phone.state.why = 'code'; draw(); }
return {
  refreshName() {
    if (P.communicationRestricted) { naming = false; phone.rename(''); }
    view = ''; draw();
  },
  phone, join: c => { if (c !== phone.state.code || phone.state.link === 'ended') go(c); }, back: backOut,
  /** The code is gone from the address: ask for one, unless a place is held. */
  ended() { const s = phone.state; if (s.pairing) phone.leave('code'); else if (s.link === 'ended') { s.why = 'code'; draw(); } },
  close() { removeEventListener('resize', size); document.removeEventListener('contextmenu', still); document.removeEventListener('click', pressed, true); clearInterval(rolling); clearTimeout(nextLine); phone.dispose(); ahead?.remove(); return el; },
};
}
