/* Public pages share one tab visit with the game. Load this small listener
   before the films. Neither navigation nor a share waits on the tracker. */
import { leaveBy, playLeads } from '../platform/way-out.js';
import { CLICKS, TAGS, tagged } from '../core/clicks.js';

const guides = ['tv', 'linux', 'windows', 'android', 'ios', 'mac', 'steam'];
function pageAt(path) {
  const [section, id] = path.replace(/index\.html$/, '').split('/').slice(1);
  if (section === 'tracks') return !id ? { name: 'directory' } : id === 'kartbench' ? { name: 'bench' } : { name: 'guide', track: id };
  if (section === 'quiz') return id ? { name: 'license', racer: id } : { name: 'quiz' };
  if (section === 'support') return { name: 'support' };
  if (section === 'download' && guides.includes(id)) return id === 'tv' ? { name: 'tvguide' } : { name: 'download', guide: id };
  if (!section || section === 'home.html') return { name: 'front' };
}

const page = pageAt(location.pathname), name = page?.name, guide = name === 'tvguide' ? 'tv' : page?.guide;
let tally, ready;
const record = (event, props) => tally ? tally.track(event, props) : ready?.then(t => t?.track(event, props));
export const shared = (track, how) => record('track_share', { on: name, track, how });

/* The TV and download guides say which of their choices were opened. A reader who opens none has only the page itself. */
const said = new Set();
function say(event, choice, step) {
  const key = [event, choice, step].join();
  if (!guide || said.has(key)) return;
  said.add(key);
  record(event, { page: guide, choice, step });
}
/** A choice is open, by its own id. `step`: which of its instructions, how far into them, or the file taken. Once each. */
export const chose = (choice, step) => say('guide_choice', choice, step);
/** A choice's terminal command was selected, which is also the way to copy it. */
export const commandTaken = choice => say('command_copy', choice);

function start() {
  globalThis.BKTallyPage = 'site';
  // Retain only the incoming attribution when a cold click outruns the import.
  try {
    const ref = document.referrer, outside = ref && new URL(ref).host !== location.host;
    if (outside || !ref || /[?&](utm_|out=)/.test(location.search)) {
      const q = new URLSearchParams(location.search), tags = new URLSearchParams();
      for (const key of [...TAGS, 'out']) if (q.has(key)) tags.set(key, q.get(key).slice(0, 80));
      for (const key of CLICKS) if (q.has(key)) tags.set(key, '');   // that it was there, never whose click it was
      sessionStorage.setItem('bk-came-from', JSON.stringify({ ref: outside ? ref : '', query: tags.toString() }));
    }
  } catch { /* no storage */ }

  const parts = name === 'front' ? [...document.querySelectorAll('.hero, main > section, .foot')] : [];
  let deepest = -1;
  ready = import('../core/tally.js').then(t => {
    tally = t;
    t.track('page', page);
    t.whenLeaving(() => ({
      screen: name, track: page.track, part: parts[deepest]?.classList[0],
      deep: parts.length ? Math.round((deepest + 1) / parts.length * 100) / 100 : undefined,
    }));
    if (name === 'front') import('../core/links.js').then(m => m.markAddress()).catch(() => {});
    return t;
  }).catch(() => null);
  // The tally restores the tab's event number first. A return from the back
  // cache has no new page load, but it is a real step in the reader's path.
  document.addEventListener('visibilitychange', () => { if (document.hidden) tried = false; });   // it did open: the next press may as well
  addEventListener('pageshow', e => { if (e.persisted) setTimeout(() => record('page', { ...page, back: true })); });
  document.addEventListener('click', click, { capture: true });
  if (parts.length) {
    const seen = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) if (isIntersecting) {
        deepest = Math.max(deepest, parts.indexOf(target));
        if (target !== parts[0]) record('section', { part: target.classList[0] });
        seen.unobserve(target);
      }
    });
    for (const part of parts) seen.observe(part);
  }
}

/** Play, pressed in another app's browser, opens the game in the phone's own. Once: whoever is asked by the app and declines, or
    is held there, plays here with the next press. */
let tried = false;
function out(e, link, url) {
  if (tried || !playLeads() || link.target || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  let from; try { from = JSON.parse(sessionStorage.getItem('bk-came-from'))?.query; } catch { /* no storage */ }
  tried = leaveBy(e, link, () => location.assign(url), tagged(url, from));
}

function click(e) {
  const link = e.target.closest?.('a[href]');
  if (!link) {
    const preview = e.target.closest?.('.track .film button');
    if (preview && preview.getAttribute('aria-pressed') !== 'true')
      record('preview', { track: preview.closest('.track').querySelector('[data-race]')?.dataset.race });
    return;
  }
  const url = new URL(link.href, location.href), inside = url.origin === location.origin;
  const play = inside && url.pathname === '/play';
  const destination = inside && pageAt(url.pathname);
  const same = inside && location.pathname === url.pathname;
  // Keep authored destinations, never copied query strings or quiz answers.
  const to = !inside ? url.host : same && name === 'quiz' ? 'question' : (url.pathname + (play ? url.search : url.hash)).slice(0, 80);
  const press = { on: name, to, store: link.dataset.store };
  if (play) {
    const q = url.searchParams;
    press.play = true;
    press.track = link.dataset.race || q.get('race') || undefined;
    press.racer = q.get('racer') || undefined;
    press.entry = name !== 'front' ? name : press.racer ? 'racer' : press.track ? 'track'
      : q.has('get') ? 'install' : q.get('go') === 'create' ? 'friends' : q.get('go') === 'find' ? 'find'
      : link.closest('.bar') ? 'bar' : link.closest('.end') ? 'end' : 'hero';
    out(e, link, url);
  }
  if (tally) return tally.track('press', press);
  // Only recover the exact same-tab navigation if this page disappears.
  const hand = (play || (destination && !same)) && !link.download && !link.target && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
  if (hand) try { sessionStorage.setItem('bk-early-play', JSON.stringify({ page, press, at: Date.now() })); } catch {}
  ready.then(t => {
    if (!t) return;
    if (hand) try { sessionStorage.removeItem('bk-early-play'); } catch {}
    t.track('press', press);
  });
}

// Ignore speculative loads and the hidden redirect for Home Screen launches.
if (page && document.documentElement.style.visibility !== 'hidden') {
  // A link can open a guide's choice while the browser is still loading the page ahead of time: `ready` keeps it until then.
  if (document.prerendering) ready = new Promise(done => document.addEventListener('prerenderingchange', () => { start(); done(ready); }, { once: true }));
  else start();
}

// Begin the visit before fetching a selected language. The homepage and
// guide share handlers read their titles after the page has been translated.
// The TV and download guides see to their language themselves (guide-picker.js).
if (page && !guide && document.documentElement.style.visibility !== 'hidden') await import('./public.js');
