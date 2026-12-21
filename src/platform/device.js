/* What the player is holding, for the words and controls the game shows (architecture 4.4). In a browser every
   answer is today's rule; inside an app the app says what the device is (BKShell.form), and keyboards and touch
   screens count once they have been used, so a TV remote or a Steam Deck never gets touch controls or key hints. */
import { shell } from './bridge.js';

const g = typeof window !== 'undefined' ? window : null;
const FORMS = ['phone', 'tablet', 'tv', 'desktop', 'handheld'];
let usedKeyboard = false, usedTouch = false, last = null;   // last: 'touch' | 'pad' | 'keyboard' | 'mouse'

/** A key typed into a text field, or by an on-screen keyboard (IME): no proof of a keyboard to drive with. A real
    keyboard counts from its first press outside a field. */
const typing = e => {
  const t = e.target;
  return e.isComposing || e.keyCode === 229 || (typeof HTMLInputElement !== 'undefined' && t instanceof HTMLInputElement)
    || (typeof HTMLTextAreaElement !== 'undefined' && t instanceof HTMLTextAreaElement) || !!t?.isContentEditable;
};
// listened for in a browser too (passive, nothing else happens), so primaryInput() follows the player everywhere
if (g && typeof g.addEventListener === 'function') {
  g.addEventListener('keydown', e => { if (e.isTrusted && !typing(e)) { usedKeyboard = true; last = 'keyboard'; } }, { capture: true, passive: true });
  g.addEventListener('touchstart', e => { if (e.isTrusted) { usedTouch = true; last = 'touch'; } }, { capture: true, passive: true });
  g.addEventListener('pointerdown', e => { if (e.isTrusted && e.pointerType === 'mouse') last = 'mouse'; }, { capture: true, passive: true });
}

/** A controller was used (the input code calls this; there is no DOM event for pad buttons). */
export function notePad() { last = 'pad'; }
/** Native handset controls are outside the game view and have no DOM touch event. */
export function noteHandset() { last = 'touch'; }

/** Today's touch rule (src/ui/touch.js isTouchDevice), for a browser. */
const browserTouch = () => !!g && (g.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in g);
/** Today's word rule (src/ui/touch.js handheldWord), for a browser. */
const browserHandheld = () => Math.min(g.screen?.width || g.innerWidth, g.screen?.height || g.innerHeight) >= 600 ? 'tablet' : 'phone';

/** 'phone' | 'tablet' | 'tv' | 'desktop' | 'handheld': the app's word, or in a browser a guess from the pointer and
    the screen's short side (the tally's rule). */
export function formFactor() {
  if (shell && FORMS.includes(shell.form)) return shell.form;
  if (!g) return 'desktop';
  try {
    if (!g.matchMedia('(pointer: coarse)').matches) return 'desktop';
    return Math.min(g.screen.width, g.screen.height) < 600 ? 'phone' : 'tablet';
  } catch { return 'desktop'; }
}

/** Does this player have a keyboard to read key names from? A phone or a tablet has one once a key is pressed. */
export function hasKeyboard() {
  if (!shell) return usedKeyboard || !g?.matchMedia?.('(pointer: coarse)').matches;
  const f = formFactor();
  if (f === 'desktop') return true;
  if (f === 'tv') return false;
  return usedKeyboard;
}

/** Is there a touch screen to put the on-screen controls on? */
export function hasTouchScreen() {
  if (!shell) return browserTouch();
  const f = formFactor();
  if (f === 'phone' || f === 'tablet') return true;
  if (f === 'tv') return false;
  return usedTouch;
}

/** What the player is driving the menus with, for words like "Tap to start": 'touch' | 'pad' | 'keyboard'. */
export function primaryInput() {
  const f = formFactor();
  if (hasTouchScreen() && (last === 'touch' || (last === null && (f === 'phone' || f === 'tablet')))) return 'touch';
  if (last === 'pad' || (last === null && (f === 'tv' || f === 'handheld'))) return 'pad';
  return 'keyboard';
}

/** A phone's screen: too small to race upright as well as sideways. An iPad mini and an opened folding phone are not, and a
    folding phone that is closed is. Asked each time, because a phone can be opened; the window is
    looked at too, in case the screen is still given as it was. */
export const smallScreen = () => Math.max(Math.min(g.screen.width, g.screen.height), Math.min(g.innerWidth, g.innerHeight)) < 600;

/** "phone" or "tablet", for words like "flick your phone". */
export function handheldWord() {
  if (shell) { const f = formFactor(); if (f === 'phone' || f === 'tablet') return f; }
  return g ? browserHandheld() : 'phone';
}

/* The mouse pointer while racing, in a desktop app (or a Steam Deck's): hidden 2.5 s after the race starts or the mouse
   last moved, and back the moment it moves or a menu opens (styles/main.css html.cursor-idle). A browser tab keeps
   its pointer as it always has. */
let racingNow = false, idleTimer = 0;
const cursorApp = () => !!shell && g?.document && (formFactor() === 'desktop' || formFactor() === 'handheld');
const showCursor = () => { clearTimeout(idleTimer); g.document.documentElement.classList.remove('cursor-idle'); };
const armCursor = () => { showCursor(); if (racingNow) idleTimer = setTimeout(() => g.document.documentElement.classList.add('cursor-idle'), 2500); };
if (cursorApp()) g.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || !e.pointerType) armCursor(); }, { capture: true, passive: true });

/** The race is on screen with no menu over it (true), or a menu is up (false). Called with every app.state. */
export function racingCursor(on) {
  if (!cursorApp()) return;
  racingNow = !!on;
  armCursor();
}
