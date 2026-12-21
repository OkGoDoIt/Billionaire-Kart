'use strict';
/* When the app itself looks for a newer one, and what it takes for one (app-update.js, mac-update.js). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { AppUpdate, release } = require('../app-update.js');
const { menuItem } = require('../mac-update.js');

const file = (build, more) => ({ version: '1.0.1', build, url: 'https://x.example/app.zip', sha256: 'a'.repeat(64), size: 1000, name: 'Billionaire Kart 1.0.1', pub_date: '2026-12-20T00:00:00Z', ...more });
function rig({ answers, install = async () => {}, busy = () => false }) {
  const seen = [], timers = []; let t = 1000;
  const u = new AppUpdate({ feed: 'f', build: 100, busy, now: () => t, later: (fn, ms) => timers.push([fn, ms]), changed: u => seen.push(u.state),
    read: async () => { const a = answers.length > 1 ? answers.shift() : answers[0]; if (a instanceof Error) throw a; return a; }, install });
  return { u, seen, timers, pass: async ms => { t += ms; const fn = timers.shift()[0]; await fn(); }, settled: () => u._fetching };
}

test('only a whole and newer release is one', () => {
  assert.equal(release(file(101)).build, 101);
  for (const bad of [null, [], 'x', file(0), file(1.5), file('101'), file(101, { url: 'http://x.example/app.zip' }), file(101, { url: 'x' }), file(101, { sha256: 'abc' }), file(101, { size: 0 }), file(101, { version: '<b>' })]) assert.equal(release(bad), null, JSON.stringify(bad));
});

test('it is fetched once, and waits for the player to quit', async () => {
  let installs = 0;
  const { u, seen, settled } = rig({ answers: [file(101)], install: async r => { installs++; assert.equal(r.sha256.length, 64); } });
  const two = await Promise.all([u.look(), u.look()]);
  assert.deepEqual(two, ['fetching', 'fetching']);
  await settled();
  assert.equal(await u.look(), 'ready');
  assert.equal(installs, 1);
  assert.deepEqual(seen, ['looking', 'fetching', 'ready']);
});

test('nothing released, the same build, an older one, a broken file, and no connection change nothing', async () => {
  for (const [answer, want] of [[null, 'current'], [file(100), 'current'], [file(99), 'current'], [{ build: 101 }, 'failed'], [new Error('offline'), 'failed']]) {
    const { u } = rig({ answers: [answer], install: () => assert.fail('installed') });
    assert.equal(await u.look(), want);
    assert.equal(u.state, 'idle');
  }
});

test('it looks after launch and once a day, waits for a race to end, and tries again when an answer or an install failed', async () => {
  let racing = true, tries = 0;
  const { u, timers, pass, settled } = rig({ answers: [new Error('offline'), file(100), file(101)], busy: () => racing, install: async () => { if (!tries++) throw new Error('disk full'); } });
  u.start();
  assert.equal(timers.length, 1);
  await pass(20000); assert.equal(u.due, 0, 'not during a race');
  racing = false;
  await pass(600000); assert.equal(u.due, 0, 'no answer: again in ten minutes');
  await pass(600000); const due = u.due; assert.ok(due > 0);
  await pass(600000); assert.equal(u.due, due, 'a day goes by first');
  await pass(24 * 3600000); await settled(); assert.equal(u.state, 'idle', 'not installed');
  await pass(600000); assert.equal(tries, 1);
  await pass(24 * 3600000); await settled(); assert.equal(u.state, 'ready');
  const left = timers.length; await pass(600000); assert.equal(timers.length, left - 1, 'nothing more to look for');
});

test('where nothing can be installed, each new version is told of once', async () => {
  const told = [];
  const { u, settled } = rig({ answers: [file(101), file(101), new Error('offline'), file(102), file(100)], install: async r => { told.push(r.build); return 'told'; } });
  const states = [];
  for (let i = 0; i < 5; i++) { const r = await u.look(); await settled(); states.push(r + ':' + u.state); }
  assert.deepEqual(told, [101, 102]);
  assert.deepEqual(states, ['fetching:told', 'told:told', 'failed:told', 'fetching:told', 'current:idle']);
});

test('the menu item follows, and never restarts a race', () => {
  assert.deepEqual([menuItem('idle').enabled, menuItem('looking').enabled, menuItem('fetching').enabled, menuItem('ready', false).enabled, menuItem('ready', true).enabled], [true, false, false, true, false]);
});

test('Windows chooses by running architecture and refuses a mixed or mislabeled feed', async () => {
  const { feedName } = require('../app-update');
  const { installerFiles } = await import('../scripts/installer.mjs');
  const legacy = file(101, { url: 'https://x.example/Billionaire-Kart-Setup.exe' });
  assert.ok(release(legacy, 'x64'));
  assert.equal(release(legacy, 'arm64'), null);
  for (const arch of ['x64', 'arm64']) {
    const { name, feed } = installerFiles(arch);
    assert.equal(feedName('windows', arch), feed);
    const other = arch === 'arm64' ? 'x64' : 'arm64';
    const candidate = file(101, { arch, url: 'https://x.example/' + name });
    assert.ok(release(candidate, arch));
    for (const bad of [candidate, { ...candidate, arch: other }, { ...candidate, url: 'https://x.example/' + installerFiles(other).name }]) {
      const u = new AppUpdate({ feed, build: 100, windowsArch: other, read: async () => bad, install: () => assert.fail('wrong architecture') });
      assert.equal(await u.look(), 'failed');
    }
  }
  for (const url of ['file://localhost/a', 'ftp://localhost/a', 'https://user:pass@example.org/a']) assert.equal(release(file(101, { url })), null);
  assert.equal(feedName('macos', 'arm64'), 'mac.json');
  assert.equal(feedName('linux', 'arm64'), 'linux.json');
});

test('the direct Windows updater requires two trusted timestamps and the same publisher', async () => {
  const { verifyUpdate } = require('../windows-trust');
  const expected = { version: '1.0.0.123', name: 'Billionaire-Kart-Setup.exe' };
  const signed = { ...expected, valid: true, timestamped: true, publisher: 'CN=Game Studio' };
  const check = (a, b) => verifyUpdate('app.exe', 'setup.exe', expected, async () => [a, b]);
  const finalFeed = helper => verifyUpdate('app.exe', 'setup.exe', { ...expected, helper: 'bkwin.node' },
    async (app, setup, path) => { assert.equal(path, 'bkwin.node'); return [signed, signed, helper]; });
  await finalFeed(signed);
  assert.equal((await check({ ...signed, version: '1.0.0.122' }, signed)).publisher, signed.publisher);
  for (const change of [{ name: 'Billionaire-Kart-Setup-arm64.exe' }, { version: '1.0.0.121' }])
    await assert.rejects(check(signed, { ...signed, ...change }), /version or architecture/);
  for (const bad of [undefined, { valid: false }, { timestamped: false }, { publisher: '' }, { publisher: 'CN=Another' }]) {
    const other = bad && { ...signed, ...bad };
    await assert.rejects(check(signed, other));
    await assert.rejects(check(other, signed));
    await assert.rejects(finalFeed(other));
  }
  if (process.platform === 'win32') {
    // Also exercise the actual OS command and result parsing on each Windows runner.
    await assert.rejects(verifyUpdate(process.execPath, __filename, expected), /valid, timestamped Windows signatures/);
  }
});
