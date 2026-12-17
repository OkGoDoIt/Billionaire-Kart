'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('a package for Steam is made only with its number and Valve’s library', async () => {
  const { steamPackage } = await import('../scripts/steam.mjs');
  const sdk = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-sdk-')), env = { BK_STEAM_SDK: sdk, BK_STEAM_APP_ID: '480' }, linux = { platform: 'linux', arch: 'x64' };
  try {
    assert.throws(() => steamPackage(linux, { BK_STEAM_SDK: sdk }), /BK_STEAM_APP_ID/);
    assert.throws(() => steamPackage(linux, env), /owner downloads/);
    fs.mkdirSync(path.join(sdk, 'redistributable_bin/linux64'), { recursive: true }); fs.writeFileSync(path.join(sdk, 'redistributable_bin/linux64/libsteam_api.so'), '');
    assert.deepEqual(steamPackage(linux, env).fields, { store: 'steam', steamAppId: 480 });
    assert.throws(() => steamPackage({ platform: 'darwin', arch: 'universal' }, env), /no package for Steam/);
  } finally { fs.rmSync(sdk, { recursive: true, force: true }); }
});
