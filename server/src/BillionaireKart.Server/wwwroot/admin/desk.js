/* The admin in the browser. The server draws every screen from its address; this fetches the next one and puts in the parts that are different, so the list
   stays where it is while things are opened from it. Everything here also works, slower, as plain links and forms. */
const $ = id => document.getElementById(id), desk = $('desk'), side = $('side'), mid = $('mid'), sheet = $('sheet'), pop = $('pop'), undo = $('undo'), find = $('find'), ask = $('ask'), tip = $('tip');
const PARTS = [side, mid, sheet], phone = matchMedia('(max-width: 899px)'), mac = /Mac|iP/.test(navigator.platform);
const here = () => location.pathname + location.search;
let asked = null, stay = null, typing = 0;

/* ---- how much room each part has: a picture fits the part it is in ---- */
const measure = () => { const w = (el, pad) => el.clientWidth ? el.clientWidth - pad : 0, small = innerWidth < 900; return [Math.min(w(mid, 40) || innerWidth - 32, 1200), Math.min(w(sheet, small ? 32 : innerWidth < 1180 ? 56 : 80) || innerWidth - 32, 1160)]; };
const tell = () => { document.cookie = `bk_room=${measure().join('x')}; path=/admin; max-age=31536000; samesite=strict`; };

/* ---- one screen for another ---- */
/* How much of the list is there already: up to where the rest begins, or all of it. */
const had = () => +(mid.querySelector('.more-rows')?.dataset.rows ?? mid.querySelectorAll('.row, .need').length + 60);
/* What was seen before comes back at once when going back, and is brought up to date behind it. */
const seen = new Map(), keep = () => { const key = history.state?.key; if (key == null) return; seen.set(key, { mid: mid.scrollTop, sheet: sheet.scrollTop, page: scrollY, rows: had() }); if (seen.size > 60) seen.delete(seen.keys().next().value); };
let count = history.state?.key ?? 0; const next = () => ({ key: ++count, in: true });
if (!history.state) history.replaceState({ key: count }, '');

/* opt: as 'push', 'replace', or null while the address stays; back: where it was scrolled to; quiet: nothing was pressed */
async function go(url, { as = 'push', back = null, quiet = false, body = null, rows = 0, pop: held = null, see = null } = {}) {
  asked?.abort(); const mine = asked = new AbortController(); tell(); if (as === 'push') keep();
  const late = quiet ? 0 : setTimeout(() => { desk.dataset.busy = ''; }, 250), to = new URL(url, location.href); if (rows > 60) to.searchParams.set('rows', rows);
  let page, end = to;
  try {
    const r = await fetch(to, body ? { method: 'POST', body, signal: mine.signal } : { signal: mine.signal }); if (r.redirected) end = new URL(r.url);
    if (end.pathname.endsWith('/signin')) return location.reload(); if (!r.ok || !r.headers.get('content-type')?.includes('html')) throw new Error(r.status);
    page = new DOMParser().parseFromString(await r.text(), 'text/html'); if (!page.getElementById('desk')) return location.assign(end);
  } catch (e) { if (e.name === 'AbortError') return; if (!quiet) say(navigator.onLine === false ? 'No connection.' : 'That did not work. Try again.'); return; } finally { clearTimeout(late); if (asked === mine) { asked = null; delete desk.dataset.busy; } }
  if (asked) return; if (quiet && busy()) { due = true; return; }   // something was opened or typed meanwhile, and is not taken away
  end.searchParams.delete('rows'); const address = end.pathname + end.search;
  if (as === 'push' && address !== here()) history.pushState(next(), '', address); else if (as) history.replaceState(history.state ?? next(), '', address);
  put(page, { back, held, quiet }); if (see) $(see)?.scrollIntoView({ block: 'start' });
}
/* As the server drew it, whatever was unfolded here since. The same screen gets another token for its forms each time, which is no difference; and what was typed and not saved yet stays when nothing was pressed. */
const bare = el => el.innerHTML.replace(/value="CfDJ8[^"]*"| open=""/g, ''), unsaved = el => el.querySelector('[aria-invalid=true]') || [...el.querySelectorAll('form[method=post] :is(input:not([type=hidden]), textarea, option)')].some(x => x.tagName === 'OPTION' ? x.selected !== x.defaultSelected && x.parentNode.closest('select').querySelector('[selected]') : /checkbox|radio/.test(x.type) ? x.checked !== x.defaultChecked : x.value !== x.defaultValue);
function put(page, { back, held, quiet }) {
  const active = document.activeElement, focus = active?.dataset?.k, caret = active?.selectionStart, from = page.getElementById('desk'), part = desk.dataset.part, midWas = mid.dataset.key, sheetWas = sheet.dataset.key, viewWas = sheet.querySelector('[data-view]')?.textContent;
  document.title = page.title; desk.className = from.className; for (const k of ['part', 'place', 'list', 'revision', 'room']) desk.dataset[k] = from.dataset[k];
  for (const el of PARTS) {
    const now = page.getElementById(el.id), top = el.scrollTop; if (bare(el) !== bare(now) && !(quiet && el === sheet && unsaved(el))) {
      if (el === mid && document.activeElement?.id === 'q') { const q = now.querySelector('#q'); if (q) q.value = document.activeElement.value; }
      const same = now.dataset.key != null && el.dataset.key === now.dataset.key, folds = same ? [...el.querySelectorAll('details:is([data-k], [id])')] : [], held = same ? [...el.querySelectorAll('[data-hold]')] : [];
      el.replaceChildren(...now.childNodes);
      // the same page again: what was unfolded stays so, and what was loaded for it since
      if (same) { const twin = (k, v) => el.querySelector(`[${k}="${CSS.escape(v)}"]`); for (const f of folds) { const t = f.dataset.k ? twin('data-k', f.dataset.k) : twin('id', f.id); if (t) t.open = f.open; } for (const h of held) twin('data-hold', h.dataset.hold)?.replaceWith(h); el.scrollTop = top; }
    }
    if (now.dataset.key != null) el.dataset.key = now.dataset.key;
  }
  /* a page that brought itself up to date has no word on what was done, and leaves the bar */
  const bar = page.getElementById('undo'); if (!quiet || bar.firstChild) undo.replaceChildren(...bar.childNodes); if (undo.firstChild && !quiet) { clearTimeout(undo.timer); undo.timer = setTimeout(() => undo.replaceChildren(), 12000); }
  const same = part === desk.dataset.part && (part === 'sheet' ? sheet.dataset.key === sheetWas : mid.dataset.key === midWas);
  if (phone.matches) { if (!quiet && (back || !same)) scrollTo(0, back?.page ?? 0); } else { if (mid.dataset.key !== midWas) mid.scrollTop = back?.mid ?? 0; if (sheet.dataset.key !== sheetWas) sheet.scrollTop = back?.sheet ?? 0; }
  // what a press opened inside a page comes into view
  if (!quiet && !back) { const v = sheet.querySelector('[data-view]'); if (v && v.textContent !== viewWas) v.scrollIntoView({ block: 'nearest' }); }
  if (focus && !document.activeElement?.dataset?.k) { const el = document.querySelector(`[data-k="${CSS.escape(focus)}"]`); if (el?.offsetParent) { el.focus({ preventScroll: true }); if (el.id === 'q' && caret != null) el.setSelectionRange(caret, caret); } }
  if (!quiet) { hush(); if (held) menu(held); else shut(); if (part !== desk.dataset.part) sheet.focus?.({ preventScroll: true }); sheet.querySelector('[aria-invalid=true]')?.focus(); current(back == null); recall(); }
  dress();
}
/* The picked row in view, without moving the list more than it takes. */
function current(near = true) { const el = mid.querySelector('.row[aria-current], .need[data-cur=true]'); if (!el || phone.matches || !near) return; const top = mid.querySelector('.mid-top')?.offsetHeight ?? 0, r = el.getBoundingClientRect(), m = mid.getBoundingClientRect(); if (r.top < m.top + top + 4) mid.scrollTop -= m.top + top + 4 - r.top; else if (r.bottom > m.bottom) mid.scrollTop += r.bottom - m.bottom + 8; }
const say = text => { const d = document.createElement('div'), s = document.createElement('span'); s.textContent = text; d.append(s); undo.replaceChildren(d); clearTimeout(undo.timer); undo.timer = setTimeout(() => undo.replaceChildren(), 6000); };

/* What only the browser can do to a part that was just put in. */
const more = new IntersectionObserver(e => { for (const x of e) if (x.isIntersecting) load(x.target); }, { rootMargin: '900px' });
async function load(el) {
  more.unobserve(el); const box = el.closest('[data-key]'), key = box.dataset.key, html = await part(el.dataset.part ?? 'rows', { rows: el.dataset.rows }); if (html == null || !el.isConnected || key !== box.dataset.key) return;
  const t = document.createElement('template'); t.innerHTML = html; const heads = [...box.querySelectorAll('.gh')], first = t.content.querySelector('.gh'); if (first && heads.at(-1)?.textContent === first.textContent) first.remove(); el.replaceWith(t.content); dress();
}
function dress() {
  for (const el of desk.querySelectorAll('.more-rows')) if (!phone.matches || !el.firstElementChild) more.observe(el);
  for (const el of document.querySelectorAll('kbd:empty')) el.textContent = mac ? '⌘K' : 'Ctrl K';
  for (const el of document.querySelectorAll('[data-module]:not([data-up])')) { el.dataset.up = ''; import(el.dataset.module).then(m => m.default(el, { go, part, say })); }
}
/* A piece of the open screen: the values of a filter, more rows, what a search found. */
async function part(name, more = {}, signal) { const u = new URL(location.href); u.searchParams.set('part', name); for (const k in more) u.searchParams.set(k, more[k]); try { const r = await fetch(u, { signal }); return r.ok && !r.redirected ? await r.text() : null; } catch { return null; } }

/* ---- menus ---- */
let from = null;
function shut() { if (pop.matches(':popover-open')) pop.hidePopover(); from?.setAttribute('aria-expanded', 'false'); from = null; pop.dataset.of = ''; }
async function menu(what, button) {
  const [kind, name, dim] = what.split(':'), html = kind === 'part' ? await part(name, { dim }) : document.querySelector(what)?.innerHTML; if (html == null) return;
  if (button && !button.closest('#pop')) { from?.setAttribute('aria-expanded', 'false'); from = button; } const wasOpen = pop.matches(':popover-open'), top = pop.querySelector('.pop-v')?.scrollTop, q = pop.dataset.of === what ? pop.querySelector('[data-pop-q]')?.value : '';
  pop.innerHTML = html; pop.dataset.of = what; if (!wasOpen) pop.showPopover(); from?.setAttribute('aria-expanded', 'true');
  if (q) { const i = pop.querySelector('[data-pop-q]'); i.value = q; sift(q); } if (top) pop.querySelector('.pop-v').scrollTop = top;
  if (from && !from.isConnected) from = document.querySelector(`[data-k="${CSS.escape(from.dataset.k ?? '')}"]`) ?? document.querySelector('[data-k=filter]');
  const r = from?.getBoundingClientRect() ?? { left: 8, right: 8, bottom: 60 }, w = pop.offsetWidth, h = pop.offsetHeight, right = r.left + w > innerWidth - 8; pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, right ? r.right - w : r.left)) + 'px'; pop.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - h - 8)) + 'px';
  if (!wasOpen || button?.closest('#pop')) pop.querySelector('input, a, button')?.focus({ focusVisible: false, preventScroll: true });
}
const sift = q => { q = q.trim().toLowerCase(); for (const a of pop.querySelectorAll('.fval')) a.hidden = !a.textContent.toLowerCase().includes(q); };

/* ---- the search, over everything ---- */
const kept = () => { try { return JSON.parse(localStorage.getItem('bk_recent')) ?? []; } catch { return []; } };
/* The last things that were opened stand in the search before anything is typed. */
function recall() { const page = sheet.querySelector('article[data-title]'); if (!page || !new URL(location.href).pathname.split('/')[4] || desk.dataset.place === 'settings' || desk.dataset.place === 'todo' || page.dataset.title === 'Gone') return; const u = new URL(location.href); u.search = ''; try { localStorage.setItem('bk_recent', JSON.stringify([{ to: u.pathname, title: page.dataset.title }, ...kept().filter(r => r.to !== u.pathname)].slice(0, 8))); } catch { /* full, or not allowed */ } }
let looking = null, wanted = null;   // wanted: the search picks a person for something ("Same person as…")
let sought = null; const seek = q => (sought = looked(q));
async function looked(q) { looking?.abort(); const mine = looking = new AbortController(), html = await part('find', { find: q, ...(wanted ? { dim: wanted.what } : !q ? { dim: 'recent:' + kept().map(r => r.to).join(' ') } : {}) }, mine.signal); if (html == null || mine.signal.aborted) return; const list = find.querySelector('.find-list'); list.innerHTML = html; list.scrollTop = 0; mark(0); }
const hits = () => [...find.querySelectorAll('.find-list a, .find-list button')], mark = i => { const all = hits(); i = Math.max(0, Math.min(all.length - 1, i)); all.forEach((a, k) => a.setAttribute('aria-selected', k === i)); all[i]?.scrollIntoView({ block: 'nearest' }); if (all[i]) { all[i].id ||= 'hit-' + i; find.querySelector('input').setAttribute('aria-activedescendant', all[i].id); } };
function open(want = null) {
  if (find.open) return; shut(); wanted = want; find.innerHTML = `<div class="find-in"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5.5 5.5"/></svg><input type="search" placeholder="${want ? 'Name, city, or device' : phone.matches ? 'Search everything' : 'Find a person, place, track, or problem'}" aria-label="${want ? 'Find a person' : 'Search everything'}" autocomplete="off" spellcheck="false" enterkeyhint="go" role="combobox" aria-expanded="true" aria-controls="hits"><button type="button" class="quiet" data-shut>Cancel</button></div><div class="find-list" id="hits" role="listbox" aria-label="Found"></div>${want || phone.matches || matchMedia('(pointer: coarse)').matches ? '' : `<div class="keys">${[['J K', 'move'], ['N', 'name'], ['E', 'mark fixed'], ['Z', 'undo'], ['F', 'narrow'], ['1 to 6', 'places'], ['Esc', 'close']].map(([k, t]) => `<span><b>${k}</b>${t}</span>`).join('')}</div>`}`;
  find.showModal(); find.querySelector('input').focus(); seek('');
}
find.addEventListener('input', e => seek(e.target.value));
find.addEventListener('keydown', e => { const i = hits().findIndex(a => a.getAttribute('aria-selected') === 'true'); if (e.key === 'ArrowDown') { e.preventDefault(); mark(i + 1); } else if (e.key === 'ArrowUp') { e.preventDefault(); mark(i - 1); } else if (e.key === 'Enter') { e.preventDefault(); const chosen = () => (hits().find(a => a.getAttribute('aria-selected') === 'true') ?? hits()[0])?.click(), was = sought; was?.then(() => { if (find.open && was === sought) chosen(); }); } });   // what was typed just before is waited for

/* ---- hands ---- */
/* Which list an address has in the middle, whatever is picked in it: that list keeps all the rows it has got so far. */
const listOf = a => { const p = a.pathname.split('/'); return `${p[2] || 'today'}/${p[3] || desk.dataset.list}${a.search}`; };
const plain = e => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button), row = () => mid.querySelector('.row[aria-current], .need[data-cur=true]');
document.addEventListener('click', e => {
  const t = e.target; if (!(t instanceof Element)) return; if (t === find || t === ask) return t.close(); const b = t.closest('button, a, [data-menu]');
  if (pop.matches(':popover-open') && !t.closest('#pop') && !b?.dataset.menu) shut();
  if (!b) return;
  if (b.dataset.find != null) return open(); if (b.dataset.shut != null) return find.close();
  if (b.dataset.menu) { e.preventDefault(); return from === b && !b.closest('#pop') ? shut() : void menu(b.dataset.menu, b); }
  if (b.dataset.tab) { const [k, v] = b.dataset.tab.split(':'), all = Object.fromEntries((document.cookie.match(/(?:^|; )bk_tabs=([^;]*)/)?.[1] ?? '').split('/').filter(Boolean).map(x => x.split(':'))); all[k] = v; document.cookie = `bk_tabs=${Object.entries(all).map(x => x.join(':')).join('/')}; path=/admin; max-age=31536000; samesite=strict`; return void go(here(), { as: null }); }
  if (b.dataset.copy != null) { navigator.clipboard?.writeText(b.dataset.copy).then(() => { const was = b.textContent; b.textContent = 'Copied'; setTimeout(() => { b.textContent = was; }, 1800); }, () => say('Copy it by hand: ' + b.dataset.copy)); return; }
  if (b.dataset.more != null) return void load(b.parentElement);
  if (b.dataset.want) return open({ what: b.dataset.want }); if (b.dataset.show) { const el = $(b.dataset.show); if (b.closest('#pop')) shut(); el.hidden = false; el.dataset.open = ''; b.dataset.gone != null && (b.hidden = true); el.querySelector('input:not([type=hidden]), select')?.focus(); el.querySelector('input:not([type=hidden])')?.select?.(); return; } if (b.dataset.hide) { const el = $(b.dataset.hide); el.hidden = true; delete el.dataset.open; const opens = document.querySelector(`[data-show="${b.dataset.hide}"]`); opens?.removeAttribute('hidden'); (opens ?? sheet.querySelector('[data-menu]'))?.focus({ focusVisible: false }); return; }
  if (b.tagName !== 'A' || !plain(e) || b.target || b.hasAttribute('download') || b.origin !== location.origin || !/^\/admin(\/|\?|$)/.test(b.pathname + '?') || b.dataset.whole != null) return;
  e.preventDefault(); if (find.open) find.close();
  if (b.dataset.back != null && history.state?.in) return history.back();
  // going through a list, or changing how a picture is drawn, is one step back and not twenty
  const through = !phone.matches && b.matches('.row') && row() && location.pathname.split('/')[4]; go(b.href, { as: through || b.dataset.stay != null ? 'replace' : 'push', pop: b.dataset.keep ?? null, rows: listOf(b) === listOf(location) || b.dataset.stay != null && mid.contains(b) ? had() : 0, see: b.dataset.see ?? null });
});
let sent = null;   // the form that is on its way: a second press on it would do it again, and only that answer would be seen
document.addEventListener('submit', e => {
  const f = e.target; if (f.method === 'dialog') return; e.preventDefault(); if (f.matches('.narrow')) return narrow(true); if (f.dataset.days) { const a = f.elements.from.value, b = f.elements.to.value; if (a && b) go(f.dataset.days + (f.dataset.days.includes('?') ? '&' : '?') + 'in=' + (a === b ? a : [a, b].sort().join('..'))); return; }
  if (f.method === 'get') { const u = new URL(f.action); for (const [k, v] of new FormData(f)) if (v) u.searchParams.set(k, v); return void go(u); }
  const send = sure => { if (sent === f) return; sent = f; const body = new URLSearchParams(new FormData(f, e.submitter)); if (sure) body.set('sure', 'yes'); keep(); go(f.action, { as: 'replace', body }).finally(() => { if (sent === f) sent = null; }); };
  if (!f.dataset.sure) return send(); if (find.open) find.close(); shut();
  ask.innerHTML = '<form method="dialog"><h2></h2><p></p><div class="acts"><button class="btn" value="no">Cancel</button><button class="btn" value="yes"></button></div></form>'; ask.querySelector('h2').textContent = f.dataset.sure; ask.querySelector('p').textContent = f.dataset.sureText; const yes = ask.querySelector('[value=yes]'); yes.textContent = f.dataset.sureButton; yes.classList.add(f.dataset.harmless != null ? 'go' : 'bad');
  ask.returnValue = ''; ask.onclose = () => { if (ask.returnValue === 'yes') send(true); }; ask.showModal(); ask.querySelector('[value=no]').focus({ focusVisible: false });
});
document.addEventListener('change', e => { const s = e.target; if (s.matches('select[data-go]')) go(s.value, { as: 'replace' }); });
pop.addEventListener('input', e => { if (e.target.matches('[data-pop-q]')) sift(e.target.value); });
/* The list follows what is typed. */
function narrow(now) { clearTimeout(typing); typing = setTimeout(() => { const q = $('q'); if (!q) return; const u = new URL(location.href), p = u.pathname.split('/'); if (p.length < 4) p[3] = desk.dataset.list; u.pathname = p.slice(0, 4).join('/'); if (q.value.trim()) u.searchParams.set('q', q.value); else u.searchParams.delete('q'); go(u, { as: 'replace' }); }, now ? 0 : 140); }
mid.addEventListener('input', e => { if (e.target.id === 'q') narrow(); });
mid.addEventListener('scroll', () => mid.querySelector('.mid-top')?.classList.toggle('lined', mid.scrollTop > 4), { passive: true });

/* The one above or below in the list. Quick steps wait for the last one. */
let stepping = 0;
function step(n) { const all = [...mid.querySelectorAll('.row[data-id], .need[data-id]')]; if (!all.length) return; const was = row(), i = all.indexOf(was), el = all[Math.max(0, Math.min(all.length - 1, i + n))]; if (!el || el === was) return; const link = el.matches('a') ? el : el.querySelector('a.nm'); was?.removeAttribute('aria-current'); if (was?.dataset.cur) was.dataset.cur = 'false'; if (el.matches('.need')) el.dataset.cur = 'true'; else el.setAttribute('aria-current', 'true'); current(); if (i + n <= 0) mid.scrollTop = 0; clearTimeout(stepping); stepping = setTimeout(() => go(link.href, { as: location.pathname.split('/')[desk.dataset.place === 'explore' ? 3 : 4] ? 'replace' : 'push' }), 60); }
addEventListener('keydown', e => {
  const at = e.target, types = at.matches?.('input, textarea, select'), k = e.key; if ((e.metaKey || e.ctrlKey) && k.toLowerCase() === 'k') { e.preventDefault(); return open(); } if (find.open || ask.open) return;
  if (k === 'Escape') { if (pop.matches(':popover-open')) { const b = from; shut(); return b?.focus(); } if (types) { const h = at.closest('[id]:not(input)')?.querySelector('[data-hide]'); if (h) return h.click(); return at.blur(); } const x = document.querySelector('[data-close]'); return x?.click(); }
  if (pop.matches(':popover-open') && /^Arrow(Up|Down)$/.test(k)) { e.preventDefault(); const all = [...pop.querySelectorAll('a, button, input')].filter(x => x.offsetParent), i = all.indexOf(document.activeElement); return all[(i + (k === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus(); }
  if (at.id === 'q' && /^Arrow(Up|Down)$/.test(k)) { e.preventDefault(); return step(k === 'ArrowDown' ? 1 : -1); } if (at.id === 'q' && k === 'Backspace' && !at.value) return [...mid.querySelectorAll('.tok > a')].at(-1)?.click();
  if (types || e.metaKey || e.ctrlKey || e.altKey) return; const press = s => { const b = document.querySelector(s); if (b) { e.preventDefault(); b.click(); } };
  if (k === '/') { e.preventDefault(); open(); } else if (k === 'j' || k === 'ArrowDown') { e.preventDefault(); step(1); } else if (k === 'k' || k === 'ArrowUp') { e.preventDefault(); step(-1); } else if (k === 'ArrowLeft') press('#sheet [data-prev]'); else if (k === 'ArrowRight') press('#sheet [data-next]'); else if (k === 'n') press('#sheet [data-name]'); else if (k === 'e') press('#sheet [data-act=fixed]'); else if (k === 'z') press('#undo [data-undo]'); else if (k === 'f') { e.preventDefault(); $('q')?.focus(); } else if (k >= '1' && k <= '6') press(`#side .place:nth-of-type(${k})`);
});

/* ---- the small note beside the pointer ---- */
function note(t) { if (!t) return hush(); const [head, ...rest] = t.dataset.tip.split('|'); tip.replaceChildren(Object.assign(document.createElement('b'), { textContent: head }), ...rest.map(r => Object.assign(document.createElement('span'), { textContent: r }))); tip.hidden = false; const r = t.getBoundingClientRect(), bar = t.querySelector('.cbar i, .cdots i')?.getBoundingClientRect(), top = Math.min(r.bottom, bar?.top ?? r.top); tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.left + r.width / 2 - tip.offsetWidth / 2)) + 'px'; tip.style.top = Math.max(8, top - tip.offsetHeight - 8) + 'px'; }
const hush = () => { tip.hidden = true; };
document.addEventListener('pointerover', e => note(e.pointerType === 'touch' ? null : e.target.closest?.('[data-tip]'))); document.addEventListener('focusin', e => note(e.target.matches(':focus-visible') ? e.target.closest('[data-tip]') : null)); document.addEventListener('focusout', hush); document.addEventListener('scroll', hush, true);

/* ---- in step with the address, the window, and what happens ---- */
addEventListener('popstate', () => { const s = seen.get(history.state?.key); go(here(), { as: null, back: s ?? {}, rows: s?.rows }); });
history.scrollRestoration = 'manual';
let sized = 0; new ResizeObserver(() => { clearTimeout(sized); sized = setTimeout(fit, 120); }).observe(desk);
/* The pictures were drawn for another width: again, for this one. */
function fit() { const [a, b] = measure(), [x, y] = desk.dataset.room.split(',').map(Number); if (Math.abs(a - x) > 6 || Math.abs(b - y) > 6) go(here(), { as: null, quiet: true, rows: had() }); }
const busy = () => document.hidden || asked || find.open || ask.open || pop.matches(':popover-open') || desk.querySelector('[data-open]') || document.activeElement?.matches('input:not(#q), textarea, select') || typing && document.activeElement?.id === 'q' && Date.now() - stay < 4000;
let due = false; const fresh = () => { if (busy()) { due = true; return; } due = false; go(here(), { as: null, quiet: true, rows: had() }); };
mid.addEventListener('input', () => { stay = Date.now(); }); setInterval(() => { if (due) fresh(); }, 2000); document.addEventListener('visibilitychange', () => { if (!document.hidden) { listen(); if (due) fresh(); } else { live?.close(); live = null; } });
let live = null; function listen() { if (live) return; live = new EventSource('/admin/live'); live.onmessage = e => { if (e.data !== desk.dataset.revision) fresh(); }; }
tell(); dress(); fit(); recall(); current(); if (!document.hidden) listen(); if (undo.firstChild) undo.timer = setTimeout(() => undo.replaceChildren(), 12000);
