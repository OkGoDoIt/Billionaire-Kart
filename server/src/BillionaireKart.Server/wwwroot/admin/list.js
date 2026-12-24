/* The list in the middle: which row is open, which was, and what the keys go through. The same for a picture or a grid, whose marks are one stop for the Tab key. */
import { $, phone } from './talk.js';

const desk = $('desk'), mid = $('mid');
export const row = () => mid.querySelector('.row[aria-current], .need[data-cur=true]');
export const rows = () => [...mid.querySelectorAll('.row[data-id], .need[data-id]')];
export const linkOf = el => el.matches('a') ? el : el.querySelector('a.nm');
/* How much of the list is there already: up to where the rest begins, or all of it. */
export const had = () => +(mid.querySelector('.more-rows')?.dataset.rows ?? rows().length + 60);

/* ---- the open row ---- */
/* open: the row of the page on the right; last: the one that was open last, where the keys go on when nothing is; place: where in the list that one stood */
let open = null, last = null, place = 0;
const rowOf = id => rows().find(r => r.dataset.id === id) ?? null;
const inPlace = () => rows()[Math.min(place, rows().length - 1)] ?? null;
/* The row that was open last, or the one that stands there now, when that one has left the list. */
export const lastRow = () => last == null ? null : rowOf(last) ?? inPlace();
export const rowWith = el => rows().findIndex(r => r.contains(el));

/* The list was drawn: what is open in it now. */
export function drawn(sameList = true) {
  open = row()?.dataset.id ?? null; last = open ?? (sameList ? last : null); const i = rows().findIndex(r => r.dataset.id === last); if (i >= 0) place = i;
}
export function pick(el) {
  const was = row(); if (was === el) return;
  if (was?.matches('.need')) was.dataset.cur = 'false'; else was?.removeAttribute('aria-current');
  if (el?.matches('.need')) el.dataset.cur = 'true'; else el?.setAttribute('aria-current', 'true');
  rove();
}
/* The mark goes back to the row whose page is there, from one that was only stepped to. */
export function unpick(isLast = false) {
  if (!row() || row().dataset.id === open) return;
  if (isLast) { last = row().dataset.id; place = rows().indexOf(row()); } pick(rowOf(open));
}
/* The one above or below. After a row that has left the list comes the one that took its place. */
export function beside(by) {
  const all = rows(), at = document.activeElement, isGone = !row() && last != null && !rowOf(last);
  const i = isGone ? by > 0 ? place - 1 : place : all.indexOf(row() ?? all.find(r => r.contains(at)) ?? lastRow());
  return all[Math.max(0, Math.min(all.length - 1, i + by))] ?? null;
}
/* A row in view, without moving the list more than it takes. */
export function reveal(el) {
  if (!el || phone.matches) return;
  const r = el.getBoundingClientRect(), m = mid.getBoundingClientRect(), top = m.top + (mid.querySelector('.mid-top')?.offsetHeight || mid.querySelector('.mid-head')?.offsetHeight || 0) + 4;
  if (r.top < top) mid.scrollTop -= top - r.top; else if (r.bottom > m.bottom) mid.scrollTop += r.bottom - m.bottom + 8;
}

/* ---- many things of one kind are one stop for the Tab key, and other keys go on inside ---- */
/* The fields of a grid, the columns of a picture, the faces of "Who knows whom", with the words that open under them, and its pairs. */
const GROUPS = '.gr tbody, .ch-r, .mp-cs, .mp-w, .mp-ps';
const marksOf = group => [...group.querySelectorAll('a, [tabindex]')].filter(x => x.closest(GROUPS) === group);
function oneStop(all, one) { for (const x of all) x.tabIndex = x === one ? 0 : -1; }
export function rove() {
  const all = rows(), at = document.activeElement, one = row() ?? all.find(r => r.contains(at)) ?? lastRow() ?? all[0];
  for (const r of all) if (r.matches('.row')) r.tabIndex = r === one ? 0 : -1; else for (const x of r.querySelectorAll('a, button')) x.tabIndex = r === one ? 0 : -1;
  for (const group of desk.querySelectorAll(GROUPS)) {
    const marks = marksOf(group); if (marks.length > 1) oneStop(marks, marks.includes(at) ? at : marks.find(x => x.dataset.on === 'true') ?? marks[0]);
  }
}
/* An arrow key inside a group: the next mark that way. True when it was one. */
export function goOn(from, key) {
  const group = from.closest(GROUPS), dx = { ArrowLeft: -1, ArrowRight: 1 }[key] ?? 0, dy = { ArrowUp: -1, ArrowDown: 1 }[key] ?? 0; if (!group || !dx && !dy) return false;
  const marks = marksOf(group); let next = null;
  if (group.matches('.ch-r') && dy) return false;
  if (!group.matches('.gr tbody')) next = marks[marks.indexOf(from) + dx + dy];
  else for (let cell = from.closest('td, th'), r = cell.parentNode, x = cell.cellIndex; !next; next = cell.querySelector('a, [tabindex]')) {
    if (dx) x += dx; else r = dy > 0 ? r.nextElementSibling : r.previousElementSibling;
    cell = r?.cells[x]; if (!cell) break;
  }
  if (next) { oneStop(marks, next); next.focus({ focusVisible: true }); }
  return true;
}
/* However one of them got the focus, it is the stop from then on. */
desk.addEventListener('focusin', e => {
  const group = e.target.closest(GROUPS); if (e.target.tabIndex >= 0) return;
  if (group) oneStop(marksOf(group), e.target); else if (rowWith(e.target) >= 0) rove();
});
drawn();
