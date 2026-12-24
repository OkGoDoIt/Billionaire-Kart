/* The page a QR code opens (pad/index.html): this phone is a controller for the screen that showed it. */
import { startPage } from '../i18n/dom.js';
import { linkLanguage } from '../i18n/index.js';
import { playCard } from '../i18n/share-language.js';
import { showPad } from './page.js';
import { codeFrom } from './phone.js';
import P from '../platform/platform.js';
import { notify } from '../platform/bridge.js';
import { scriptFault } from '../core/fault.js';
import { watchEdges } from '../platform/edges.js';
import { keepSize } from '../platform/zoom.js';

/* The name typed here, or in the game on this phone: it is the one friends see in their rooms (Save.roomName in
   src/core/save.js, which takes the latest of two). The bundled controller waits for Save to reconcile with the app
   before telling the screen a name. A browser needs only the name and keeps this page small. */
watchEdges();
keepSize();
await startPage(undefined, undefined, { pad: P.mode !== 'bundled' });
playCard(codeFrom(location.hash));

let appSave = null, edited = false;
const KEY = 'billionaire-kart-v2', saved = () => { try { const d = JSON.parse(localStorage.getItem(KEY)); return d && typeof d === 'object' ? d : {}; } catch { return {}; } };
const keepName = name => {
  edited = true;
  if (appSave) { appSave.roomName = name; return; }
  try {
    const d = saved();
    d.online = { ...d.online, name, nameAt: Math.max(Date.now(), (d.online?.nameAt || 0) + 1) };
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch { /* for this visit */ }
};
const data = P.mode === 'bundled' ? {} : saved(), called = data.online?.name;

const pad = showPad({
  gasLeft: data.settings?.gasLeft === true, handling: data.settings?.touchHandling,
  el: document.querySelector('.pad'), code: codeFrom(location.hash), name: typeof called === 'string' ? called.slice(0, 16) : '', onName: keepName,
  onCode: code => {
    if (codeFrom(location.hash) === code) return;
    // Keep this phone's one-visit language when it enters a code or tries
    // another one. The shared pairing link carries only the screen's code.
    const lang = linkLanguage();
    history.replaceState(history.state, '', location.pathname + (lang ? '?lang=' + lang : '') + (code ? '#' + code : ''));
    playCard(codeFrom(location.hash));
  },
  home: () => {
    if (phone.state.link !== 'ended') phone.leave();
    location.replace(P.mode === 'bundled' ? '/?go=menu' : '/play?go=menu');
  },
  onEnd: () => { if (P.fullscreen.isOn()) P.fullscreen.set(false); },
});
const phone = pad.phone;
addEventListener('hashchange', () => {
  const c = codeFrom(location.hash);
  playCard(c);
  if (c) pad.join(c); else pad.ended();
});   // another code scanned into the same tab

/* On Android a slide from the side of the screen is Back, and steering starts there. In full screen such a slide goes to the
   game, until the system shows its bars again: then one more ends full screen. So every touch that ends asks for it again
   (a browser allows that only then), and one Back after that finds an entry of our own and stays on the page. An iPhone
   has neither the problem nor the means. */
if (!P.native && P.os === 'android') addEventListener('pointerup', () => {
  if (phone.state.link === 'ended') return;
  if (!history.state?.pad) history.pushState({ pad: true }, '');
  if (P.fullscreen.supported && !P.fullscreen.isOn()) P.fullscreen.set(true);
});

P.state({ screen: 'controller' });
P.backHandling(true);
P.on('back', pad.back);
P.on('services', d => {
  if (typeof d.communicationRestricted !== 'boolean' || d.communicationRestricted === P.communicationRestricted) return;
  P.communicationRestricted = d.communicationRestricted;
  pad.refreshName();
});
notify('app.ready', { language: document.documentElement.lang });

/* ---------- statistics (docs/analytics.md) ---------- */
/* That this phone was a controller for that screen: two people in one room. Asked for once it has a seat, so joining waits for nothing. */
let told = null, faults = 0;
// This is a top-level app page, too. Honor the saved switch before reporting anything, even when
// web storage was cleared. Native failures go through the same queue as the game.
const begin = async () => {
  globalThis.BKTallyPage = 'pad';
  const tally = await import('../core/tally.js');
  if (P.mode === 'bundled') {
    // Save.reconcile needs the same merge as the main page, even with empty web storage.
    await import('../moved.js');
    const { Save } = await import('../core/save.js');
    appSave = new Save();
    phone.setGasLeft(appSave.settings.gasLeft);
    phone.handling = appSave.settings.touchHandling;
    phone.controls?.setHandling(phone.handling);
    tally.bindStatistics(appSave);
    if (edited) appSave.roomName = phone.name;
    else if (!P.communicationRestricted && appSave.roomName) phone.rename(appSave.roomName.slice(0, 16));
    tally.askApp();
  }
  phone.shareHandling = () => tally.sharing() && (!P.has('statistics') || P.statistics !== undefined);
  return tally;
};
const nativeVisit = P.native ? begin().catch(() => null) : null;
// until then a fault of this page goes by itself, with no visit to belong to (docs/problems.md)
const fault = (message, error, event) => {
  if (nativeVisit || P.edition === 'store' || told || faults++ >= 3) return;
  const at = Date.now();
  fetch('/api/problem', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ sent: at, list: [{ id: at.toString(36) + Math.random().toString(36).slice(2, 10), n: 'error', t: at, p: { ...scriptFault(message, error, event), on: 'pad' } }] }) }).catch(() => {});
};
addEventListener('error', e => { if (e.message) fault(e.message, e.error, e); });
addEventListener('unhandledrejection', e => fault(e.reason?.message ?? e.reason, e.reason));
const tell = setInterval(() => {
  const { link, code } = phone.state;
  if (link !== 'on' || !code || code === told) return;
  told = code;
  (nativeVisit || begin()).then(tally => tally?.track('page', { name: 'pad', pad: code })).catch(() => clearInterval(tell));
}, 3000);
