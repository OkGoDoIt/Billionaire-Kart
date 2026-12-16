/* Keyboard profile invariants: persisted layouts remain playable after swapping
   keys across two players, adding aliases, or restoring just one layout.
   Then the key a keydown counts as (src/core/input.js keyCodeOf), in a browser and, each in its own process (the
   bridge reads window.BKShell once), inside a desktop app and a TV app: a key with no code counts as the key it
   names everywhere; a code is kept as it is wherever there is a keyboard, so a keypad Enter or keypad arrow can be
   bound; only on a TV does a code the menus do not use fall back to its key name. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const form = process.argv.find(a => a.startsWith('--form='))?.slice(7);
if (form) {
  const events = new EventTarget();
  globalThis.window = globalThis; globalThis.addEventListener = events.addEventListener.bind(events);
  if (form !== 'browser') window.BKShell = { v: 1, platform: form === 'tv' ? 'android' : 'electron', os: 'x', form, caps: [], post() {}, listen() {} };
  const { keyCodeOf } = await import('../src/core/input.js');
  const k = (code, key) => keyCodeOf({ code, key });
  assert.equal(k('', 'ArrowUp'), 'ArrowUp', `${form}: no code, key ArrowUp`);
  assert.equal(k('', 'Enter'), 'Enter', `${form}: no code, key Enter`);
  assert.equal(k('', 'MediaPlayPause'), 'MediaPlayPause', `${form}: no code, key MediaPlayPause`);
  assert.equal(k('', 'x'), '', `${form}: no code, a key with no meaning stays ''`);
  assert.equal(k('KeyW', 'w'), 'KeyW'); assert.equal(k('Enter', 'Enter'), 'Enter'); assert.equal(k('ArrowLeft', 'ArrowLeft'), 'ArrowLeft');
  const keypad = form === 'tv' ? ['Enter', 'ArrowUp', 'ArrowLeft'] : ['NumpadEnter', 'Numpad8', 'Numpad4'];
  assert.deepEqual([k('NumpadEnter', 'Enter'), k('Numpad8', 'ArrowUp'), k('Numpad4', 'ArrowLeft')], keypad, `${form}: keypad Enter and keypad arrows (NumLock off)`);
  assert.equal(k('Select', 'Enter'), form === 'tv' ? 'Enter' : 'Select', `${form}: a code the menus do not use`);
  process.exit(0);
}
const { bindKey, keyboardBindings, resetKeys, setPrinted, keyName } = await import('../src/core/keyboard.js');   // (after the part above, whose processes set up an app first)
const maps = keyboardBindings();
assert.equal(maps.kb.item[0], 'Space');
assert(maps.kb.drift.includes('ShiftRight'));
assert(bindKey(maps, 'kb', 'item', 0, 'KeyI').ok);
assert(bindKey(maps, 'kb1', 'item', 0, 'Period').ok);
assert.deepEqual(maps.kb1.item, ['Period', 'KeyE']);
assert.deepEqual(maps.kb2.item, ['Space', 'Enter']);
assert.equal(maps.kb.item[0], 'KeyI');

const conflict = bindKey(maps, 'kb1', 'brake', 1, 'ArrowLeft');
assert(!conflict.ok);
assert.deepEqual(maps.kb2.left, ['ArrowLeft']);
assert.deepEqual(maps.kb1.brake, ['KeyS']);
assert(bindKey(maps, 'kb1', 'gas', 1, 'Enter').ok);
assert.deepEqual(maps.kb2.item, ['Space']);
assert(!bindKey(maps, 'kb', 'gas', 0, 'Escape').ok);

resetKeys(maps, 'kb1');
assert.deepEqual(maps.kb1, keyboardBindings().kb1);
assert.equal(maps.kb.item[0], 'KeyI');
assert(maps.kb2.item.length);
assert(!maps.kb2.item.includes('Space'));
assert.deepEqual(keyboardBindings(JSON.parse(JSON.stringify(maps))), maps);

const bad = structuredClone(maps);
bad.kb2.item = ['Space']; // corrupt shared save gave this key to both players
const repaired = keyboardBindings(bad);
assert.deepEqual(repaired.kb1, keyboardBindings().kb1);
assert.deepEqual(repaired.kb2, keyboardBindings().kb2);
assert.deepEqual(repaired.kb, maps.kb);
// the names printed on the keys, for the hints: a digit stays a digit, what has no single letter keeps its place's name, and nothing else changes
setPrinted({ KeyW: 'z', KeyQ: 'a', Digit1: '&', Semicolon: 'm', Minus: 'ß', KeyE: 'Dead', Bogus: 'x' });
assert.deepEqual(['KeyW', 'KeyQ', 'Digit1', 'Semicolon', 'Minus', 'KeyE', 'Space'].map(keyName), ['Z', 'A', '1', 'M', 'ß', 'E', 'Space']);
assert.equal(keyName('Bogus'), null); assert(bindKey(keyboardBindings(), 'kb', 'item', 0, 'KeyI').message.endsWith('uses I.'));
setPrinted({}); assert.equal(keyName('KeyW'), 'W');
for (const f of ['browser', 'desktop', 'tv']) {
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--form=' + f], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
}
console.log('keyboard-test: ok');
