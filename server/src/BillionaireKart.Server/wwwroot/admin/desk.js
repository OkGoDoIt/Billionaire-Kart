/* The admin in the browser: what presses and keys do, and staying in step with what happens. Everything here also works, slower, as plain links and forms.
   talk.js asks the server, page.js puts one screen in place of another, list.js knows where one is in a list or a picture, and over.js has what lies over the page. */
import { $, here, phone, say, shown } from './talk.js';
import { coming, endSearch, isOpen, menu, opener, search, searching, shut, sure } from './over.js';
import { beside, goOn, had, lastRow, linkOf, pick, reveal, row, rows } from './list.js';
import { catchUp, fit, go, halt, keep, load, old, onItsWay, press, start } from './page.js';

const desk = $('desk'), mid = $('mid'), sheet = $('sheet'), question = $('ask');

/* ---- links ---- */
/* Which list an address has in the middle, whatever is picked in it: that list keeps all the rows it has got so far. */
const listOf = a => { const p = a.pathname.split('/'); return `${p[2] || 'today'}/${p[3] || desk.dataset.list}${a.search}`; };
const isPlain = e => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button);
const isOurs = a => a.origin === location.origin && /^\/admin(\/|$)/.test(a.pathname) && !a.target && !a.hasAttribute('download') && a.dataset.whole == null;
const something = () => location.pathname.split('/')[4] != null;   // is open

function follow(a) {
  const found = searching(); endSearch();
  if (a.dataset.back != null && history.state?.in) return history.back();
  // going through a list, or changing how a picture is drawn, is one step back and not twenty
  const through = !phone.matches && a.matches('.row') && row() && something(), stays = a.dataset.stay != null;
  const sameList = listOf(a) === listOf(location) || stays && mid.contains(a);
  go(a.href, { as: through || stays ? 'replace' : 'push', held: a.dataset.keep ?? null, rows: sameList ? had() : 0, see: a.dataset.see ?? null, enter: found, by: a });
}
/* "Skip to the list" goes to the row that is open, or to the first one. */
function skip(to) {
  const el = to === 'list' ? row() ?? lastRow() ?? rows()[0] : null;
  (el ? linkOf(el) : $(to) ?? mid).focus({ focusVisible: true });
}

/* ---- buttons ---- */
const BUTTONS = {
  find: () => search(),
  shut: () => endSearch(),
  menu: (b, e) => { e.preventDefault(); if (opener() === b) shut(); else menu(b.dataset.menu, b, e.detail === 0); },
  tab: b => choose(b.dataset.tab),
  copy: b => copy(b),
  more: b => load(b.closest('.more-rows'), true),
  want: b => search(b.dataset.want),
  show: b => show(b),
  hide: b => hide(b.dataset.hide),
};
/* Which side of a card is open is kept in a cookie, as the server draws it. */
function choose(tab) {
  const all = new Map((document.cookie.match(/(?:^|; )bk_tabs=([^;]*)/)?.[1] ?? '').split('/').filter(Boolean).map(x => x.split(':'))); all.set(...tab.split(':'));
  document.cookie = `bk_tabs=${[...all].map(x => x.join(':')).join('/')}; path=/admin; max-age=31536000; samesite=strict`;
  go(shown.address, { as: null, rows: had() });
}
function copy(b) {
  const from = b.dataset.from ? $(b.dataset.from) : null, was = b.dataset.was ??= b.textContent;
  const byHand = () => { if (!from) return say('Copy it by hand: ' + b.dataset.copy); from.focus(); from.select(); say('Press ⌘C or Ctrl+C to copy it.'); }; if (!navigator.clipboard) return byHand();
  navigator.clipboard.writeText(from?.value ?? b.dataset.copy).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = was; }, 1800); }, byHand);
}
/* A form that is hidden until it is asked for. */
function show(b) {
  const el = $(b.dataset.show); if (b.closest('#pop')) shut(); stay();
  el.hidden = false; el.dataset.open = ''; if (b.dataset.gone != null) b.hidden = true;
  const field = el.querySelector('input:not([type=hidden]), select'); field?.focus(); field?.select?.();
}
function hide(id) {
  const el = $(id), opens = desk.querySelector(`[data-show="${id}"]`); el.hidden = true; delete el.dataset.open; (el.matches('form') ? el : el.querySelector('form'))?.reset();
  opens?.removeAttribute('hidden'); (opens ?? sheet.querySelector('[data-menu]'))?.focus({ focusVisible: false });
}

document.addEventListener('click', e => {
  const b = e.target.closest?.('button, a, [data-menu]'); if ((isOpen() || coming()) && !e.target.closest?.('#pop') && !b?.dataset.menu) shut();
  if (!b) return;
  const what = Object.keys(BUTTONS).find(k => b.dataset[k] != null); if (what) return BUTTONS[what](b, e);
  // the second half of a double click may meet another button that came to the same place
  if (b.tagName === 'BUTTON') { if (e.detail > 1 && b.form?.method === 'post') e.preventDefault(); return; }
  if (b.matches('.skip')) { e.preventDefault(); return skip(b.hash.slice(1)); }
  if (b.tagName === 'A' && isPlain(e) && isOurs(b)) { e.preventDefault(); follow(b); }
});

/* ---- forms ---- */
document.addEventListener('submit', async e => {
  const f = e.target, button = e.submitter; if (f.method === 'dialog') return;
  if (f.matches('.narrow')) { e.preventDefault(); return narrow(0); }
  if (f.dataset.days) { e.preventDefault(); return days(f); }
  if (f.method === 'get') { e.preventDefault(); const to = new URL(f.action); for (const [k, v] of new FormData(f)) if (v) to.searchParams.set(k, v); return void go(to); }
  if (!f.getAttribute('action')?.startsWith('/admin/do/')) return;   // signing out leaves the page
  e.preventDefault(); const asks = f.dataset.sure != null; if (asks && !await sure(f.dataset)) return;
  press(f, button, asks);
});
function days(f) {
  const { from, to } = f.elements, u = new URL(f.dataset.days, location.href); if (!from.value || !to.value) return;
  u.searchParams.set('in', from.value === to.value ? from.value : [from.value, to.value].sort().join('..')); go(u);
}
desk.addEventListener('input', e => { if (e.target.closest('form[method=post]')) stay(); });   // what was pressed before would take it away
document.addEventListener('change', e => { if (e.target.matches('select[data-go]')) go(e.target.value, { as: 'replace' }); });

/* The list follows what is typed. */
let typing = 0;
function narrow(after = 140) {
  clearTimeout(typing); typing = setTimeout(() => {
    const q = $('q'); if (!q) return;
    const u = new URL(shown.address, location.href), p = u.pathname.split('/'); p[2] ??= desk.dataset.place; p[3] ??= desk.dataset.list; u.pathname = p.slice(0, 4).join('/');
    if (q.value.trim()) u.searchParams.set('q', q.value); else u.searchParams.delete('q');
    go(u, { as: 'replace' });
  }, after);
}
for (const typed of ['input', 'compositionend']) mid.addEventListener(typed, e => { if (e.target.id === 'q' && !e.isComposing) narrow(); });
for (const it of [mid, window]) it.addEventListener('scroll', () => mid.querySelector('.mid-top')?.classList.toggle('lined', mid.scrollTop + scrollY > 4), { passive: true });

/* ---- keys ---- */
/* The one above or below in the list. Quick steps wait for the last one. */
let stepping = 0;
function step(by) {
  const el = beside(by); if (!el || el === row()) return;
  const isIn = something() || desk.dataset.place === 'explore' && location.pathname.split('/')[3]; pick(el); reveal(el); if (el === rows()[0]) mid.scrollTop = 0;
  if (document.activeElement.id !== 'q') linkOf(el).focus({ preventScroll: true, focusVisible: true });
  clearTimeout(stepping); stepping = setTimeout(() => { stepping = 0; go(linkOf(el).href, { as: isIn ? 'replace' : 'push', rows: had() }); }, 60);
}
const stop = () => { clearTimeout(stepping); stepping = 0; };
/* Here, and not where the last press leads. */
function stay() { stop(); halt(); }
function escape(at) {
  if (isOpen() || coming()) { const b = opener(); shut(); return b?.focus({ focusVisible: true }); }
  const off = at.closest('[data-open]')?.querySelector('[data-hide]'); if (off) return off.click();
  if (at.matches('input, textarea, select')) return at.blur();
  stay(); document.querySelector('[data-close]')?.click();
}
const click = to => () => desk.parentNode.querySelector(to)?.click();
const KEYS = {
  '/': () => search(), f: () => $('q')?.focus(), n: click('#sheet [data-name]'), e: click('#sheet [data-act=fixed]'), z: click('#undo [data-undo]'),
  j: () => step(1), ArrowDown: () => step(1), k: () => step(-1), ArrowUp: () => step(-1), ArrowLeft: click('#sheet [data-prev]'), ArrowRight: click('#sheet [data-next]'),
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map(n => [n, click(`#side .place:nth-of-type(${n})`)])),
};
/* These are about the page on the right. While the next one is on its way, they wait for it, and so does all that is typed after them: J, E is about the row that J went to. */
const ON_PAGE = ['n', 'e', 'ArrowLeft', 'ArrowRight'], waiting = [];
function hold(e) {
  if (!waiting.length && !(ON_PAGE.includes(e.key) && (stepping || onItsWay()))) return false;
  if (e.key.length === 1 || KEYS[e.key] || ['Enter', 'Backspace'].includes(e.key)) { waiting.push(e.key); e.preventDefault(); }
  return true;
}
function replay() {
  while (waiting.length && !stepping && !onItsWay()) {
    const key = waiting.shift(), at = document.activeElement; if (!at.matches('input, textarea')) { KEYS[key]?.(); continue; }
    if (key === 'Enter') at.form?.requestSubmit();
    else if (key === 'Backspace' || key.length === 1) { at.setRangeText(key.length === 1 ? key : '', at.selectionStart - (key.length > 1 && at.selectionStart === at.selectionEnd && at.selectionStart > 0), at.selectionEnd, 'end'); at.dispatchEvent(new InputEvent('input', { bubbles: true })); }
  }
}
desk.addEventListener('went', e => { if (e.detail !== 'ok') waiting.length = 0; replay(); });

addEventListener('keydown', e => {
  const at = e.target instanceof Element ? e.target : document.body, writes = at.matches('input, textarea, select'), upOrDown = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (e.defaultPrevented || e.isComposing) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!question.open) search(); return; }
  if (searching() || question.open) return;
  if (e.key === 'Escape') { waiting.length = 0; return escape(at); }
  if (isOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
  if (at.id === 'q' && upOrDown) { e.preventDefault(); return step(upOrDown); }
  if (at.id === 'q' && e.key === 'Backspace' && !at.value) return [...mid.querySelectorAll('.tok > a')].at(-1)?.click();
  if (writes) return;
  if (!waiting.length && goOn(at, e.key)) return e.preventDefault();
  if (hold(e) || !KEYS[e.key]) return;
  if (e.repeat && !upOrDown && !'jk'.includes(e.key)) return;   // held down, it is still one press
  e.preventDefault(); KEYS[e.key]();
});

/* ---- in step with the address, the window, and what happens ---- */
addEventListener('popstate', () => { clearTimeout(typing); stop(); const at = history.state?.at; go(here(), { as: null, back: at ?? {}, rows: at?.rows }); });
let moved = 0; document.addEventListener('scroll', () => { clearTimeout(moved); moved = setTimeout(keep, 200); }, { capture: true, passive: true });
let sized = 0; new ResizeObserver(() => { clearTimeout(sized); sized = setTimeout(fit, 120); }).observe(desk);

/* The server says when something happened. The stream ends with every deploy, and the browser gives up on it for good when anything but a stream answers, so it is
   opened again from here, after longer and longer pauses. The same beat gets whatever else could not be had. */
let live = null, pause = 0, rest = 0;
function listen() {
  if (live) return;
  live = new EventSource('/admin/live');
  live.onopen = () => { pause = 0; };
  live.onmessage = e => { if (e.data !== desk.dataset.revision) { old(); beat(); } };
  live.onerror = () => { if (live.readyState === EventSource.CLOSED) { live = null; old(); later(); } };
}
function later() { pause = Math.min(15000, pause * 2 || 1500); rest = Date.now() + pause; }
async function beat() {
  if (document.hidden || !navigator.onLine || Date.now() < rest) return;
  listen(); const how = await catchUp();
  if (how === 'failed') later(); if (how === 'signedout') rest = Infinity;   // until somebody comes back to the page
}
function now() { rest = pause = 0; if (!document.hidden) beat(); }
function unplug() { live?.close(); live = null; }
setInterval(beat, 2000);
addEventListener('online', () => { unplug(); now(); });
addEventListener('focus', now);
document.addEventListener('visibilitychange', () => { if (document.hidden) unplug(); else now(); });

start(); fit(); beat();
