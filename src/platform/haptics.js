/* What a player feels, by named effect: on the phone or tablet in their hands, on a controller, and on a phone that is the
   controller of another screen (architecture 6). One list decides which moments are felt and how strongly (kartEffect,
   raceEffect); each device plays them its own way: an app's own haptics ('haptics.play'), a browser's vibration (PULSES),
   a controller's motors (MOTORS, through the browser or an app that offers 'padRumble'). The Vibration setting
   (settings.rumble) silences them all. */
import { shell, has, notify, on } from './bridge.js';
import { formFactor, primaryInput } from './device.js';
import P from './platform.js';

const g = typeof window !== 'undefined' ? window : null;
const clamp01 = v => v > 1 ? 1 : v > 0 ? v : 0;
const round2 = v => Math.round(clamp01(v) * 100) / 100;

/* The app drops anything over 30 a second (3.4); the page keeps under it too. One ring of the last 30 send times per
   command, so nothing is allocated per effect. */
function limiter(max = 30, windowMs = 1000) {
  const ring = new Float64Array(max).fill(-Infinity);
  let i = 0;
  return now => { if (now - ring[i] < windowMs) return false; ring[i] = now; i = (i + 1) % max; return true; };
}
const now = () => (g?.performance ? g.performance.now() : Date.now());
const hapticSlot = limiter(), padLimit = limiter();
let hapticSent = false;   // an effect went out since the last haptic.stop

/** Stop the device's own effect, if one may still be playing (pause, blur, pagehide, quit: Input.stopRumble). */
export function hapticStop() {
  if (!hapticSent || !has('haptics')) return;
  hapticSent = false;
  notify('haptic.stop', {});
}

/** Is the Vibration setting on? (A save from before it existed has no value: on.) */
export const rumbleOn = app => app?.save?.settings?.rumble !== false;

/* How strongly each menu moment is felt. 'uiEdge' is a press that found nothing there: the dull thud of a landing, which
   every app that plays effects has, and nothing like the light tick of a move. */
const UI = { uiMove: 0.3, uiConfirm: 0.5, uiBack: 0.4, uiEdge: 0 };

/** What the driver of this kart feels of a kart event (architecture 6.2): [effect, strength, hard?], or null. */
export function kartEffect(e, kart, trial = false) {
  const d = e.data;
  if (e.type === 'finish') return ['finish', d === 1 && !trial ? 1 : d <= 3 || trial ? 0.6 : 0.3];
  if (kart.finished) return null;
  switch (e.type) {
    case 'hit': return ['hit', d?.kind === 'spin' ? 0.7 : d?.kind === 'zap' ? 0.4 : 1];
    case 'miniTurbo': return ['turbo', d / 3];
    case 'driftTier': return d > 0 ? ['spark', d / 3] : null;
    case 'wall': return ['wall', Math.min(1, (d?.v || 0) / 14), !!d?.hard];
    case 'land': return d > 9 ? ['land', (d - 9) / 9] : null;
    case 'bump': return ['bump', Math.min(1, (d?.v || 0) / 10)];
    case 'boost': return d === 'pad' || d === 'draft' || d === 'start' || d === 'mushroom' ? ['boost', 0.6] : null;
    case 'itemReady': return ['itemGet', 0.6];
    case 'incoming': return ['warning', 0.5];   // also the antitrust suit's arrival over this kart (items.js emits both)
  }
  return null;
}
/** And of a race-wide event: the countdown, and the antitrust strike on this player. */
export function raceEffect(e, player) {
  if (e.type === 'count' && e.data > 0) return ['count', 0.4];
  if (e.type === 'go') return ['go', 1];
  const hit = e.type === 'blueStrike' && e.data?.target;
  return hit && hit.isPlayer && hit.playerIndex === player && !hit.finished ? ['warning', 1] : null;
}

/* The same effects for a browser's vibration, which is only on or off: stronger is longer (ms on, off, on…). */
const PULSES = {
  tap: () => [8], uiMove: () => [8], uiConfirm: () => [18], uiBack: () => [12], uiEdge: () => [36],
  count: () => [20], go: () => [60], itemGet: () => [15, 55, 15], spark: k => [10 + 8 * k], turbo: k => [60 + 60 * k], boost: () => [90],
  bump: k => [18 + 20 * k], wall: (k, hard) => [20 + 30 * k + (hard ? 30 : 0)], land: k => [25 + 35 * k], hit: k => [120 + 200 * k],
  warning: k => (k >= 1 ? [20, 60, 20, 60, 20] : [20, 60, 20]), finish: k => [25, 125, 25, 125, 25 + 50 * k],
};
/* And for a controller's two motors: [strong, weak, ms, triggers?]. The strong one is slow and heavy, the weak one light and
   quick. Most are weights on a shaft that need a moment to spin up, so nothing is shorter than 100 ms or much weaker than a half. The triggers are for
   controllers with motors in them: the right one pulls with the kart, the left one is what stops it. */
const MOTORS = {
  count: () => [0.25, 0.5, 100], go: () => [0.45, 0.7, 220, { right: 0.5 }], itemGet: () => [0.2, 0.6, 120],
  spark: k => [0.15, 0.4 + 0.2 * k, 100, { right: 0.15 + 0.3 * k }], turbo: k => [0.2 + 0.45 * k, 0.5, 100 + 110 * k, { right: 0.25 + 0.6 * k }], boost: () => [0.25, 0.6, 180, { right: 0.6 }],
  bump: k => [0.35 + 0.3 * k, 0.3, 110], wall: (k, hard) => [Math.max(0.35, k), 0.3, hard ? 200 : 140, { left: k }], land: k => [0.4 + 0.4 * k, 0.2, 120],
  hit: k => [k >= 0.7 ? 1 : 0.6, k >= 1 ? 1 : 0.8, k >= 1 ? 520 : k >= 0.7 ? 380 : 240], warning: k => [0.1, k >= 1 ? 0.9 : 0.7, k >= 1 ? 300 : 180],
  finish: k => [0.2 + 0.4 * k, 0.4 + 0.4 * k, 250 + 200 * k],
};
/** The motors' numbers for a named effect, or null for one that controllers do not play. */
export const motors = (fx, k = 1, hard = false) => (Object.hasOwn(MOTORS, fx) ? MOTORS[fx](clamp01(+k || 0), hard) : null);

let buzzing = 0;   // until when the browser's vibration is still going
/** Play a named effect with the browser's vibration, where there is one. A new pattern would cut off the one that is still
    going: a shorter one waits for nothing and is left out, so a bump never ends the rumble of a hit. */
export function vibrate(fx, k = UI[fx] ?? 1, hard = false) {
  const pulses = Object.hasOwn(PULSES, fx) && PULSES[fx](clamp01(+k || 0), hard).map(Math.round), t = now();
  if (!pulses || !g?.navigator?.vibrate) return;
  const ms = pulses.reduce((a, b) => a + b);
  if (t + ms < buzzing) return;
  buzzing = t + ms;
  try { g.navigator.vibrate(pulses); } catch { /* not allowed here */ }
}
/** End whatever the browser's vibration is still doing. */
export function vibrateStop() { buzzing = 0; try { g?.navigator?.vibrate?.(0); } catch { /* not allowed here */ } }

const CONTROLS = { gas: ['tap', 0.5], brake: ['bump', 0.5], item: ['spark', 1] };

/** One per game (app.haptics): turns race and menu moments into named effects for the app. */
export class Haptics {
  constructor(app) {
    this.app = app;
    if (app?.input) app.input.rumbleOn = () => rumbleOn(app);   // controllers follow the Vibration setting too
  }

  /** The app plays named effects on this device. */
  get native() { return has('haptics'); }

  /** Start the phone's engine under the wipe. The first countdown tick should only have to play. */
  prepare() {
    if (has('haptics.prepare') && rumbleOn(this.app) && this.app.input.assign.some((_, p) => this.app.input.feltOn(p) === 'touch')) notify('haptic.prepare', {});
  }

  /** Send one effect, when the app plays them, Vibration is on, and the rate allows. */
  play(fx, k = UI[fx] ?? 1, hard) {
    if (fx === 'uiEdge') { fx = 'land'; k = 0; }
    if (!has('haptics') || !rumbleOn(this.app) || !hapticSlot(now())) return false;
    const args = { fx, k: round2(k) };
    if (hard) args.hard = true;   // a hard wall hit: the heavier effect of 6.2
    hapticSent = true;
    return notify('haptic.play', args);
  }

  /** A named effect on this device: the app's own, or the browser's vibration. */
  here(fx, k, hard) { if (has('haptics')) return this.play(fx, k, hard); if (rumbleOn(this.app)) vibrate(fx, k, hard); }

  /** A moment of player p's race, on whatever that player holds. */
  feel(p, felt) {
    const { session: s, input, attract } = this.app;
    if (!felt || !s || attract || s.config.quiet || s.config.auto || !input || !rumbleOn(this.app)) return;
    const on = input.feltOn(p);
    if (on?.startsWith('phone')) return void input.phones?.feel(on, felt);
    // a phone clamped into a grip with no motors of its own is in the player's hands all the same
    if (on?.startsWith('pad') && (input.rumblePad(+on.slice(3), p, ...motors(...felt)) || formFactor() !== 'phone' || P.display.using === 'external')) return;
    if (on === 'touch' || on?.startsWith('pad')) this.here(...felt);
  }
  /** A kart event for a local player's kart (p is its player index). */
  kart(p, e, kart) { this.feel(p, kartEffect(e, kart, this.app.session?.config.mode === 'timetrial')); }
  /** A race-wide event (countdown, the antitrust strike on this player). */
  race(e) { this.app.input?.assign.forEach((_, p) => this.feel(p, raceEffect(e, p))); }

  /** The Vibration option was turned on: this is what it is like, on what turned it on. */
  sample() {
    const { input } = this.app, on = input.feltOn(0) || input.lastDevice;
    if (on.startsWith('pad')) input.rumblePad(+on.slice(3), 0, ...motors('go')); else if (hasVibration()) this.here('go', 1);
  }

  /** A menu moment ('uiMove', 'uiConfirm', 'uiBack', 'uiEdge'), felt only by a
      player on the touch screen (6.1: never for focus moving on a controller or remote), so callers need not check. */
  ui(kind) {
    if (primaryInput() !== 'touch') return;
    if (kind in UI) this.play(kind);
  }

  /** A thumb on the touch controls. It says where the thumb is, to a player who looks at the road: 'gas' (pressed, or back
      from a flick or from the brake), 'brake' (slid down onto it: duller), 'item' (away). */
  control(kind) { this.here(...CONTROLS[kind]); }
}

/* ---------- controllers through the app ---------- */

let nativePads = [];               // the app's pads.changed table
const mapCache = new Map();        // `${index}|${id}` -> slot, or -1 for unmapped
const FAMILIES = ['xb', 'ps', 'nin', 'deck', 'other'], PADS = 8;   // Chromium holds eight
let doubled = new Set();           // 'vendor:product' of the controllers that Steam shows a second time, as its own virtual ones
const hex4 = v => typeof v === 'string' && /^[0-9a-f]{4}$/i.test(v) ? v.toLowerCase() : null;

/** A web Gamepad's 'vendor:product' in lower case, from its id ("… (Vendor: 054c Product: 0ce6)" in Chromium, "54c-ce6-…" in Firefox), or ''. */
export function padUsb(id) {
  const m = /Vendor: ([0-9a-f]{4}) Product: ([0-9a-f]{4})/i.exec(id || '') || /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-/i.exec(id || '');
  return m ? `${m[1].padStart(4, '0')}:${m[2].padStart(4, '0')}`.toLowerCase() : '';
}
const STEAM = '28de:11ff';
let controllersBlocked = false;
/** The controllers the game reads, by their index: at most eight, with null where there is none. Steam gives a game a virtual
    controller for each real one, and both can show up: where the app says which are doubled (pads.changed 'hide'), one of the
    two is left out, and only while the other is there. */
export function gamepads() {
  // Some embedded browsers expose the API but block polling. The rest of
  // the frame (including touch and keyboard input) must still run.
  if (controllersBlocked) return [];
  let all;
  try { all = g?.navigator?.getGamepads?.() || globalThis.navigator?.getGamepads?.() || []; }
  catch (error) {
    if (error.name !== 'SecurityError') throw error;
    controllersBlocked = true;
    return [];
  }
  const out = [];
  for (let i = 0; i < Math.min(PADS, all.length); i++) out.push(all[i] && all[i].connected !== false ? all[i] : null);
  if (!doubled.size) return out;
  const ours = !doubled.has(STEAM), there = out.some(p => p && (padUsb(p.id) === STEAM) === ours);   // the ones that stay: Steam's, or the real ones
  return there ? out.map(p => (p && (padUsb(p.id) === STEAM) !== ours && doubled.has(padUsb(p.id)) ? null : p)) : out;
}

if (shell) {
  on('pads.changed', d => {
    doubled = new Set((Array.isArray(d.hide) ? d.hide : []).filter(v => typeof v === 'string' && /^[0-9a-f]{4}:[0-9a-f]{4}$/i.test(v)).map(v => v.toLowerCase()));
    nativePads = (Array.isArray(d.pads) ? d.pads : []).filter(p => p && Number.isInteger(p.slot) && p.slot >= 0 && p.slot < PADS).slice(0, PADS).map(p => ({
      slot: p.slot, name: typeof p.name === 'string' ? p.name.slice(0, 120) : '', vendor: hex4(p.vendor), product: hex4(p.product),
      lowBattery: p.lowBattery === true, rumble: p.rumble === true, family: FAMILIES.includes(p.family) ? p.family : 'other',
    }));
    mapCache.clear();
  });
  if (g?.addEventListener) for (const ev of ['gamepadconnected', 'gamepaddisconnected']) g.addEventListener(ev, () => mapCache.clear());
}

/** The app's pads as it last told them (pads.changed). */
export const appPads = () => nativePads;

const named = (s, p) => (p.name && s.includes(p.name.toLowerCase())) || (p.vendor && p.product && s.includes(p.vendor) && s.includes(p.product));

/** The app's pad for a web Gamepad (index, id), by the rule of 3.6.11, or null: never a guess between two pads. */
export function nativePadFor(index, id) {
  if (!nativePads.length) return null;
  const key = index + '|' + id;
  let slot = mapCache.get(key);
  if (slot === undefined) {
    const s = String(id || '').toLowerCase();
    let hit = nativePads.find(p => p.slot === index && named(s, p));
    if (!hit) { const byName = nativePads.filter(p => named(s, p)); if (byName.length === 1) hit = byName[0]; }
    if (!hit && nativePads.length === 1) {
      if (gamepads().filter(Boolean).length === 1) hit = nativePads[0];
    }
    slot = hit ? hit.slot : -1;
    mapCache.set(key, slot);
  }
  return slot < 0 ? null : nativePads.find(p => p.slot === slot) || null;
}

/** The app's slot for a controller that it can rumble; -1 means use the browser's own rumble (no 'padRumble', a pad the app
    does not know or cannot rumble). */
export function padSlotFor(index, id) {
  const pad = has('padRumble') ? nativePadFor(index, id) : null;
  return pad?.rumble ? pad.slot : -1;
}
/** Rumble the controller in one of the app's slots. False when there were too many this second. */
export function padRumble(slot, strong, weak, ms) {
  if (!padLimit(now())) return false;
  notify('pad.rumble', { slot, strong: clamp01(strong), weak: clamp01(weak), ms: Math.max(0, Math.min(5000, Math.round(ms))) });
  return true;
}

/** Stop one of the app's pads, or all of them (no slot). */
export function padStop(slot) {
  if (!has('padRumble')) return;
  notify('pad.stop', Number.isInteger(slot) ? { slot } : {});
}

/** This device can vibrate by itself: the app says so, or the browser of a phone or tablet. (A computer's browser offers
    vibration as well, and has nothing to do it with.) */
const hasVibration = () => has('haptics') || (!shell && !!g?.navigator?.vibrate && ['phone', 'tablet'].includes(formFactor()));
/** Can this player feel vibration from the game (for the Vibration option)? This device, or a connected controller that can
    rumble (in the browser or through the app). */
export const canVibrate = () => hasVibration() || padCanRumble();

/** Is a connected controller able to rumble right now (in the browser's own way or through the app)? */
export function padCanRumble() {
  for (const [i, gp] of gamepads().entries()) {
    if (!gp) continue;
    if (gp.vibrationActuator?.playEffect) return true;
    if (has('padRumble') && nativePadFor(i, gp.id)?.rumble) return true;
  }
  return false;
}
