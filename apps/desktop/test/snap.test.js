'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { confined } = require('../snap');

test('only the mounted Snap, identified by snapd and unable to update its code, gets the sandbox exception', () => {
  const pkg = { store: 'snap', gameUpdates: false, appUpdates: false, testCopy: false, gameCsp: "default-src 'self'" };
  const env = { SNAP_NAME: 'billionaire-kart', SNAP: '/snap/billionaire-kart/1', SNAP_USER_COMMON: '/home/p/snap/billionaire-kart/common' };
  const runtime = { platform: 'linux', env, execPath: env.SNAP + '/app/billionaire-kart' };
  const yes = () => true;
  assert.equal(confined(pkg, runtime, yes), true);
  assert.equal(confined(pkg, runtime, () => false), false);
  for (const change of [{ store: undefined }, { store: 'steam' }, { gameUpdates: true }, { gameUpdates: undefined },
    { appUpdates: true }, { testCopy: true }, { gameCsp: '' }]) {
    assert.equal(confined({ ...pkg, ...change }, runtime, yes), false);
  }
  for (const change of [{ platform: 'win32' }, { execPath: '/opt/billionaire-kart/billionaire-kart.bin' },
    { env: {} }, { env: { ...env, SNAP_NAME: 'another-app' } }]) {
    assert.equal(confined(pkg, { ...runtime, ...change }, yes), false);
  }
});
