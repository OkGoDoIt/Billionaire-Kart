import { scriptFault } from '../core/fault.js';
/* What a phone shows while it is a controller: one view for each thing the screen says is going on (PadPhone's
   state.game, made by `_picture` in src/pad/screen.js). A view is built when it changes; what moves inside it (place,
   item, the count) is updated in place, so a thumb never loses the control under it. Styles: styles/pad.css. */
import { PadPhone, codeFrom } from './phone.js';
import { thumbTravel } from '../ui/touch.js';
import { ordinalSuffix } from '../core/util.js';
import P from '../platform/platform.js';
import { notify } from '../platform/bridge.js';

const COLORS = ['#ff4d6d', '#38b6ff', '#ffd23c', '#2ee6a6'];   // PLAYER_COLORS in src/ui/menus.js
const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids.flat(9)) if (k != null && k !== false) e.append(k); return e; };
const svg = d => { const s = document.createElement('i'); s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`; return s.firstChild; };
const CHEVRON = { up: 'M4.5 15 12 7.5l7.5 7.5', down: 'M4.5 9 12 16.5 19.5 9', left: 'M15 4.5 7.5 12l7.5 7.5', right: 'M9 4.5 16.5 12 9 19.5' };
const long = text => (text.length > 9 ? ' long' : '');
const out = text => h('h1', 'pad-out', text);
const btn = (label, act, cls = '') => { const b = h('button', 'btn ' + cls, h('span', 'btn-label', label)); b.onclick = act; return b; };
const named = (b, label, act) => { b.setAttribute('aria-label', label); b.onclick = act; return b; };
const back = act => h('div', 'pad-back', named(h('button', 'back', svg(CHEVRON.left)), 'Back', act));
const logo = () => h('div', 'logo', h('div', 'logo-top', 'BILLIONAIRE'), h('div', 'logo-main', ...'KART'.split('').map(c => h('span', '', c))));

const SETTLE_MS = 500;
let view = '', el = document.querySelector('.pad'), ahead = null, picking = false, looking = null, leaving = false, shownLost = 0;
const phone = window.BKPad = new PadPhone({ onChange: draw });
const me = () => { const g = phone.state.game, r = phone.state.roster.find(x => x[0] === g.racer); return { p: g.p || 1, id: g.racer, name: r?.[1] || '', color: r?.[2] || '#333' }; };
/* The website also has the App Store portraits. A native controller has its own edition's portraits in the bundle. */
const picture = path => (P.mode !== 'bundled' && phone.state.store && path.startsWith('assets/portraits/') ? 'editions/store/files/' : '') + path;
const portrait = id => { const i = h('img'); i.alt = ''; i.draggable = false; i.src = picture(`assets/portraits/${id}.webp`); return i; };

/* ---------- how a phone is composed: the racer's card, and the item in a place of its own ---------- */
const PHONE = '<svg viewBox="0 0 30 20" aria-hidden="true"><rect x="1.8" y="1.8" width="26.4" height="16.4" rx="4" fill="none" stroke="currentColor" stroke-width="3.4"/><path d="M23.4 8v4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';   // KINDS.phone in src/ui/join.js
/** The seat the Join screen shows for this player: number, portrait, and name, and while racing the place. */
const card = () => {
  const r = me(), kind = h('span', 'pad-kind'), face = portrait(r.id); kind.innerHTML = PHONE; face.className = 'pad-face';
  return h('div', 'pad-card', h('b', 'pad-pn pad-out', `P${r.p}`), kind, face, h('b', 'pad-name' + long(r.name), r.name));
};
/** The race screen's item slot (src/ui/hud.js), here by the thumb that uses it. update() fills it. */
const slot = () => { const i = h('img'); i.alt = ''; return h('div', 'pad-item empty', i); };
const pad = (cls, ...kids) => { const r = me(), e = h('div', 'pad ' + cls, ...kids); e.style.setProperty('--pc', COLORS[r.p - 1]); e.style.setProperty('--rc', r.color); return e; };
const rank = n => { const e = h('b', 'pad-rank pad-out', String(n), h('span', '', ordinalSuffix(n).toUpperCase())); e.dataset.r = n; return e; };

/* ---------- views ---------- */
const exit = () => {
  if (phone.state.link !== 'ended') phone.leave();
  location.replace(P.mode === 'bundled' ? '/?go=menu' : '/play?go=menu');
};
const plain = (...kids) => h('div', 'pad plain', back(exit), ...kids);
const again = () => phone.join(phone.state.code);
const ask = (title, note) => {
  const input = h('input', 'pad-code'), form = h('form', '', input, btn('Pair', null, 'go'));
  Object.assign(input, { maxLength: 4, autocomplete: 'off', spellcheck: false }); input.setAttribute('autocapitalize', 'characters'); input.setAttribute('aria-label', 'Code');
  form.onsubmit = e => { e.preventDefault(); const c = codeFrom(input.value); if (c) go(c); else input.focus(); };
  return plain(out(title), note && h('p', '', note), form);
};
const ENDED = {
  code: () => ask('Controller code'),
  room_code: () => plain(out('That’s a room code'), h('p', '', 'Join to race on this device.'),
    btn('Join room ' + phone.state.code, () => location.replace((P.mode === 'bundled' ? '/' : '/play') + '?go=online&room=' + phone.state.code), 'go')),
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
const change = () => btn('Change racer', () => { picking = true; looking = null; draw(); });
const acts = g => (g.acts || []).map((label, i) => btn(label, () => phone.say({ act: i }), i ? '' : 'go' + (label.length > 10 ? ' long' : '')));
const VIEWS = {
  connecting: () => plain(logo(), out('Connecting…')),
  pick: g => {
    looking ||= g.racer;
    const choose = btn('', () => { picking = false; phone.say({ racer: looking }); phone.state.game.chosen = true; phone.state.game.racer = looking; draw(); }, 'go');
    const tiles = phone.state.roster.map(([id, name, color]) => { const t = h('button', 'racer-tile' + long(name) + (long(name) && !name.includes(' ') ? ' word' : ''), portrait(id), h('span', '', name)); t.style.setProperty('--rc', color); t.dataset.id = id; t.onclick = () => { looking = id; update(); }; return t; });
    const grid = h('div', 'pad-grid', tiles); grid.style.setProperty('--across', Math.ceil(tiles.length / 2));
    return pad('picking', h('div', 'pad-pick', h('header', '', back(askLeave), h('b', 'pad-out', `P${me().p}`), out('Pick your racer'), innerWidth > innerHeight && choose), grid, innerWidth <= innerHeight && choose));
  },
  wait: g => aside(g.acts ? acts(g) : (g.out || !g.lead) && h('p', '', g.out ? 'You’re in the next race.' : g.start ? 'Waiting for Player 1 to start.' : 'Player 1 is choosing the next race.'), !g.fixed && change()),
  done: g => {
    const won = g.rank === 1 && h('h2', 'pad-out', g.cup ? 'Champion!' : 'You win!');
    const e = aside(g.acts ? h('div', 'pad-won', rank(g.rank), won) : [rank(g.rank), won], g.acts ? acts(g) : g.next && !g.lead && h('p', '', 'Player 1 is choosing the next race.'), g.next && !g.fixed && change());
    e.querySelector('.pad-side').classList.add(g.acts ? 'won' : 'told');
    return e;
  },
  paused: () => beside(out('Paused'), btn('Resume', () => phone.say({ resume: 1 }), 'go'), btn('Leave race', askLeave, 'danger')),
  leave: () => beside(out('Leave the race?'), btn('Leave', () => { leaving = false; phone.leave(); }, 'danger'), btn('Cancel', () => { leaving = false; draw(); })),
  nav: () => pad('nav', card(), back(() => phone.press('back')), named(h('button', 'pad-disconnect', 'Leave'), 'Leave', askLeave),
    h('div', 'pad-keys', ['up', 'left', 'right', 'down'].map(k => { const b = named(h('button', '', svg(CHEVRON[k])), k[0].toUpperCase() + k.slice(1), () => {}); b.dataset.k = k; hold(b, k); return b; })),
    (() => { const b = h('button', 'pad-ok', h('b', 'pad-out', 'OK')); b.onclick = () => { phone.haptics.tap(8); phone.press('confirm'); }; return b; })()),
  road: () => { const e = pad('road', card(), slot(), named(h('button', 'pad-pause', 'II'), 'Pause', () => phone.press('pause'))); phone.drive(e); return e; },
};
/** An arrow goes once when pressed, and again and again while held, as a controller's does (Input._padMenus). */
function hold(b, name) {
  let t = 0; const stop = () => clearTimeout(t), go = ms => { phone.press(name); t = setTimeout(() => go(120), ms); };
  b.addEventListener('pointerdown', e => { e.preventDefault(); stop(); phone.haptics.tap(8); go(380); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) b.addEventListener(ev, stop);
}

/** Only a race that is running has anything drive the kart: not a paused one, and not one whose screen has gone. */
const driven = s => s.screen && s.game.phase === 'race' && !s.game.paused;
const lost = () => h('div', 'pad-ask', out('Reconnecting…'), driven(phone.state) && h('p', '', 'Your kart is on autopilot.'));

/** Which view this state asks for, whether the link is down, and, in a race, the question that stands in front of it. */
function choose(s) {
  const g = s.game;
  if (s.link === 'ended') { picking = leaving = false; if (P.fullscreen.isOn()) P.fullscreen.set(false); return [ENDED[s.why] ? s.why : 'ended']; }
  if (!g.phase || !s.roster.length) return ['connecting'];
  const free = g.phase === 'menu' || g.phase === 'done', away = s.link !== 'on' || !s.screen;
  if (!free || g.fixed) picking = false;
  if (!free && !g.paused) leaving = false;   // somebody else pressed Resume: the race is on again
  // a moment without the link is nobody's business: the card waits for half a second
  if (!away) shownLost = 0; else if (!shownLost) { shownLost = Date.now(); setTimeout(() => draw(), 520); }
  const over = away && Date.now() - shownLost >= 500;
  if (!free) return ['road', over, leaving ? 'leave' : g.paused ? 'paused' : ''];
  const name = leaving ? 'leave' : picking ? 'pick' : g.phase === 'done' ? 'done' : !g.chosen && !g.fixed ? 'pick' : g.nav ? 'nav' : 'wait';
  return [name, over];
}

function draw(s = phone.state) {
  const [name, over = false, front = ''] = choose(s), g = s.game, r = me();
  // everything a view is built from; the rest is update()'s
  const key = [name, over, over && driven(s), front, r.p, name === 'pick' ? innerWidth > innerHeight : r.id, r.name, g.lead, g.start, g.out, g.next, g.fixed, g.acts, name === 'done' && g.rank, s.roster.length].join('|');
  if (key !== view) {
    view = key;
    P.chrome(name === 'road' && !front);
    if (name !== 'road') phone.drive(null);
    const keep = name === 'road' && el.classList.contains('road') && el.dataset.who === r.p + r.id ? el : null;   // only the card changes: the thumbs keep their controls
    const next = keep || (VIEWS[name] || ENDED[name])(g);
    next.dataset.who = r.p + r.id;
    next.querySelector(':scope > .pad-ask')?.remove();
    next.classList.toggle('away', over);
    if (next !== el) { el.replaceWith(next); el = next; }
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
    for (const t of el.querySelectorAll('.racer-tile')) {
      const by = taken[t.dataset.id]; t.disabled = !!by; t.classList.toggle('taken', !!by); t.classList.toggle('sel', t.dataset.id === looking);
      let chip = t.querySelector('em'); if (by && !chip) t.append(chip = h('em')); if (!by) chip?.remove(); else { chip.textContent = `P${by}`; chip.style.background = COLORS[by - 1]; }
    }
    el.querySelector('.btn-label').textContent = `Choose ${phone.state.roster.find(x => x[0] === looking)?.[1] || ''}`;
    return;
  }
  if (!el.classList.contains('road')) return;
  // the place, where the Join screen's card says what this player holds
  const at = el.querySelector('.pad-card').children[1];
  if (g.rank && !g.frozen && g.phase === 'race' && at.dataset.r !== String(g.rank)) at.replaceWith(rank(g.rank));
  const box = el.querySelector('.pad-item'), img = box.firstChild, key = g.count ? 'c' + g.count : g.item ? g.item + (g.uses || '') : g.roll ? 'roll' : '';
  box.classList.toggle('golden', !!g.gold);
  if (key === box.dataset.key) return;
  const came = g.item && !(box.dataset.key || '').startsWith(g.item);   // a new item lands; one fewer of the same does not
  box.dataset.key = key; box.className = 'pad-item ' + (g.count ? 'counting' : g.item ? 'has' : g.roll ? 'rolling' : 'empty'); box.classList.toggle('golden', !!g.gold);
  box.classList.remove('pop'); if (came || g.count) { void box.offsetWidth; box.classList.add('pop'); }
  for (const e of el.querySelectorAll('.pad-uses, .pad-count, .pad-said')) e.remove();
  if (g.count) box.append(h('b', 'pad-count pad-out', String(g.count)));
  if (g.item) { img.src = art(g.img); el.append(h('div', 'pad-said pad-out', g.say)); if (g.uses) box.append(h('b', 'pad-uses pad-out', `×${g.uses}`)); }
  clearInterval(rolling);
  if (box.classList.contains('rolling')) { const turn = () => { if (!box.isConnected) return clearInterval(rolling); const all = phone.state.rolls; img.src = art(all[(at0 = (at0 + 1 + Math.floor(Math.random() * 3)) % all.length)]); }; turn(); rolling = setInterval(turn, 70); }
}
let rolling = 0, at0 = 0;
const art = name => picture(`assets/items/${name}.webp`);

/* ---------- start ---------- */
/* On Android a slide from the side of the screen is Back, and steering starts there. In full screen such a slide goes to the
   game, until the system shows its bars again: then one more ends full screen. So every touch that ends asks for it again
   (a browser allows that only then), and one Back after that finds an entry of our own and stays on the page. An iPhone
   has neither the problem nor the means. */
if (!P.native && P.os === 'android') addEventListener('pointerup', () => {
  if (phone.state.link === 'ended') return;
  if (!history.state?.pad) history.pushState({ pad: true }, '');
  if (P.fullscreen.supported && !P.fullscreen.isOn()) P.fullscreen.set(true);
});
const root = document.documentElement.style, size = () => { root.setProperty('--r', thumbTravel() + 'px'); if (view) draw(); };
addEventListener('resize', size); size();
document.addEventListener('contextmenu', e => e.preventDefault());
function go(code) { if (codeFrom(location.hash) !== code) history.replaceState(history.state, '', location.pathname + '#' + code); picking = leaving = false; looking = null; phone.join(code); }
const opened = () => { const c = codeFrom(location.hash), s = phone.state; if (!c) { if (s.link === 'ended') { s.why = 'code'; draw(); } } else if (c !== s.code || s.link === 'ended') go(c); };
addEventListener('hashchange', opened);   // another code scanned into the same tab
P.state({ screen: 'controller' });
P.backHandling(true);
P.on('back', () => {
  if (leaving) { leaving = false; draw(); }
  else if (phone.state.link === 'ended' || !phone.state.game.phase) exit();
  else if (el.classList.contains('road') && !ahead) phone.press('pause');
  else if (el.classList.contains('nav')) phone.press('back');
  else askLeave();
});
opened();
notify('app.ready');

/* ---------- statistics (docs/analytics.md) ---------- */
/* That this phone was a controller for that screen: two people in one room. Asked for once it has a seat, so joining waits for nothing. */
let told = null, faults = 0;
// This is a top-level app page, too. Honor the saved switch before reporting anything, even when
// web storage was cleared. Native failures go through the same queue as the game.
const begin = async () => {
  globalThis.BKTallyPage = 'pad';
  const tally = await import('../core/tally.js');
  if (P.mode === 'bundled') {
    // Save.reconcile needs the same merge as the main page, even with empty web storage.
    await import('../moved.js');
    const { Save } = await import('../core/save.js');
    tally.savedChoice(new Save().settings.statistics);
    tally.askApp();
  }
  return tally;
};
const nativeVisit = P.native ? begin().catch(() => null) : null;
// until then a fault of this page goes by itself, with no visit to belong to (docs/problems.md)
const fault = (message, error, event) => {
  if (nativeVisit || P.edition === 'store' || told || faults++ >= 3) return;
  const at = Date.now();
  fetch('/api/problem', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ sent: at, list: [{ id: at.toString(36) + Math.random().toString(36).slice(2, 10), n: 'error', t: at, p: { ...scriptFault(message, error, event), on: 'pad' } }] }) }).catch(() => {});
};
addEventListener('error', e => { if (e.message) fault(e.message, e.error, e); });
addEventListener('unhandledrejection', e => fault(e.reason?.message ?? e.reason, e.reason));
const tell = setInterval(() => {
  const { link, code } = phone.state;
  if (link !== 'on' || !code || code === told) return;
  told = code;
  (nativeVisit || begin()).then(tally => tally?.track('page', { name: 'pad', pad: code })).catch(() => clearInterval(tell));
}, 3000);
