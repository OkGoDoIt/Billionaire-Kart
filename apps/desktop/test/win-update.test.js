'use strict';
/* The Windows app's own update: only the file that was promised is ever kept, and only an installed copy installs it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { bring, tidy, installed, nameOf } = require('../win-update.js');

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

test('an unpacked copy is not the installer’s to replace', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-win-')), exe = path.join(dir, 'Billionaire Kart.exe');
  assert.equal(installed(exe), false);
  fs.writeFileSync(path.join(dir, 'unins000.exe'), ''); assert.equal(installed(exe), true);
});

test('the x64 and ARM64 downloads have separate payloads, installers, and update files', async t => {
  const { makeInstaller } = await import('../scripts/installer.mjs');
  const { release } = require('../app-update.js');
  const desktop = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-installer-')), out = path.join(desktop, 'out');
  t.after(() => fs.rmSync(desktop, { recursive: true, force: true }));
  const options = { desktop, out, commit: 'abc', build: 123 };
  fs.writeFileSync(path.join(desktop, 'package.json'), JSON.stringify({ productName: 'Billionaire Kart', version: '1.0.0' }));
  for (const [arch, suffix, allowed] of [['x64', '', 'x64compatible'], ['arm64', '-arm64', 'arm64']]) {
    const source = path.join(out, 'Billionaire Kart-win32-' + arch), name = 'Billionaire-Kart-Setup' + suffix;
    const url = 'https://x.example/' + name + '.exe';
    fs.mkdirSync(path.join(source, 'resources/game'), { recursive: true });
    fs.writeFileSync(path.join(source, 'Billionaire Kart.exe'), arch);
    fs.writeFileSync(path.join(source, 'resources/game/version.txt'), options.commit);
    await assert.rejects(makeInstaller({ ...options, arch, url }), /bkwin.node/);
    fs.writeFileSync(path.join(source, 'resources/bkwin.node'), arch);
    await assert.rejects(makeInstaller({ ...options, arch, url, commit: 'different' }), /different commit/);
    await makeInstaller({ ...options, arch, url }, { run: args => {
      assert.ok(args.includes('/DSource=' + source) && args.includes('/DAllowed=' + allowed) && args.includes('/DOutputName=' + name));
      fs.writeFileSync(path.join(out, name + '.exe'), arch);
    } });
    const feedPath = path.join(out, 'windows' + suffix + '.json'), feed = JSON.parse(fs.readFileSync(feedPath));
    assert.ok(release(feed, arch));
    assert.equal(release(feed, arch === 'arm64' ? 'x64' : 'arm64'), null);
    assert.deepEqual([feed.arch, feed.build, feed.url, feed.size, feed.sha256], [arch, 123, url, arch.length, createHash('sha256').update(arch).digest('hex')]);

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
    fs.unlinkSync(feedPath);
    await produce();
    const record = JSON.parse(fs.readFileSync(path.join(out, 'windows-build-' + arch + '.json')));
    assert.equal(record.sha256, createHash('sha256').update('installer').digest('hex'));
    assert.deepEqual([record.mode,record.name,record.arch,record.commit,record.build,record.size], ['direct',name + '.exe',arch,'abc',123,9]);
    assert.equal(fs.existsSync(feedPath), false);
    await assert.rejects(makeInstaller({ ...options, arch, release: true, url }), /does not produce/);
    await assert.rejects(makeInstaller({ ...options, arch, url: 'https://github.com/owner/game/' + name + '.exe' }), /feed-only/);

    // The final feed must name the signed bytes. A failed check cannot write a new feed.
    const candidate = { ...options, arch, url, feedOnly: true };
    const info = {
      publisher: 'simulated publisher (test only)',
      app: { version: '1.0.0.123', name: 'Billionaire Kart.exe' },
    };
    const signed = Buffer.from(arch + ' signed');
    fs.writeFileSync(path.join(out, name + '.exe'), signed);
    const check = changes => makeInstaller(candidate, { run: () => assert.fail('recompiled'), inspect: async () => ({ ...info, ...changes }) });
    await assert.rejects(makeInstaller({ ...candidate, url: undefined }), /needs an HTTPS URL/);
    await assert.rejects(makeInstaller({ ...candidate, url: 'http://localhost/' + name + '.exe' }), /expected an HTTPS URL/);
    for (const bad of [{ app: { ...info.app, name: 'wrong.exe' } }, { app: { ...info.app, version: '1.0.0.122' } }])
      await assert.rejects(check(bad), /installer:/);
    await assert.rejects(makeInstaller(candidate, { inspect: async () => { throw new Error('unsigned'); } }), /unsigned/);
    assert.equal(fs.existsSync(feedPath), false);
    await check({});
    assert.equal(JSON.parse(fs.readFileSync(feedPath)).sha256, createHash('sha256').update(signed).digest('hex'));
  }
  // A single download carries both checked native apps. Never use its hash in either updater.
  const combined = { ...options, arch: 'universal', release: true };
  const name = 'Billionaire-Kart-Setup-universal';
  const feeds = ['windows.json', 'windows-arm64.json'].map(file => path.join(out, file));
  const before = feeds.map(file => fs.readFileSync(file));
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
  await assert.rejects(makeInstaller({ ...combined, release: false, feedOnly: true, url: 'https://x.example/' + name + '.exe' }), /no update feed/);
  assert.equal(fs.existsSync(path.join(out, 'windows-universal.json')), false);
  assert.deepEqual(feeds.map(file => fs.readFileSync(file)), before);
  const arm = path.join(out, 'Billionaire Kart-win32-arm64', 'resources');
  fs.writeFileSync(path.join(arm, 'game/version.txt'), 'another-build');
  await assert.rejects(makeInstaller(combined), /different commit/);
  fs.writeFileSync(path.join(arm, 'game/version.txt'), options.commit);
  fs.unlinkSync(path.join(arm, 'bkwin.node'));
  await assert.rejects(makeInstaller(combined), /missing resources\/bkwin\.node/);
  await assert.rejects(makeInstaller({ ...options, arch: 'arm64', url: 'https://x.example/Billionaire-Kart-Setup.exe' }), /Setup-arm64/);
  await assert.rejects(makeInstaller({ ...options, arch: 'ia32' }), /expected x64 or arm64/);
});
