/* Input: keyboard (one or two players), the gamepads with rumble, touch,
   and tilt. Produces one driving state per local player plus menu navigation. */
import { clamp } from './util.js';
import { keyboardBindings } from './keyboard.js';
import { shell, on as onApp } from '../platform/bridge.js';
import { formFactor, hasKeyboard, notePad } from '../platform/device.js';
import { padRumble, padSlotFor, padStop, hapticStop, nativePadFor, appPads, gamepads, padUsb } from '../platform/haptics.js';

const blank = () => ({ steer: 0, throttle: 0, brake: 0, drift: false, item: false, itemBack: false, rear: false, trick: false, trickDir: 0 });

/* ---------- flick to trick ----------
   A sharp flick of a phone or tablet is a trick press, the way a Wii remote did it.
   A flick is a spike from the motion sensor: a fast turn (degrees a second) or a
   jolt (m/s² beyond gravity). Twisting the device like a wheel is the axis tilt
   steering reads, so with tilt on that axis needs a harder twist to count. A hard
   enough twist picks the spin direction; anything else is a flip. Tuning numbers. */
/** How far the screen is turned from upright: 0, 90, 180, or 270. iOS reports the left-hand turn as 270
    through screen.orientation and as -90 through window.orientation; both come out as 270 here. */
const screenTurn = () => ((Math.round((globalThis.screen?.orientation?.angle ?? globalThis.orientation ?? 0) / 90) * 90) % 360 + 360) % 360;
/** The device-frame axis a steering-wheel twist turns about, and its sign, for the way the screen is turned: in
    landscape the roll is beta (either way round), upright it is gamma (upside down, a tablet, flips it).
    `o` is a DeviceOrientationEvent or a rotationRate: both name the axes beta and gamma. */
export const wheelAxis = (o, turn = screenTurn()) => (turn === 90 ? o?.beta : turn === 270 ? -o?.beta : turn === 180 ? -o?.gamma : o?.gamma) || 0;
export const FLICK = { turn: 320, twist: 360, twistTilt: 520, jolt: 15, gap: 350, tiltHold: 300, tiltBack: 160 };

export const DEVICE_LABEL = { kb: 'Keyboard', kb1: 'Keyboard P1', kb2: 'Keyboard P2', touch: 'Touch', ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map(i => ['pad' + i, `Controller ${i + 1}`])) };

/* ---------- gamepad bindings ----------
   One mapping for every connected pad (per-player maps are out of scope).
   Each action owns a list of standard-mapping button indices: the first is
   the primary (the one the Controller panel shows and remaps), the rest are
   shipped "also" buttons — they keep working but are never shown in the UI
   (issue #194: the panel shows ONE friendly name per action). The defaults
   below are exactly the indices this file used when they were hardcoded.
   Remapping trades primaries within a group, so two actions in a group
   never share a primary.
   Menus have no bindings of their own: confirm is the Accelerate button and
   back is the Brake button — which is what the shipped defaults always did
   (A confirms, B goes back). Saves written by the v1 panel (#187) may carry
   confirm/back entries; sanitizePadBindings ignores them. */
const BUTTON_NAMES_XB = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'Left stick click', 'Right stick click', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Guide', 'Touchpad'];
const BUTTON_NAMES_PS = ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'PS', 'Touchpad'];
/* A Nintendo pad prints its face buttons the other way round: B at the bottom, A on the right, Y on the left, X on top. */
const BUTTON_NAMES_NIN = ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', 'Minus', 'Plus', ...BUTTON_NAMES_XB.slice(10, 16), 'Home', 'Capture'];
/* A Steam Deck: Xbox letters, and shoulder buttons called as PlayStation calls them. */
const BUTTON_NAMES_DECK = ['A', 'B', 'X', 'Y', 'L1', 'R1', 'L2', 'R2', 'View', 'Menu', ...BUTTON_NAMES_XB.slice(10, 16), 'Steam', 'Quick access', 'Left trackpad', 'Right trackpad', 'L4', 'R4', 'L5', 'R5'];   // past 16 as Chromium numbers them (Valve2Buttons in its gamepad_standard_mappings_linux.cc)
const BUTTON_NAMES = { xb: BUTTON_NAMES_XB, ps: BUTTON_NAMES_PS, nin: BUTTON_NAMES_NIN, deck: BUTTON_NAMES_DECK };
/** Which naming family a pad uses: inside an app, the app's word for that pad (pads.changed: 'xb', 'ps', 'nin', or 'deck')
    when it has one; otherwise from its Gamepad id: PlayStation pads get the shapes, Nintendo's and the Steam Deck their own
    names, everything else Xbox-style letters. `index` is the Gamepad's index, to find the app's pad. */
export const padFamily = (id, index) => {
  const app = Number.isInteger(index) ? nativePadFor(index, id)?.family : null;
  if (BUTTON_NAMES[app]) return app;
  const usb = padUsb(id);
  if (usb.startsWith('057e:') || /\bjoy-?con\b|^pro controller\b/i.test(id || '')) return 'nin';
  if (usb === '28de:1205') return 'deck';
  return /dualsense|dualshock|playstation|sony|\b054c\b|^wireless controller$/i.test(id || '') ? 'ps' : 'xb';
};
/** The one friendly name for a button — never a raw index, never two naming
    systems at once. */
export const buttonName = (n, family = 'xb') => (BUTTON_NAMES[family] || BUTTON_NAMES_XB)[n] || 'Button';
export const PAD_ACTIONS = [
  { id: 'accelerate', label: 'Accelerate', group: 'race' },
  { id: 'brake', label: 'Brake / reverse', group: 'race' },
  { id: 'drift', label: 'Drift & hop', group: 'race' },
  { id: 'item', label: 'Use item', group: 'race' },
  { id: 'rear', label: 'Look behind', group: 'race' },
  { id: 'rescue', label: 'Rescue', group: 'race' },   // racing: giving its button to another action trades, so View never both rescues and drives
  { id: 'pause', label: 'Pause', group: 'menu' },
];
export const PAD_DEFAULTS = { accelerate: [0], brake: [1], drift: [5, 2], item: [4, 3], rear: [11, 13], rescue: [8], pause: [9] };
const RESCUE_SPARES = [8, 10, 16];   // View, then the left stick click, then Guide: for a save that already gave View to something else
export const PAD_STEER_SOURCES = [['both', 'Left stick + D-pad'], ['stick', 'Left stick'], ['dpad', 'D-pad']];
export const defaultPadBindings = () => Object.fromEntries(PAD_ACTIONS.map(a => [a.id, [...PAD_DEFAULTS[a.id]]]));
const padGroup = id => PAD_ACTIONS.find(a => a.id === id)?.group;
/** A complete, safe bindings object from anything found in a save: known
    actions only, integer indices 0–31, no duplicates, never empty. */
export function sanitizePadBindings(raw) {
  const out = defaultPadBindings();
  if (!raw || typeof raw !== 'object') return out;
  let spare = false;
  for (const a of PAD_ACTIONS) {
    const list = raw[a.id];
    if (!Array.isArray(list)) { if (a.id === 'rescue') spare = true; continue; }
    const clean = [...new Set(list.filter(n => Number.isInteger(n) && n >= 0 && n <= 31))].slice(0, 3);
    if (clean.length) out[a.id] = clean; else if (a.id === 'rescue') spare = true;
  }
  // a save from before Rescue existed may have put View on another action: Rescue then takes a button nothing uses
  if (spare) {
    const used = new Set(PAD_ACTIONS.filter(a => a.id !== 'rescue').flatMap(a => out[a.id]));
    out.rescue = [RESCUE_SPARES.find(n => !used.has(n)) ?? RESCUE_SPARES[0]];
  }
  return out;
}
/** Bind `index` as `action`'s primary button, in place. Within the action's
    group the button trades places with whatever held it: another action's
    primary swaps primaries with this one (its "also" buttons stay put); an
    "also" of another action simply leaves that action; one of this action's
    own "also" buttons swaps with its primary. The old primary is otherwise
    freed — it never lingers as an "also", or a remap would not stop the old
    button working. Buttons owned by the other group are left alone (Pause
    lives in its own group, so it never steals a racing button by swapping). */
export function applyPadBind(bindings, action, index) {
  const list = bindings[action];
  if (!list || list[0] === index) return { changed: false, swapped: null, droppedFrom: null };
  const tail = list.slice(1);
  if (tail.includes(index)) { bindings[action] = [index, list[0], ...tail.filter(n => n !== index)]; return { changed: true, swapped: null, droppedFrom: null }; }
  let swapped = null, droppedFrom = null;
  for (const a of PAD_ACTIONS) {
    if (a.id === action || a.group !== padGroup(action)) continue;
    const ol = bindings[a.id];
    if (ol[0] === index) { ol[0] = list[0]; swapped = a.id; break; }
    if (ol.includes(index)) { bindings[a.id] = ol.filter(n => n !== index); droppedFrom = a.id; }
  }
  bindings[action] = [index, ...tail].slice(0, 3);
  return { changed: true, swapped, droppedFrom };
}
/** The binding as one friendly name — the primary only. The "also" buttons
    keep working underneath, but no UI lists them (issue #194). */
export const describePadBind = (bindings, action, family = 'xb') => { const l = bindings[action] || []; return l.length ? buttonName(l[0], family) : '—'; };
/** The rescue key for a keyboard layout, or null: R for solo and Player 1, and backslash for Player 2 on a shared
    keyboard while no layout has taken that key for driving. R is reserved (src/core/keyboard.js); backslash is not. */
export const rescueKey = (layout, keyBinds) => layout !== 'kb2' ? 'KeyR' : Object.values(keyBinds || {}).some(l => Object.values(l).some(k => k.includes('Backslash'))) ? null : 'Backslash';
const MENU_KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Enter: 'confirm', Space: 'confirm', Escape: 'back', Backspace: 'back', KeyP: 'pause' };
/* Keys that arrive with no physical code: a TV remote's D-pad and Center in an Android WebView (KeyEvent DPAD_UP …
   DPAD_CENTER come through as key 'ArrowUp' … 'Enter', keyCode 38 … 13, code '' when the remote sends no scan code,
   as the emulator's does), Play/Pause as key 'MediaPlayPause' (179). They count as the keys they name. Everywhere a
   key with no code at all is read this way; inside an app on a device with no keyboard (a TV) also a code the menus
   do not use (a remote's own Select key). Where there is a keyboard, a code is always kept as it is, so a keypad
   Enter or keypad arrow can still be bound (src/core/keyboard.js). */
const KEY_FALLBACK = { ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', Enter: 'Enter', Escape: 'Escape', MediaPlayPause: 'MediaPlayPause' };
export const keyCodeOf = e => (!e.code || (shell && !MENU_KEYS[e.code] && !hasKeyboard())) && KEY_FALLBACK[e.key] ? KEY_FALLBACK[e.key] : e.code;
/* Inside an app, Play/Pause is its own action: it pauses a race and resumes it from the pause screen, and does nothing
   on any other menu (src/game/app.js onMenu). A browser leaves the media keys to the browser, as before. */
const menuKey = code => MENU_KEYS[code] || (shell && code === 'MediaPlayPause' ? 'mediaPause' : undefined);

/** Motors in the triggers too. */
const hasTriggers = a => !!(a?.effects ? [...a.effects].includes('trigger-rumble') : a?.canPlayEffectType?.('trigger-rumble'));

export { gamepads };
export class Input {
  constructor() {
    this.keyBinds = keyboardBindings(); this.captureKey = null; this.suppressed = new Set();
    this.keys = new Set(); this.steerKb = { kb: 0, kb1: 0, kb2: 0 };
    this.tapped = new Set();   // keys pressed since the last poll: a tap that is up again before the next frame still counts once (#359)
    this.motorPulses = new Map();
    this.rumbleFocused = true;
    this.assign = ['any'];                 // device per local player; 'any' merges everything (solo play)
    this.setPadBindings(null);   // the app replaces the defaults from the save
    this.padSteer = 'both';                 // steering source: 'both' | 'stick' | 'dpad'
    this.touch = { active: false, steer: 0, throttle: 0, brake: 0, drift: false, item: false, itemBack: false, rear: false, trick: false, trickDir: 0 };
    this.tilt = { enabled: false, value: 0, available: false };
    // flick to trick: `seq` counts flicks; `dir` is the last one's spin (-1 left, 1 right, 0 flip)
    this.heldSideways = null; this._heldFor = 0; this.onHeld = null;   // how a phone is held, from its motion sensor (see _hold)
    this.motion = { enabled: false, available: false, tried: false, seq: 0, dir: 0, at: -1e9, peak: { turn: 0, twist: 0, jolt: 0 } };
    this._tiltHist = []; this._tiltHoldUntil = 0;
    this._readTilt = e => this._onTilt(e);
    this._readMotion = e => this._onMotion(e);
    this.motionGranted = false; this.motionActive = false;
    this.onMenu = null;                    // (action, device) => void
    this.onSystemKey = null;               // (keydown event) => void, a key pressed with Cmd held
    this.onAnyInput = null;                // first interaction (to unlock audio)
    this.phones = null;                    // phones paired as controllers (src/pad/screen.js): null until there are any
    this.onPadLost = null; this.onPadFound = null; this.padsSeen = new Set();   // (index) => void, see _watchPads
    this.lastDevice = 'kb'; this.kbUsed = false; this.padPrev = Array.from({ length: 8 }, () => ({})); this.padRepeat = Array(8).fill(0);
    this.states = [blank(), blank(), blank(), blank()];

    addEventListener('keydown', e => {
      const code = keyCodeOf(e);
      // with Cmd held a key is the system's (Cmd+W, Cmd+R, Cmd+M), never the game's; and macOS sends no keyup for a key
      // let go while Cmd is down, so what was held is let go of here
      const scrolls = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code) && !(e.target instanceof HTMLInputElement);
      if (e.metaKey) { if (scrolls) e.preventDefault(); this.keys.clear(); this.onSystemKey?.(e); return; }
      if (this.captureKey || this.suppressed.has(code)) {
        e.preventDefault();
        this.keys.delete(code);
        if (this.captureKey && !e.repeat && !this.suppressed.has(code)) {
          this.suppressed.add(code); this.captureKey(code);
        }
        return;
      }
      if (e.repeat) {
        const action = menuKey(code);
        if (action === 'confirm') e.preventDefault();
        if (['up', 'down', 'left', 'right'].includes(action) && this._menu(action, 'kb')) e.preventDefault();
        return;
      }
      this.keys.add(code); this.tapped.add(code); this.lastDevice = 'kb'; this.kbUsed = true; this.onAnyInput?.();
      if (scrolls) e.preventDefault();
      // in an app with no real keyboard (a TV remote), keys drive the menus but join no one: the remote's Center is
      // Enter, which a shared keyboard's Player 2 owns (src/core/keyboard.js), so its keys count as the solo keyboard
      const remote = !!shell && !hasKeyboard(), dev = remote ? 'kb' : this._kbDeviceFor(code);
      if (!remote && this.onJoinKey?.(dev, code)) { e.preventDefault(); return; }
      if (menuKey(code) && this._menu(menuKey(code), dev)) e.preventDefault();
      if (code === 'KeyR' || code === 'Backslash') { const d = this._rescueDevice(code); if (d) this._menu('reset', d); }
      if (code === 'KeyM') this._menu('mute', 'kb');
      if (code === 'KeyF' && e.altKey || code === 'F11') this._menu('fullscreen', 'kb');
    });
    addEventListener('keyup', e => { const code = keyCodeOf(e); this.keys.delete(code); this.suppressed.delete(code); });
    addEventListener('blur', () => { this.keys.clear(); this.suppressed.clear(); });
    addEventListener('gamepadconnected', e => { this.lastDevice = 'pad' + e.gamepad.index; this.onPads?.(); });
    addEventListener('gamepaddisconnected', e => { this._padGone(e.gamepad.index); this.onPads?.(); });
    addEventListener('blur', () => { this.rumbleFocused = false; this.stopRumble(); });
    // (a web view inside an app may lose the focus and hear nothing of its return: being used is proof enough)
    for (const ev of ['focus', 'pageshow', 'pointerdown', 'keydown']) addEventListener(ev, () => { this.rumbleFocused = true; }, true);
    if (shell) onApp('app.resume', () => { this.rumbleFocused = true; });
    addEventListener('pagehide', () => this.stopRumble());
    globalThis.document?.addEventListener('visibilitychange', () => { if (document.hidden) this.stopRumble(); });
  }

  /** Adopt bindings + steering source from the save (sanitized on the way in). */
  setPadBindings(raw, steer) {
    this.padBinds = sanitizePadBindings(raw);
    this.pedals = {};
    for (const [action, normal] of [['accelerate', 7], ['brake', 6]]) {
      // An explicitly assigned trigger follows its new action, including a pedal swap.
      this.pedals[action] = [6, 7].filter(n => this.padBinds[action].includes(n)
        || (n === normal && !PAD_ACTIONS.some(a => this.padBinds[a.id].includes(n))));
    }
    if (PAD_STEER_SOURCES.some(([id]) => id === steer)) this.padSteer = steer;
  }

  /** Which keyboard player a rescue key belongs to: R is the keyboard player's (Player 1 when two share it), backslash Player 2's. */
  _rescueDevice(code) {
    const a = this.assign;
    if (a.length === 1 && a[0] === 'any') return code === rescueKey('kb', this.keyBinds) ? 'kb' : null;
    const owner = ['kb', 'kb1', 'kb2'].filter(d => a.includes(d)).find(d => code === rescueKey(d, this.keyBinds));
    return owner || (code === 'KeyR' ? a.find(d => d === 'kb1' || d === 'kb2') : null) || null;
  }
  _kbDeviceFor(code) { if (this.assign.includes('kb')) return 'kb'; for (const d of ['kb1', 'kb2']) for (const keys of Object.values(this.keyBinds[d])) if (keys.includes(code)) return d; return 'kb'; }
  _menu(action, device) { return this.onMenu?.(action, device); }

  /** Connected gamepads as device ids. */
  pads() { return gamepads().flatMap((gp, i) => (gp ? ['pad' + i] : [])); }
  /** Is there a controller to show and explain? An app hears of one as it connects, a browser at its first press; a Steam Deck is one. */
  hasPad() { return this.pads().length > 0 || appPads().length > 0 || formFactor() === 'handheld'; }
  devices() { return ['kb1', 'kb2', ...this.pads(), ...(this.phones?.ids() || [])]; }
  /** A TV app with no controller connected, and no phone that is there (one that has dropped out is not): the remote is all there is to drive with. */
  remoteAlone() { return formFactor() === 'tv' && !this.pads().length && !this.phones?.anyHere; }

  _kb(layout, dt, out) {
    const K = this.keyBinds[layout], down = list => list.some(c => this.keys.has(c) || this.tapped.has(c));
    const target = (down(K.right) ? 1 : 0) - (down(K.left) ? 1 : 0);
    // keys are digital: ease toward full lock so taps make small corrections
    const cur = this.steerKb[layout], rate = target === 0 ? 9 : Math.sign(target) !== Math.sign(cur) && cur !== 0 ? 14 : 5.5;
    this.steerKb[layout] = cur + clamp(target - cur, -rate * dt, rate * dt);
    if (Math.abs(this.steerKb[layout]) > Math.abs(out.steer)) out.steer = this.steerKb[layout];
    if (down(K.gas)) out.throttle = 1;
    if (down(K.brake)) out.brake = 1;
    if (down(K.drift)) out.drift = true;
    if (down(K.item)) { out.item = true; if (down(K.brake) && !down(K.gas)) out.itemBack = true; }
    if (down(K.rear)) out.rear = true;
  }

  _pad(i, out, gps = gamepads()) {
    const gp = gps[i]; if (!gp) return false;
    const b = n => !!gp.buttons[n] && (gp.buttons[n].pressed || gp.buttons[n].value > 0.5), v = n => gp.buttons[n]?.value || 0;
    const has = a => this.padBinds[a].some(n => b(n));
    let x = 0;
    if (this.padSteer !== 'dpad') {   // left stick, with the shipped deadzone and curve
      const raw = gp.axes[0] || 0, dead = 0.14;
      x = Math.abs(raw) < dead ? 0 : Math.sign(raw) * Math.pow((Math.abs(raw) - dead) / (1 - dead), 1.35);
    }
    if (this.padSteer !== 'stick') { if (b(14)) x = -1; if (b(15)) x = 1; }   // the D-pad overrides the stick, as shipped
    if (Math.abs(x) > Math.abs(out.steer)) out.steer = x;
    // Resting triggers sometimes report a small positive value. Preserve the
    // usable analog stroke, even when the browser marks a half pull as pressed.
    const pedal = action => {
      if (this.padBinds[action].some(n => n !== 6 && n !== 7 && b(n))) return 1;
      let value = 0;
      for (const n of this.pedals[action]) value = Math.max(value, v(n));
      const restingTravel = 0.06;
      return clamp((value - restingTravel) / (1 - restingTravel), 0, 1);
    };
    out.throttle = Math.max(out.throttle, pedal('accelerate'));
    out.brake = Math.max(out.brake, pedal('brake'));
    if (has('drift')) out.drift = true;
    if (has('item')) { out.item = true; if ((gp.axes[1] || 0) > 0.6 || b(13)) out.itemBack = true; }
    if (has('rear')) out.rear = true;
    return true;
  }

  /** Read driving input for every local player. Call once per rendered frame. */
  poll(dt) {
    const gps = gamepads();
    this._watchPads(gps);
    this._padMenus(dt, gps);
    this.phones?.poll(dt);
    for (let p = 0; p < this.assign.length; p++) {
      const dev = this.assign[p], out = this.states[p];
      out.steer = 0; out.throttle = 0; out.brake = 0; out.drift = false; out.item = false; out.itemBack = false; out.rear = false; out.trick = false; out.trickDir = 0; out.away = false; out.steering = null; out.center = false;
      if (dev === 'any' || dev === 'touch') {
        if (dev === 'any') {
          this._kb('kb', dt, out);
          for (let i = 0; i < gps.length; i++) this._pad(i, out, gps);
          this.phones?.read(null, out);
        }
        const t = this.touch;
        if (t.active) {
          if (Math.abs(t.steer) > Math.abs(out.steer)) { out.steer = t.steer; out.steering = t.steering; }
          if (t.center && !out.steer) out.center = true;
          out.throttle = Math.max(out.throttle, t.throttle); out.brake = Math.max(out.brake, t.brake);
          out.drift = out.drift || t.drift; out.item = out.item || t.item; out.itemBack = out.itemBack || t.itemBack; out.rear = out.rear || t.rear;
          if (this.tilt.enabled && Math.abs(this.tilt.value) > Math.abs(out.steer)) { out.steer = this.tilt.value; out.steering = 'tilt'; }
          if (t.trick) { out.trick = true; out.trickDir = t.trickDir || 0; }
        }
      } else if (dev.startsWith('kb')) this._kb(dev, dt, out);
      else if (dev.startsWith('pad')) {
        // When the TV's only controller drops, its remote still steers the local
        // kart. Other phones on the same screen keep their independent controls.
        if (!this._pad(+dev.slice(3), out, gps) && this.assign.length === 1 && this.remoteAlone()) this._kb('kb', dt, out);
      } else if (dev.startsWith('phone')) this.phones?.read(dev, out);
      out.steer = clamp(out.steer, -1, 1);
      if (out.steer) out.center = false;
    }
    this.tapped.clear();   // read once, then gone
    return this.states;
  }

  /** Pads that come and go. Some browsers drop a pad from getGamepads() without a gamepaddisconnected event,
      so each poll compares the pads it sees with the last poll's; the event and the poll report a pad once. */
  _watchPads(gps = gamepads()) {
    const now = new Set();
    gps.forEach((gp, i) => { if (gp) now.add(i); });
    // a page in the background may be shown no pads at all: only a page in front can tell a pad is gone
    const front = !globalThis.document || (!document.hidden && document.hasFocus?.() !== false);
    let changed = false;
    if (front) for (const i of this.padsSeen) if (!now.has(i)) { this._padGone(i); changed = true; }
    for (const i of now) if (!this.padsSeen.has(i)) { this.padsSeen.add(i); this.onPadFound?.(i); changed = true; }
    if (changed) this.onPads?.();
  }
  _padGone(index) {
    this._endPulse(index);
    if (index < this.padPrev.length) this.padPrev[index] = {};
    if (this.padsSeen.delete(index)) this.onPadLost?.(index);
  }

  /** Menu navigation from gamepads, with auto-repeat on directions. */
  _padMenus(dt, gps = gamepads()) {
    const editor = this.padEditor;
    const captured = editor?.poll(gps);
    for (let i = 0; i < gps.length; i++) {
      const gp = gps[i]; if (!gp) continue;
      const prev = this.padPrev[i], dev = 'pad' + i;
      const b = n => !!gp.buttons[n]?.pressed;
      const has = a => this.padBinds[a].some(n => b(n));
      // Compare physical buttons in the current layout. A held B that opened
      // the editor as Confirm must not become a fresh Back on the next frame.
      const confirm = editor ? [0] : this.padBinds.accelerate;
      const back = editor ? [1] : this.padBinds.brake;
      prev.confirm = confirm.some(n => prev.buttons?.[n]);
      prev.back = back.some(n => prev.buttons?.[n]);
      /* directions are the D-pad and the left stick, as shipped; pause follows its binding;
         confirm and back DERIVE from the Accelerate and Brake buttons — menus have no
         bindings of their own, and the derivation is exactly the shipped behaviour
         (A confirms, B goes back). alt/alt2 stay on X/Y as before (nothing remaps them) */
      const now = { up: b(12) || gp.axes[1] < -0.6, down: b(13) || gp.axes[1] > 0.6, left: b(14) || gp.axes[0] < -0.6, right: b(15) || gp.axes[0] > 0.6, confirm: confirm.some(b), back: back.some(b), pause: !editor && has('pause'), reset: !editor && has('rescue'), alt: b(2), alt2: b(3) };
      // A trigger or shoulder button can be the first driving input on a hybrid device.
      const pressed = gp.buttons.some((button, j) => button.pressed && !prev.buttons?.[j]);
      if (pressed) { this.lastDevice = dev; notePad(); this.onAnyInput?.(); }
      this.padPrev[i] = { ...now, buttons: gp.buttons.map(button => button.pressed) };
      if (captured || editor?.exclusive()) {
        this.padRepeat[i] = 0.38; continue;
      }
      let anyDir = false;
      for (const k in now) {
        if (editor !== this.padEditor || editor?.exclusive()) break;
        if (now[k] && !prev[k]) {
          if (!pressed) { this.lastDevice = dev; notePad(); this.onAnyInput?.(); }
          this._menu(k, dev);
          if (['up', 'down', 'left', 'right'].includes(k)) this.padRepeat[i] = 0.38;
        }
        if (now[k] && ['up', 'down', 'left', 'right'].includes(k)) anyDir = k;
      }
      if (anyDir) { this.padRepeat[i] -= dt; if (this.padRepeat[i] <= 0) { this.padRepeat[i] = 0.12; this._menu(anyDir, dev); } }
    }
  }

  _endPulse(index) {
    const pulse = this.motorPulses.get(index);
    if (!pulse) return;
    clearTimeout(pulse.timer);
    this.motorPulses.delete(index);
    if (pulse.slot >= 0) { padStop(pulse.slot); return; }   // a pad the app rumbles: the app stops it
    // Some drivers retain their last motor values until explicitly cleared.
    const { actuator } = pulse;
    const zero = () => actuator.playEffect('dual-rumble', { duration: 0, strongMagnitude: 0, weakMagnitude: 0 });
    try {
      if (actuator.reset) Promise.resolve(actuator.reset()).catch(() => {
        if (!this.motorPulses.has(index)) return zero();
      }).catch(() => {});
      else Promise.resolve(zero()).catch(() => {});
    } catch { /* Disconnected or unsupported. */ }
  }

  stopRumble(player) {
    for (const [index, pulse] of this.motorPulses) {
      if (player == null || pulse.player === player) this._endPulse(index);
    }
    this.phones?.still(player == null ? this.lastDevice : this.feltOn(player));
    if (player == null) hapticStop();   // the device's own effect too (pause, blur, pagehide, quit)
  }

  /** What this player holds, and so feels things on: 'pad0', 'phone0', 'touch', or null for a keyboard. In solo play every
      device drives, and it is the one used last: a controller that lies on the table stays still. */
  feltOn(player) {
    const dev = this.assign[player], last = this.lastDevice;
    if (dev !== 'any') return dev && !dev.startsWith('kb') ? dev : null;
    if (last.startsWith('pad') && gamepads()[+last.slice(3)]) return last;
    if (last.startsWith('phone') && this.phones?.seat(last)) return last;
    return this.touch.active ? 'touch' : null;
  }

  /** Run one controller's motors for ms. `pull`: { left, right }, felt in the triggers as well, on a controller with motors in
      them (Xbox One and later, in Chromium). `light`: in the triggers or not at all. While something is being felt, a weaker
      effect is left out: a controller plays one at a time, and a bump must not end the hit before it. False when this controller has no
      motors that can be reached. */
  rumblePad(index, player, strong, weak, ms, pull = null, light = false) {
    if (!this.rumbleFocused || globalThis.document?.hidden || this.rumbleOn?.() === false) return true;
    const gp = gamepads()[index], actuator = gp?.vibrationActuator;
    // a pad the app knows rumbles through the app (iPhone, iPad, Android); every other pad through the browser
    const slot = shell && gp ? padSlotFor(index, gp.id) : -1;
    if (slot < 0 && !actuator?.playEffect) return false;
    const triggers = !!pull && slot < 0 && hasTriggers(actuator), previous = this.motorPulses.get(index), now = performance.now();
    const power = Math.max(strong, weak * 0.7);
    if (light && (!triggers || previous) || previous && now < previous.until && power < previous.power) return true;
    if (slot >= 0 && !padRumble(slot, strong, weak, ms)) return true;
    clearTimeout(previous?.timer);
    this.motorPulses.set(index, { slot, actuator, player, power, until: now + ms, timer: setTimeout(() => this._endPulse(index), ms) });
    if (slot >= 0) return true;
    try {
      Promise.resolve(actuator.playEffect(triggers ? 'trigger-rumble' : 'dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1), ...(triggers && { leftTrigger: clamp(pull.left || 0, 0, 1), rightTrigger: clamp(pull.right || 0, 0, 1) }) })).catch(() => {});
    } catch { /* The actuator may have disconnected since the last poll. */ }
    return true;
  }

  /** Permission may arrive on a tap or from the app even while a menu is up.
      Keep the grant, but only subscribe while playing. A race can need gravity
      for rotation lock even when tricks are automatic. */
  setMotionActive(active, followHold = false) {
    this.motionActive = active;
    this._followHold = followHold;
    this._syncSensors();
  }
  _syncSensors() {
    if (this.motionActive && this.motionGranted && (this.motion.enabled || this._followHold)) {
      addEventListener('devicemotion', this._readMotion);
      this.motion.tried = true;
    } else {
      removeEventListener('devicemotion', this._readMotion);
      this._heldFor = 0; this.motion.at = -1e9;
    }
    if (this.motionActive && this.tilt.enabled) addEventListener('deviceorientation', this._readTilt);
    else {
      removeEventListener('deviceorientation', this._readTilt);
      this.tilt.value = 0; this._tiltHist.length = 0; this._tiltHoldUntil = 0;
    }
  }
  _onTilt(e) {
    if (e.beta == null) return;
    this.tilt.available = true;
    const value = clamp(wheelAxis(e) / 28, -1, 1), now = performance.now();
    this._tiltHist.push({ t: now, v: value }); if (this._tiltHist.length > 30) this._tiltHist.shift();
    if (now < this._tiltHoldUntil) return;   // a flick just happened: it is not a steer
    this.tilt.value = value;
  }

  // A real sample means this page already has access. When returning from a
  // guide, defer any request that needs a gesture to normal game controls.
  async enableTilt({ sample, defer } = {}) {
    try {
      if (typeof DeviceOrientationEvent === 'undefined') return false;
      if (!sample && typeof DeviceOrientationEvent.requestPermission === 'function') {
        if (defer || await DeviceOrientationEvent.requestPermission() !== 'granted') return false;
      }
      this.tilt.enabled = true; this._syncSensors();
      if (sample && this.motionActive) this._onTilt(sample);
      return true;
    } catch { return false; }
  }
  disableTilt() { this.tilt.enabled = false; this._syncSensors(); }

  static motionSupported() {
    if (typeof DeviceMotionEvent === 'undefined') return false;
    // Embedded browsers can expose the API but prohibit even listening.
    const policy = globalThis.document?.permissionsPolicy || globalThis.document?.featurePolicy;
    return !!shell || (policy?.allowsFeature?.('accelerometer') !== false && policy?.allowsFeature?.('gyroscope') !== false);
  }

  /** Flick to trick. Where the browser asks first (iOS), it must be called from a tap unless already allowed this visit.
      Resolves to 'granted', 'denied', 'unavailable' (no motion API), or 'retry' (not asked from a tap). */
  async enableMotion({ sample, defer } = {}) {
    try {
      if (!Input.motionSupported()) return 'unavailable';
      if (!sample && typeof DeviceMotionEvent.requestPermission === 'function') {
        if (defer) return 'retry';
        // ask for orientation in the same tap: iOS shares both under one permission, and tilt steering needs it too
        const asks = [DeviceMotionEvent.requestPermission()];
        if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') asks.push(DeviceOrientationEvent.requestPermission().catch(() => 'denied'));
        const [r] = await Promise.all(asks);
        if (r !== 'granted') return 'denied';
      }
      this.motionGranted = true; this.motion.enabled = true; this._syncSensors();
      if (sample && this.motionActive) this._onMotion(sample);
      return 'granted';
    } catch { return 'retry'; }   // NotAllowedError: not asked from a tap; ask again on the next one
  }
  disableMotion() { this.motion.enabled = false; this._syncSensors(); }

  /** How the phone is held, by gravity, once it has been held that way for a moment; flat on a table it stays as it was.
      The system's rotation lock does not change it, which is the point (App#_turnScreen). */
  _hold(g) {
    const x = Math.abs(g?.x || 0), y = Math.abs(g?.y || 0), side = x > y * 1.4 ? true : y > x * 1.4 ? false : null, now = performance.now();
    if (side === null || Math.max(x, y) < 5 || side === this.heldSideways) { this._heldFor = 0; return; }
    if (!this._heldFor) this._heldFor = now;
    else if (now - this._heldFor > 400) { this._heldFor = 0; this.heldSideways = side; this.onHeld?.(); }
  }

  _onMotion(e) {
    const r = e.rotationRate, a = e.acceleration, m = this.motion;
    this._hold(e.accelerationIncludingGravity);
    if (r?.beta == null && a?.x == null) return;   // the browser fires empty events where there is no sensor
    m.available = true;
    if (!m.enabled) return;
    const side = screenTurn() % 180 !== 0;
    // twist: the same axis and sign tilt steering reads, so a twist right is positive
    const twist = wheelAxis(r);
    const turn = side ? Math.hypot(r?.alpha || 0, r?.gamma || 0) : Math.hypot(r?.alpha || 0, r?.beta || 0);
    const jolt = a ? Math.hypot(a.x || 0, a.y || 0, a.z || 0) : 0;
    const pk = m.peak; pk.turn = Math.max(pk.turn * 0.98, turn); pk.twist = Math.max(pk.twist * 0.98, Math.abs(twist)); pk.jolt = Math.max(pk.jolt * 0.98, jolt);
    const now = performance.now();
    if (now - m.at < FLICK.gap) return;
    const twistAt = this.tilt.enabled ? FLICK.twistTilt : FLICK.twist;
    if (Math.abs(twist) < twistAt && turn < FLICK.turn && jolt < FLICK.jolt) return;
    m.at = now; m.seq++;
    m.dir = Math.abs(twist) >= twistAt * 0.8 && Math.abs(twist) > turn ? Math.sign(twist) : 0;
    if (this.tilt.enabled) {   // put the steering back where it was before the flick began, and hold it there a moment
      const before = [...this._tiltHist].reverse().find(s => s.t <= now - FLICK.tiltBack);
      if (before) this.tilt.value = before.v;
      this._tiltHoldUntil = now + FLICK.tiltHold;
    }
  }
}
