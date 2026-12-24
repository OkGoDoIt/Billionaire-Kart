/* One screen for another. The server draws every screen from its address. This fetches the next one and puts in the parts that are different, so that the list
   stays where it is while things are opened from it. What is only read may be stopped by the next press. What changes something never is. */
import { $, ask, done, failed, here, hushed, part, phone, say, shown, signedOut, Trouble, typed } from './talk.js';
import { alike, covering, hush, menu, opener, remember, shut } from './over.js';
import { drawn, had, lastRow, linkOf, reveal, rove, row, rows, rowWith, unpick } from './list.js';

const desk = $('desk'), side = $('side'), mid = $('mid'), sheet = $('sheet'), undo = $('undo');
const PARTS = [side, mid, sheet];
const parse = text => new DOMParser().parseFromString(text, 'text/html');

/* ---- how much room each part has: a picture fits the part it is in ---- */
function measure() {
  const inner = (el, pad) => el.clientWidth ? el.clientWidth - pad : innerWidth - 32, pad = innerWidth < 900 ? 32 : innerWidth < 1180 ? 56 : 80;
  return [Math.min(inner(mid, 40), 1200), Math.min(inner(sheet, pad), 1160)];
}
const tell = () => { document.cookie = `bk_room=${measure().join('x')}; path=/admin; max-age=31536000; samesite=strict`; };
/* The pictures were drawn for another width: again, for this one. */
export function fit() {
  const now = measure(), drawn = desk.dataset.room.split(',').map(Number);
  if (now.some((w, i) => Math.abs(w - drawn[i]) > 6)) { due = true; catchUp(); }
}

/* ---- where one was in it ---- */
/* Kept with the step in the browser's history, so that Back, Forward, and a reload lead to the same place in the list. */
export function keep() {
  if (shown.address !== here()) return;
  history.replaceState({ ...history.state, at: { mid: mid.scrollTop, sheet: sheet.scrollTop, page: scrollY, rows: had() } }, '');
}

/* ---- to another screen ---- */
/* due: there is something newer than what is shown; doubt: what was sent, when no answer came */
let asked = null, presses = 0, due = false, doubt = null;
export const old = () => { due = true; };
/* Something that was pressed for is not here yet. */
export const onItsWay = () => asked != null && !asked.quiet;

let touched = 0, wrote = { at: 0 };
for (const e of ['input', 'pointerdown', 'keydown']) desk.addEventListener(e, () => { touched = Date.now(); }, true);
desk.addEventListener('input', e => { if (e.target.closest('form[method=post]')) wrote = { el: e.target, at: performance.now() }; }, true);
/* Somebody is in the middle of something that a new drawing would take away. The form that was sent does not count: it has had its turn. */
const busy = (sent = null) => covering()?.contains(sent) === false || [...desk.querySelectorAll('[data-open]')].some(x => !x.contains(sent)) || writing(sent);
const busySince = ({ form, time }) => busy(form) || wrote.at > time && wrote.el.isConnected;
function writing(sent) {
  const at = document.activeElement; if (!at || !desk.contains(at) || sent?.contains(at)) return false;
  return at.id === 'q' || at.matches('select') ? Date.now() - touched < 4000 : at.matches('input, textarea');
}
/* A sign that something is on its way, where it takes a moment: the pointer, and what was pressed. */
function wait(pressed = null) {
  const t = setTimeout(() => { desk.dataset.busy = ''; if (pressed) pressed.dataset.going = ''; }, 250);
  return () => { clearTimeout(t); if (pressed) delete pressed.dataset.going; if (!asked && !underway) delete desk.dataset.busy; };
}

/* as: 'push', 'replace', or null while the address stays; back: where it was scrolled to; rows: how many of the list are wanted; held: a menu that stays open;
   see: what to bring into view; enter: the keyboard goes along; by: what was pressed; quiet: nothing was pressed; again: it was gone back to, and did not come the first time. Says how it went: ok, stopped, failed, or signedout. The event "went" says so too, once nothing is on its way any more. */
export async function go(url, how = {}) {
  const went = await bring(url, how); if (!asked && !how.quiet) desk.dispatchEvent(new CustomEvent('went', { detail: went }));
  return went;
}
async function bring(url, how) {
  const { as = 'push', back = null, rows: many = 0, held = null, see = null, enter = false, by = null, quiet = false, again = false } = how;
  const to = new URL(url, location.href), wanted = new URL(to), mine = new AbortController(); to.hash = wanted.hash = ''; if (many > 60) wanted.searchParams.set('rows', many);
  if (by && by.dataset.close == null) opened = by.dataset.k ?? null; asked?.abort(); asked = mine; Object.assign(mine, { quiet, as }); due = false; if (!quiet) presses++; tell(); if (as === 'push') keep();
  const rest = quiet ? () => {} : wait(by);
  let answer, page;
  try {
    // what the last press did is said once, and not to a page that only brings itself up to date
    answer = await ask(wanted, { signal: mine.signal, headers: quiet && !doubt ? { 'Desk-Quiet': 'yes' } : {} }); if (asked !== mine) throw new Trouble('stopped');
    asked = null; rest(); if (!answer.html) return void location.assign(to);
    page = parse(answer.text); if (!page.getElementById('desk')) return void location.assign(answer.address);
  } catch (trouble) {
    if (asked !== mine) { rest(); return 'stopped'; }
    asked = null; rest(); if (!(trouble instanceof Trouble)) throw trouble;
    due = due || quiet; if (trouble.why === 'signedout' && quiet) { if (!shown.out) signedOut(); return 'signedout'; }
    if (quiet || again && trouble.why !== 'signedout') return 'failed';
    unpick();   // whatever was stepped to, the other one is still open
    if (as == null && shown.address !== here() && ['offline', 'silent'].includes(trouble.why)) { say(trouble.why === 'offline' ? 'No connection. This page opens as soon as there is one.' : 'The server is not answering. This page opens as soon as it does.', null, true); return 'failed'; }
    failed(trouble, () => go(url, how), to); return 'failed';
  }
  if (quiet && (doubt ? busySince(doubt) : busy())) { due = true; hushed(false); settle(page); return 'ok'; }   // something was opened or typed meanwhile, and is not taken away
  if (isNewer(page) && !page.getElementById('undo').firstChild && !(quiet && (typed() || undo.firstChild))) {
    if (answer.address === here()) { if (!back) keep(); return void location.reload(); }
    return void (as === 'push' ? location.assign(answer.address) : location.replace(answer.address));
  }
  hushed(!quiet); moveTo(answer.address, as); put(page, { back, held, quiet, enter }); if (see) $(see)?.scrollIntoView({ block: 'start' });
  return 'ok';
}
/* What was pressed last is not wanted any more, if it is not here yet. */
export function halt() {
  if (asked?.as) { asked.abort(); asked = null; }
  unpick(true);
}
function moveTo(address, as) {
  if (address !== here()) { if (as === 'push') history.pushState({ in: true }, '', address); else history.replaceState({ in: history.state?.in }, '', address); }
  shown.address = here();
}
/* After a deploy the scripts and styles have other addresses. A page that wants the new ones is loaded as a whole. */
const files = page => [...page.querySelectorAll('head :is(script[type=importmap], script[type=module], link[rel=stylesheet])')].map(x => x.getAttribute('src') ?? x.getAttribute('href') ?? x.textContent).join();
const isNewer = page => files(page) !== files(document);

/* What is not as it should be on the screen is put right, as soon as nobody is in the middle of something. */
export async function catchUp() {
  if (asked || underway || document.hidden) return 'ok';
  if (shown.address !== here()) { const at = history.state?.at; return go(here(), { as: null, back: at ?? {}, rows: at?.rows, again: true }); }
  return doubt || shown.out || due && !busy() ? go(here(), { as: null, quiet: true, rows: had() }) : 'ok';
}

/* ---- a press that changes something ---- */
/* It is sent once and never stopped, also when the page is left. The next one waits for its answer. Whoever has gone on meanwhile, or has begun with something else,
   stays where they are, and is told all the same. */
let underway = 0, line = Promise.resolve();
/* What was sent last about each thing, until the page shows what came of it. A form for the same is dim that long, also when it was drawn again, and does not send it twice. */
const sent = new Map();
function matter(form, button) {
  const all = new FormData(form, button), its = [form.getAttribute('action')]; for (const k of ['back', '__RequestVerificationToken']) all.delete(k);
  for (const x of form.querySelectorAll('input[type=hidden]')) if (all.has(x.name)) its.push(x.name, x.value);
  return { thing: its.join('\n'), what: new URLSearchParams(all).toString() };
}
function dim() {
  for (const f of document.querySelectorAll(':is(#desk, #undo) form[method=post]')) if (sent.has(matter(f).thing)) f.dataset.sending = ''; else delete f.dataset.sending;
}

export function press(form, button, isSure) {
  const { thing, what } = matter(form, button); if (sent.get(thing)?.what === what) return;
  if (!navigator.onLine) return say('No connection. Nothing was changed.');
  const body = new URLSearchParams(new FormData(form, button)), one = { form, thing, what, body, address: shown.address, presses, time: performance.now() };
  if (isSure) body.set('sure', 'yes');
  if (undo.contains(form)) body.set('back', shown.address);   // Undo leaves one where one is by now
  if (asked?.quiet) { asked.abort(); asked = null; due = true; }
  if (rows().length > 60 && body.get('back') === shown.address) body.set('back', withRows(shown.address));
  sent.set(thing, one); underway++; dim(); form.dataset.sending = '';
  const rest = wait(); line = line.then(() => send(one)).catch(e => { over(one); reportError(e); }).finally(() => { underway--; rest(); if (due && !doubt && !shown.out) catchUp(); });
}
/* It may be sent again. */
function over(one) { if (sent.get(one.thing) === one) sent.delete(one.thing); delete one.form.dataset.sending; dim(); }
function withRows(address) { const u = new URL(address, location.href); u.searchParams.set('rows', had()); return u.pathname + u.search; }

async function send(one) {
  let answer;
  try {
    answer = await ask(one.form.getAttribute('action'), { method: 'POST', body: one.body, keepalive: true });
  } catch (trouble) {
    over(one); due = true;
    if (trouble.why === 'signedout') return signedOut('You are signed out, and nothing was changed.');
    if (trouble.why === 'refused') return say('Nothing was changed, as this page was from before. Try again.');
    doubt = one; return say(`${trouble.why === 'offline' ? 'The connection broke.' : 'No answer came.'} Looking whether it was done.`, null, true);
  }
  const page = parse(answer.text), wrong = page.querySelector('#desk [aria-invalid=true]'), isHere = shown.address === one.address && presses === one.presses && !asked;
  one.answered = true;
  if (isHere && !busySince(one)) { over(one); hushed(); moveTo(answer.address, 'replace'); return put(page, { pressed: true }); }
  due = true; word(page); if (wrong || wrote.at > one.time && one.form.contains(wrote.el)) over(one); if (!wrong) return;
  say(`That was not saved. ${page.getElementById(wrong.getAttribute('aria-describedby'))?.textContent ?? ''}`, isHere ? null : { text: 'Go back to it', href: answer.address });
}
/* No answer came. If it was done, the next page may still have the word on it (Acts.cs). */
function settle(page) {
  if (!doubt) return false;
  doubt = null; const known = word(page) || page.querySelector('#desk [aria-invalid=true]') != null;
  if (!known) say('No answer came, so it may not have been done. Look before you try again.', null, false, 12000);
  return known;
}
/* The bar that came with a page. A page without one leaves the one that is there. */
function word(page) { const said = page.querySelector('#undo > div'); if (said) done(said); return said != null; }

/* ---- putting it in ---- */
/* Each part as the server drew it last. The same screen gets another token for its forms each time, which is no difference. */
const TOKEN = /value="CfDJ8[^"]*"/g, drawing = el => el.innerHTML.replace(TOKEN, ''), asDrawn = new Map(PARTS.map(el => [el, drawing(el)]));

function put(page, { back = null, held = null, quiet = false, pressed = false, enter = false }) {
  const next = page.getElementById('desk'), isOpen = () => sheet.querySelector('[data-close]') != null, view = () => sheet.querySelector('[data-view]')?.textContent;
  const was = { part: desk.dataset.part, mid: mid.dataset.key, sheet: sheet.dataset.key, view: view(), open: row() != null, close: isOpen(), focus: focused() };
  if (doubt) pressed = settle(page); else word(page);
  document.title = page.title; desk.className = next.className; for (const k of ['part', 'place', 'list', 'revision', 'room']) desk.dataset[k] = next.dataset[k];
  for (const el of PARTS) swap(el, page.getElementById(el.id), quiet && !pressed, pressed && el !== side);
  const token = next.querySelector('[name=__RequestVerificationToken]'); if (token) for (const t of desk.querySelectorAll('[name=__RequestVerificationToken]')) t.value = token.value;
  drawn(mid.dataset.key === was.mid); for (const [thing, one] of sent) if (one.answered) sent.delete(thing);

  const same = was.part === desk.dataset.part && (was.part === 'sheet' ? sheet.dataset.key === was.sheet : mid.dataset.key === was.mid);
  if (!quiet) { hush(); if (held) menu(held); else shut(); }
  scrollBack(back, was, quiet || same && !back);
  if (!quiet) {
    if (!back) { reveal(row()); if (view() && view() !== was.view) sheet.querySelector('[data-view]').scrollIntoView({ block: 'nearest' }); }
    recall();
  }
  dress(); dim(); const closes = !isOpen() && mid.dataset.key === was.mid; refocus({ ...was, isBack: closes && (was.open || was.close) && !row(), closes: closes && was.close }, quiet, held, enter);
}
function swap(el, now, mayBeTyped, anyway) {
  const html = drawing(now), same = el.dataset.key === now.dataset.key, top = el.scrollTop;
  if ((anyway || html !== asDrawn.get(el)) && !(mayBeTyped && typed(el))) {
    const q = el === mid && document.activeElement?.id === 'q' ? document.activeElement.value : null; if (q != null && now.querySelector('#q')) now.querySelector('#q').value = q;
    // the same page again: what was unfolded stays so, and what was loaded for it since
    const folds = same ? [...el.querySelectorAll('details:is([data-k], [id])')] : [], loaded = same ? [...el.querySelectorAll('[data-hold]')] : [];
    asDrawn.set(el, html); el.replaceChildren(...now.childNodes);
    const other = (attr, value) => el.querySelector(`[${attr}="${CSS.escape(value)}"]`);
    for (const f of folds) { const t = f.dataset.k ? other('data-k', f.dataset.k) : other('id', f.id); if (t) t.open = f.open; }
    for (const h of loaded) other('data-hold', h.dataset.hold)?.replaceWith(h);
    if (same) el.scrollTop = top;
  }
  if (now.dataset.key != null) el.dataset.key = now.dataset.key;
}
function scrollBack(back, was, stays) {
  if (phone.matches) { if (!stays) scrollTo(0, back?.page ?? 0); return; }
  if (mid.dataset.key !== was.mid) mid.scrollTop = back?.mid ?? 0;
  if (sheet.dataset.key !== was.sheet) sheet.scrollTop = back?.sheet ?? 0;
}

/* ---- the keyboard's place ---- */
let opened = null;   // what was pressed last, which is where the keys go back to when what it opened is closed
function focused() {
  const el = document.activeElement; if (!el || el === document.body) return null;
  const from = $('pop').contains(el) ? opener() : el, k = from?.dataset.k, box = PARTS.find(p => p.contains(from)) ?? null;
  return { el, k, nth: alike(k).indexOf(from), box, row: rowWith(el), ring: el.matches(':focus-visible'), caret: el.id === 'q' ? el.selectionStart : null, chip: [...box?.querySelectorAll('.tok > a') ?? []].indexOf(el) };
}
/* What had the focus was drawn again, so its twin gets it. Where there is none, whatever stands in its place does. */
function refocus(was, quiet, held, enter) {
  const f = was.focus, to = (el, ring = f?.ring ?? false) => { if (!el?.checkVisibility()) return false; el.focus({ preventScroll: true, focusVisible: ring }); return true; };
  const wrong = quiet ? null : sheet.querySelector('[aria-invalid=true]'); if (wrong) return void wrong.focus();
  if (!quiet && was.part !== desk.dataset.part && phone.matches) return void (desk.dataset.part === 'sheet' ? to(sheet) : to(lastFocus()) || to(mid));
  if (!quiet && was.isBack && f?.box !== mid && lastRow()) { reveal(lastRow()); return void to(linkOf(lastRow())); }   // closed: back to where it was opened
  if (enter) return void (row() && to(linkOf(row()), false) || to(sheet, false));
  if (!f || held || f.el.isConnected && f.el.checkVisibility() && document.activeElement === f.el) return;
  const twins = alike(f.k); if (to(twins[f.nth] ?? twins[0])) { if (f.caret != null) $('q')?.setSelectionRange(f.caret, f.caret); return; }
  if (f.chip >= 0) { const chips = f.box.querySelectorAll('.tok > a'); if (to(chips[Math.min(f.chip, chips.length - 1)]) || to(f.box.querySelector('[data-k=filter]')) || to(f.box.querySelector('[data-k=span]'))) return; }
  if (f.box === mid) { const all = rows(), one = row() ?? all[Math.min(f.row, all.length - 1)] ?? lastRow(); return void (one && to(linkOf(one)) || to(mid)); }
  if (f.box) return void (was.closes && to(alike(opened)[0]) || to(f.box));
  to(sheet);   // from a menu, the search, or the bar
}
const lastFocus = () => lastRow() && linkOf(lastRow());

/* ---- what only the browser can do to a part that was just put in ---- */
const recall = () => {
  const title = sheet.querySelector('article[data-title]')?.dataset.title, open = location.pathname.split('/')[4];
  if (title && open && title !== 'Gone' && !['settings', 'todo'].includes(desk.dataset.place)) remember(here(), title);
};
const more = new IntersectionObserver(seen => { for (const x of seen) if (x.isIntersecting) load(x.target); }, { rootMargin: '900px' });
/* The rest of a list, when its end is reached or its button pressed. */
export async function load(el, byHand = false) {
  if (el.dataset.loading != null) return;
  more.unobserve(el); el.dataset.loading = ''; const box = el.closest('[data-key]'), key = box.dataset.key, own = el.querySelector('button') != null && el.dataset.failed == null;
  try {
    const html = await part(el.dataset.part ?? 'rows', { rows: el.dataset.rows }); if (!el.isConnected || key !== box.dataset.key) return;
    const t = document.createElement('template'); t.innerHTML = html;
    const heads = [...box.querySelectorAll('.gh')], first = t.content.querySelector('.gh'); if (first && heads.at(-1)?.textContent === first.textContent) first.remove();
    const inside = el.contains(document.activeElement), next = t.content.querySelector('a, button'); el.replaceWith(t.content); dress(); if (inside) next?.focus({ focusVisible: false });
  } catch (trouble) {
    delete el.dataset.loading; if (!el.isConnected) return; if (!(trouble instanceof Trouble)) throw trouble;
    if (byHand) return failed(trouble, () => load(el, true)); if (own) return;
    if (trouble.why === 'signedout') return signedOut();
    if (el.dataset.failed == null) { el.dataset.failed = ''; el.innerHTML = '<span class="m">The rest did not load.</span> <button type="button" class="quiet" data-more>Try again</button>'; }
    setTimeout(() => { if (el.isConnected) more.observe(el); }, 3000);
  }
}
export function dress() {
  for (const el of desk.querySelectorAll('.more-rows')) if (!phone.matches || !el.firstElementChild) more.observe(el);
  for (const el of document.querySelectorAll('kbd:empty')) el.textContent = /Mac|iP/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
  for (const el of document.querySelectorAll('[data-module]:not([data-up])')) { el.dataset.up = ''; import(el.dataset.module).then(m => m.default(el, { go, part, say }), () => { delete el.dataset.up; }); }
  rove();
}

/* ---- the first screen ---- */
export async function start() {
  const at = history.state?.at; history.scrollRestoration = 'manual'; if (!history.state) history.replaceState({}, '');
  tell(); dress(); recall(); if (undo.firstElementChild) done(undo.firstElementChild); if (!at) return reveal(row());
  // loaded again, or come back to from elsewhere
  if (at.rows > had()) await go(here(), { as: null, back: at, rows: at.rows, again: true });
  mid.scrollTop = at.mid; sheet.scrollTop = at.sheet; if (phone.matches) scrollTo(0, at.page);
}
