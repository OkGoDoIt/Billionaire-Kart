'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { attach, macSaver, linuxThermal } = require('../power.js');
const { testKit } = require('./kit.js');

const settle = () => new Promise(done => setImmediate(done));
function desktop(t, os, extra = {}) {
  const win = Object.assign(new EventEmitter(), { isDestroyed: () => false, isFocused: () => true });
  const kit = testKit({ os, win, powerMonitor: new EventEmitter(), ...extra });
  t.after(() => { for (const fn of kit.quit) fn(); });
  return kit;
}

test('macOS sends only the active mode and known heat levels without asking about statistics', async t => {
  assert.equal(macSaver(' lowpowermode  1\n'), true);
  assert.equal(macSaver(' powermode  2\n'), false);
  assert.equal(macSaver(' lowpowermode  0\n'), false);
  assert.equal(macSaver(' Power Source: Battery\n'), undefined);
  let change, mode = false, heat = 'fair';
  const kit = desktop(t, 'macos', { systemPreferences: {
    subscribeLocalNotification: (_, fn) => { change = fn; return 4; },
    unsubscribeLocalNotification: id => assert.equal(id, 4),
  } });
  kit.powerMonitor.getCurrentThermalState = () => heat;
  attach(kit, { mac: async () => mode });
  await settle();
  assert.ok(kit.caps.includes('power'));
  const current = () => kit.page('device.now').said.ok;
  assert.deepEqual(current(), { thermal: 'fair', lowPower: false });
  const n = kit.sent.length;
  kit.powerMonitor.emit('on-battery'); kit.powerMonitor.emit('speed-limit-change', { limit: 40 });
  kit.powerMonitor.emit('thermal-state-change', { state: 'unknown' }); await settle();
  assert.equal(kit.sent.length, n);
  heat = 'serious'; kit.powerMonitor.emit('thermal-state-change', { state: heat });
  assert.equal(current().thermal, heat);
  const beforeWake = kit.sent.length;
  heat = 'nominal'; mode = true;
  kit.powerMonitor.emit('resume'); await settle();
  assert.deepEqual(kit.sent.slice(beforeWake), [['device.power', { thermal: 'nominal', lowPower: true }]]);
  heat = 'serious'; change(); await settle();
  assert.deepEqual(current(), { thermal: 'serious', lowPower: true });
  heat = 'nominal'; mode = false; kit.powerMonitor.emit('resume'); await settle();
  assert.deepEqual(current(), { thermal: 'nominal', lowPower: false });
  assert.ok(kit.sent.every(([name]) => name === 'device.power'));
});

test('Windows Energy Saver can be on while plugged in, and does not follow the charge level', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const without = desktop(t, 'windows'); attach(without);
  assert.ok(!without.caps.includes('power'));
  let mode = true;
  const kit = desktop(t, 'windows', { helper: { energySaver: () => mode } });
  attach(kit); kit.powerMonitor.emit('on-ac');
  assert.deepEqual(kit.page('device.now').said.ok, { lowPower: true });
  mode = false; t.mock.timers.tick(2000);
  kit.powerMonitor.emit('on-battery');
  assert.deepEqual(kit.sent, [['device.power', { lowPower: true }], ['device.power', { lowPower: false }]]);
});

test('Linux uses the active power profile and system hot and critical trips, ignoring fans and unavailable sensors', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-heat-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'thermal_zone2');
  fs.mkdirSync(dir);
  const put = (field, value) => fs.writeFileSync(path.join(dir, field), String(value));
  const point = (n, type, temp) => { put('trip_point_' + n + '_type', type); put('trip_point_' + n + '_temp', temp); };
  point(0, 'passive', 55000); point(1, 'hot', 85000); point(2, 'critical', 97000);
  const sample = await linuxThermal(root);
  assert.equal(await sample(), undefined);
  put('temp', 70000); assert.equal(await sample(), 'nominal');
  put('temp', 85000); assert.equal(await sample(), 'serious');
  put('temp', 99000); assert.equal(await sample(), 'critical');
  put('temp', 68000); assert.equal(await sample(), 'nominal');
  const kit = desktop(t, 'linux');
  let detected = true;
  attach(kit, { linux: async () => detected || undefined, sensors: async () => detected ? () => 'serious' : () => undefined });
  await settle();
  assert.deepEqual(kit.page('device.now').said.ok, { thermal: 'serious', lowPower: true });
  detected = false;
  const beforeWake = kit.sent.length;
  kit.powerMonitor.emit('resume');
  await settle();
  assert.equal(kit.sent.length, beforeWake + 1);
  assert.deepEqual(kit.page('device.now').said.ok, { thermal: 'nominal', lowPower: false });
  detected = true;
  kit.powerMonitor.emit('resume');
  await settle();
  assert.deepEqual(kit.page('device.now').said.ok, { thermal: 'serious', lowPower: true });
});
