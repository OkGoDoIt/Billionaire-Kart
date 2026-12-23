'use strict';
/* When the app itself looks for a newer one, and what it takes for one (app-update.js, mac-update.js). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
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

test('a release is read only from a safe address', () => {
  for (const url of ['file://localhost/a', 'ftp://localhost/a', 'https://user:pass@example.org/a']) assert.equal(release(file(101, { url })), null);
});

test('only a copy that the Windows installer put there updates itself, and no copy from a store', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-app-')), exe = path.join(dir, 'Billionaire Kart.exe'), app = require('../app-update.js');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const caps = appUpdates => { const kit = { os: 'windows', dev: false, env: {}, caps: [], log() {}, pkg: { appUpdates, buildNumber: '5' } }; app.attach(kit, exe); return kit.caps; };
  assert.deepEqual(caps(true), [], 'a folder is not the installer’s to replace');
  fs.writeFileSync(path.join(dir, 'unins000.exe'), '');
  assert.deepEqual(caps(false), [], 'Steam and the Microsoft Store do it themselves');
  assert.deepEqual(caps(true), ['appUpdates']);
  assert.equal(app.update.feed, require('../win-update.js').RECORD);
});
