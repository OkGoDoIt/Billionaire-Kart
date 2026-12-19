/* Device haptics by named effect, and controller rumble routed through an app (architecture 3.6.10, 3.6.11, 6).
   The game decides what a moment feels like and who feels it; an app that offers 'haptics' plays the named effect
   its own way (Core Haptics, Android's vibrator), and an app that offers 'padRumble' rumbles the controllers it
   knows. In a browser none of this sends anything: the phone's navigator.vibrate and the controllers'
   vibrationActuator do exactly what they did before, and the Vibration setting (settings.rumble) silences both. */
import { shell, has, notify, on } from './bridge.js';
import { hasTouchScreen, primaryInput } from './device.js';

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
const hapticSlot = limiter(), padSlot = limiter();
let hapticSent = false;   // an effect went out since the last haptic.stop

/** Stop the device's own effect, if one may still be playing (pause, blur, pagehide, quit: Input.stopRumble). */
export function hapticStop() {
  if (!hapticSent || !has('haptics')) return;
  hapticSent = false;
  notify('haptic.stop', {});
}

/** Is the Vibration setting on? (A save from before it existed has no value: on.) */
export const rumbleOn = app => app?.save?.settings?.rumble !== false;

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
    if (has('haptics.prepare') && rumbleOn(this.app) && this._touchPlayer() >= 0) notify('haptic.prepare', {});
  }

  /** Send one effect, when the app plays them, Vibration is on, and the rate allows. */
  play(fx, k, hard) {
    if (!has('haptics') || !rumbleOn(this.app) || !hapticSlot(now())) return false;
    const args = { fx, k: round2(k) };
    if (hard) args.hard = true;   // a hard wall hit: the heavier effect of 6.2
    hapticSent = true;
    return notify('haptic.play', args);
  }

  /** The race on screen, if a player on this screen is driving it on touch controls: not the title's attract race,
      not an autopilot, not a spectator's view, not a keyboard or controller player. Returns that player's index or -1. */
  _touchPlayer() {
    const s = this.app.session, input = this.app.input;
    if (!s || this.app.attract || s.config.quiet || s.config.auto || !input) return -1;
    const a = input.assign;
    for (let p = 0; p < a.length; p++) if (a[p] === 'touch' || (a[p] === 'any' && input.touch.active)) return p;
    return -1;
  }

  /** A kart event for a local player's kart (p is its player index). */
  kart(p, e, kart) {
    if (!has('haptics') || p < 0 || p !== this._touchPlayer()) return;
    const d = e.data;
    if (e.type === 'finish') {
      const s = this.app.session, trial = s?.config.mode === 'timetrial';
      this.play('finish', d === 1 && !trial ? 1 : d <= 3 || trial ? 0.6 : 0.3);
      return;
    }
    if (kart.finished) return;
    switch (e.type) {
      case 'hit': this.play('hit', d?.kind === 'spin' ? 0.7 : d?.kind === 'zap' ? 0.4 : 1); break;
      case 'miniTurbo': this.play('turbo', d / 3); break;
      case 'driftTier': if (d > 0) this.play('spark', d / 3); break;
      case 'wall': this.play('wall', Math.min(1, (d?.v || 0) / 14), !!d?.hard); break;
      case 'land': if (d > 9) this.play('land', (d - 9) / 9); break;
      case 'bump': this.play('bump', Math.min(1, (d?.v || 0) / 10)); break;
      case 'boost': if (d === 'pad' || d === 'draft' || d === 'start' || d === 'mushroom') this.play('boost', 0.6); break;
      case 'itemReady': this.play('itemGet', 0.6); break;
      case 'incoming': this.play('warning', 0.5); break;   // also the antitrust suit's arrival over this kart (items.js emits both)
    }
  }

  /** A race-wide event (countdown, the antitrust strike on this player). */
  race(e) {
    if (!has('haptics')) return;
    const p = this._touchPlayer();
    if (p < 0) return;
    if (e.type === 'count' && e.data > 0) this.play('count', 0.4);
    else if (e.type === 'go') this.play('go', 1);
    else if (e.type === 'blueStrike' && e.data?.target?.isPlayer && e.data.target.playerIndex === p && !e.data.target.finished) this.play('warning', 1);
  }

  /** A menu or touch-control moment ('tap', 'uiMove', 'uiConfirm', 'uiBack'). The menu moments are felt only by a
      player on the touch screen (6.1: never for focus moving on a controller or remote), so callers need not check. */
  ui(kind) {
    if (kind === 'tap') { this.play('tap', 0.5); return; }
    if (primaryInput() !== 'touch') return;
    if (kind === 'uiMove') this.play('uiMove', 0.3);
    else if (kind === 'uiConfirm') this.play('uiConfirm', 0.5);
    else if (kind === 'uiBack') this.play('uiBack', 0.4);
  }

  /** A touch control was pressed: the app's tap effect where it has one, else the browser's own vibration of ms
      (as before). Inside an app nothing when Vibration is off; a browser buzzes as it always did (its Vibration row
      is about controllers, and shows only while one that rumbles is connected). */
  tap(ms) {
    if (shell && !rumbleOn(this.app)) return;
    if (has('haptics')) { this.ui('tap'); return; }
    if (g?.navigator?.vibrate) { try { g.navigator.vibrate(ms); } catch { /* not allowed here */ } }
  }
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

/** Rumble one controller through the app. Returns the app's slot when the app took it; -1 means use the browser's
    own rumble (no 'padRumble', a pad the app does not know or cannot rumble). The numbers are the game's own (6.3). */
export function padRumble(index, id, strong, weak, ms) {
  if (!has('padRumble')) return -1;
  const pad = nativePadFor(index, id);
  if (!pad || !pad.rumble) return -1;
  if (padSlot(now())) notify('pad.rumble', { slot: pad.slot, strong: clamp01(strong), weak: clamp01(weak), ms: Math.max(0, Math.min(5000, Math.round(ms))) });
  return pad.slot;
}

/** Stop one of the app's pads, or all of them (no slot). */
export function padStop(slot) {
  if (!has('padRumble')) return;
  notify('pad.stop', Number.isInteger(slot) ? { slot } : {});
}

/** Can this player feel vibration from the game (for the Vibration option)? The app's haptics, a connected controller
    that can rumble (in the browser or through the app), or, in a browser, a touch device's own vibration. */
export function canVibrate(input) {
  if (has('haptics') || padCanRumble()) return true;
  // inside an app, its 'haptics' is the device's own vibration: a tablet with no vibrator still has navigator.vibrate
  if (shell) return false;
  return !!g?.navigator?.vibrate && (input?.touch?.active || hasTouchScreen());
}

/** Is a connected controller able to rumble right now (in the browser's own way or through the app)? */
export function padCanRumble() {
  for (const [i, gp] of gamepads().entries()) {
    if (!gp) continue;
    if (gp.vibrationActuator?.playEffect) return true;
    if (has('padRumble') && nativePadFor(i, gp.id)?.rumble) return true;
  }
  return false;
}
