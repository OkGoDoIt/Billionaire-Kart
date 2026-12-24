/* One screen for another. The server draws every screen from its address. This fetches the next one and puts in the parts that are different, so that the list
   stays where it is while things are opened from it. What is only read may be stopped by the next press. What changes something never is. */
import { $, ask, done, failed, here, hushed, part, phone, say, shown, signedOut, Trouble, typed } from './talk.js';
import { covered, hush, menu, opener, remember, shut } from './over.js';

const desk = $('desk'), side = $('side'), mid = $('mid'), sheet = $('sheet'), undo = $('undo');
const PARTS = [side, mid, sheet];
const parse = text => new DOMParser().parseFromString(text, 'text/html');

/* ---- the list in the middle ---- */
export const row = () => mid.querySelector('.row[aria-current], .need[data-cur=true]');
export const rows = () => [...mid.querySelectorAll('.row[data-id], .need[data-id]')];
export const linkOf = el => el.matches('a') ? el : el.querySelector('a.nm');
/* The row that is open, and the one that was open last, which is where the keys go on when nothing is. */
let open = row()?.dataset.id ?? null, last = open;
const rowOf = id => rows().find(r => r.dataset.id === id) ?? null;
export const lastRow = () => rowOf(last);
export function pick(el) {
  const was = row(); if (was === el) return;
  if (was?.matches('.need')) was.dataset.cur = 'false'; else was?.removeAttribute('aria-current');
  if (el?.matches('.need')) el.dataset.cur = 'true'; else el?.setAttribute('aria-current', 'true');
  rove();
}
/* A row in view, without moving the list more than it takes. */
export function reveal(el) {
  if (!el || phone.matches) return;
  const r = el.getBoundingClientRect(), m = mid.getBoundingClientRect(), top = m.top + (mid.querySelector('.mid-top')?.offsetHeight ?? 0) + 4;
  if (r.top < top) mid.scrollTop -= top - r.top; else if (r.bottom > m.bottom) mid.scrollTop += r.bottom - m.bottom + 8;
}
/* How much of the list is there already: up to where the rest begins, or all of it. */
export const had = () => +(mid.querySelector('.more-rows')?.dataset.rows ?? rows().length + 60);

/* Many things of one kind are one stop for the Tab key, and other keys go on inside: the rows of the list, the columns of a picture, the fields of a grid. */
function oneStop(all, one) { for (const x of all) x.tabIndex = x === one ? 0 : -1; }
function rove() {
  const all = rows(), one = row() ?? lastRow() ?? all[0];
  for (const r of all) if (r.matches('.row')) r.tabIndex = r === one ? 0 : -1; else for (const x of r.querySelectorAll('a, button')) x.tabIndex = r === one ? 0 : -1;
  for (const group of desk.querySelectorAll('.gr tbody, .ch-r')) {
    const marks = [...group.querySelectorAll('a, [tabindex]')], focused = document.activeElement; if (marks.length > 1) oneStop(marks, marks.includes(focused) ? focused : marks.find(x => x.dataset.on === 'true') ?? marks[0]);
  }
}
/* An arrow key inside a picture: the next mark that way. True when it was one. */
export function goOn(from, key) {
  const group = from.closest('.gr tbody, .ch-r'), dx = { ArrowLeft: -1, ArrowRight: 1 }[key] ?? 0, dy = { ArrowUp: -1, ArrowDown: 1 }[key] ?? 0; if (!group || !dx && !dy) return false;
  let next = null;
  if (group.matches('.ch-r')) {
    if (dy) return false;
    const all = [...group.querySelectorAll('a')]; next = all[all.indexOf(from) + dx];
  } else for (let cell = from.closest('td, th'), r = cell.parentNode, x = cell.cellIndex; !next; next = cell.querySelector('a, [tabindex]')) {
    if (dx) x += dx; else r = dy > 0 ? r.nextElementSibling : r.previousElementSibling;
    cell = r?.cells[x]; if (!cell) break;
  }
  if (next) { oneStop(group.querySelectorAll('a, [tabindex]'), next); next.focus({ focusVisible: true }); }
  return true;
}

desk.addEventListener('focusin', e => { const group = e.target.closest('.gr tbody, .ch-r'); if (group && e.target.tabIndex < 0) oneStop(group.querySelectorAll('a, [tabindex]'), e.target); });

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
let asked = null, presses = 0, due = false, doubt = false;
/* due: there is something newer than what is shown; doubt: something was sent, and no answer came */
export const old = () => { due = true; };
const busy = () => covered() || desk.querySelector('[data-open]') != null || writing();
let touched = 0; for (const e of ['input', 'pointerdown', 'keydown']) desk.addEventListener(e, () => { touched = Date.now(); }, true);
function writing() {
  const at = document.activeElement; if (!at || !desk.contains(at)) return false;
  return at.id === 'q' || at.matches('select') ? Date.now() - touched < 4000 : at.matches('input, textarea');
}
/* A sign that something is on its way, where it takes a moment: the pointer, and what was pressed. */
function wait(pressed = null) {
  const t = setTimeout(() => { desk.dataset.busy = ''; if (pressed) pressed.dataset.going = ''; }, 250);
  return () => { clearTimeout(t); if (pressed) delete pressed.dataset.going; if (!asked && !underway.size) delete desk.dataset.busy; };
}

/* as: 'push', 'replace', or null while the address stays; back: where it was scrolled to; rows: how many of the list are wanted; held: a menu that stays open;
   see: what to bring into view; enter: the keyboard goes along; by: what was pressed; quiet: nothing was pressed; again: it was gone back to, and did not come the first time. Says how it went: ok, stopped, failed, or signedout. */
export async function go(url, how = {}) {
  const { as = 'push', back = null, rows: many = 0, held = null, see = null, enter = false, by = null, quiet = false, again = false } = how;
  const to = new URL(url, location.href), wanted = new URL(to), mine = new AbortController(); to.hash = wanted.hash = ''; if (many > 60) wanted.searchParams.set('rows', many);
  asked?.abort(); asked = mine; Object.assign(mine, { quiet, as }); due = false; if (!quiet) presses++; tell(); if (as === 'push') keep();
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
    due = due || quiet; if (trouble.why === 'signedout' && quiet) { signedOut(); return 'signedout'; }
    if (quiet || again && trouble.why !== 'signedout') return 'failed';
    pick(rowOf(open));   // whatever was stepped to, this one is still open
    if (as == null && shown.address !== here() && ['offline', 'silent'].includes(trouble.why)) { say(trouble.why === 'offline' ? 'No connection. This page opens as soon as there is one.' : 'The server is not answering. This page opens as soon as it does.', null, true); return 'failed'; }
    failed(trouble, () => go(url, how), to); return 'failed';
  }
  if (quiet && !doubt && busy()) { due = true; hushed(false); return 'ok'; }   // something was opened or typed meanwhile, and is not taken away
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
  if (row() && row().dataset.id !== open) { last = row().dataset.id; pick(rowOf(open)); }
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
  if (asked || underway.size || document.hidden) return 'ok';
  if (shown.address !== here()) { const at = history.state?.at; return go(here(), { as: null, back: at ?? {}, rows: at?.rows, again: true }); }
  return doubt || shown.out || due && !busy() ? go(here(), { as: null, quiet: true, rows: had() }) : 'ok';
}

/* ---- a press that changes something ---- */
/* It is sent once and never stopped, also when the page is left. The next one waits for its answer. Whoever has gone on meanwhile stays where they are, and is told all the same. */
const underway = new Set(); let line = Promise.resolve();
export function press(form, button, isSure) {
  const body = new URLSearchParams(new FormData(form, button)), at = { address: shown.address, presses }, inBar = undo.contains(form);
  if (isSure) body.set('sure', 'yes');
  if (inBar) body.set('back', shown.address);   // Undo leaves one where one is by now
  const what = `${form.getAttribute('action')} ${body}`; if (underway.has(what)) return;
  if (!navigator.onLine) return say('No connection. Nothing was changed.');
  underway.add(what); form.dataset.sending = ''; if (asked?.quiet) { asked.abort(); asked = null; due = true; }
  if (rows().length > 60 && body.get('back') === shown.address) body.set('back', withRows(shown.address));
  const rest = wait(); line = line.then(() => send(form.getAttribute('action'), body, at)).catch(reportError).finally(() => { underway.delete(what); delete form.dataset.sending; rest(); });
}
function withRows(address) { const u = new URL(address, location.href); u.searchParams.set('rows', had()); return u.pathname + u.search; }

async function send(action, body, at) {
  let answer;
  try {
    answer = await ask(action, { method: 'POST', body, keepalive: true });
  } catch (trouble) {
    due = true;
    if (trouble.why === 'signedout') return signedOut('You are signed out, and nothing was changed.');
    if (trouble.why === 'refused') return say('Nothing was changed, as this page was from before. Try again.');
    doubt = true; return say(`${trouble.why === 'offline' ? 'The connection broke.' : 'No answer came.'} Looking whether it was done.`, null, true);
  }
  const page = parse(answer.text), wrong = page.querySelector('#desk [aria-invalid=true]');
  if (shown.address === at.address && presses === at.presses && !asked) { hushed(); moveTo(answer.address, 'replace'); return put(page, { pressed: true }); }
  due = true; word(page); if (wrong) say(`That was not saved. ${page.getElementById(wrong.getAttribute('aria-describedby'))?.textContent ?? ''}`, { text: 'Go back to it', href: answer.address });
}
/* The bar that came with a page. A page without one leaves the one that is there. */
function word(page) { const said = page.querySelector('#undo > div'); if (said) done(said); return said != null; }

/* ---- putting it in ---- */
/* Each part as the server drew it last. The same screen gets another token for its forms each time, which is no difference. */
const TOKEN = /value="CfDJ8[^"]*"/g, drawing = el => el.innerHTML.replace(TOKEN, ''), drawn = new Map(PARTS.map(el => [el, drawing(el)]));

function put(page, { back = null, held = null, quiet = false, pressed = false, enter = false }) {
  const next = page.getElementById('desk'), view = () => sheet.querySelector('[data-view]')?.textContent;
  const was = { part: desk.dataset.part, mid: mid.dataset.key, sheet: sheet.dataset.key, view: view(), open: row() != null, focus: focused() };
  const told = word(page);
  if (doubt) {   // if it was done, the page may still have the word on it (Acts.cs)
    pressed = told || page.querySelector('#desk [aria-invalid=true]') != null;
    if (!pressed) say('No answer came, so it may not have been done. Look before you try again.', null, false, 12000);
    doubt = false;
  }
  document.title = page.title; desk.className = next.className; for (const k of ['part', 'place', 'list', 'revision', 'room']) desk.dataset[k] = next.dataset[k];
  for (const el of PARTS) swap(el, page.getElementById(el.id), quiet && !pressed, pressed && el !== side);
  const token = next.querySelector('[name=__RequestVerificationToken]'); if (token) for (const t of desk.querySelectorAll('[name=__RequestVerificationToken]')) t.value = token.value;
  open = row()?.dataset.id ?? null; last = open ?? (mid.dataset.key === was.mid ? last : null);

  const same = was.part === desk.dataset.part && (was.part === 'sheet' ? sheet.dataset.key === was.sheet : mid.dataset.key === was.mid);
  if (!quiet) { hush(); if (held) menu(held); else shut(); }
  scrollBack(back, was, quiet || same && !back);
  if (!quiet) {
    if (!back) { reveal(row()); if (view() && view() !== was.view) sheet.querySelector('[data-view]').scrollIntoView({ block: 'nearest' }); }
    recall();
  }
  dress(); refocus(was, quiet, held, enter);
}
function swap(el, now, mayBeTyped, anyway) {
  const html = drawing(now), same = el.dataset.key === now.dataset.key, top = el.scrollTop;
  if ((anyway || html !== drawn.get(el)) && !(mayBeTyped && typed(el))) {
    const q = el === mid && document.activeElement?.id === 'q' ? document.activeElement.value : null; if (q != null && now.querySelector('#q')) now.querySelector('#q').value = q;
    // the same page again: what was unfolded stays so, and what was loaded for it since
    const folds = same ? [...el.querySelectorAll('details:is([data-k], [id])')] : [], loaded = same ? [...el.querySelectorAll('[data-hold]')] : [];
    drawn.set(el, html); el.replaceChildren(...now.childNodes);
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
function focused() {
  const el = document.activeElement; if (!el || el === document.body) return null;
  const k = $('pop').contains(el) ? opener()?.dataset.k : el.dataset.k;
  return { el, k, box: PARTS.find(p => p.contains(el)) ?? null, ring: el.matches(':focus-visible'), caret: el.id === 'q' ? el.selectionStart : null, chip: [...mid.querySelectorAll('.tok > a')].indexOf(el) };
}
/* What had the focus was drawn again, so its twin gets it. Where there is none, whatever stands in its place does. */
function refocus(was, quiet, held, enter) {
  const f = was.focus, to = (el, ring = f?.ring ?? false) => { if (!el?.checkVisibility()) return false; el.focus({ preventScroll: true, focusVisible: ring }); return true; };
  const wrong = quiet ? null : sheet.querySelector('[aria-invalid=true]'); if (wrong) return void wrong.focus();
  if (!quiet && was.part !== desk.dataset.part && phone.matches) return void (desk.dataset.part === 'sheet' ? to(sheet) : to(lastFocus()) || to(mid));
  if (!quiet && was.open && !row() && mid.dataset.key === was.mid && f?.box !== mid && lastRow()) { reveal(lastRow()); return void to(linkOf(lastRow())); }   // closed: back to where it was opened
  if (enter) return void (row() && to(linkOf(row()), false) || to(sheet, false));
  if (!f || held || f.el.isConnected && f.el.checkVisibility() && document.activeElement === f.el) return;
  if (f.k && to(document.querySelector(`[data-k="${CSS.escape(f.k)}"]`))) { if (f.caret != null) $('q')?.setSelectionRange(f.caret, f.caret); return; }
  if (f.chip >= 0) { const chips = mid.querySelectorAll('.tok > a'); return void (to(chips[Math.min(f.chip, chips.length - 1)]) || to(mid.querySelector('[data-k=filter]'))); }
  if (f.box === mid) return void (row() && to(linkOf(row())) || to(mid));
  if (f.box) return void to(f.box);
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
