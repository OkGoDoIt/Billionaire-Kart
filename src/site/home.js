/* The website's front page (home.html, styles/home.css): the films, the live numbers, and the right way in for this
   device. The words and pictures are already in the page (tools/gen-home.mjs), so it reads the same without this. */
import { STORES } from './stores.js';
import { tierOf, fmtMoney } from '../content/valuation.js';
import { handleName } from '../content/handles.js';

const $ = (sel, root = document) => root.querySelector(sel), $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(k => k != null)); return e; };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, thrifty = !!navigator.connection?.saveData;

/* Who sent this visitor: the game's own statistics would otherwise see every visit come from this page (src/core/tally.js). */
try {
  const ref = document.referrer, outside = ref && new URL(ref).host !== location.host;
  if (outside || /[?&]utm_/.test(location.search)) sessionStorage.setItem('bk-came-from', JSON.stringify({ ref: outside ? ref : '', query: location.search }));
} catch { /* no storage */ }

/* ---------- the way in ---------- */
export function device(ua = navigator.userAgent, touches = navigator.maxTouchPoints) {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touches > 1)) return 'ios';
  return /Android/.test(ua) ? 'android' : /Windows/.test(ua) ? 'windows' : /Macintosh/.test(ua) ? 'mac' : /Linux/.test(ua) ? 'linux' : 'other';
}
function waysIn() {
  const here = device(), live = STORES.filter(s => s.url), lead = live.find(s => s.leads.includes(here)), rest = live.filter(s => s !== lead);
  const link = (href, cls, ...kids) => { const a = el('a', cls, ...kids); a.href = href; return a; };
  for (const box of $$('.ways')) {
    if (lead) {   // its own store first, the browser right beside it
      $('.play', box).classList.remove('go', 'big');
      box.prepend(link(lead.url, 'btn go big store', lead.button, el('small', '', lead.on)));
    }
    const also = $('.also', box.parentNode);
    // a phone without a store app can still have the game on its Home Screen; the game's own sheet says how
    if (!lead && (here === 'ios' || here === 'android')) also.append(link('play?get=app', '', 'Add it to your Home Screen'));
    if (rest.length) also.append(el('span', '', 'Also on'), ...rest.map(s => link(s.url, '', s.name)));
    also.hidden = !also.childElementCount;
  }
}

/* ---------- films ---------- */
const playing = new Set();
/** The film in a frame, made the first time it is wanted. */
function film(frame) {
  let v = $('video', frame);
  if (!v) {
    v = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, preload: 'auto' });
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
    for (const [src, type] of [[frame.dataset.av1, 'video/mp4; codecs="av01.0.08M.10"'], [frame.dataset.film, 'video/mp4']]) if (src) v.append(Object.assign(document.createElement('source'), { src, type }));
    v.addEventListener('playing', () => { if (playing.has(frame)) frame.classList.add('on'); });
    frame.append(v);
  }
  return v;
}
function start(frame) { playing.add(frame); frame.classList.add('wanted'); film(frame).play().catch(() => stop(frame)); }
/** Back to the picture. */
function stop(frame) { playing.delete(frame); frame.classList.remove('wanted', 'hovered', 'on'); $('video', frame)?.pause(); }
/** One film at a time, besides the one behind the title. */
function only(frame) { for (const f of [...playing]) if (f !== frame && !f.matches('.hero-film')) stop(f); start(frame); }

function films() {
  for (const frame of $$('.film')) {
    const button = $('button', frame), card = frame.closest('.track');
    if (!button) continue;   // the one behind the title has its own
    // a press keeps a film going that only the mouse had started, and stops one that was asked for
    button.addEventListener('click', () => { if (frame.classList.contains('wanted') && !frame.classList.contains('hovered')) stop(frame); else { frame.classList.remove('hovered'); only(frame); } });
    if (!card || calm || thrifty) continue;
    let wait = 0;   // a mouse resting on a track plays it, and leaving puts the picture back
    card.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') wait = setTimeout(() => { if (frame.classList.contains('wanted')) return; only(frame); frame.classList.add('hovered'); }, 140); });
    card.addEventListener('pointerleave', e => { if (e.pointerType !== 'mouse') return; clearTimeout(wait); if (frame.classList.contains('hovered')) stop(frame); });
  }
  // out of sight, nothing plays
  const seen = new IntersectionObserver(list => { for (const { target, isIntersecting } of list) if (!isIntersecting && playing.has(target)) stop(target); });
  for (const frame of $$('.film')) seen.observe(frame);

  const hero = $('.hero-film'), pause = $('.hero-pause');
  let held = calm || thrifty, near = false;
  const apply = () => {
    if (near && !held) start(hero); else stop(hero);
    pause.hidden = false; pause.setAttribute('aria-label', held ? 'Play the film' : 'Pause the film'); pause.classList.toggle('held', held);
  };
  pause.addEventListener('click', () => { held = !held; apply(); });
  new IntersectionObserver(([e]) => { near = e.isIntersecting; apply(); }).observe(hero);
}

/* ---------- live numbers ---------- */
const time = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const ask = path => fetch(path, { signal: AbortSignal.timeout(10000) }).then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
async function board() {
  const data = await ask('api/leaderboard?board=all&limit=5'), rows = (Array.isArray(data?.rows) ? data.rows : []).filter(r => Number.isFinite(r.valuation));
  const box = $('.rich');
  if (!rows.length) { box.classList.add('empty'); return; }
  $('.rich-list', box).replaceChildren(...rows.map(r => el('li', '', el('b', '', String(r.rank)), el('span', '', handleName(r.handle), el('small', '', tierOf(r.valuation).name)), el('strong', '', fmtMoney(r.valuation)))));
  box.classList.add('some');
}
async function numbers() {
  const s = await ask('api/stats');
  const facts = [[s.finishes, 'finish line crossed', 'finish lines crossed'], [s.laps, 'lap driven', 'laps driven'], [s.hits, 'rival hit', 'rivals hit']].filter(([v]) => v > 0);
  const box = $('.facts');
  box.replaceChildren(...facts.map(([v, one, many]) => el('div', '', el('b', '', v.toLocaleString('en-US')), v === 1 ? one : many)));
  box.hidden = !facts.length;
  const name = (kind, id, tag) => (id ? document.getElementById(`${kind}-${id}`)?.querySelector(tag)?.textContent : null);
  const track = name('track', s.track, 'h4'), racer = name('racer', s.racer, 'h3'), likes = $('.likes');
  if (track && racer) { likes.replaceChildren('Most raced track: ', el('b', '', track), '. Most raced mogul: ', el('b', '', racer), '.'); likes.hidden = false; }
  for (const r of s.records || []) {
    const line = document.getElementById(`track-${r.track}`)?.querySelector('.record');
    if (line && Number.isFinite(r.seconds)) { line.replaceChildren('Record ', el('b', '', time(r.seconds)), ` by ${handleName(r.handle)}`); line.hidden = false; }
  }
}

waysIn();
films();
// the little bar with Play on it comes in once the big button has gone
new IntersectionObserver(([e]) => $('.bar').classList.toggle('in', !e.isIntersecting && e.boundingClientRect.top < 0)).observe($('.hero .ways'));
// asked for only when someone scrolls that way; the page says nothing about numbers it could not get
const once = (sel, fn) => new IntersectionObserver((list, self) => { if (list.some(e => e.isIntersecting)) { self.disconnect(); fn().catch(() => {}); } }, { rootMargin: '600px' }).observe($(sel));
once('.tracks', numbers);
once('.rich', board);

/* ---------- statistics (docs/analytics.md) ---------- */
/* That the page was opened, which link was pressed, and how far down the reader got. The game carries the same visit on.
   Asked for once the page has nothing better to do, and the page is the same without it. */
function tally() {
  globalThis.BKTallyPage = 'site';
  Promise.all([import('../core/tally.js'), import('../core/links.js')]).then(([{ track, whenLeaving }, { markAddress }]) => {
    markAddress();
    const parts = $$('.hero, main > section, .foot').map(part => ({ part, name: part.classList[0] }));
    let deepest = -1;
    const seen = new IntersectionObserver(list => { for (const { target, isIntersecting } of list) if (isIntersecting) deepest = Math.max(deepest, parts.findIndex(p => p.part === target)); }, { threshold: 0.1 });
    for (const { part } of parts) seen.observe(part);
    track('page', { name: 'front' });
    whenLeaving(() => ({ screen: 'front', part: parts[deepest]?.name, deep: parts.length ? Math.round((deepest + 1) / parts.length * 100) / 100 : undefined }));
    document.addEventListener('click', e => {
      const a = e.target.closest?.('a[href]'); if (!a) return;
      const to = new URL(a.href, location.href), inside = to.host === location.host;
      track('press', { on: 'front', to: inside ? (to.pathname + to.search + to.hash).slice(0, 80) : to.host, play: (inside && to.pathname === '/play') || undefined });
    }, { capture: true });
  }).catch(() => { /* the page goes without */ });
}
(globalThis.requestIdleCallback || (fn => setTimeout(fn, 300)))(tally, { timeout: 1500 });
