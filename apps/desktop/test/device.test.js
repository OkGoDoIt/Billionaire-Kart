'use strict';
/* What device.info says: only what is known, how the run before ended, and device.changed no more than once a second. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Device, Changes, macBattery, windowsModel, linuxVersion, linuxBattery } = require('../device.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-device-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const shipped = { downloaded: false };
let n = 0;
const rig = (o = {}) => new Device({ file: path.join(dir, `exit-${n++}.json`), versions: { running: shipped, visiting: null, checked: null }, send: () => {}, look: async () => ({ model: 'Mac1,1' }), ...o });

test('what the system says becomes the fields, and what it does not say is left out', async () => {
  assert.deepEqual(macBattery("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t84%; charging; 0:36 remaining present: true"), { battery: 0.8, charging: true });
  assert.deepEqual(macBattery(" -InternalBattery-0 (id=1)\t5%; discharging; (no estimate) present: true"), { battery: 0.1, charging: false });
  assert.deepEqual(macBattery("Now drawing from 'AC Power'\n"), {}, 'a Mac without a battery');
  assert.deepEqual(windowsModel('HKEY_LOCAL_MACHINE\\HARDWARE\r\n    SystemManufacturer    REG_SZ    LENOVO\r\n    SystemProductName    REG_SZ    83E1\r\n'), { maker: 'LENOVO', model: '83E1' });
  assert.deepEqual(windowsModel('    SystemProductName    REG_SZ    To Be Filled By O.E.M.\r\n'), { maker: undefined, model: undefined });
  assert.equal(linuxVersion('NAME="SteamOS"\nPRETTY_NAME="SteamOS"\nVERSION_ID=3.7.13\n'), 'SteamOS 3.7.13');
  const power = path.join(dir, 'power');
  for (const [name, f] of [['ACAD', { type: 'Mains' }], ['a-pad', { type: 'Battery', scope: 'Device', capacity: '10', status: 'Discharging' }], ['BAT1', { type: 'Battery', capacity: '67', status: 'Full' }]]) {
    fs.mkdirSync(path.join(power, name), { recursive: true });
    for (const [k, v] of Object.entries(f)) fs.writeFileSync(path.join(power, name, k), v + '\n');
  }
  assert.deepEqual(linuxBattery(power), { battery: 0.7, charging: true }, 'the computer\'s own, not a controller\'s');
  assert.deepEqual(linuxBattery(path.join(dir, 'none')), {});

  const d = rig({ facts: () => ({ refreshHz: null, osVersion: '' }), look: async () => { throw new Error('no'); } });
  const v = await d.info();
  assert.deepEqual(Object.keys(v).sort(), ['arch', 'copy', 'memoryMb'], 'a system that tells nothing still gets an answer');
  const full = await rig({ online: () => false, thermal: () => 'unknown', versions: { running: shipped, visiting: shipped, checked: { result: 'ready', at: 5 } } }).info();
  assert.deepEqual([full.model, full.network, 'thermal' in full, full.copy, full.update], ['Mac1,1', 'none', false, 'kept', { result: 'ready', at: 5 }]);
});

test('the launch ends at the first load, and an impossible one is left out', async () => {
  let t = 10000;
  const d = rig({ startedAt: 9000.4, now: () => t });
  d.loading(); t += 60000; d.loading();
  assert.equal((await d.info()).launchMs, 1000);
  for (const startedAt of [null, 20000, 10000 - 3600000]) { const x = rig({ startedAt, now: () => 10000 }); x.loading(); assert.ok(!('launchMs' in await x.info())); }
});

test('a run is reported to the next one: clean, not clean, or with a page that crashed', async () => {
  const file = path.join(dir, 'exit.json');
  let t = 1000;
  const run = () => rig({ file, now: () => t });
  const a = run();
  assert.ok(!('lastExit' in await a.info()), 'nothing is known of a run before the first');
  a.ended();
  t = 2000; const b = run();
  assert.deepEqual([(await b.info()).lastExit, (await b.info()).lastExit], Array(2).fill({ reason: 'normal', at: 1000 }), 'the same for every page of a launch');
  t = 3000; const c = run();                                    // b never ended
  c.webProcessEnded();                                          // before the page has asked
  assert.deepEqual((await c.info()).lastExit, { reason: 'crash', at: 2000 });
  c.ended();
  const d = run();
  assert.deepEqual((await d.info()).lastExit, { reason: 'web_process', at: 3000 }, 'a clean end does not hide it');
  d.ended(); d.webProcessEnded();
  assert.equal((await run().info()).lastExit.reason, 'normal', 'the page goes with the app');
  fs.writeFileSync(file, '{"reason":"bored","at":1}');
  assert.ok(!('lastExit' in await run().info()));
  const quiet = run(); fs.rmSync(file); quiet.loading(); quiet.ended();
  assert.ok(!fs.existsSync(file), 'a run that was never asked writes nothing');
});

test('device.changed: to a page that asked, when something changed, once a second, and the last state gets through', () => {
  const sent = [], timers = [];
  let t = 5000;
  const c = new Changes(s => sent.push([t, s.thermal]), { now: () => t, later: (fn, ms) => timers.push([t + ms, fn]) });
  const pass = ms => { t += ms; for (const x of timers.splice(0)) if (x[0] <= t) x[1](); else timers.push(x); };
  c.saw({ thermal: 'fair' }); assert.equal(sent.length, 0, 'nobody asked');
  c.page({ thermal: 'fair' });
  c.saw({ thermal: 'fair' }); assert.equal(sent.length, 0, 'nothing changed');
  c.saw({ thermal: 'serious' });
  pass(100); c.saw({ thermal: 'critical' }); pass(100); c.saw({ thermal: 'fair' }); pass(800);
  assert.deepEqual(sent, [[5000, 'serious'], [6000, 'fair']]);
  c.saw({ thermal: 'nominal' }); c.saw({ thermal: 'fair' }); pass(2000);
  assert.equal(sent.length, 2, 'back to what the page knows');
  c.saw({ thermal: 'nominal' }); c.saw({ thermal: 'fair' }); c.page(null); pass(2000);
  assert.deepEqual(sent.slice(2), [[8000, 'nominal']], 'and nothing to a page that has not asked');
});
