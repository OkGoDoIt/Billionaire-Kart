'use strict';
/* A newer app for Linux: only told of, through app-update.js, from the file the release workflow makes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { attach } = require('../linux-update.js');
const { AppUpdate } = require('../app-update.js');
const { testKit } = require('./kit.js');

test('a newer release is told once, a later page finds it in its fields, and only on Linux', async () => {
  const kit = testKit(), installers = {}; attach(kit, { installers });
  assert.equal(kit.fields.newVersion, null);
  // as .github/workflows/desktop-release.yml writes it
  let feed = { version: '1.0.2', build: 5001, url: 'https://github.com/OkGoDoIt/Billionaire-Kart/releases/download/desktop-v1.0.2/billionaire-kart-linux-amd64.deb', sha256: 'a'.repeat(64), size: 128627068, name: 'billionaire-kart-linux-amd64.deb', pub_date: '2026-12-20T10:00:00Z' };
  const u = new AppUpdate({ feed: 'x', build: 5000, read: async () => feed, install: r => installers.linux(r), later: () => {} });
  await u.look(); await u._fetching; await u.look();
  assert.equal(u.state, 'told'); assert.deepEqual(kit.sent, [['app.newVersion', { version: '1.0.2' }]]); assert.equal(kit.fields.newVersion, '1.0.2');
  feed = { ...feed, build: 5000 }; const same = testKit(), none = {}; attach(same, { installers: none });
  const v = new AppUpdate({ feed: 'x', build: 5000, read: async () => feed, install: r => none.linux(r), later: () => {} });
  assert.equal(await v.look(), 'current'); assert.deepEqual(same.sent, []);
  const mac = testKit({ os: 'macos' }); attach(mac, { installers: none }); assert.deepEqual(mac.caps, []);
});
