/* The page a QR code opens (pad/index.html): this phone is a controller for the screen that showed it. */
import { showPad } from './page.js';
import { codeFrom } from './phone.js';
import P from '../platform/platform.js';

/* The name typed here, or in the game on this phone: it is the one friends see in their rooms (Save.roomName in
   src/core/save.js, which takes the latest of two). The save itself is not loaded: this page stays small. */
const KEY = 'billionaire-kart-v2', saved = () => { try { const d = JSON.parse(localStorage.getItem(KEY)); return d && typeof d === 'object' ? d : {}; } catch { return {}; } };
const keepName = name => { try { const d = saved(); d.online = { ...d.online, name, nameAt: Math.max(Date.now(), (d.online?.nameAt || 0) + 1) }; localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* for this visit */ } };
const called = saved().online?.name;

const pad = showPad({
  el: document.querySelector('.pad'), code: codeFrom(location.hash), name: typeof called === 'string' ? called.slice(0, 16) : '', onName: keepName,
  onCode: code => { if (codeFrom(location.hash) !== code) history.replaceState(history.state, '', location.pathname + '#' + code); },
  onEnd: () => { if (P.fullscreen.isOn()) P.fullscreen.set(false); },
});
const phone = pad.phone;
addEventListener('hashchange', () => { const c = codeFrom(location.hash); if (c) pad.join(c); else pad.ended(); });   // another code scanned into the same tab

/* On Android a slide from the side of the screen is Back, and steering starts there. In full screen such a slide goes to the
   game, until the system shows its bars again: then one more ends full screen. So every touch that ends asks for it again
   (a browser allows that only then), and one Back after that finds an entry of our own and stays on the page. An iPhone
   has neither the problem nor the means. */
if (P.os === 'android') addEventListener('pointerup', () => {
  if (phone.state.link === 'ended') return;
  if (!history.state?.pad) history.pushState({ pad: true }, '');
  if (P.fullscreen.supported && !P.fullscreen.isOn()) P.fullscreen.set(true);
});

/* ---------- statistics (docs/analytics.md) ---------- */
/* That this phone was a controller for that screen: two people in one room. Asked for once it has a seat, so joining waits for nothing. */
let told = null;
const tell = setInterval(() => {
  const { link, code } = phone.state;
  if (link !== 'on' || !code || code === told) return;
  told = code; globalThis.BKTallyPage = 'pad';
  import('../core/tally.js').then(({ track }) => track('page', { name: 'pad', pad: code })).catch(() => clearInterval(tell));
}, 3000);
