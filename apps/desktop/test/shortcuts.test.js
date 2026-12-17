'use strict';
/* Shift never brings up the Sticky Keys question in a race, and the player's own settings always come back. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ShortcutKeys } = require('../shortcuts.js');

const USUAL = { sticky: 510, toggle: 62, filter: 126 };       // Windows as it comes: the shortcuts on, the features off
const QUIET = { sticky: 510 & ~12, toggle: 62 & ~12, filter: 126 & ~12 };
function pc(keys = USUAL) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bk-keys-')), 'shortcut-keys.json');
  const w = { keys: { ...keys }, file, refuse: false, helper: { getKeys: () => ({ ...w.keys }), setKeys: k => !w.refuse && !!Object.assign(w.keys, k) } };
  w.start = () => new ShortcutKeys({ helper: w.helper, file });
  return w;
}

test('off in a race that has the keyboard, and back by every way out', () => {
  for (const out of [k => k.focus(false), k => k.race(false), k => k.end()]) {
    const w = pc(), k = w.start();
    k.focus(true); assert.deepEqual(w.keys, USUAL, 'not in the menus');
    k.race(true); assert.deepEqual(w.keys, QUIET);
    k.race(true);
    assert.deepEqual(JSON.parse(fs.readFileSync(w.file, 'utf8')), USUAL);
    out(k);
    assert.deepEqual(w.keys, USUAL); assert.ok(!fs.existsSync(w.file));
  }
  const w = pc(), k = w.start();
  k.race(true); assert.deepEqual(w.keys, USUAL, 'not behind another window');
});

test('a run that was killed: the next one puts them back first', () => {
  const w = pc(); let k = w.start();
  k.focus(true); k.race(true);
  k = w.start();
  assert.deepEqual(w.keys, USUAL); assert.ok(!fs.existsSync(w.file));
  k.focus(true); k.race(true); assert.deepEqual(w.keys, QUIET);
});

test('what the player uses, or has turned off, stays as it is', () => {
  const w = pc({ ...USUAL, sticky: 511, toggle: 50 }), k = w.start();
  k.focus(true); k.race(true);
  assert.deepEqual(w.keys, { sticky: 511, toggle: 50, filter: QUIET.filter });
  k.end(); assert.deepEqual(w.keys, { sticky: 511, toggle: 50, filter: USUAL.filter });
});

test('nothing is changed that could not be put back, and a refusal is tried again', () => {
  const w = pc(), k = new ShortcutKeys({ helper: w.helper, file: path.join(w.file, 'no', 'such') });
  k.focus(true); k.race(true); assert.deepEqual(w.keys, USUAL);
  const r = pc(), q = r.start();
  q.focus(true); q.race(true); r.refuse = true; q.end();
  assert.ok(fs.existsSync(r.file));
  r.refuse = false; q.end(); assert.deepEqual(r.keys, USUAL);
  fs.writeFileSync(r.file, '{"sticky":"x","other":3}'); r.start();
  assert.deepEqual(r.keys, USUAL);
});
