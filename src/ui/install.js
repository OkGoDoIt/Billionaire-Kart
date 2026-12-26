/* Getting phone-browser players into the installed app, and taking a room link with them.

   The platform facts this is built on (checked Nov 2026; sources in PR #152 and the join-and-share PR):
   - Chromium (Chrome, Edge, Samsung Internet) fires `beforeinstallprompt` once the app passes Chrome's
     install criteria; the page defers the event and fires `prompt()` from its own button. Never on iOS.
   - iOS installs by hand: Share → Add to Home Screen → Add. In Safari 26 the Share button moved into
     the ••• menu. The same flow works from Chrome, Firefox, and Edge on iOS.
   - On iPhone a link ALWAYS opens in Safari (or the app's in-app browser), never in the installed game,
     and the installed game has its own storage: nothing Safari keeps is visible to it, with one
     exception — since iOS 17.2 the cookies Safari holds at the moment of Add to Home Screen are copied
     into the new app, once.
   - On Android an installed game (a WebAPK) opens links from other apps itself, and shares storage
     with Chrome.
   - Element fullscreen does not exist on iPhone Safari, so on an iPhone installing IS the fullscreen
     answer. In-app browsers (Messenger, Threads, …) cannot install at all.

   So, for a room link (?room=CODE) opened in a phone browser, the room is remembered three ways for
   half an hour at most, and the installed game takes it (once) when it opens or comes back to the front:
   a cookie (copied into a game installed from this page), localStorage (Android, where storage is
   shared), and a note on the race server keyed by the phone's network address and model (an iPhone
   whose game was installed before; POST /api/handoff, docs/online-protocol.md).

   The get-the-app sheet opens by itself in a phone browser, once per visit and for every room link,
   and never blocks play: "Play in Safari" is always one tap. Installed players never see any of it, and neither
   does anyone playing in one of the game's own apps (src/platform/): the app is the installed game. */

import { locale, t } from '../i18n/index.js';
import { languageButton } from '../i18n/dom.js';
import { onward, track } from '../core/tally.js';
import { api, roomIn, screenIn, SITE } from '../core/server.js';
import P from '../platform/platform.js';
import { device, inAppBrowser, installed, markInstalled } from '../platform/browser.js';
import { leaveBy, wayOut } from '../platform/way-out.js';

const ROOM_KEY = 'bk-room', ROOM_MS = 30 * 60 * 1000, SEEN_KEY = 'bk-sheet-seen', APP_KEY = 'bk-app-seen', APP_MS = 30 * 24 * 60 * 60 * 1000;

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const k in attrs) { const v = attrs[k]; if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(kid));
  return e;
};

/* ---------- the room a link brought this phone ---------- */
/** A room code: four of these twenty consonants (the server's alphabet; online.js, menus.js, and install.js all use these). */
export const ROOM_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
export const ROOM_RE = new RegExp(`^[${ROOM_LETTERS}]{4}$`);
const server = (method, path, body) => api(path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, keepalive: true, signal: AbortSignal.timeout(8000) });
/** Remember a room link for the installed game: cookie, localStorage, and the server's note. */
export function rememberRoom(code) {
  if (!ROOM_RE.test(code)) return;
  const q = new URLSearchParams(location.search);
  const screen = roomIn(q) === code && screenIn(q);
  // A local handoff can preserve the scanned display. The server still takes only a room code.
  const v = `${code}.${Date.now()}` + (screen ? '.' + screen.replaceAll(' ', '+') : '');
  try { document.cookie = `${ROOM_KEY}=${v}; Max-Age=${ROOM_MS / 1000}; Path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`; } catch { /* cookies off */ }
  try { localStorage.setItem(ROOM_KEY, v); } catch { /* private mode */ }
  server('POST', '/api/handoff', { code }).catch(() => {});
}
/** The player is playing this room here after all: forget it everywhere. */
export function forgetRoom() {
  clearRoom();
  server('DELETE', '/api/handoff').catch(() => {});
}
function clearRoom() {
  try { document.cookie = `${ROOM_KEY}=; Max-Age=0; Path=/; SameSite=Lax`; } catch { /* cookies off */ }
  // The native app uses this localStorage key for its held racing seat (game/resume.js).
  if (!P.native) try { localStorage.removeItem(ROOM_KEY); } catch { /* private mode */ }
}
const fresh = v => {
  const [room, at, label] = String(v || '').split('.'), age = Date.now() - Number(at);
  if (!ROOM_RE.test(room) || !(age >= 0 && age < ROOM_MS)) return null;
  return { room, screen: label && screenIn(new URLSearchParams({ screen: label.replaceAll('+', ' ') })) };
};
/* ---------- does this phone have the game installed? ---------- */
/** In the installed game, at every launch and return: say so, where the browser can find out. localStorage is
    shared with Chrome on Android; the race server remembers this player (whose cookie an iPhone copies from
    Safari into the game it installs) and this phone's network and model (POST /api/app). */
export function announceApp() {
  if (!installContext().standalone || installContext().forced) return;
  try { localStorage.setItem(APP_KEY, String(Date.now())); } catch { /* private mode */ }
  server('POST', '/api/app').catch(() => {});
}
function seenInstalledHere() {
  try { return Date.now() - +localStorage.getItem(APP_KEY) < APP_MS; } catch { return false; }
}
/** In a phone browser: does this player probably have the game installed? Every signal we have, any one will do:
    the game's own mark (Android), Chrome's list of installed web apps (Android), and the race server (iPhone). */
export async function likelyHasApp() {
  const f = installContext().forced;
  if (f) return new URLSearchParams(location.search).get('hasapp') === '1';
  if (seenInstalledHere()) return true;
  const checks = [
    navigator.getInstalledRelatedApps?.().then(a => a.some(app => app.platform === 'webapp')).catch(() => false),
    server('GET', '/api/app').then(r => r.ok ? r.json() : null).then(j => !!j?.app).catch(() => false),
  ].filter(Boolean);
  const any = new Promise(resolve => { let left = checks.length; if (!left) resolve(false); for (const c of checks) c.then(v => { if (v) resolve(true); else if (!--left) resolve(false); }); });
  return Promise.race([any, new Promise(r => setTimeout(() => r(false), 1500))]);
}

/** In the installed game: the room a link left for it, if any (each is used once), else null. */
export async function takeRoom() {
  if (!installContext().standalone) return null;
  let link = null;
  try { link = fresh(document.cookie.split('; ').find(c => c.startsWith(ROOM_KEY + '='))?.slice(ROOM_KEY.length + 1)); } catch { /* cookies off */ }
  if (!P.native) try { link ||= fresh(localStorage.getItem(ROOM_KEY)); } catch { /* private mode */ }
  clearRoom();
  if (link) return link;
  try {
    const r = await server('POST', '/api/handoff/claim');
    const room = r.status === 200 && (await r.json()).code;
    if (ROOM_RE.test(room)) return { room };
  } catch { /* offline, or no race server */ }
  return null;
}

/* ---------- the deferred Chromium prompt ---------- */
let deferredPrompt = null;
const listeners = new Set();
const notify = () => { for (const fn of [...listeners]) { try { fn(); } catch { /* a dead screen unsubscribes itself */ } } };
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; notify(); });
addEventListener('appinstalled', () => { track('installed'); deferredPrompt = null; markInstalled(); closeSheet(); notify(); });
/** Run fn whenever installability changes (the prompt arriving, an install). Returns an unsubscribe. */
export const onInstallChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };

/* ---------- context detection ---------- */
const forced = () => new URLSearchParams(location.search).get('install');   // ?install=ios|android|prompt|inapp|standalone — screenshots and tests
/* Was this page LAUNCHED as an installed app? Latched once, here at load, on purpose:
   display-mode fullscreen matches an installed launch (our manifest asks for fullscreen)
   AND a plain browser tab the page itself put into element fullscreen — and this game does
   exactly that on the title tap, before the main menu ever mounts. Read live, the check
   would call every Android browser player "already installed" and hide the guidance from
   precisely the people it exists for. At load, no tap has happened yet, so the mode is the
   launch mode: installed apps report standalone/fullscreen, browser tabs report browser. */
const launchedStandalone = navigator.standalone === true
  || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: minimal-ui)').matches;
export function installContext() {
  const f = P.native ? null : forced();
  if (f) {
    return {
      standalone: f === 'standalone', platform: f === 'ios' ? 'ios' : f === 'standalone' ? 'ios' : 'android',
      browser: f === 'ios' ? 'safari' : 'chrome', inApp: f === 'inapp', coarse: true, forced: f,
    };
  }
  const ua = navigator.userAgent || '';
  const standalone = launchedStandalone;
  const here = device();
  const inApp = !standalone && !P.native && inAppBrowser(ua);   // (the game on an iPhone's Home Screen leaves out "Safari/" too)
  const browser = inApp ? 'inapp'
    : /EdgiOS|EdgA|Edg\//.test(ua) ? 'edge'
    : /FxiOS|Firefox\//.test(ua) ? 'firefox'
    : /CriOS|Chrome\/|SamsungBrowser/.test(ua) ? 'chrome'
    : /Safari\//.test(ua) ? 'safari' : 'other';
  const c = { standalone, platform: here === 'ios' || here === 'android' ? here : 'desktop', browser, inApp, coarse: matchMedia('(pointer: coarse)').matches, forced: null };
  // in one of the game's apps: the installed game, with nothing to offer (room links reach the app itself)
  return P.native ? { ...c, standalone: true, app: P.os } : c;
}

/** What we can offer this player, if anything:
    'prompt' a real Install button (Chromium deferred prompt is in hand)
    'ios'    step card for Share → Add to Home Screen
    'menu'   step card for the Android browser menu (Chrome pre-prompt, Firefox)
    'inapp'  advice to open the page in a real browser
    null     nothing useful to say (desktop without a prompt, already installed…) */
export function installOffer() {
  if (P.native || P.edition) return null;   // in an app, or an app's edition of the game: nothing to offer, so no sheet, button, or panel anywhere
  const c = installContext();
  if (c.standalone || installed()) return null;
  if (c.forced) return c.forced === 'prompt' ? 'prompt' : c.forced === 'ios' ? 'ios' : c.forced === 'inapp' ? 'inapp' : 'menu';
  if (deferredPrompt) return 'prompt';
  if (c.inApp) return c.coarse || c.platform !== 'desktop' ? 'inapp' : null;
  if (c.platform === 'ios') return 'ios';
  if (c.platform === 'android') return 'menu';
  return null;
}

/* ---------- the real app ---------- */
/* Where there is one for this device, it comes first and Add to Home Screen right after it. It opens our own guide at its
   steps: the guide knows the downloads, stores, and betas there are today, so nothing here goes out of date. */
const GUIDE_KEY = 'bk-guide-seen';
function realApp() {
  const c = installContext(), here = c.forced ? c.platform : device();
  // An in-app browser may not open another tab, so it keeps the steps that lead out of it.
  if (P.native || P.edition || c.standalone || c.inApp || !navigator.onLine) return null;
  // A large Android tablet asks for desktop pages, and then calls itself a Linux computer.
  if (here === 'linux' && c.coarse) return null;
  const label = { ios: 'Install with TestFlight', android: t('Download for {device}', { device: 'Android' }),
    windows: 'Download for Windows', mac: 'Download for Mac', linux: 'Download for Linux' }[here];
  return label ? { id: here, label } : null;
}
/** Followed in the last month: they have it, or have decided. No browser can tell us which (these apps leave no trace here). */
function followedGuide() {
  try { return Date.now() - +localStorage.getItem(GUIDE_KEY) < APP_MS; } catch { return false; }
}
function openGuide(app, on) {
  track('store_open', { on, store: app.id });
  try { localStorage.setItem(GUIDE_KEY, String(Date.now())); } catch { /* private mode */ }
  const url = `https://${SITE}/download/${app.id}/#${app.id === 'mac' ? 'dmg' : 'install'}`;
  // A controller's press does not count as a click in Safari, which then blocks a new tab without a word.
  if (navigator.userActivation?.isActive === false) location.assign(url); else P.openExternal(url);
}
/* How often each place's offer is seen and pressed (docs/analytics.md): seen once per place and visit, by its first choice,
   so it counts people and not redraws. A press says which choice it was. */
const OFFERED_KEY = 'bk-offered', offered = new Set();
try { for (const on of (sessionStorage.getItem(OFFERED_KEY) || '').split(' ')) offered.add(on); } catch { /* private mode */ }
const offerIs = (on, kind) => ({ on, kind, to: installContext().forced ? installContext().platform : device() });
const appKind = app => app.id === 'ios' ? 'testflight' : 'download';
const webKind = () => installOffer() === 'prompt' ? 'install' : 'homescreen';
function sawOffer(on, kind) {
  if (offered.has(on)) return;
  offered.add(on);
  try { sessionStorage.setItem(OFFERED_KEY, [...offered].join(' ').trim()); } catch { /* private mode */ }
  track('app_offer', offerIs(on, kind));
}
const pressedOffer = (on, kind) => track('app_offer_open', offerIs(on, kind));
/** A button for the menus, which say when it is on screen (seen) and pressed (act). */
const offerButton = (on, kind, spec) => ({ ...spec, seen: () => sawOffer(on, kind), act: trigger => { pressedOffer(on, kind); return spec.act(trigger); } });
const homeLabel = () => installContext().platform === 'desktop' ? 'Install web app' : 'Add to Home Screen';

/* ---------- what to say ---------- */
const blurb = () => installContext().platform === 'desktop' ? 'Billionaire Kart plays full screen, with no browser bars in the way.'
  : 'Billionaire Kart plays full screen from your Home Screen, with no browser bars in the way.';
const SHARE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11M8 6l4-4 4 4M5 11v9h14v-9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const DOTS = '<b class="install-glyph">\u2022\u2022\u2022</b>', VDOTS = '<b class="install-glyph">\u22ee</b>';
/** Where this browser keeps Share (iOS): Safari 26 tucked it into the ••• menu. */
function shareStep(c) {
  const v = +((navigator.userAgent.match(/Version\/(\d+)/) || [])[1] || 0);
  if (c.browser === 'safari' && (v >= 26 || c.forced)) return ['Tap {dots}, then Share {share}', 'The \u2022\u2022\u2022 button is next to the address bar.'];
  if (c.browser === 'safari') return ['Tap Share {share}', 'It\u2019s in Safari\u2019s toolbar.'];
  if (c.browser === 'chrome') return ['Tap Share {share}', 'It\u2019s at the right of the address bar.'];
  return ['Open the Share menu {share}', 'It\u2019s in your browser\u2019s menu.'];
}
const stepsFor = (kind, room) => {
  const c = installContext(), open = room ? t('Then open Billionaire Kart from your Home Screen. It goes straight to room {room}.', { room }) : 'Then open Billionaire Kart from your Home Screen.';
  if (kind === 'ios') return [shareStep(c), ['Tap \u201cAdd to Home Screen\u201d', 'Scroll down the list if you don\u2019t see it.'], ['Tap \u201cAdd\u201d', open]];
  if (kind === 'menu') return [['Tap {menu}', 'The menu button next to the address bar.'], ['Tap \u201cInstall app\u201d', 'Some browsers say \u201cAdd to Home screen\u201d.'], ['Tap \u201cInstall\u201d', open]];
  return [['Tap {dots} or {menu}', 'At the top or bottom corner of this screen.'], ['Choose \u201cOpen in browser\u201d', 'Or \u201cOpen in Safari\u201d or \u201cOpen in Chrome\u201d.'], ['Add it to your Home Screen there', room ? t('The link keeps room {room}.', { room }) : 'The steps will be waiting.']];
};
const browserName = () => ({ safari: 'Safari', chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox' })[installContext().browser] || t('the browser');
// Reorder menu symbols like words. Only use the three built-in icons as HTML.
const stepsWithIcons = source => t(source).split(/\{(share|menu|dots)\}/).map((part, index) => {
  if (!(index % 2)) return part;
  const icon = { share:SHARE_SVG, menu:VDOTS, dots:DOTS }[part];
  return el('span', { html:icon }).firstElementChild;
});
// The browser may still be in English. These steps quote its commands except
// for Share, which has an icon. Ignore that icon's {share} when comparing text.
function englishControls(source) {
  const translated = t(source);
  if (locale === 'en' || translated === source) return;
  const shown = ' ' + translated.replace(/\{\w+\}/g, '').toLowerCase().replace(/[^a-z]+/g, ' ') + ' ';
  const labels = [...source.matchAll(/“([^”]+)”|\bShare\b/g)]
    .map(match => match[1] || match[0])
    .filter(label => !shown.includes(' ' + label.toLowerCase() + ' '));
  if (labels.length) return el('small', { class: 'install-os', lang: 'en', dir: 'ltr', translate: 'no' }, labels.join(' or '));
}
const stepList = (kind, room, cls = '') => el('ol', { class: 'install-steps ' + cls }, stepsFor(kind, room).map(([head, body], i) =>
  el('li', {}, el('i', {}, String(i + 1)), el('div', {},
    el('b', {}, stepsWithIcons(head)), englishControls(head), el('span', {}, body), englishControls(body)))));

/* ---------- the sheet ---------- */
const PRESSED = 'button, a[href]';
let overlay = null, opener = null, ringed = null, onDone = null;
/** The menus show focus with a .focus ring, not the browser's outline; the sheet does the same. */
function ringFocus(elm) {
  if (ringed === elm) return;
  ringed?.classList.remove('focus'); ringed = elm;
  elm?.classList.add('focus');
}
function closeSheet(play = false) {
  if (!overlay) return;
  overlay.remove(); overlay = null; ringFocus(null);
  const back = opener, done = onDone; opener = null; onDone = null;
  if (play && done) done();
  else if (back?.isConnected) { back.classList.add('focus'); back.focus({ preventScroll: true }); }
}
function moveFocus(backwards) {
  const controls = [...overlay.querySelectorAll(PRESSED)].filter(b => b.offsetParent !== null);
  const i = controls.indexOf(document.activeElement);
  controls[(i + (backwards ? -1 : 1) + controls.length) % controls.length]?.focus({ preventScroll: true });
}
/** The sheet owns menu input until dismissed, including stick movement and Start. */
export function handleInstallAction(action) {
  if (!overlay) return false;
  if (action === 'back' || action === 'pause') closeSheet(true);
  else if (action === 'confirm') document.activeElement?.closest?.('.install-overlay :is(button, a)')?.click();
  else if (action === 'up' || action === 'left') moveFocus(true);
  else if (action === 'down' || action === 'right') moveFocus(false);
  return true;
}
function onSheetKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSheet(true); }
  else if (e.key === 'Tab') { e.preventDefault(); moveFocus(e.shiftKey); }
}

let held = false;   // the app around this page ignored the press
/** The get-the-app sheet. room: a room link's code (the sheet is then that room's landing); onPlay: what
    "Play in Safari" (or closing) does. From a menu button, closing just returns to the menu. home: straight to Add to
    Home Screen. A room's sheet offers only that: friends are waiting, and it carries the room into the game. */
export function openInstall(trigger = document.activeElement, { room = null, onPlay = null, openLanguage, hasApp = false, results = false, home = false } = {}) {
  const kind = installOffer();
  if (!kind) { onPlay?.(); return false; }
  track('install_open', { kind, room: !!room, has_app: !!hasApp });
  closeSheet();
  opener = trigger instanceof HTMLElement && trigger !== document.body ? trigger : null;
  opener?.classList.remove('focus');
  onDone = onPlay;
  const sheet = el('div', { class: 'install-sheet' });
  const play = el('button', { class: 'btn install-play', onclick: () => { if (room) forgetRoom(); closeSheet(true); } }, results ? 'Back to results' : kind === 'inapp' ? 'Play here' : t('Play in {browser}', { browser:browserName() }));
  const main = (steps = home) => {
    const app = !room && !steps && realApp();
    const kids = [
      el('h2', {}, room ? t('Join room {room}', { room }) : (steps || results && !app) && kind !== 'inapp' ? 'Add to Home Screen' : 'Get the app'),
      el('p', { class: 'install-blurb' }, kind === 'inapp' ? 'This in-app browser can\u2019t install games. Open the page in your browser first.'
        : room ? 'Get the app first. It plays full screen, with no browser bars, and opens straight into this room.'
        : blurb()),
    ];
    if (app) kids.push(el('button', { class: 'btn go install-do', onclick: () => { pressedOffer('sheet', appKind(app)); openGuide(app, results ? 'results' : 'sheet'); } }, app.label),
      el('button', { class: 'btn install-have', onclick: e => { pressedOffer('sheet', webKind()); if (deferredPrompt) promptInstall(); else if (kind === 'prompt') e.currentTarget.remove(); else main(true); } }, homeLabel()));
    else if (kind === 'prompt') kids.push(el('button', { class: 'btn go install-do', onclick: () => { pressedOffer('sheet', 'install'); promptInstall(room); } }, 'Install Billionaire Kart'));
    // One press where the app lets go of its visitors. Its menu, step by step, is for the ones that do not.
    else if (kind === 'inapp' && !held && wayOut(location.href)) kids.push(el('a', { class: 'btn go install-do', href: location.href, onclick: e => {
      pressedOffer('sheet', 'browser');
      leaveBy(e, e.currentTarget, () => { held = true; if (overlay?.contains(sheet)) main(); }, onward());
    } }, 'Open in browser'));
    else kids.push(stepList(kind, room));
    sawOffer('sheet', app ? appKind(app) : webKind());
    kids.push(el('div', { class: 'install-row' }, room && kind !== 'inapp' && el('button', { class: 'btn install-have', onclick: () => waiting() }, 'I already have the app'),
      steps && !home && el('button', { class: 'btn install-back', onclick: () => main(false) }, 'Back'), play));
    sheet.replaceChildren(...kids.filter(Boolean));
    focusFirst();
  };
  // they have the game already: the room is waiting for it (the cookie, storage, and server note are set)
  const waiting = () => {
    rememberRoom(room);
    sheet.replaceChildren(
      el('h2', {}, 'Open the app'),
      el('p', { class: 'install-blurb' }, 'Open Billionaire Kart from your Home Screen and it goes straight to this room. If it doesn\u2019t, tap Join a race and enter this code:'),
      el('div', { class: 'install-code', 'aria-label': t('Room code {room}', { room:room.split('').join(' ') }) }, room),
      el('div', { class: 'install-row' }, el('button', { class: 'btn install-back', onclick: () => main() }, 'I don\u2019t have the app'), play));
    focusFirst();
  };
  // no room, but they have the game: say where it is
  const haveIt = () => {
    sheet.replaceChildren(
      el('h2', {}, 'Open the app'),
      el('p', { class: 'install-blurb' }, 'You have Billionaire Kart on your Home Screen. Open it there to play full screen.'),
      el('div', { class: 'install-row' }, el('button', { class: 'btn install-back', onclick: () => main() }, 'I don\u2019t have the app'), play));
    focusFirst();
  };
  const focusFirst = () => { const b = sheet.querySelector(PRESSED); if (b) { ringFocus(b); b.focus({ preventScroll: true }); } };
  overlay = el('div', { class: 'install-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Get the app' }, sheet);
  if (openLanguage) {
    overlay.classList.add('with-language');
    overlay.append(languageButton(() => { closeSheet(); openLanguage(); }));
  }
  overlay.addEventListener('keydown', onSheetKey);
  overlay.addEventListener('focusin', e => ringFocus(e.target.closest(PRESSED)));
  document.body.appendChild(overlay);
  if (room) rememberRoom(room);
  if (hasApp && kind !== 'inapp' && kind !== 'prompt') { if (room) waiting(); else haveIt(); } else main();
  return true;
}
/** On the title, in a phone browser: the sheet, once per visit and for every room link. A shortcut can
    leave the title either before or after the installation check finishes. Cancel only this title's sheet. */
export function autoInstall({ room = null, onPlay, openLanguage }) {
  const c = installContext(), kind = installOffer();
  const asked = new URLSearchParams(location.search).get('get') === 'app';   // the website's Add to Home Screen link
  if (!kind || !(asked || c.coarse || c.forced)) return;
  let seen = false; try { seen = sessionStorage.getItem(SEEN_KEY) === '1'; sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode */ }
  if ((seen || followedGuide()) && !room && !asked) return;
  // a link: give this browser its player now, so a game installed from here (which copies its cookies) is the same player
  if (room) server('POST', '/api/session').catch(() => {});
  let closed = false;
  likelyHasApp().then(hasApp => { if (!closed && !overlay) openInstall(null, { room, onPlay, hasApp, openLanguage, home: asked }); });
  return () => { closed = true; if (onDone === onPlay) closeSheet(); };
}
async function promptInstall(room) {
  const e = deferredPrompt; if (!e) return;
  deferredPrompt = null;   // a deferred prompt can be spent only once
  try {
    e.prompt();
    const choice = await e.userChoice.catch(() => null);
    track('install_prompt', { outcome: choice?.outcome || 'unknown' });
    if (choice?.outcome === 'accepted') { markInstalled(); if (room) rememberRoom(room); }
  } catch { /* the browser declined to show it; the menu advice still applies */ }
  notify();
}

/* ---------- pieces the menus place ---------- */
/** A persistent menu button (label + action) for the main menu row / Options. Null when there's nothing to offer. */
export function installButton({ results = false, on = 'menu' } = {}) {
  if (results) return finishInstall();
  const kind = installOffer();
  if (!kind) return null;
  const app = realApp();
  return offerButton(on, app ? appKind(app) : webKind(), { label: kind === 'prompt' && !app ? 'Install app' : 'Get the app', steps: kind !== 'prompt' && !app, act: trigger => likelyHasApp().then(hasApp => openInstall(trigger, { hasApp })) });
}

// After a race from the website only: one button for the device in hand.
let checkedApps = false, installedHere = false;
function finishInstall() {
  const c = installContext();
  if (P.native || P.edition || !navigator.onLine || c.standalone || installed() || installedHere) return null;
  if (!checkedApps) {
    checkedApps = true;
    // Only a positive signal hides an offer. Never gate the next race on it.
    const found = has => { if (has) { installedHere = true; notify(); } };
    likelyHasApp().then(found);
    navigator.getInstalledRelatedApps?.().then(apps => found(apps.some(a => a.platform === 'play' && a.id === 'com.okgodoit.billionairekart'))).catch(() => {});
  }
  const app = realApp();
  if (app && followedGuide()) return null;
  if (app && c.platform === 'desktop') return offerButton('results', 'download', { label: app.label, sub: app.label, act: () => openGuide(app, 'results') });
  const kind = installOffer();
  if (!kind) return null;
  if (kind === 'prompt' && !app) return offerButton('results', 'install', { label: 'Install app', sub: 'Play full screen', act: () => promptInstall() });
  return offerButton('results', app ? appKind(app) : webKind(), { label: app ? 'Get the app' : kind === 'inapp' ? 'How to install' : 'Add to Home Screen', sub: 'Play full screen', act: trigger => openInstall(trigger, { results: true }) });
}

/** The How to Play panel. Null when there's nothing to offer. */
export function installPanel() {
  const kind = installOffer();
  if (!kind) return null;
  const app = realApp();
  sawOffer('howto', app ? appKind(app) : webKind());
  const kids = [el('h3', {}, app ? 'Get the app' : 'Play it like an app'), el('p', { class: 'install-panel-blurb' }, blurb())];
  if (app) kids.push(el('div', { class: 'install-row' }, el('button', { class: 'btn go install-do', 'data-f': true, onclick: () => { pressedOffer('howto', appKind(app)); openGuide(app, 'howto'); } }, app.label),
    el('button', { class: 'btn install-do install-have', 'data-f': true, onclick: e => { pressedOffer('howto', webKind()); if (deferredPrompt) promptInstall(); else openInstall(e.currentTarget, { home: true }); } }, homeLabel())));
  else if (kind === 'prompt') kids.push(el('button', { class: 'btn go install-do', 'data-f': true, onclick: () => { pressedOffer('howto', 'install'); promptInstall(); } }, 'Install Billionaire Kart'));
  else kids.push(stepList(kind, null, 'compact'));
  return el('div', { class: 'panel install-panel' }, kids);
}

window.BKInstall = { context: installContext, offer: installOffer, open: openInstall, takeRoom: async () => (await takeRoom())?.room || null, likelyHasApp };   // dev/debug handle, used by the screenshot tools
