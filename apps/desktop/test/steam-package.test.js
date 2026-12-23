'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('Steam uses the selected edition’s track names without splitting leaderboard scores', async () => {
  const { boardsFor } = await import('../steam/lists.mjs');
  const original = boardsFor('original'), store = boardsFor('store');
  assert.deepEqual(store.map(b => b.api), original.map(b => b.api));
  assert.ok(original.some(b => b.name === 'Apple Park'));
  assert.equal(store.find(b => b.api === 'TT150_CUPERTINO').name, 'Cupertino Circuit');
  assert.equal(store.find(b => b.api === 'TT150_COWORKING').name, 'WeWere Memorial');
  assert.throws(() => boardsFor('unknown'), /original or store/);
});

test('a package for Steam is made only with its number and Valve’s library', async () => {
  const { steamPackage } = await import('../scripts/steam.mjs');
  const sdk = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-sdk-')), env = { BK_STEAM_SDK: sdk, BK_STEAM_APP_ID: '480' }, linux = { platform: 'linux', arch: 'x64' };
  try {
    assert.throws(() => steamPackage(linux, { BK_STEAM_SDK: sdk }), /BK_STEAM_APP_ID/);
    assert.throws(() => steamPackage(linux, env), /owner downloads/);
    fs.mkdirSync(path.join(sdk, 'redistributable_bin/linux64'), { recursive: true }); fs.writeFileSync(path.join(sdk, 'redistributable_bin/linux64/libsteam_api.so'), '');
    // Steam updates the game, so the app never does, with the original names or the altered ones
    for (const edition of [{}, { BK_EDITION: 'store' }]) assert.deepEqual(steamPackage(linux, { ...env, ...edition }).fields, { store: 'steam', steamAppId: 480, gameUpdates: false, appUpdates: false });
    assert.throws(() => steamPackage({ platform: 'darwin', arch: 'universal' }, env), /no package for Steam/);
  } finally { fs.rmSync(sdk, { recursive: true, force: true }); }
});
