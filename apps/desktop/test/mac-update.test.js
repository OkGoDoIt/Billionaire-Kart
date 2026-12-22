'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { install, attach } = require('../mac-update');
const { testKit } = require('./kit');
const { prepareMacProfile } = require('../mac-profile');

test('signed Mac isolates encrypted browser data without moving saves or changing the launched name', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-profile-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const paths = { userData: dir, sessionData: dir };
  let name = 'Billionaire Kart';
  const app = Object.assign(new EventEmitter(), {
    isPackaged: true,
    getName: () => name, setName: value => { name = value; },
    getPath: key => paths[key], setPath: (key, value) => { paths[key] = value; },
  });
  const release = { appUpdates: true, testCopy: false };
  for (const pkg of [{}, { ...release, store: 'steam' }, { ...release, testCopy: true }])
    assert.equal(prepareMacProfile(app, pkg), false);
  assert.equal(paths.sessionData, dir);
  assert.equal(name, 'Billionaire Kart');
  fs.writeFileSync(path.join(dir, 'Cookies'), 'legacy');
  for (let run = 0; run < 2; run++) {
    assert.equal(prepareMacProfile(app, release), true);
    assert.equal(name, 'com.okgodoit.billionairekart.desktop');
    app.emit('will-finish-launching');
    assert.equal(name, 'Billionaire Kart');
    assert.equal(paths.userData, dir);
    assert.equal(paths.sessionData, path.join(dir, 'Mac Browser'));
    assert(fs.statSync(paths.sessionData).isDirectory());
    assert(!fs.existsSync(path.join(paths.sessionData, 'Cookies')));
    assert.equal(fs.readFileSync(path.join(dir, 'Cookies'), 'utf8'), 'legacy');
  }
});

test('direct Mac validation rejects a beta, another team, a stale feed, and a replaced archive', async t => {
  const { checkFeed, checkSigner } = await import('../scripts/check-mac-release.mjs');
  const signature = 'Authority=Developer ID Application: Example\nTeamIdentifier=R73F7TNT65\nTimestamp=Dec 20, 2026';
  checkSigner(signature);
  for (const invalid of ['Signature=adhoc', signature.replace('Developer ID Application: Example', 'TestFlight Beta Distribution'),
    signature.replace('R73F7TNT65', 'MISMATCHED'), signature.replace('Timestamp=', 'Signed Time=')])
    assert.throws(() => checkSigner(invalid), /Developer ID/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-feed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const name = 'Billionaire-Kart-1.0.0-2345.zip', zip = path.join(dir, name), data = Buffer.from('sample');
  const feed = { version: '1.0.0', build: 2345, url: 'https://example.com/' + name, size: data.length, sha256: createHash('sha256').update(data).digest('hex') };
  const write = more => fs.writeFileSync(path.join(dir, 'mac.json'), JSON.stringify({ ...feed, ...more }));
  write({ url: 'https://example.com/other.zip' });
  await assert.rejects(checkFeed(dir), /Expected an HTTPS URL/);
  write();
  fs.writeFileSync(zip, data);
  await assert.rejects(checkFeed(dir), /matching DMG/);
  const disk = zip.replace(/\.zip$/, '.dmg');
  feed.dmg = { url: feed.url.replace(/\.zip$/, '.dmg'), size: data.length, sha256: feed.sha256 };
  write();
  fs.writeFileSync(disk, 'SAMPLE');
  await assert.rejects(checkFeed(dir), /DMG digest/);
  fs.writeFileSync(disk, data);
  assert.equal((await checkFeed(dir, 2344)).zip, zip);
  await assert.rejects(checkFeed(dir, 2345), /higher/);
  fs.writeFileSync(zip, 'x');
  await assert.rejects(checkFeed(dir), /size/);
  fs.writeFileSync(zip, 'SAMPLE');
  await assert.rejects(checkFeed(dir), /digest/);
});

test('Mac update retries preserve other listeners and a queued restart cannot interrupt a race', async () => {
  const autoUpdater = new EventEmitter(), events = [], feed = 'https://example.org/mac.json';
  const kit = testKit({ windowControl: { setUpdateItem(item) { this.item = item; } } });
  const update = { state: 'idle' };
  let change;
  autoUpdater.on('update-downloaded', () => events.push('downloaded'));
  autoUpdater.quitAndInstall = () => events.push('restart');
  attach(kit, update, fn => { change = fn; }, { autoUpdater });
  const attempt = () => install({}, kit, feed, autoUpdater);
  autoUpdater.setFeedURL = () => { throw new Error('bad feed'); };
  await assert.rejects(attempt(), /bad feed/);
  autoUpdater.setFeedURL = options => assert.equal(options.url, feed);
  autoUpdater.checkForUpdates = () => autoUpdater.emit('error', new Error('offline'));
  await assert.rejects(attempt(), /offline/);
  autoUpdater.checkForUpdates = () => autoUpdater.emit('update-not-available');
  await assert.rejects(attempt(), /no longer offered/);
  autoUpdater.checkForUpdates = () => autoUpdater.emit('update-downloaded', {});
  await attempt();
  assert.deepEqual(['update-downloaded', 'update-not-available', 'error'].map(k => autoUpdater.listenerCount(k)), [1, 0, 1]);
  update.state = 'ready'; change();
  const { click } = kit.windowControl.item;
  kit.screen = 'race'; await click();
  kit.screen = 'menus'; kit.page('menubar.state', { items: { leave: true } }); await click();
  assert.deepEqual(events, ['downloaded']);
  kit.page('menubar.state', { items: {} }); await click();
  assert.deepEqual(events, ['downloaded', 'restart']);
  autoUpdater.emit('error', new Error('restart failed'));
  assert.match(kit.logs.at(-1), /restart failed/);
});

test('Move to Applications leaves a same-named copy alone even if it appeared during the prompt', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-move-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const exists = fs.existsSync;
  let present = true, prompts = 0, move;
  t.mock.method(fs, 'existsSync', p => p === path.join('/Applications', 'Billionaire Kart.app') ||
    (p === path.join('/Applications', 'Billionaire Kart Direct.app') ? present : exists(p)));
  const kit = testKit({ windowControl: { setUpdateItem() {} }, app: {
    getPath: key => key === 'exe' ? '/Volumes/BK/Billionaire Kart Direct.app/Contents/MacOS/Billionaire Kart' : dir,
    isInApplicationsFolder: () => false, moveToApplicationsFolder: options => { move = options; },
  } });
  const dialog = { showMessageBox: async () => { prompts++; present = true; return { response: 0 }; } };
  attach(kit, { state: 'idle' }, () => {}, { dialog, autoUpdater: new EventEmitter() });
  kit.page('app.ready');
  assert.equal(prompts, 0);
  present = false;
  kit.page('app.ready');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(prompts, 1);
  assert.equal(move.conflictHandler('exists'), false);
  assert.equal(move.conflictHandler('existsAndRunning'), false);
});
