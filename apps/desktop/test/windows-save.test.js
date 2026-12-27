'use strict';
// No real profile, game, or account. Model both a shared and a redirected AppData.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { openWindowsSaves } = require('../windows-save');
const { SaveStore, saveDir, fileOf } = require('../store');

const main = 'billionaire-kart-v2', cup = main + ':cup', ghost = main + ':ghost:davos:150';
const race = races => ({ stats: { races }, settings: { statistics: false } });
const run = time => ({ time, racer: 'elon', d: [0, 0, 0, 1, 2, 3, 4, 5] });
const half = { at: 8, cup: 'seed', index: 1, cc: 100, raced: false };
const write = (s, key, data, at, base = 0) => s.set({ key, value: JSON.stringify(data), at, base });
const read = (s, key) => JSON.parse(s.snapshot()[key].v);
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-windows-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'Redirected Jeux enregistrés');
  const direct = saveDir({ platform: 'win32', appData: path.join(dir, 'Roaming') });
  const store = saveDir({ platform: 'win32', appData: path.join(dir, 'LocalCache', 'Roaming') });
  const shared = path.join(root, 'OkGoDoIt', 'Billionaire Kart');
  const helper = { savedGames: () => root, withSaveLock: (_, fn) => fn() };
  const open = (folder, files = fs) => openWindowsSaves(folder, helper, { fs: files });
  return { dir, direct, store, shared, root, helper, open };
}

test('a legacy download and a redirected Store profile take turns offline, including after reinstall', t => {
  const { direct, store, shared, open, dir } = fixture(t);
  const old = new SaveStore(direct);
  for (const [key, data] of [[main, race(7)], [cup, half], [ghost, run(75)], [main + ':player', { token: 'local' }],
    [main + ':probe', {}], [main + ':ghost:x:0', run(80)]]) assert.ok(write(old, key, data, 10).ok);
  write(new SaveStore(path.join(direct, '76561198000000000')), main, race(100), 20);
  assert.deepEqual(open(direct).snapshot(), old.snapshot());
  assert.deepEqual(fs.readdirSync(shared).sort(), [main, cup, ghost].map(fileOf).sort());
  const ms = open(store);
  assert.deepEqual(read(ms, cup), half);
  assert.deepEqual(read(ms, ghost), run(75));
  assert.deepEqual(read(ms, main), race(7));
  assert.equal(ms.snapshot()[main + ':player'], undefined);
  assert.ok(write(ms, main, race(8), 20, 10).ok);
  assert.ok(write(ms, ghost, run(61), 20, 10).ok);
  assert.ok(write(ms, cup, { at: 20, over: true }, 20, 10).ok);
  fs.rmSync(store, { recursive: true });
  const again = open(direct);
  assert.deepEqual(read(again, main), race(8));
  assert.deepEqual(read(again, ghost), run(61));
  assert.equal(read(again, cup).over, true);
  assert.equal(read(again, main + ':player').token, 'local');
  assert.ok(write(again, main, race(9), 30, 20).ok);
  assert.deepEqual(read(open(store), main), race(9));
  assert.deepEqual(openWindowsSaves(path.join(dir, 'other'), null).snapshot(), {});
  assert.deepEqual(read(new SaveStore(direct), main), race(9));
});

test('a Store-first player can lose the redirected profile and continue offline in the download', t => {
  const { direct, store, shared, open, helper } = fixture(t);
  const profile = path.dirname(store);
  const privateDir = path.join(profile, 'game-store', 'save');
  const startStore = () => openWindowsSaves(store, helper, { privateDir });
  const ms = startStore(), player = main + ':player';
  assert.ok(write(ms, main, race(7), 10).ok);
  assert.ok(write(ms, cup, half, 10).ok);
  assert.ok(write(ms, ghost, run(75), 10).ok);
  assert.ok(write(ms, player, { token: 'store only' }, 10).ok);
  assert.equal(fs.existsSync(direct), false);
  assert.equal(new SaveStore(shared).get(player), null);
  // Remove only our temporary model of the package's redirected AppData.
  fs.rmSync(profile, { recursive: true });
  const download = open(direct);
  assert.deepEqual(read(download, main), race(7));
  assert.deepEqual(read(download, cup), half);
  assert.deepEqual(read(download, ghost), run(75));
  assert.equal(download.snapshot()[player], undefined);
  assert.ok(write(download, cup, { at: 20, over: true }, 20, 10).ok);
  assert.ok(write(download, ghost, run(61), 20, 10).ok);
  assert.ok(write(download, player, { token: 'download only' }, 20).ok);
  const reinstalled = startStore();
  assert.equal(read(reinstalled, cup).over, true);
  assert.deepEqual(read(reinstalled, ghost), run(61));
  assert.equal(reinstalled.snapshot()[player], undefined);
});

test('stale direct and Store writers get the current records, including same-stamp competing writes', t => {
  for (const mode of ['redirected', 'shared', 'no native helper']) {
    const { direct, store, open } = fixture(t);
    const start = mode === 'no native helper' ? dir => openWindowsSaves(dir, null) : open;
    const a = start(direct);
    for (const [key, data] of [[main, race(7)], [cup, half], [ghost, run(75)]]) assert.ok(write(a, key, data, 10).ok);
    const b = start(mode === 'redirected' ? store : direct);
    for (const [key, data, stale] of [[main, race(8), race(7)], [ghost, run(61), run(65)], [cup, { at: 9, over: true }, half]]) {
      assert.ok(write(a, key, data, 20, 10).ok);
      assert.deepEqual(write(b, key, stale, 20, 10), { ok: false, conflict: { key, value: JSON.stringify(data), at: 20 } });
      assert.deepEqual(read(start(direct), key), data);
    }
    assert.ok(write(b, main, race(9), 30, 20).ok);
    assert.deepEqual(read(start(direct), main), race(9));
    if (mode !== 'no native helper') assert.equal(write(b, ghost, run(65), 30, 20).conflict.at, 20);
  }
});

test('independent histories keep the faster lap and race, higher counters, better trophy, latest settings and name removal', t => {
  const { direct, store, open } = fixture(t);
  const a = open(direct), b = new SaveStore(store);
  write(a, main, { ...race(12), online: { nameAt: 90 }, best: { davos: { lap: 18, race: 60, racer: 'sam' } },
    trophies: { seed: { rank: 1, points: 40 } } }, 10);
  write(a, ghost, run(60), 10);
  write(b, main, { ...race(7), online: { nameAt: 50, name: 'before' }, settings: { sound: false },
    best: { davos: { lap: 17, race: 70, racer: 'elon' } }, trophies: { seed: { rank: 2, points: 30 } } }, 20);
  write(b, ghost, { time: 1, d: [] }, 20);
  const result = open(store);
  assert.deepEqual(read(result, main), { ...race(12), online: { nameAt: 90 }, settings: { sound: false },
    best: { davos: { lap: 17, race: 60, racer: 'sam' } }, trophies: { seed: { rank: 1, points: 40 } } });
  assert.equal(read(result, ghost).time, 60);
  assert.equal(write(result, ghost, { time: 1 }, 30, 10).ok, false);
  assert.deepEqual(open(direct).snapshot(), result.snapshot());
  assert.deepEqual(open(store).snapshot(), result.snapshot());
});

test('failed mirror writes recover on restart, torn copies are kept, and denied reads block replacement', t => {
  const { direct, shared, store, open } = fixture(t);
  const file = path.join(shared, fileOf(main));
  const partial = open(direct, { ...fs, renameSync(from, to) {
    if (to === file) throw Object.assign(new Error(), { code: 'ENOSPC' });
    fs.renameSync(from, to);
  } });
  assert.ok(write(partial, main, race(8), 10).ok);
  assert.equal(fs.existsSync(file), false);
  assert.equal(fs.existsSync(file + '.tmp'), false);
  open(direct);
  assert.deepEqual(read(open(store), main), race(8));
  fs.writeFileSync(file, '{"at":');
  open(direct);
  assert.equal(fs.readFileSync(file + '.bad', 'utf8'), '{"at":');
  const blocked = open(store, { ...fs, readFileSync(f, ...args) {
    if (f === file) throw Object.assign(new Error(), { code: 'EACCES' });
    return fs.readFileSync(f, ...args);
  } });
  assert.equal(write(blocked, main, race(2), 11, 10).error, 'unreadable');
  assert.deepEqual(read(new SaveStore(store), main), race(8));
  assert.deepEqual(read(new SaveStore(shared), main), race(8));
});

test('a lock failure never falls through to a blind write and can recover after launch', t => {
  const { helper, open, direct, store } = fixture(t);
  const a = open(direct);
  assert.ok(write(a, main, race(8), 10).ok);
  let fail = true;
  helper.withSaveLock = (_, fn) => {
    if (fail) throw Object.assign(new Error(), { code: 'EACCES' });
    return fn();
  };
  const b = open(store);
  assert.equal(write(b, main, race(1), 20).error, 'lock');
  assert.deepEqual(new SaveStore(store).snapshot(), {});
  fail = false;
  assert.equal(write(b, main, race(1), 20).conflict.at, 10);
  assert.deepEqual(read(b, main), race(8));
});

const binding = path.resolve(__dirname, '../native/win/build/Release/bkwin.node');
const native = process.platform === 'win32' && fs.existsSync(binding);
test('the Windows handle excludes a second writer and is released on exception or process exit', { skip: !native }, t => {
  const { dir } = fixture(t);
  const h = require(binding), file = path.join(dir, 'é.lock');
  assert.ok(path.isAbsolute(h.savedGames()));
  assert.throws(() => h.withSaveLock(file, () => {
    assert.throws(() => h.withSaveLock(file, () => {}), { code: 'EBUSY' });
    throw new Error('interrupted');
  }), /interrupted/);
  const child = () => spawnSync(process.execPath, ['-e', `
    const helper = require(process.argv[1]);
    try { helper.withSaveLock(process.argv[2], () => process.reallyExit(42)); }
    catch (e) { if (e.code === 'EBUSY') process.exit(43); throw e; }
  `, binding, file], { timeout: 15000 });
  assert.equal(h.withSaveLock(file, () => child().status), 43);
  assert.equal(child().status, 42);  // process died without returning from the callback
  assert.equal(h.withSaveLock(file, () => 42), 42);
});

test('two writers released together cannot both replace the same base', { timeout: 12000 }, async t => {
  const { direct, store, root, open } = fixture(t);
  write(open(direct), main, race(7), 10);
  const gate = new Int32Array(new SharedArrayBuffer(4));
  const workers = [direct, store].map((dir, i) => new Worker(`
    const { workerData: d, parentPort } = require('node:worker_threads');
    const fs = require('node:fs');
    // Emulate an exclusive handle with a temporary directory. The actual binding is tested separately.
    const withSaveLock = (file, fn) => {
      try { fs.mkdirSync(file); } catch (e) { if (e.code === 'EEXIST') e.code = 'EBUSY'; throw e; }
      try { return fn(); } finally { fs.rmdirSync(file); }
    };
    const s = require(d.mod).openWindowsSaves(d.dir, { savedGames: () => d.root, withSaveLock });
    parentPort.postMessage('ready');
    Atomics.wait(d.gate, 0, 0, 10000);
    const write = () => s.set({ key: d.main, value: d.value, base: 10, at: 20 });
    const result = write();
    if (!result.ok && result.error === 'lock') parentPort.once('message', () => parentPort.postMessage(write()));
    parentPort.postMessage(result);
  `, { eval: true, workerData: { dir, gate, root, main, mod: require.resolve('../windows-save'), value: JSON.stringify(race(8 + i)) } }));
  t.after(() => Promise.all(workers.map(w => w.terminate())));
  await Promise.all(workers.map(w => once(w, 'message')));
  const pending = workers.map(w => once(w, 'message'));
  Atomics.store(gate, 0, 1);
  Atomics.notify(gate, 0);
  const replies = (await Promise.all(pending)).flat();
  assert.equal(replies.filter(r => r.ok).length, 1, JSON.stringify(replies));
  const i = replies.findIndex(r => !r.ok);
  let loser = replies[i];
  // A slow disk can keep the winner inside the lock for the full retry window.
  // Only a refused lock may retry, once, in that same worker with the old base.
  if (loser.error === 'lock') {
    assert.deepEqual(loser, { ok: false, error: 'lock' });
    const retry = once(workers[i], 'message');
    workers[i].postMessage('retry');
    [loser] = await retry;
  }
  const winner = JSON.stringify(race(8 + replies.findIndex(r => r.ok)));
  assert.deepEqual(loser, { ok: false, conflict: { key: main, value: winner, at: 20 } });
  assert.equal(open(direct).snapshot()[main].v, winner);
  assert.deepEqual(open(direct).snapshot(), open(store).snapshot());
});

test('Store startup cannot prune the direct game, replace its session, or run its installer cleanup', t => {
  const { dir } = fixture(t);
  const { storeProfile, attach } = require('../windows');
  const { GameVersions } = require('../versions');
  const direct = path.join(dir, 'Billionaire Kart');
  const paths = { appData: dir, userData: direct, sessionData: direct };
  const app = {
    getPath: key => paths[key], setPath: (key, value) => { paths[key] = value; },
    setJumpList: () => 'ok', on() {},
  };
  const cache = path.join(direct, 'game', 'state.json');
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.writeFileSync(cache, 'keep');
  storeProfile(app);
  assert.equal(paths.userData, path.join(direct, 'game-store'));
  assert.equal(paths.sessionData, paths.userData);
  const game = path.join(paths.userData, 'game');
  fs.mkdirSync(game);
  new GameVersions({ shipped: dir, dir: game, enabled: false });
  assert.equal(fs.existsSync(game), false);
  assert.equal(fs.readFileSync(cache, 'utf8'), 'keep');
  const kit = { app, pkg: { store: 'microsoft' }, os: 'windows', caps: [], on() {} };
  app.getPath = () => assert.fail('Store startup must skip direct update cleanup');
  attach(kit);
  require('../shortcuts').attach({ ...kit, helper: {} });
});

test('a legacy profile starting while the other edition writes reads the latest save under the lock', t => {
  const { direct, store, helper, open } = fixture(t);
  const a = open(direct);
  assert.ok(write(a, main, race(7), 10).ok);
  let waits = 0;
  helper.withSaveLock = (_, fn) => {
    if (!waits++) {
      write(new SaveStore(direct), main, race(8), 20, 10);
      throw Object.assign(new Error(), { code: 'EBUSY' });
    }
    return fn();
  };
  assert.deepEqual(read(open(direct), main), race(8));
  assert.equal(waits, 2);
  assert.deepEqual(read(open(store), main), race(8));
});

test('the same AppData view shares progress but keeps sign-in tokens in separate profiles', t => {
  const { direct, shared, helper, open } = fixture(t);
  const key = main + ':player', privateDir = path.join(path.dirname(direct), 'game-store', 'save');
  const download = open(direct);
  assert.ok(write(download, key, { token: 'download' }, 10).ok);
  assert.ok(write(download, main, race(8), 10).ok);
  const ms = openWindowsSaves(direct, helper, { privateDir });
  assert.deepEqual(read(ms, main), race(8));
  assert.equal(ms.snapshot()[key], undefined);
  assert.ok(write(ms, key, { token: 'store' }, 11).ok);
  assert.deepEqual(read(open(direct), key), { token: 'download' });
  assert.equal(new SaveStore(shared).get(key), null);
  assert.deepEqual(read(openWindowsSaves(direct, helper, { privateDir }), key), { token: 'store' });
});

test('a queued settings change cannot roll back race progress even with a matching stamp', t => {
  const { direct, store, open } = fixture(t);
  const a = open(direct);
  write(a, main, race(7), 10);
  const b = open(store);
  write(a, main, race(8), 20, 10);
  assert.equal(write(b, main, race(6), 20, 10).conflict.at, 20);
  const retry = write(b, main, { ...race(7), settings: { sound: false } }, 21, 20);
  assert.deepEqual(JSON.parse(retry.conflict.value), { ...race(8), settings: { sound: false } });
  assert.deepEqual(open(direct).snapshot(), open(store).snapshot());
  assert.equal(write(b, main, {}, 23, 22).ok, false);
});

test('failed backup leaves the damaged bytes in place while the other copy remains playable', t => {
  const { direct, store, open } = fixture(t);
  write(open(direct), main, race(9), 10);
  const file = path.join(store, fileOf(main));
  fs.mkdirSync(store, { recursive: true });
  fs.writeFileSync(file, 'partial');
  const blocked = open(store, { ...fs, copyFileSync() { throw new Error('no backup space'); } });
  assert.deepEqual(read(blocked, main), race(9));
  assert.equal(fs.readFileSync(file, 'utf8'), 'partial');
  assert.deepEqual(read(open(store), main), race(9));
  assert.equal(fs.readFileSync(file + '.bad', 'utf8'), 'partial');
});
