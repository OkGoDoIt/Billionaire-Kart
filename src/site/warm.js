/* Fetches the game's startup files while someone is still on the front page, so Play now opens sooner. Only fetched, never
   run: they wait in the browser's cache. The list is the game's own (offline-shell.js, the one index.html starts from). */
import { languageTag } from '../i18n/index.js';
import { FACES } from '../content/faces.js';

const slow = () => { const c = navigator.connection; return !!c && (c.saveData || /2g/.test(c.effectiveType || '')); };
const TYPES = { js: 'script', css: 'style', woff2: 'font', webp: 'image', png: 'image' };
// asked for this way, Chrome and its relatives use a file without asking the server about it again. The others ask, and are told that nothing changed
const prefetches = (() => { try { return document.createElement('link').relList.supports('prefetch'); } catch { return false; } })();
// The same module runs at / and /tracks/<course>/.
function get(file) {
  const path = '/' + file;
  // WebKit cancels outstanding fetches as the page closes. Let warm's catch
  // stop the next batch before it requests portraits or tracks from a detached page.
  if (!prefetches) return fetch(path, { priority: 'low', credentials: 'same-origin' }).then(r => r.arrayBuffer());
  return new Promise(done => {
    const type = TYPES[path.split('.').pop()], link = Object.assign(document.createElement('link'), { rel: 'prefetch', href: path, onload: done, onerror: done });
    if (type) link.as = type;
    if (type === 'font' || path.endsWith('.js')) link.crossOrigin = '';   // as the game will ask for it (a module, a font), or it is fetched twice
    document.head.append(link);
  });
}
const list = () => new Promise((res, rej) => document.head.append(Object.assign(document.createElement('script'), { src: '/offline-shell.js', onload: () => res(SHELL), onerror: rej })));   // eslint-disable-line no-undef

const wide = 'assets/bridge-wide.webp', portrait = 'assets/bridge-portrait.webp';
let begun = null;
const requested = new Set();
function once(file) {
  if (requested.has(file)) return;
  requested.add(file);
  return get(file).catch(() => {});
}
function panorama(track) {
  if ((document.body.dataset.backdrops || '').split(' ').includes(track)) return once(`assets/backdrops/${track}.webp`);
}
// Play can use the full-size loading screen. A reader who is just looking
// around already has a smaller illustration, so leave this one until intent.
export function aimToPlay(course, entry) {
  if (slow()) return;
  // A guide only needs its own course. On the homepage WebKit uses fetch
  // for the common files. Leave that batch to the film or timer so a quick
  // tap doesn't start 140 requests just as the game takes over.
  if (!entry) warm(course);
  else if (prefetches) warm();
  once(matchMedia('(orientation: portrait)').matches ? portrait : wide);
  if (course && entry) {
    once(entry);
    panorama(course);
  }
}

/** Starts the fetching, once. Resolves when all of it is in. */
export function warm(course) {
  return begun ||= slow() ? Promise.resolve() : (async () => {
    const all = (await list()).filter(p => p !== wide && p !== portrait);
    const tracks = all.map(p => /^src\/tracks\/(.+)\.js$/.exec(p)?.[1]).filter(Boolean);
    // the title shows one track, picked at random: picked here, its files can be among the first. index.html reads this
    const guide = tracks.includes(course);
    const track = guide ? course : tracks[Math.floor(Math.random() * tracks.length)];
    if (!guide) try { sessionStorage.setItem('bk-next-track', track); } catch { /* the game picks its own */ }
    const others = p => /^src\/(tracks\/|models\/props-)/.test(p) && p !== `src/tracks/${track}.js` && !p.startsWith(`src/models/props-${track}`);
    const faces = Object.keys(FACES);
    const entry = guide ? 'play?race=' + track + '&quick=1' : 'play';
    await Promise.all([entry, ...all.filter(p => p !== 'index.html' && !others(p))].map(get));
    await Promise.all([panorama(track), ...faces.map(f => get(FACES[f].img)), ...faces.filter(f => !f.endsWith('2')).map(f => get(`assets/portraits/${f}.webp`))]);
    if (!guide) await Promise.all(all.filter(others).map(get));
  })().catch(() => {});   // the game loads as it always did
}

// Use a normal HTTPS link for Universal Links and Android App Links. A matched
// Android package also works from Chrome on the same site. Never wait on
// detection during a click or mistake a Home Screen icon for the native app.
export async function connectRaces() {
  const id = 'com.okgodoit.billionairekart';
  if (location.origin !== 'https://billionaire-kart.okgodoit.com' ||
      !/Android/.test(navigator.userAgent) || !navigator.getInstalledRelatedApps) return;
  try {
    const apps = await navigator.getInstalledRelatedApps();
    if (!apps.some(app => app.platform === 'play' && app.id === id)) return;
    for (const link of document.querySelectorAll('a[data-race]')) {
      link.addEventListener('click', event => {
        if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        const { searchParams } = new URL(link.href);
        const course = searchParams.get('race'), racer = searchParams.get('racer');
        if (!course || !/^[a-z0-9-]+$/.test(course) || (racer !== null && !/^[a-z0-9-]+$/.test(racer))) return;
        const lang = languageTag(searchParams.get('lang'));
        const language = lang ? '&lang=' + encodeURIComponent(lang) : '';
        const pick = racer ? '&racer=' + racer : '';
        event.preventDefault();
        const fallback = encodeURIComponent(link.href);
        location.href = `intent://${location.host}/play?race=${course}${pick}${language}#Intent;scheme=https;package=${id};S.browser_fallback_url=${fallback};end`;
      });
    }
  } catch { /* Browsers can withhold the list. The HTTPS links still work. */ }
}
