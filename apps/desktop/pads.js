'use strict';
/* Controllers under Steam. Steam Input gives a game a virtual Xbox controller (28de:11ff) for each real one, and tells the game
   through its environment which to leave alone. SDL games obey; Chromium reads none of it, so here it is read for the page:
     pads.changed { pads: [{ slot, name, vendor, product, rumble, family }], hide: ['054c:0ce6', …] }
   `pads` says what is really behind each virtual one, for the names of its buttons. `hide` is what not to count, and the page
   decides with what is plugged in: a real one only while a virtual one is there, and the virtual one only beside a real one.
   The rules are SDL's (SDL_gamepad.c, SDL_steam_virtual_gamepad.c). Valve describes neither the variables nor the file, so whatever
   cannot be read leaves things as they were. Plain Node, unit-tested. */
const fs = require('node:fs');

const VIRTUAL = '28de:11ff', LOOK_MS = 3000, SLOTS = 8, MAX_FILE = 64 * 1024;
const FAMILY = { ps3: 'ps', ps4: 'ps', ps5: 'ps', xbox360: 'xb', xboxone: 'xb', switchpro: 'nin', joyconleft: 'nin', joyconright: 'nin', joyconpair: 'nin' };
const MAKER = { '28de': 'deck', '054c': 'ps', '057e': 'nin', '045e': 'xb' };   // Valve's own come first: a Deck, or a Steam Controller
const hex = n => n.toString(16).padStart(4, '0');

/** A small text file, or ''. */
function read(file) {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() && stat.size <= MAX_FILE ? fs.readFileSync(file, 'utf8') : '';
  } catch { return ''; }
}

/** The controllers in a list such as "0x054c/0x0ce6,0x28de/0x1205", or in the file that "@/path" names. */
function list(value, load = read) {
  const text = String(value || ''), n = [...(text[0] === '@' ? load(text.slice(1)) : text).matchAll(/0x([0-9a-f]{1,4})\b/gi)].map(m => hex(parseInt(m[1], 16)));
  return [...new Set(Array.from({ length: n.length >> 1 }, (_, i) => `${n[2 * i]}:${n[2 * i + 1]}`))];
}

/** What not to count. Where Steam does not offer its virtual one to this game (it runs beside Steam), that one; else the real
    ones that Steam names. (SDL's other form, "all but these", names nothing to hide and is left alone.) */
const virtualAllowed = env => !/^(0.*|false)?$/i.test(env.SDL_GAMECONTROLLER_ALLOW_STEAM_VIRTUAL_GAMEPAD || '');
function hidden(env, load = read) {
  if (!virtualAllowed(env)) return [VIRTUAL];
  return list(env.SDL_GAMECONTROLLER_IGNORE_DEVICES, load).filter(id => id !== VIRTUAL);
}

/** Steam's file: "[slot 0]", then name=, VID=, PID=, and type= lines. The first word on a slot counts. */
function behind(text) {
  const slots = new Map();
  let now = null;
  for (const line of String(text || '').split(/[\r\n\0]+/)) {
    const slot = /^\[slot (\d+)/.exec(line), pair = /^(\w+)=(.*)$/.exec(line);
    if (slot) { now = +slot[1] < SLOTS && !slots.has(+slot[1]) ? {} : null; if (now) slots.set(+slot[1], now); }
    else if (pair && now) now[pair[1]] = pair[2].trim();
  }
  const id = v => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 65536 ? hex(n) : null; };
  return [...slots].map(([slot, s]) => {
    const vendor = id(s.VID), product = id(s.PID);
    return { slot, vendor, product, family: (vendor === '28de' && MAKER[vendor]) || FAMILY[s.type] || MAKER[vendor] || 'other' };
  }).filter(p => p.vendor || p.family !== 'other').sort((a, b) => a.slot - b.slot)
    // the virtual one's own name, which ends in its slot: how the page finds it. What is behind it rumbles as a browser does it.
    .map(p => ({ slot: p.slot, name: `Microsoft X-Box 360 pad ${p.slot}`, vendor: p.vendor, product: p.product, rumble: false, family: p.family }));
}

function attach(kit, { env = process.env, load = read, every = setInterval } = {}) {
  const file = env.SteamVirtualGamepadInfo;
  // The slots and SDL's @file are independent. A controller can change while the Deck is asleep.
  const changingList = virtualAllowed(env) && env.SDL_GAMECONTROLLER_IGNORE_DEVICES?.startsWith('@');
  const fixed = changingList ? null : hidden(env, load);
  let told = null;
  const tell = again => {
    const now = { pads: file ? behind(load(file)) : [], hide: fixed ?? hidden(env, load) }, text = JSON.stringify(now);
    if (text === told && !again) return;
    told = text;
    kit.send('pads.changed', now);
  };
  kit.on('app.hello', () => tell(true));
  if (file || changingList) {
    const refresh = () => { if (told !== null) tell(false); };
    kit.powerMonitor?.on('resume', refresh);
    every(refresh, LOOK_MS).unref?.();
  }
}

module.exports = { attach, list, hidden, behind };
