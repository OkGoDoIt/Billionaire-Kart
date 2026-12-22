'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { confined } = require('../snap');

test('a Snap shares localized launcher actions without changing links', async t => {
  const { prepare } = await import('../linux/snap.mjs');
  const fs = require('node:fs'), path = require('node:path');
  const out = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'bk-snap-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const dir = path.join(out, 'app');
  fs.mkdirSync(path.join(dir, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'resources', 'icon.png'), '');
  prepare({ dir, out, arch: 'x64', pkg: { version: '1', buildNumber: 2 } });
  const entry = fs.readFileSync(path.join(out, 'snap/gui/billionaire-kart.desktop'), 'utf8');
  assert.match(entry, /^Comment\[zh_TW\]=.+$/m);
  assert.match(entry, /^Name\[ar\]=.+$/m);
  assert.match(entry, /^Exec=billionaire-kart "bkart:\/\/open\/\?go=quick"$/m);
});

test('a Snap can fetch multiplayer data but only run scripts shipped with the game', async () => {
  const { gameCsp } = await import('../linux/snap.mjs');
  const csp = gameCsp('<script>boot()</script><script src="https://example.com/remote.js"></script>');
  const rule = name => csp.split('; ').find(line => line.startsWith(name + ' ')).split(' ').slice(1);
  const boot = require('node:crypto').createHash('sha256').update('boot()').digest('base64');
  assert.deepEqual(rule('script-src'), ["'self'", "'unsafe-hashes'", "'sha256-" + boot + "'"]);
  assert.deepEqual(rule('frame-src'), ["'none'"]);
  assert.deepEqual(rule('connect-src').filter(x => !["'self'", 'blob:'].includes(x)),
    ['https://billionaire-kart.okgodoit.com', 'wss://billionaire-kart.okgodoit.com']);
});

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
