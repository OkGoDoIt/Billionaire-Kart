/* What a phone shows while it is a controller: one view for each thing the screen says is going on (PadPhone's
   state.game, made by `_picture` in src/pad/screen.js). A view is built when it changes; what moves inside it (place,
   item, drift, the count) is updated in place, so a thumb never loses the control under it. Styles: styles/pad.css. */
import { PadPhone, codeFrom } from './phone.js';
import { thumbTravel } from '../ui/touch.js';
import { ordinalSuffix } from '../core/util.js';

const COLORS = ['#ff4d6d', '#38b6ff', '#ffd23c', '#2ee6a6'];   // PLAYER_COLORS in src/ui/menus.js
const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids.flat(9)) if (k != null && k !== false) e.append(k); return e; };
const svg = d => { const s = document.createElement('i'); s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`; return s.firstChild; };
const CHEVRON = { up: 'M4.5 15 12 7.5l7.5 7.5', down: 'M4.5 9 12 16.5 19.5 9', left: 'M15 4.5 7.5 12l7.5 7.5', right: 'M9 4.5 16.5 12 9 19.5' };
const long = text => (text.length > 9 ? ' long' : '');
const out = text => h('h1', 'pad-out', text);
const btn = (label, act, cls = '') => { const b = h('button', 'btn ' + cls, h('span', 'btn-label', label)); b.onclick = act; return b; };
const named = (b, label, act) => { b.setAttribute('aria-label', label); b.onclick = act; return b; };
const back = (act, cls = '') => h('div', 'pad-back ' + cls, named(h('button', 'back', svg(CHEVRON.left)), 'Back', act));
const logo = () => h('div', 'logo', h('div', 'logo-top', 'BILLIONAIRE'), h('div', 'logo-main', ...'KART'.split('').map(c => h('span', '', c))));

let view = '', el = document.querySelector('.pad'), picking = false, looking = null, leaving = false, shownLost = 0;
const phone = window.BKPad = new PadPhone({ onChange: draw });
const me = () => { const g = phone.state.game, r = phone.state.roster.find(x => x[0] === g.racer); return { p: g.p || 1, id: g.racer, name: r?.[1] || '', color: r?.[2] || '#333' }; };
const portrait = id => { const i = h('img'); i.alt = ''; i.draggable = false; i.src = `assets/portraits/${id}.webp`; return i; };

/* ---------- the racer: the one place that says how a phone is composed ---------- */
const stage = () => { const r = me(); return h('div', 'pad-stage', h('i', 'pad-check l'), h('div', 'pad-slab', portrait(r.id)), h('i', 'pad-check r'), h('div', 'pad-plate', h('b', 'pad-name' + long(r.name), r.name))); };
const pad = (cls, ...kids) => { const r = me(), e = h('div', 'pad ' + cls, ...kids); e.style.setProperty('--pc', COLORS[r.p - 1]); e.style.setProperty('--rc', r.color); return e; };
const number = () => h('b', 'pad-pn pad-out', `P${me().p}`);
const rank = n => { const e = h('b', 'pad-rank pad-out', String(n), h('span', '', ordinalSuffix(n).toUpperCase())); e.dataset.r = n; return e; };

/* ---------- views ---------- */
const plain = (...kids) => h('div', 'pad plain', ...kids);
const again = () => phone.join(phone.state.code);
const ask = (title, note) => {
  const input = h('input', 'pad-code'), form = h('form', '', input, btn('Join', null, 'go'));
  Object.assign(input, { maxLength: 4, autocomplete: 'off', spellcheck: false }); input.setAttribute('autocapitalize', 'characters'); input.setAttribute('aria-label', 'Code');
  form.onsubmit = e => { e.preventDefault(); const c = codeFrom(input.value); if (c) go(c); else input.focus(); };
  return plain(out(title), note && h('p', '', note), form);
};
const ENDED = {
  code: () => ask('Enter the code'),
  no_code: () => ask('No race has that code', 'Check the four letters under the QR code.'),
  full: () => plain(out('All four seats are taken'), btn('Try again', again)),
  tries: () => plain(out('Too many wrong codes'), h('p', '', 'Try again in a few minutes.')),
  left: () => plain(out('You left the race'), btn('Join again', again)),
  replaced: () => plain(out('Open in another tab'), btn('Play here', again)),
  ended: () => ask('That race has ended', 'Enter a new code, or scan one.'),
};
const aside = (leads, ...kids) => pad('aside', stage(), back(() => { leaving = true; draw(); }), h('div', 'pad-side', ...kids));
const change = () => btn('Change racer', () => { picking = true; looking = null; draw(); });
const acts = g => (g.acts || []).map((label, i) => btn(label, () => phone.say({ act: i }), i ? '' : 'go' + (label.length > 10 ? ' long' : '')));
const VIEWS = {
  connecting: () => plain(logo(), out('Connecting…')),
  pick: g => {
    looking ||= g.racer;
    const choose = btn('', () => { picking = false; phone.say({ racer: looking }); phone.state.game.chosen = true; phone.state.game.racer = looking; draw(); }, 'go');
    const tiles = phone.state.roster.map(([id, name, color]) => { const t = h('button', 'racer-tile' + long(name) + (long(name) && !name.includes(' ') ? ' word' : ''), portrait(id), h('span', '', name)); t.style.setProperty('--rc', color); t.dataset.id = id; t.onclick = () => { looking = id; update(); }; return t; });
    const grid = h('div', 'pad-grid', tiles); grid.style.setProperty('--across', Math.ceil(tiles.length / 2));
    return pad('picking', h('div', 'pad-pick', h('header', '', h('b', 'pad-out', `P${me().p}`), out('Pick your racer'), innerWidth > innerHeight && choose), grid, innerWidth <= innerHeight && choose));
  },
  wait: g => aside(g.lead, h('h1', 'pad-out', `P${me().p}`), g.acts ? acts(g) : h('p', '', g.out ? 'You’re in the next race.' : g.start ? 'Waiting for Player 1 to start.' : 'Player 1 is choosing the next race.'), !g.fixed && change()),
  done: g => {
    const e = aside(g.lead, rank(g.rank), g.rank === 1 && h('h2', 'pad-out', g.cup ? 'Champion!' : 'You win!'), g.acts ? acts(g) : g.next && !g.lead && h('p', '', 'Player 1 is choosing the next race.'));
    if (!g.acts) e.querySelector('.pad-side').classList.add('told');
    return e;
  },
  nav: () => pad('nav', stage(), number(), back(() => phone.press('back'), 'alt'),
    h('div', 'pad-keys', ['up', 'left', 'right', 'down'].map(k => { const b = named(h('button', '', svg(CHEVRON[k])), k[0].toUpperCase() + k.slice(1), () => {}); b.dataset.k = k; hold(b, k); return b; })),
    (() => { const b = h('button', 'pad-ok', h('b', 'pad-out', 'OK')); b.onclick = () => { phone.haptics.tap(8); phone.press('confirm'); }; return b; })()),
  road: () => { const e = pad('road', stage(), number(), named(h('button', 'pad-pause', 'II'), 'Pause', () => phone.press('pause')), h('i', 'pad-rim')); phone.drive(e); return e; },
};
/** An arrow goes once when pressed, and again and again while held, as a controller's does (Input._padMenus). */
function hold(b, name) {
  let t = 0; const stop = () => clearTimeout(t), go = ms => { phone.press(name); t = setTimeout(() => go(120), ms); };
  b.addEventListener('pointerdown', e => { e.preventDefault(); stop(); phone.haptics.tap(8); go(380); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) b.addEventListener(ev, stop);
}

/* ---------- a word in the way ---------- */
const card = (cls, ...kids) => h('div', 'pad-card ' + cls, ...kids);
const CARDS = {
  lost: g => card('wait', out('Reconnecting…'), g.phase === 'race' && h('p', '', 'Your kart is on autopilot.')),
  leave: () => card('', out('Leave the race?'), btn('Leave', () => { leaving = false; phone.leave(); }, 'danger'), btn('Cancel', () => { leaving = false; draw(); })),
  paused: () => card('', out('Paused'), btn('Resume', () => phone.say({ resume: 1 }), 'go'), btn('Leave race', () => { leaving = true; draw(); }, 'danger')),
};

/** Which view, and which card over it, this state asks for. */
function choose(s) {
  const g = s.game;
  if (s.link === 'ended') { picking = leaving = false; return [ENDED[s.why] ? s.why : 'ended', '']; }
  if (!g.phase || !s.roster.length) return ['connecting', ''];
  const free = g.phase === 'menu' || g.phase === 'done', away = s.link !== 'on' || !s.screen;
  if (!free || g.fixed) picking = false;
  if (!free && !g.paused) leaving = false;   // somebody else pressed Resume: the race is on again
  // a moment without the link is nobody's business: the card waits for half a second
  if (!away) shownLost = 0; else if (!shownLost) { shownLost = Date.now(); setTimeout(() => draw(), 520); }
  const over = away && Date.now() - shownLost >= 500 ? 'lost' : leaving ? 'leave' : g.paused ? 'paused' : '';
  const name = !free ? 'road' : g.phase === 'done' ? 'done' : (picking || !g.chosen) && !g.fixed ? 'pick' : g.nav ? 'nav' : 'wait';
  return [name, over];
}

function draw(s = phone.state) {
  const [name, over] = choose(s), g = s.game, r = me();
  // everything a view is built from; the rest is update()'s
  const key = [name, over, r.p, name === 'pick' ? innerWidth > innerHeight : r.id, r.name, g.lead, g.start, g.out, g.next, g.fixed, g.acts, name === 'done' && g.rank, s.roster.length].join('|');
  if (key !== view) {
    view = key;
    if (name !== 'road') phone.drive(null);
    const keep = name === 'road' && el.classList.contains('road') && el.dataset.who === r.p + r.id ? el : null;   // only the card changes: the thumbs keep their controls
    const next = keep || (VIEWS[name] || ENDED[name])(g);
    next.dataset.who = r.p + r.id;
    next.querySelector(':scope > .pad-card')?.remove();
    next.classList.toggle('away', !!over); next.classList.toggle('asking', over === 'leave' || over === 'paused');
    if (over) next.append(CARDS[over](g));
    if (next !== el) { el.replaceWith(next); el = next; }
  }
  update();
}
/** What changes many times within a view. */
function update() {
  const g = phone.state.game;
  if (el.classList.contains('picking')) {
    const taken = g.taken || {}; if (taken[looking]) looking = g.racer;
    for (const t of el.querySelectorAll('.racer-tile')) {
      const by = taken[t.dataset.id]; t.disabled = !!by; t.classList.toggle('taken', !!by); t.classList.toggle('sel', t.dataset.id === looking);
      let chip = t.querySelector('em'); if (by && !chip) t.append(chip = h('em')); if (!by) chip?.remove(); else { chip.textContent = `P${by}`; chip.style.background = COLORS[by - 1]; }
    }
    el.querySelector('.btn-label').textContent = `Choose ${phone.state.roster.find(x => x[0] === looking)?.[1] || ''}`;
    return;
  }
  if (!el.classList.contains('road')) return;
  const at = el.querySelector('.pad-rank');
  if (g.count || !g.rank || g.phase === 'intro') at?.remove(); else if (!at || at.dataset.r !== String(g.rank)) { const n = rank(g.rank); if (at) at.replaceWith(n); else el.querySelector('.pad-pause').before(n); }
  let count = el.querySelector('.pad-count'); el.classList.toggle('counting', !!g.count);
  if (!g.count) count?.remove(); else { if (!count) el.append(count = h('b', 'pad-count pad-out')); count.textContent = g.count; }
  let item = el.querySelector('.pad-item'); el.classList.toggle('has-item', !!g.img);
  if (!g.img) item?.remove(); else { if (!item) { item = h('div', 'pad-item', h('img')); item.firstChild.alt = ''; el.append(item); } const src = `assets/items/${g.img}.webp`; if (item.firstChild.getAttribute('src') !== src) item.firstChild.src = src; }
  if (g.tier) el.dataset.tier = g.tier; else delete el.dataset.tier;
}

/* ---------- start ---------- */
const root = document.documentElement.style, size = () => { root.setProperty('--r', thumbTravel() + 'px'); if (view) draw(); };
addEventListener('resize', size); size();
document.addEventListener('contextmenu', e => e.preventDefault());
function go(code) { if (codeFrom(location.hash) !== code) history.replaceState(null, '', location.pathname + '#' + code); picking = leaving = false; looking = null; phone.join(code); }
const opened = () => { const c = codeFrom(location.hash), s = phone.state; if (!c) { if (s.link === 'ended') { s.why = 'code'; draw(); } } else if (c !== s.code || s.link === 'ended') go(c); };
addEventListener('hashchange', opened);   // another code scanned into the same tab
opened();
