/* What lies over the page: menus, the search, the question before something final, and the small note beside the pointer. */
import { $, failed, part, phone, why } from './talk.js';

const pop = $('pop'), find = $('find'), question = $('ask'), tip = $('tip');
export const isOpen = () => pop.matches(':popover-open');
export const covering = () => question.open ? question : find.open ? find : isOpen() ? pop : null;
const seenByKeys = () => document.activeElement?.matches(':focus-visible') ?? false;

/* ---- menus ---- */
let from = null, waiting = null;   // the button that a menu belongs to, and the menu that is on its way
export const opener = () => from;
export const coming = () => waiting != null;

export function shut() {
  waiting?.abort(); waiting = null; if (isOpen()) pop.hidePopover();
  from?.setAttribute('aria-expanded', 'false'); from = null; pop.dataset.of = '';
}
/* what: "#template" or "part:values:where"; button: what was pressed for it, which is null when the page behind an open menu was drawn again */
export async function menu(what, button = null, byKey = false) {
  waiting?.abort(); const mine = waiting = new AbortController(), [kind, name, dim] = what.split(':');
  const inside = button != null && pop.contains(button), again = pop.dataset.of === what && isOpen();
  let html;
  try {
    html = kind === 'part' ? await part(name, { dim }, mine.signal) : document.querySelector(what)?.innerHTML;
  } catch (trouble) {
    if (waiting !== mine) return;
    waiting = null; return failed(trouble, () => menu(what, button?.isConnected ? button : from));
  }
  if (waiting !== mine) return;   // closed again, or another one was opened, while this one was on its way
  waiting = null; if (html == null) return;

  if (button && !inside) { from?.setAttribute('aria-expanded', 'false'); from = button; }
  if (from && !from.isConnected) from = alike(from.dataset.k)[0] ?? document.querySelector('[data-k=filter]');
  const was = again ? { typed: pop.querySelector('[data-pop-q]')?.value, top: pop.querySelector('.pop-v')?.scrollTop, on: pop.contains(document.activeElement) ? label(document.activeElement) : null, ring: seenByKeys() } : {};
  pop.innerHTML = html; pop.dataset.of = what; if (!isOpen()) pop.showPopover();
  from?.setAttribute('aria-expanded', 'true');
  if (was.typed) { pop.querySelector('[data-pop-q]').value = was.typed; sift(was.typed); }
  if (was.top) pop.querySelector('.pop-v').scrollTop = was.top;
  beside(from);

  const same = was.on && [...pop.querySelectorAll('a, button')].find(x => label(x) === was.on);
  if (same) same.focus({ focusVisible: was.ring, preventScroll: true });
  else if (!again) (pop.querySelector('[data-pop-q]') ?? pop.querySelector('[aria-checked=true]') ?? pop.querySelector('.fval') ?? pop.querySelector('a, button, input'))?.focus({ focusVisible: byKey });
}
const label = x => x.querySelector(':scope > span, :scope > b')?.textContent ?? x.textContent;
/* What is drawn again keeps its data-k. Two pictures of one kind on a page share theirs. */
export const alike = k => k ? [...document.querySelectorAll(`[data-k="${CSS.escape(k)}"]`)] : [];

function beside(button) {
  const r = button?.getBoundingClientRect() ?? { left: 8, right: 8, bottom: 60 }, w = pop.offsetWidth, h = pop.offsetHeight;
  const left = r.left + w > innerWidth - 8 ? r.right - w : r.left;
  pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, left)) + 'px'; pop.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - h - 8)) + 'px';
}
function sift(typed) {
  const q = typed.trim().toLowerCase();
  for (const a of pop.querySelectorAll('.fval')) a.hidden = !a.textContent.toLowerCase().includes(q);
}
pop.addEventListener('input', e => { if (e.target.matches('[data-pop-q]')) sift(e.target.value); });
pop.addEventListener('keydown', e => {
  const by = { ArrowDown: 1, ArrowUp: -1, Tab: e.shiftKey ? -1 : 1 }[e.key]; if (!by || e.target.matches('select, [type=date]') && e.key !== 'Tab') return;
  const all = [...pop.querySelectorAll('a, button, input')].filter(x => x.offsetParent), i = all.indexOf(document.activeElement);
  // Tab goes on by itself, as a date has several parts, and only at either end is it led back in
  if (e.key === 'Tab' && all[i + by]) return;
  e.preventDefault(); all.at((i + by + all.length) % all.length)?.focus({ focusVisible: true });
});

/* ---- the search, over everything ---- */
let looking = null, wanted = null, sought = null;   // wanted: the search picks a person for something ("Same person as…")
const recent = () => { try { return JSON.parse(localStorage.getItem('bk_recent')) ?? []; } catch { return []; } };
/* What was opened last stands in the search before anything is typed. */
export function remember(address, title) {
  const to = address.split('?')[0];
  try { localStorage.setItem('bk_recent', JSON.stringify([{ to, title }, ...recent().filter(r => r.to !== to)].slice(0, 8))); } catch { /* full, or not allowed */ }
}

const KEYS = [['J K', 'move'], ['N', 'name'], ['E', 'mark fixed'], ['Z', 'undo'], ['F', 'narrow'], ['1 to 6', 'places'], ['Esc', 'close']];
const GLASS = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5.5 5.5"/></svg>';
export function search(want = null) {
  if (find.open) return;
  shut(); wanted = want; const hint = want ? 'Name, city, or device' : phone.matches ? 'Search everything' : 'Find a person, place, track, or problem';
  const keys = want || phone.matches || matchMedia('(pointer: coarse)').matches ? '' : `<div class="keys">${KEYS.map(([k, t]) => `<span><b>${k}</b>${t}</span>`).join('')}</div>`;
  find.setAttribute('aria-label', want ? 'Find a person' : 'Search');
  find.innerHTML = `<div class="find-in">${GLASS}<input type="search" placeholder="${hint}" aria-label="${want ? 'Find a person' : 'Search everything'}" autocomplete="off" spellcheck="false" enterkeyhint="go" role="combobox" aria-expanded="true" aria-controls="hits">
    <button type="button" class="quiet" data-shut>Cancel</button></div><div class="find-list" id="hits" role="listbox" aria-label="Found"></div>${keys}`;
  find.showModal(); find.querySelector('input').focus(); seek('');
}
export const searching = () => find.open;
export const endSearch = () => { looking?.abort(); if (find.open) find.close(); };

const seek = q => (sought = look(q));
async function look(q) {
  looking?.abort(); const mine = looking = new AbortController(), list = find.querySelector('.find-list');
  const dim = wanted ?? (q ? null : 'recent:' + recent().map(r => r.to).join(' '));
  let html;
  try { html = await part('find', { find: q, ...(dim ? { dim } : {}) }, mine.signal); } catch (trouble) {
    if (mine.signal.aborted || !find.open) return;
    if (trouble.why === 'signedout') return failed(trouble);
    list.innerHTML = '<div class="none-here"><h2></h2><p><button type="button" class="btn">Try again</button></p></div>';
    list.querySelector('h2').textContent = why(trouble); list.querySelector('button').onclick = () => { find.querySelector('input').focus(); seek(q); }; return;
  }
  if (mine.signal.aborted || !list.isConnected) return;
  list.innerHTML = html; list.scrollTop = 0;
  // "Who is the same person as Beth?" stands above the field, and is what the field is called
  const asks = list.querySelector('#find-q');
  if (asks) { find.querySelector(':scope > #find-q')?.remove(); find.prepend(asks); for (const el of [find, find.querySelector('input')]) { el.removeAttribute('aria-label'); el.setAttribute('aria-labelledby', 'find-q'); } }
  mark(0);
}
const hits = () => [...find.querySelectorAll('.find-list :is(a, button):not(.btn)')], marked = () => hits().findIndex(a => a.getAttribute('aria-selected') === 'true');
function mark(i) {
  const all = hits(), at = Math.max(0, Math.min(all.length - 1, i)), field = find.querySelector('input'); all.forEach((a, k) => a.setAttribute('aria-selected', k === at));
  if (!all[at]) return field.removeAttribute('aria-activedescendant');
  all[at].scrollIntoView({ block: 'nearest' }); all[at].id ||= 'hit-' + at; field.setAttribute('aria-activedescendant', all[at].id);
}
find.addEventListener('close', () => { looking?.abort(); find.removeAttribute('aria-labelledby'); });
find.addEventListener('input', e => seek(e.target.value));
find.addEventListener('keydown', e => {
  if (e.isComposing || !e.target.matches('input')) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark(marked() + (e.key === 'ArrowDown' ? 1 : -1)); }
  if (e.key === 'Enter') {   // what was typed just before is waited for
    e.preventDefault(); const was = sought; was?.then(() => { if (find.open && was === sought) hits()[Math.max(0, marked())]?.click(); });
  }
});

/* ---- the question before something final ---- */
export function sure({ sure: title, sureText, sureButton, harmless }) {
  endSearch(); shut();
  question.innerHTML = '<form method="dialog"><h2 id="ask-q"></h2><p></p><div class="acts"><button class="btn" value="no">Cancel</button><button class="btn" value="yes"></button></div></form>';
  question.querySelector('h2').textContent = title; question.querySelector('p').textContent = sureText;
  const yes = question.querySelector('[value=yes]'); yes.textContent = sureButton; yes.classList.add(harmless != null ? 'go' : 'bad');
  question.returnValue = ''; question.showModal(); question.querySelector('[value=no]').focus({ focusVisible: false });
  return new Promise(answer => { question.onclose = () => answer(question.returnValue === 'yes'); });
}
for (const d of [find, question]) d.addEventListener('click', e => { if (e.target === d) d.close(); });   // beside it

/* ---- the small note beside the pointer ---- */
export function hush() { tip.hidden = true; }
function note(of) {
  if (!of) return hush();
  const [head, ...rest] = of.dataset.tip.split('|'), line = (tag, textContent) => Object.assign(document.createElement(tag), { textContent });
  tip.replaceChildren(line('b', head), ...rest.map(r => line('span', r))); tip.hidden = false;
  const r = of.getBoundingClientRect(), bar = of.querySelector('.cbar i, .cdots i')?.getBoundingClientRect(), top = Math.min(r.bottom, bar?.top ?? r.top);
  tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.left + r.width / 2 - tip.offsetWidth / 2)) + 'px';
  tip.style.top = Math.max(8, top - tip.offsetHeight - 8) + 'px';
}
/* pressed, it has done its work, and would only cover what the press changed */
let pressed = null;
document.addEventListener('click', e => { pressed = e.target.closest?.('[data-tip]')?.dataset.k ?? null; hush(); });
document.addEventListener('pointerover', e => { const of = e.pointerType === 'touch' ? null : e.target.closest?.('[data-tip]'); if (of && pressed && of.dataset.k === pressed) return hush(); pressed = null; note(of); });
document.addEventListener('focusin', e => note(e.target.matches(':focus-visible') ? e.target.closest('[data-tip]') : null));
document.addEventListener('focusout', hush);
document.addEventListener('scroll', hush, true);
