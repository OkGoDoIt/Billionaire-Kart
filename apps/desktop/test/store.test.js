'use strict';
/* The save store: compare-and-set, one file per key written whole, unreadable files absent, limits, location. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SaveStore, saveDir, fileOf, MAX_KEYS } = require('../store.js');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-store-'));
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
let n = 0;
const tmp = () => fs.mkdtempSync(path.join(ROOT, `${n++}-`));
const MAIN = 'billionaire-kart-v2', GHOST = 'billionaire-kart-v2:ghost:silicon-valley:150';

test('a first write needs no base and lands in its own file', () => {
  const dir = tmp(), s = new SaveStore(dir);
  assert.deepEqual(s.set({ key: MAIN, value: '{"a":1}', at: 1000, base: 0 }), { ok: true });
  assert.equal(fileOf(GHOST), 'billionaire-kart-v2~ghost~silicon-valley~150.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'billionaire-kart-v2.json'), 'utf8')), { at: 1000, v: '{"a":1}' });
  assert.deepEqual(fs.readdirSync(dir), ['billionaire-kart-v2.json']);   // no temp file left behind
});

test('a key the shell does not hold takes any base (its native file was lost), and later writes chain on it', () => {
  const s = new SaveStore(tmp());
  assert.deepEqual(s.set({ key: MAIN, value: 'from the page', at: 20000, base: 12345 }), { ok: true });
  assert.equal(s.set({ key: MAIN, value: 'stale', at: 21000, base: 12345 }).ok, false);
  assert.equal(s.set({ key: MAIN, value: 'next', at: 21000, base: 20000 }).ok, true);
  assert.deepEqual(s.get(MAIN), { v: 'next', at: 21000 });
});

test('writes chain on the stamp they last saw; a stale base is refused with the stored value', () => {
  const s = new SaveStore(tmp());
  assert.equal(s.set({ key: MAIN, value: 'one', at: 1000, base: 0 }).ok, true);
  assert.equal(s.set({ key: MAIN, value: 'two', at: 2000, base: 1000 }).ok, true);
  assert.deepEqual(s.set({ key: MAIN, value: 'old', at: 3000, base: 1000 }), { ok: false, conflict: { key: MAIN, value: 'two', at: 2000 } });
  assert.deepEqual(s.set({ key: MAIN, value: 'blind', at: 3000, base: 0 }), { ok: false, conflict: { key: MAIN, value: 'two', at: 2000 } });
  assert.deepEqual(s.get(MAIN), { v: 'two', at: 2000 });
});

test('the save survives a restart and comes back in the snapshot', () => {
  const dir = tmp();
  new SaveStore(dir).set({ key: GHOST, value: '{"time":61.2}', at: 5, base: 0 });
  const again = new SaveStore(dir);
  assert.deepEqual(again.snapshot(), { [GHOST]: { v: '{"time":61.2}', at: 5 } });
});

test('an unreadable or foreign file counts as absent', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'billionaire-kart-v2.json'), '{"at":1,"v":');   // torn
  fs.writeFileSync(path.join(dir, 'other.json'), '{"at":1,"v":"x"}');               // not a save key
  fs.writeFileSync(path.join(dir, 'billionaire-kart-v2~x.json'), '{"at":"1","v":"x"}');   // wrong types
  const s = new SaveStore(dir);
  assert.deepEqual(s.snapshot(), {});
  assert.equal(s.set({ key: MAIN, value: 'fresh', at: 9, base: 0 }).ok, true);
});

test('keys, values, and stamps outside the contract are refused', () => {
  const s = new SaveStore(tmp());
  for (const key of ['bk-install', 'billionaire-kart-v2:', 'billionaire-kart-v2:../x', 'billionaire-kart-v3', 'billionaire-kart-v2:' + 'a'.repeat(121), 7])
    assert.equal(s.set({ key, value: 'x', at: 1, base: 0 }).error, 'key', String(key));
  assert.equal(s.set({ key: MAIN, value: null, at: 1, base: 0 }).error, 'value');
  assert.equal(s.set({ key: MAIN, value: 'x', at: 0, base: 0 }).error, 'stamp');
  assert.equal(s.set({ key: MAIN, value: 'x', at: 1, base: -1 }).error, 'stamp');
  assert.equal(s.set({ key: MAIN, value: 'x', at: NaN, base: 0 }).error, 'stamp');
  assert.deepEqual(s.snapshot(), {});
});

test('at most 64 keys and 20 MB in total', () => {
  const s = new SaveStore(tmp());
  for (let i = 0; i < MAX_KEYS; i++) assert.equal(s.set({ key: `billionaire-kart-v2:k${i}`, value: 'x', at: 1, base: 0 }).ok, true);
  assert.equal(s.set({ key: 'billionaire-kart-v2:one-more', value: 'x', at: 1, base: 0 }).error, 'keys');
  assert.equal(s.set({ key: 'billionaire-kart-v2:k0', value: 'y', at: 2, base: 1 }).ok, true);   // replacing is fine
  const big = new SaveStore(tmp()), mb = 'x'.repeat(2.4 * 1024 * 1024);
  let i = 0;
  while (big.set({ key: `billionaire-kart-v2:g${i}`, value: mb, at: 1, base: 0 }).ok) i++;
  assert.equal(i, 8);   // the ninth 2.4 MB ghost would pass 20 MB
});

test('the save folder per system', () => {
  // saveDir joins with the running system's separator, so the expected folders are joined the same way
  const j = (...p) => path.join(...p);
  assert.equal(saveDir({ platform: 'darwin', home: '/Users/p', appData: '/Users/p/Library/Application Support' }), j('/Users/p/Library/Application Support', 'Billionaire Kart', 'save'));
  assert.equal(saveDir({ platform: 'win32', home: 'C:\\Users\\p', appData: '/AppData/Roaming' }), j('/AppData/Roaming', 'Billionaire Kart', 'save'));
  assert.equal(saveDir({ platform: 'linux', home: '/home/p', appData: '/home/p/.config' }), j('/home/p', '.local', 'share', 'billionaire-kart', 'save'));
  assert.equal(saveDir({ platform: 'linux', env: { XDG_DATA_HOME: '/data' }, home: '/home/p', appData: '/home/p/.config' }), j('/data', 'billionaire-kart', 'save'));
  assert.equal(saveDir({ platform: 'linux', env: { XDG_DATA_HOME: 'relative' }, home: '/home/p', appData: '/x' }), j('/home/p', '.local', 'share', 'billionaire-kart', 'save'));
  assert.equal(saveDir({ platform: 'darwin', home: '/h', appData: '/a', userDataOverride: '/tmp/p2' }), j('/tmp/p2', 'save'));
});
