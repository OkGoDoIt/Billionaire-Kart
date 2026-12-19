/* The website's front page (home.html, styles/home.css): the films, the live numbers, and the right way in for this
   device. The words and pictures are already in the page (tools/gen-home.mjs), so it reads the same without this. */
import { STORES } from './stores.js';
import { tierOf, fmtMoney } from '../content/valuation.js';
import { handleName } from '../content/handles.js';
import { fmtTime } from '../core/util.js';
import { aimToPlay, warm } from './warm.js';

const $ = (sel, root = document) => root.querySelector(sel), $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(k => k != null)); return e; };
const hover = matchMedia('(hover: hover)');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, thrifty = !!navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType);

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
    const others = [...(lead?.more?.url ? [lead.more] : []), ...rest];
    if (others.length) also.append(el('span', '', 'Also on'), ...others.map(s => link(s.url, '', s.name)));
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
function stop(frame) {
  playing.delete(frame);
  frame.classList.remove('wanted', 'on');
  $('button', frame).setAttribute('aria-pressed', 'false');
  $('video', frame)?.pause();
}
/** One film at a time, besides the one behind the title. */
function only(frame) { for (const f of [...playing]) if (f !== frame) stop(f); start(frame); }

function films() {
  for (const frame of $$('.film')) {
    const button = $('button', frame), card = frame.closest('.track');
    if (!button) continue;   // the one behind the title has its own
    // A press keeps a hover preview playing after the pointer leaves. Only a deliberate press latches the button.
    let wait = 0;
    const pressed = () => button.getAttribute('aria-pressed') === 'true';
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      clearTimeout(wait);
      if (pressed()) return stop(frame);
      button.setAttribute('aria-pressed', 'true');
      if (!playing.has(frame)) only(frame);
    });
    if (!card || calm || thrifty) continue;
    // A mouse resting on a track plays it, and leaving puts the picture back.
    card.addEventListener('pointerenter', e => {
      if (hover.matches && e.pointerType === 'mouse') wait = setTimeout(() => { if (!playing.has(frame)) only(frame); }, 140);
    });
    card.addEventListener('pointerleave', e => {
      if (e.pointerType !== 'mouse') return;
      clearTimeout(wait);
      if (playing.has(frame) && !pressed()) stop(frame);
    });
  }
  // out of sight, nothing plays
  const seen = new IntersectionObserver(list => { for (const { target, isIntersecting } of list) if (!isIntersecting && playing.has(target)) stop(target); });
  for (const frame of $$('.film:not(.hero-film)')) seen.observe(frame);

  heroFilm();
}

/* The film behind the title. It is in the page itself and starts with it. A browser may still refuse (an iPhone in Low
   Power Mode) or break it off (a tab opened in the background), so it is asked again whenever that may have changed. */
function heroFilm() {
  const hero = $('.hero-film'), pause = $('.hero-pause'), still = $('img', hero);
  let wanted = !calm && !thrifty, near = true, moving = null;
  const on = () => !!moving || (!!$('video', hero) && !$('video', hero).paused);
  const say = () => { const is = on(); pause.hidden = false; pause.setAttribute('aria-label', is ? 'Pause the film' : 'Play the film'); pause.classList.toggle('held', !is); };
  const watch = v => {
    if (v.dataset.watched) return v;
    v.addEventListener('transitionend', e => { if (e.propertyName === 'opacity') hero.classList.remove('opening'); });
    v.dataset.watched = '1';
    v.addEventListener('playing', () => { hero.classList.add('on'); rest(); say(); });
    v.addEventListener('pause', say);
    if (!v.paused && v.readyState > 2) hero.classList.add('on');
    return v;
  };
  /* Safari can also show a film as a picture, and pictures move in Low Power Mode. A small one, to go easy on the battery. */
  let tried = false;
  function asPicture() {
    if (tried || !/^Apple/.test(navigator.vendor)) return;
    tried = true;
    const img = new Image(); img.alt = ''; img.className = 'moving';
    img.onload = () => { if (!wanted || on()) return; moving = img; still.after(img); say(); };
    img.src = hero.dataset.small;
  }
  function rest() { moving?.remove(); if (moving) tried = false; moving = null; }
  if ($('video', hero)) watch($('video', hero));   // it has usually started by now, before this script came in
  const apply = () => {
    if (wanted && near && !document.hidden) { if (!on()) watch(film(hero)).play().catch(e => { if (wanted && near && e.name === 'NotAllowedError') asPicture(); }).finally(say); }
    else { rest(); $('video', hero)?.pause(); }
    say();
  };
  pause.addEventListener('click', () => { hero.classList.remove('opening'); wanted = !on(); if (!wanted) hero.classList.remove('on'); apply(); });
  new IntersectionObserver(([e]) => { near = e.isIntersecting; apply(); }).observe(hero);
  document.addEventListener('visibilitychange', apply);
  addEventListener('pageshow', apply);
  // a touch is permission: the real film takes over from the moving picture, or from none
  for (const type of ['touchend', 'click', 'keydown']) document.addEventListener(type, e => { if (!pause.contains(e.target) && wanted && near && $('video', hero)?.paused) watch(film(hero)).play().catch(() => {}); });
  apply();
}

/* ---------- the game, fetched ahead of time ---------- */
/** Once the page is in and its film is moving, or at once when someone reaches for a way into the game. */
function ahead() {
  for (const type of ['pointerover', 'touchstart', 'focusin']) document.addEventListener(type, e => { if (e.target.closest?.('a[href^="play"]')) aimToPlay(); }, { passive: true });
  // everything warm() asks for gives way to what the page itself still needs, so it need not wait for the whole page
  const v = $('.hero-film video');
  if (v && !v.paused && v.readyState > 2) warm(); else v?.addEventListener('playing', () => warm(), { once: true });
  setTimeout(warm, 2500);
}

/* ---------- live numbers ---------- */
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
    if (line && Number.isFinite(r.seconds)) { line.replaceChildren('Record ', el('b', '', fmtTime(r.seconds)), ` by ${handleName(r.handle)}`); line.hidden = false; }
  }
}

// Share the public track card, never the visitor’s query string or session.
for (const button of $$('.track-share')) {
  const status = button.previousElementSibling, url = button.dataset.url;
  let timer;
  button.disabled = false;
  button.addEventListener('click', async () => {
    if (navigator.share) {
      try { await navigator.share({ title: 'Billionaire Kart — ' + $('h4', button.closest('.track')).textContent, url }); return; }
      catch (error) { if (error.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); }
    catch { window.prompt('Copy this race link', url); return; }
    status.textContent = 'Copied!';
    clearTimeout(timer);
    timer = setTimeout(() => { status.textContent = ''; }, 2200);
  });
}

waysIn();
films();
ahead();
// The link grows around the existing artwork, keeping its hover lift and the grid in place.
let preview;
function hideTip() {
  if (!preview) return;
  const link = preview;
  preview = null;
  $('.item-tip', link).hidden = true;
  link.classList.remove('item-card', 'above');
  link.style.removeProperty('left');
  link.style.removeProperty('top');
  link.style.removeProperty('--size');
  link.style.removeProperty('--rays');
  link.parentElement.style.removeProperty('height');
  link.style.removeProperty('--shift');
}
for (const link of $$('.items a')) {
  const item = link.closest('li'), art = $('.pickup', link);
  let timer;
  const show = () => {
    if (preview === link) return;
    hideTip();
    preview = link;
    const cell = item.getBoundingClientRect();
    item.style.height = cell.height + 'px';
    link.style.setProperty('--size', art.offsetWidth + 'px');
    link.classList.add('item-card');
    $('.item-tip', link).hidden = false;
    const w = link.offsetWidth, center = cell.left + cell.width / 2;
    const left = Math.max(12, Math.min(document.documentElement.clientWidth - w - 12, center - w / 2));
    link.style.left = (left - cell.left) + 'px';
    link.style.setProperty('--shift', (center - left - w / 2) + 'px');
    // Put the effect above the artwork if the lower edge would cut it off.
    const bottom = cell.top + link.offsetHeight - art.offsetTop - link.clientTop;
    if (bottom > innerHeight - 12 && cell.top > 240) link.classList.add('above');
    link.style.setProperty('--rays', (art.offsetTop + art.offsetWidth / 2 - 8) + 'px');
    link.style.top = -(art.offsetTop + link.clientTop) + 'px';
    item.classList.add('firing');
    clearTimeout(timer);
    timer = setTimeout(() => item.classList.remove('firing'), 600);
  };
  const hide = () => { if (preview === link) hideTip(); };
  link.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') show(); });
  link.addEventListener('pointerleave', hide);
  link.addEventListener('focus', () => { if (link.matches(':focus-visible')) show(); });
  link.addEventListener('blur', hide);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideTip(); });
addEventListener('resize', hideTip);
// A single flourish as a heading comes into view. Content never waits for the animation.
if (!calm) {
  const arrivals = new IntersectionObserver((entries, observer) => {
    for (const { target, intersectionRatio } of entries) if (intersectionRatio >= 0.5) {
      observer.unobserve(target);
      target.classList.add('arrived');
    }
  }, { threshold: 0.5 });
  for (const part of $$('main > section > h2, .cup header img, .mystery')) arrivals.observe(part);
}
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
