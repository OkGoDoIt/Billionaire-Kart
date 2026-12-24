/* Asking the server for something, and the bar at the bottom, which says what was done and what went wrong. */
export const $ = id => document.getElementById(id);
export const phone = matchMedia('(max-width: 899px)');
export const here = () => location.pathname + location.search;
/* The address of what is on the screen. The window's own is ahead of it while a page that was gone back to is on its way, or cannot be had.
   out: it says that one is signed out. */
export const shown = { address: here(), out: false };

/* ---- asking ---- */
/* Why there is no answer: stopped (by us), offline, silent (nobody answers), broken (it failed over there), refused, or signedout. */
export class Trouble extends Error { constructor(why) { super(why); this.why = why; } }

export async function ask(url, options) {
  let answer, text;
  try {
    answer = await fetch(url, options); text = await answer.text();
  } catch (e) {
    throw new Trouble(e.name === 'AbortError' ? 'stopped' : navigator.onLine ? 'silent' : 'offline');
  }
  const end = new URL(answer.url || url, location.href);
  if (answer.redirected && end.pathname.endsWith('/admin/signin')) throw new Trouble('signedout');
  if (answer.status >= 502) throw new Trouble('silent');   // the server in front of ours answers so while ours is away
  if (answer.status >= 500) throw new Trouble('broken');
  if (!answer.ok) throw new Trouble('refused');
  shown.out = false;
  if (end.searchParams.has('rows')) end.searchParams.delete('rows');
  return { text, address: end.pathname + end.search, html: answer.headers.get('content-type')?.includes('html') };
}
/* A piece of the screen: the values of a filter, more rows, what a search found. */
export async function part(name, more = {}, signal) {
  const url = new URL(shown.address, location.href); url.searchParams.set('part', name);
  for (const k in more) url.searchParams.set(k, more[k]);
  return (await ask(url, { signal })).text;
}

/* ---- the bar ---- */
/* It has two lines at most: what the server did, with its Undo, and what the browser has to say. Each goes away by itself. */
const undo = $('undo');
const leave = (line, ms) => setTimeout(() => line.matches(':hover, :focus-within') ? leave(line, 2000) : line.remove(), ms);

export function done(line) {
  undo.replaceChildren(line); leave(line, 12000);
}
/* What was said does not hold any more: all of it, or only what was waiting for this. */
export function hushed(all = true) { undo.querySelector(all ? '.told' : '.told.waits')?.remove(); }
/* press: { text, act } for a button, or { text, href, apart } for a link; stay: until something else happens. */
export function say(text, press = null, stay = false, ms = press ? 12000 : 6000) {
  const line = document.createElement('div'), words = document.createElement('span'); line.className = stay ? 'told waits' : 'told'; words.textContent = text; line.append(words);
  if (press) {
    const b = document.createElement(press.href ? 'a' : 'button'); b.textContent = press.text;
    if (press.href) { b.href = press.href; if (press.apart) b.target = '_blank'; else b.dataset.whole = ''; } else { b.type = 'button'; b.onclick = e => { e.stopPropagation(); line.remove(); press.act(); }; }
    line.append(b);
  }
  hushed(); undo.append(line); if (!stay) leave(line, ms);
}

const WHY = { offline: 'No connection.', silent: 'The server is not answering.', broken: 'That did not load.', refused: 'That is not here any more.' };
export const why = trouble => WHY[trouble.why] ?? WHY.broken;
/* What was typed in a form and is not saved, or was not taken. */
export const typed = (part = $('desk')) => part.querySelector('form[method=post] [aria-invalid=true]') != null || [...part.querySelectorAll('form[method=post] :is(input:not([type=hidden]), textarea, option)')].some(x => {
  if (x.tagName === 'OPTION') return x.selected !== x.defaultSelected && x.closest('select').querySelector('[selected]') != null;
  return /checkbox|radio/.test(x.type) ? x.checked !== x.defaultChecked : x.value !== x.defaultValue;
});

/* Something that was pressed did not come. It can be pressed again right here. */
export function failed(trouble, again, to = here()) {
  if (trouble.why === 'stopped') return;
  if (trouble.why === 'signedout') return typed() ? signedOut() : void location.assign(to);   // the server asks for the password there, and leads back
  say(why(trouble), { text: 'Try again', act: again });
}
/* Where something is typed, or nothing was pressed, nobody is taken away: the sign-in opens beside it, and this page goes on after it. */
export function signedOut(words = 'You are signed out.') {
  shown.out = true; say(words, { text: 'Sign in', href: here(), apart: true }, true);
}
