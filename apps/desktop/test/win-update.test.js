'use strict';
/* The Windows app's own update: what it takes for a newer app, that only the file that was promised is ever kept, and when it runs. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const { AppUpdate } = require('../app-update.js');
const { bring, tidy, install, fromRecord, underWay, nameOf, QUIET, RECORD } = require('../win-update.js');
const { verifyUpdate } = require('../windows-trust.js');

const DATA = Buffer.from('a new installer'), release = { version: '1.0.1', build: 7, url: 'https://x/', size: DATA.length, sha256: createHash('sha256').update(DATA).digest('hex') };
const parts = data => async () => (async function* () { yield data.subarray(0, 4); yield data.subarray(4); })();

test('the file is kept only when it is whole and the one that was promised', async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bk-win-')), 'update'), left = () => fs.readdirSync(dir);
  for (const bad of [Buffer.from('a new installeR'), DATA.subarray(0, 9), Buffer.concat([DATA, DATA])]) { await assert.rejects(bring(release, dir, parts(bad))); assert.deepEqual(left(), []); }
  await assert.rejects(bring(release, dir, async () => { throw new Error('offline'); }));
  await assert.rejects(bring(release, dir, async () => (async function* () { yield DATA.subarray(0, 1); throw new Error('interrupted'); })()), /interrupted/);
  assert.deepEqual(left(), []);
  const file = await bring(release, dir, parts(DATA));
  assert.deepEqual([path.basename(file), fs.readFileSync(file, 'utf8'), left()], [nameOf(7), 'a new installer', [nameOf(7)]]);
  assert.equal(await bring(release, dir, async () => { throw new Error('not fetched again'); }), file);
  const next = await bring({ ...release, build: 8 }, dir, parts(DATA));
  assert.deepEqual(left(), [path.basename(next)], 'the older one is gone');
  tidy(dir, 7); assert.equal(left().length, 1); tidy(dir, 8); assert.equal(left().length, 0); tidy(dir + 'x', 1);
});

// The record as tools/windows-publish.mjs publishes it. Copies out there read it, so its fields keep these names.
const COMMIT = '0123456789ab' + 'c'.repeat(28);
const entry = data => ({ size: data.length, sha256: createHash('sha256').update(data).digest('hex') });
const record = more => ({ build: 3200, shell: 3180, commit: COMMIT, version: '1.0.0', signature: 'unsigned', files: { universal: entry('u'), x64: entry('x64 app'), arm64: entry('arm64 app') }, ...more });

test('the record of GitHub Actions is the release for this processor, at the address the website offers', async () => {
  const site = await import('../../../src/site/windows-downloads.js'), { manifest } = await import('../../../tools/windows-publish.mjs');
  assert.equal(RECORD, site.manifestURL);
  const offered = site.releaseAssets(record());
  assert.deepEqual(manifest(offered, 3180), record(), 'what the publisher writes');
  for (const arch of ['x64', 'arm64']) {
    const { url, name, size, sha256 } = offered.find(f => f.arch === arch);
    assert.deepEqual(fromRecord(record(), arch), { version: '1.0.0', build: 3200, shell: 3180, url, name, size, sha256 });
  }
  // nothing in it can name another place, and a word it does not know (a signed build, one day) is no reason to stop
  const url = fromRecord(record({ repository: 'someone/else', url: 'https://x.example/a.exe', signature: 'signed' }), 'x64').url;
  assert.ok(url.startsWith('https://github.com/OkGoDoIt/Billionaire-Kart/releases/download/windows-v1.0.0-3200-0123456789ab/'));
  const x64 = record().files.x64;
  for (const bad of [null, [], 'x', {}, record({ build: '3200' }), record({ shell: undefined }), record({ shell: 3201 }), record({ version: '1.0/../..' }), record({ commit: '../../../someone' }),
    record({ files: { arm64: x64 } }), record({ files: { x64: { ...x64, size: 0 } } }), record({ files: { x64: { ...x64, sha256: 'abc' } } })]) assert.equal(fromRecord(bad, 'x64'), null, JSON.stringify(bad));
  assert.equal(fromRecord(record(), 'ia32'), null);
  assert.equal(fromRecord(record(), 'universal'), null);
});

test('an app needs a newer one only when the app itself has changed since', async () => {
  for (const [build, want] of [[3144, 'fetching'], [3179, 'fetching'], [3180, 'current'], [3190, 'current'], [3200, 'current'], [3300, 'current']]) {
    const brought = [], u = new AppUpdate({ feed: RECORD, build, pick: v => fromRecord(v, 'x64'), read: async () => record(), install: async r => { brought.push(r.build); } });
    assert.equal(await u.look(), want, String(build));
    await u._fetching;
    assert.deepEqual(brought, want === 'fetching' ? [3200] : []);
  }
});

test('the bytes wait while a race is on', async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bk-win-')), 'update');
  let racing = true, done = false;
  const coming = bring(release, dir, parts(DATA), () => racing).then(() => { done = true; });
  await new Promise(r => setTimeout(r, 300));
  assert.equal(done, false);
  racing = false;
  await coming;
  assert.deepEqual(fs.readdirSync(dir), [nameOf(7)]);
});

/* An installed app with an update that is ready. `quit()` is the player's. */
async function ready(t, { verify = async () => {}, screen = 'main', free } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-win-')), dir = path.join(home, 'update'), save = path.join(home, 'save.json'), ran = [];
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(save, 'seven races');
  const kit = { app: Object.assign(new EventEmitter(), { getPath: () => home }), win: new EventEmitter(), screen, log() {} }, r = fromRecord(record(), 'x64'), asked = [];
  await install(r, kit, RECORD, { verify, free, fetch: async (url, o) => { asked.push(url); assert.equal(o.credentials, 'omit'); return { status: 200, body: await parts(Buffer.from('x64 app'))() }; },
    run: (...a) => { ran.push(a); return Object.assign(new EventEmitter(), { pid: process.pid, unref() {} }); } });
  assert.deepEqual(asked, [r.url]);
  return { dir, kit, ran, quit: () => kit.app.emit('will-quit'), saved: () => fs.readFileSync(save, 'utf8') };
}

test('it runs without a window once the player has quit, and only then', async t => {
  const seen = [], a = await ready(t, { verify: async (app, file, expected) => { seen.push(app === process.execPath, path.basename(file), expected); } });
  assert.deepEqual(seen, [true, nameOf(3200), { version: '1.0.0.3200', name: 'Billionaire-Kart-Setup.exe' }]);
  assert.deepEqual(a.ran, [], 'not while the game is open');
  a.quit();
  const [[file, args, how]] = a.ran;
  assert.deepEqual([file, args, how.detached, how.windowsHide], [path.join(a.dir, nameOf(3200)), QUIET, true, true]);
  assert.equal(a.saved(), 'seven races');
  const off = await ready(t); off.kit.win.emit('session-end'); off.quit(); assert.deepEqual(off.ran, [], 'not while Windows shuts down');
  const full = await ready(t, { free: () => 4 * 'x64 app'.length - 1 }); full.quit(); assert.deepEqual(full.ran, [], 'not onto a disk without room for it: the old game would be gone'); assert.deepEqual(fs.readdirSync(full.dir), [nameOf(3200)]);
  const again = await ready(t); again.kit.restarting = true; again.quit(); assert.deepEqual(again.ran, [], 'not when the game starts itself again');
  await assert.rejects(ready(t, { verify: async () => { throw new Error('another publisher'); } }), /another publisher/);
});

test('a start while the installer is at work goes away, and leaves word to start the new game', async t => {
  const a = await ready(t), word = path.join(a.dir, 'again');
  assert.equal(underWay(a.dir), false, 'nothing is being installed');
  a.quit();
  assert.equal(underWay(a.dir), true); assert.ok(fs.existsSync(word));
  tidy(a.dir, 3200); assert.deepEqual(fs.readdirSync(a.dir), [], 'the new game clears up');
  // an installer that has ended, a number from long ago, and a note that cannot be read never keep the game from starting
  const setup = path.join(a.dir, 'setup.pid'), ended = spawn(process.execPath, ['-e', '']);
  await new Promise(r => ended.on('close', r));
  fs.writeFileSync(setup, String(ended.pid)); assert.equal(underWay(a.dir), false);
  fs.writeFileSync(setup, 'undefined'); assert.equal(underWay(a.dir), false);
  fs.writeFileSync(setup, String(process.pid)); fs.utimesSync(setup, new Date(), new Date(Date.now() - 11 * 60000)); assert.equal(underWay(a.dir), false);
  assert.equal(fs.existsSync(word), false);
});

test('an unsigned app takes the tested build, and a signed one only its own publisher', async () => {
  const expected = { version: '1.0.0.123', name: 'Billionaire-Kart-Setup.exe' };
  const unsigned = { ...expected, unsigned: true, valid: false, timestamped: false, publisher: null };
  const signed = { ...expected, unsigned: false, valid: true, timestamped: true, publisher: 'CN=Game Studio' };
  const check = (app, setup) => verifyUpdate('app.exe', 'setup.exe', expected, async () => [app, setup && { ...setup, name: setup.name.padEnd(60) }]);   // as Inno Setup writes it
  const old = { version: '1.0.0.122', name: 'Billionaire Kart.exe' };
  await check({ ...unsigned, ...old }, unsigned);
  await check({ ...unsigned, ...old }, signed);
  await check({ ...signed, ...old }, signed);
  await assert.rejects(check(signed, unsigned), /signature/);
  await assert.rejects(check(signed, { ...signed, publisher: 'CN=Another' }), /publisher/);
  const broken = [undefined, { ...signed, valid: false }, { ...signed, timestamped: false }, { ...signed, publisher: '' }];
  for (const bad of broken) {
    await assert.rejects(check(unsigned, bad), /signature/);
    await assert.rejects(check(signed, bad), /signature/);
    await assert.rejects(check(bad, unsigned), /broken/);
    await assert.rejects(check(bad, signed), /broken/);
  }
  for (const change of [{ name: 'Billionaire-Kart-Setup-arm64.exe' }, { version: '1.0.0.121' }])
    for (const ok of [unsigned, signed]) await assert.rejects(check(ok, { ...ok, ...change }), /version or architecture/);
  // Also exercise the actual OS command and result parsing on each Windows runner: Node is signed, our own helper is not.
  if (process.platform === 'win32') {
    const helper = path.join(__dirname, '../native/win/build/Release/bkwin.node');
    await assert.rejects(verifyUpdate(process.execPath, __filename, expected), /valid, timestamped Windows signature$/);
    if (fs.existsSync(helper)) await assert.rejects(verifyUpdate(helper, helper, expected), /does not match the release version or architecture: /);
  }
});

test('the x64 and ARM64 downloads have separate payloads, installers, and build records', async t => {
  const { makeInstaller } = await import('../scripts/installer.mjs');
  const desktop = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-installer-')), out = path.join(desktop, 'out');
  t.after(() => fs.rmSync(desktop, { recursive: true, force: true }));
  const options = { desktop, out, commit: 'abc', build: 123 };
  fs.writeFileSync(path.join(desktop, 'package.json'), JSON.stringify({ productName: 'Billionaire Kart', version: '1.0.0' }));
  for (const [arch, suffix, allowed] of [['x64', '', 'x64compatible'], ['arm64', '-arm64', 'arm64']]) {
    const source = path.join(out, 'Billionaire Kart-win32-' + arch), name = 'Billionaire-Kart-Setup' + suffix;
    fs.mkdirSync(path.join(source, 'resources/game'), { recursive: true });
    fs.writeFileSync(path.join(source, 'Billionaire Kart.exe'), arch);
    fs.writeFileSync(path.join(source, 'resources/game/version.txt'), options.commit);
    await assert.rejects(makeInstaller({ ...options, arch }), /bkwin.node/);
    fs.writeFileSync(path.join(source, 'resources/bkwin.node'), arch);
    await assert.rejects(makeInstaller({ ...options, arch, commit: 'different' }), /different commit/);
    await makeInstaller({ ...options, arch }, { run: args => {
      assert.ok(args.includes('/DSource=' + source) && args.includes('/DAllowed=' + allowed) && args.includes('/DOutputName=' + name));
      fs.writeFileSync(path.join(out, name + '.exe'), arch);
    } });
    // Exercise the actual PE and ASAR readers, including a package carrying QA settings.
    const { createPackage, uncache } = await import('@electron/asar');
    const folder = path.join(desktop, 'staging'), archive = path.join(source, 'resources/app.asar');
    fs.mkdirSync(folder, { recursive: true });
    const pack = async changes => {
      fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ productName: 'Billionaire Kart',
        version: '1.0.0', buildNumber: '123', appUpdates: true, gameUpdates: true, testCopy: false, ...changes }));
      uncache(archive);
      await createPackage(folder, archive);
    };
    const image = machine => {
      const bytes = Buffer.alloc(96);
      bytes.write('MZ'); bytes.writeUInt32LE(64, 60); bytes.write('PE', 64); bytes.writeUInt16LE(machine, 68);
      return bytes;
    };
    const exe = path.join(source, 'Billionaire Kart.exe'), helper = path.join(source, 'resources/bkwin.node');
    const machine = arch === 'arm64' ? 0xaa64 : 0x8664;
    const produce = () => makeInstaller({ ...options, arch, release: true }, { run: () => fs.writeFileSync(path.join(out, name + '.exe'), 'installer') });
    await assert.rejects(produce, /invalid PE/);
    fs.writeFileSync(exe, image(machine));
    fs.writeFileSync(helper, image(arch === 'arm64' ? 0x8664 : 0xaa64));
    await assert.rejects(produce, /wrong architecture/);
    fs.writeFileSync(helper, image(machine));
    for (const bad of [{ testCopy: true }, { store: 'microsoft' }, { appUpdates: false }, { gameUpdates: false }, { buildNumber: '99' }]) {
      await pack(bad);
      await assert.rejects(produce, /direct release|wrong app/);
    }
    await pack({});
    await produce();
    const record = JSON.parse(fs.readFileSync(path.join(out, 'windows-build-' + arch + '.json')));
    assert.equal(record.sha256, createHash('sha256').update('installer').digest('hex'));
    assert.deepEqual([record.mode,record.name,record.arch,record.commit,record.build,record.size], ['direct',name + '.exe',arch,'abc',123,9]);
  }
  // A single download carries both checked native apps.
  const combined = { ...options, arch: 'universal', release: true };
  const name = 'Billionaire-Kart-Setup-universal';
  await makeInstaller(combined, { run: args => {
    assert.ok(args.includes('/DSource=' + path.join(out, 'Billionaire Kart-win32-x64')));
    assert.ok(args.includes('/DArmSource=' + path.join(out, 'Billionaire Kart-win32-arm64')));
    assert.ok(args.includes('/DAllowed=x64os or arm64') && args.includes('/DOutputName=' + name));
    fs.writeFileSync(path.join(out, name + '.exe'), 'combined');
  } });
  const record = JSON.parse(fs.readFileSync(path.join(out, 'windows-build-universal.json')));
  assert.equal(record.name, name + '.exe');
  assert.equal(record.arch, 'universal');
  assert.equal(record.sha256, createHash('sha256').update('combined').digest('hex'));
  await assert.rejects(makeInstaller({ ...combined, release: false }), /requires --release/);
  const arm = path.join(out, 'Billionaire Kart-win32-arm64', 'resources');
  fs.writeFileSync(path.join(arm, 'game/version.txt'), 'another-build');
  await assert.rejects(makeInstaller(combined), /different commit/);
  fs.writeFileSync(path.join(arm, 'game/version.txt'), options.commit);
  fs.unlinkSync(path.join(arm, 'bkwin.node'));
  await assert.rejects(makeInstaller(combined), /missing resources\/bkwin\.node/);
  await assert.rejects(makeInstaller({ ...options, arch: 'ia32' }), /expected x64 or arm64/);
});
