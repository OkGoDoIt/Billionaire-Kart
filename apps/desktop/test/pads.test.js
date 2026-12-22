'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { attach, list, hidden, behind } = require('../pads.js');
const { testKit } = require('./kit.js');

const FILE = '[slot 0]\nname=DualSense Wireless Controller\nVID=0x054c\nPID=0x0ce6\ntype=ps5\nhandle=0x1\n\n[slot 1]\r\nname=Steam Deck Controller\r\nVID=0x28de\r\nPID=0x1205\r\ntype=xbox360\r\n[slot 2]\nname=Pro Controller\nVID=1406\nPID=8201\n[slot 9]\nVID=0x054c\nPID=0x0ce6\n[slot 0]\nVID=0x045e\nPID=0x028e\n';

test('what Steam says is behind each of its controllers', () => {
  assert.deepEqual(behind(FILE).map(p => [p.slot, p.name, p.vendor, p.product, p.family]), [
    [0, 'Microsoft X-Box 360 pad 0', '054c', '0ce6', 'ps'], [1, 'Microsoft X-Box 360 pad 1', '28de', '1205', 'deck'], [2, 'Microsoft X-Box 360 pad 2', '057e', '2009', 'nin']]);
  for (const junk of ['', null, 'hello', '[slot x]\nVID=1', '[slot 1]\nVID=lots\n', '{"slot":1}']) assert.deepEqual(behind(junk), [], String(junk));
});

test('which controllers not to count', () => {
  assert.deepEqual(hidden({}), ['28de:11ff']);   // Steam did not start the game: its virtual one is the double
  const steam = { SDL_GAMECONTROLLER_ALLOW_STEAM_VIRTUAL_GAMEPAD: '1', SDL_GAMECONTROLLER_IGNORE_DEVICES: '0x054C/0x0CE6,0x28de/0x1205,0x28de/0x11ff,0x054c/0x0ce6' };
  assert.deepEqual(hidden(steam), ['054c:0ce6', '28de:1205']);
  assert.deepEqual(hidden({ ...steam, SDL_GAMECONTROLLER_ALLOW_STEAM_VIRTUAL_GAMEPAD: 'false' }), ['28de:11ff']);
  assert.deepEqual(list('@/tmp/pads', f => (f === '/tmp/pads' ? '# mine\n0x057e/0x2009\n0x1\n' : '')), ['057e:2009']);
  assert.deepEqual(list('nonsense 12/34'), []);
});

test('the page hears at its start, and again only when Steam changes its mind', () => {
  const kit = testKit(); let file = FILE, look = null;
  attach(kit, { env: { SteamVirtualGamepadInfo: '/f', SDL_GAMECONTROLLER_ALLOW_STEAM_VIRTUAL_GAMEPAD: '1' }, load: () => file, every: fn => { look = fn; return {}; } });
  look(); assert.equal(kit.sent.length, 0);   // no page yet
  kit.page('app.hello'); look();
  assert.equal(kit.sent.length, 1); assert.equal(kit.sent[0][1].pads.length, 3); assert.deepEqual(kit.sent[0][1].hide, []);
  file = ''; look(); look();
  assert.equal(kit.sent.length, 2); assert.deepEqual(kit.sent[1][1].pads, []);
  kit.page('app.hello'); assert.equal(kit.sent.length, 3);   // a new page is told again
});

test('Steam can change the doubled controllers on wake or hot-plug, even without a slot file', () => {
  const powerMonitor = new (require('node:events').EventEmitter)(), kit = testKit({ powerMonitor });
  let ignore = '0x054c/0x0ce6', poll;
  const env = { SDL_GAMECONTROLLER_ALLOW_STEAM_VIRTUAL_GAMEPAD: '1', SDL_GAMECONTROLLER_IGNORE_DEVICES: '@/ignore' };
  attach(kit, { env, load: file => { assert.equal(file, '/ignore'); return ignore; }, every: fn => { poll = fn; return {}; } });
  powerMonitor.emit('resume');
  assert.equal(kit.sent.length, 0);
  kit.page('app.hello');
  assert.deepEqual(kit.sent.at(-1)[1].hide, ['054c:0ce6']);
  ignore = '0x057e/0x2009';
  powerMonitor.emit('resume');
  assert.deepEqual(kit.sent.at(-1)[1].hide, ['057e:2009']);
  poll();
  assert.equal(kit.sent.length, 2);
  ignore = '';
  poll();
  assert.deepEqual(kit.sent.at(-1)[1].hide, []);
  ignore = '0x28de/0x1205';
  poll();
  assert.deepEqual(kit.sent.at(-1)[1].hide, ['28de:1205']);
});
