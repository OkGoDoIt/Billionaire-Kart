'use strict';
/* A newer app for Linux: only told of, through app-update.js, from the file the release workflow makes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { attach } = require('../linux-update.js');
const { AppUpdate } = require('../app-update.js');
const { testKit } = require('./kit.js');

test('an enrolled Debian installation leaves application upgrades to APT', () => {
  const kit = testKit(), installers = {};
  attach(kit, { installers, managed: () => true });
  assert.deepEqual(kit.caps, []);
  assert.equal(installers.linux, undefined);
});

test('a Snap never advertises a separate Linux download', () => {
  const kit = testKit({ pkg: { store: 'snap' } }), installers = {};
  attach(kit, { installers, managed: () => false });
  assert.deepEqual(kit.caps, []);
  assert.equal(installers.linux, undefined);
});

test('a newer release is told once, a later page finds it in its fields, and only on Linux', async () => {
  let changed;
  const kit = testKit(), installers = {}; attach(kit, { installers, onUpdate: fn => { changed = fn; } });
  assert.equal(kit.fields.newVersion, null);
  // as .github/workflows/desktop-release.yml writes it
  let feed = { version: '1.0.2', build: 5001, url: 'https://github.com/OkGoDoIt/Billionaire-Kart/releases/download/desktop-v1.0.2/billionaire-kart-linux-amd64.deb', sha256: 'a'.repeat(64), size: 128627068, name: 'billionaire-kart-linux-amd64.deb', pub_date: '2026-12-20T10:00:00Z' };
  const u = new AppUpdate({ feed: 'x', build: 5000, read: async () => {
    if (feed instanceof Error) throw feed;
    return feed;
  }, install: r => installers.linux(r), changed, later: () => {} });
  await u.look(); await u._fetching; await u.look();
  assert.equal(u.state, 'told'); assert.deepEqual(kit.sent, [['app.newVersion', { version: '1.0.2' }]]); assert.equal(kit.fields.newVersion, '1.0.2');
  const active = feed;
  feed = new Error('offline'); await u.look();
  assert.equal(kit.sent.length, 1); assert.equal(kit.fields.newVersion, active.version);
  feed = null; await u.look(); await u.look();
  assert.equal(kit.fields.newVersion, null); assert.equal(kit.sent.length, 2);
  assert.deepEqual(kit.sent[1], ['app.newVersion', { version: null }]);
  feed = active; await u.look(); await u._fetching;
  assert.equal(kit.fields.newVersion, active.version); assert.equal(kit.sent.length, 3);
  feed = { ...feed, build: 5000 }; const same = testKit(), none = {}; attach(same, { installers: none });
  const v = new AppUpdate({ feed: 'x', build: 5000, read: async () => feed, install: r => none.linux(r), later: () => {} });
  assert.equal(await v.look(), 'current'); assert.deepEqual(same.sent, []);
  const mac = testKit({ os: 'macos' }); attach(mac, { installers: none }); assert.deepEqual(mac.caps, []);
});
