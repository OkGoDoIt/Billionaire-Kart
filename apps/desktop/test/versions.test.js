'use strict';
/* The copies of the game on the device (docs/native/offline-updates.md). What must never happen: an app that cannot
   play, a version put together from two, or a file outside the folder. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { GameVersions, readManifest } = require('../versions.js');

const hash = s => createHash('sha256').update(s).digest('hex'), id = c => c.repeat(40);
/** A build of the game: its files, and bundle.json for them. */
function build(sha, at, files, race = 'aaaaaaaa', contract = 1) {
  const all = { 'index.html': '<html>', 'src/main.js': 'one', 'assets/a.webp': 'pic', ...files };
  return { sha, files: all, bundle: JSON.stringify({ v: 1, sha, at, contract, race, files: Object.fromEntries(Object.entries(all).map(([p, d]) => [p, [hash(d), Buffer.byteLength(d)]])) }) };
}
/** A device with a shipped build, and a site that can be changed or broken. */
function device(t, shipped) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-versions-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const asked = [], world = { site: null, alter: null, home, asked, metered: false, time: 1e12 };
  const install = b => {
    world.root = path.join(home, 'app-' + b.sha.slice(0, 4));
    for (const [p, d] of [...Object.entries(b.files), ['bundle.json', b.bundle]]) { fs.mkdirSync(path.dirname(path.join(world.root, p)), { recursive: true }); fs.writeFileSync(path.join(world.root, p), d); }
  };
  install(shipped);
  const fetch = async (url, { signal }) => {
    const p = url.slice('https://site/'.length).replace(/\?.*/, ''); asked.push(p);
    signal.throwIfAborted();
    const b = world.site;
    const plain = !b ? null : p === 'version.txt' ? b.sha + '\n' : p === 'bundle.json' ? b.bundle : b.files[p];
    const body = world.alter ? await world.alter(p, plain, signal) : plain;
    if (body == null) throw new TypeError('network');
    return { status: 200, body: new Blob([body]).stream() };
  };
  const launch = opts => new GameVersions({ shipped: world.root, dir: path.join(home, 'game'), origin: 'https://site', fetch, metered: () => world.metered, now: () => world.time, ...opts });
  /** A launch that reaches the title; returns the versions and what the page would read. */
  const boot = opts => { const v = launch(opts), now = v.pick(); v.loading(now); v.booted(now); return v; };
  const read = (v, p = 'src/main.js') => { const f = v.file(p); return f && fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; };
  return Object.assign(world, { install, launch, boot, read });
}
const ONE = build(id('1'), 100, {});
const TWO = build(id('2'), 200, { 'src/main.js': 'two', 'src/new.js': 'new', 'assets/a.webp': 'PIC' }, 'bbbbbbbb');

test('an update is the files that changed, runs from the next launch, and then needs no network', async t => {
  const d = device(t, ONE);
  let v = d.boot();
  assert.equal(await v.update(), 'failed');                     // no connection: the shipped copy plays on
  d.site = TWO;
  assert.equal(await v.update(), 'ready');
  assert.deepEqual(d.asked.filter(p => p.includes('/')).sort(), ['assets/a.webp', 'src/main.js', 'src/new.js']);
  assert.equal(d.read(v), 'one');                               // the running page keeps its own files
  d.site = null;
  v = d.boot();
  assert.deepEqual([d.read(v), d.read(v, 'src/new.js'), d.read(v, 'assets/a.webp'), d.read(v, 'index.html'), v.file('../state.json')], ['two', 'new', 'PIC', '<html>', null]);
  v = d.boot();
  assert.equal(d.read(v), 'two');
});

test('whatever interrupts an update, the game before it still plays, and what arrived is kept', async t => {
  const half = p => p === 'src/new.js';
  for (const [what, alter] of [
    ['a dropped connection', (p, b) => (half(p) ? null : b)],
    ['a changed file', (p, b) => (half(p) ? 'bad' : b)],
    ['a longer file', (p, b) => (half(p) ? 'new and more' : b)],
    ['a sign-in page', () => '<html>Welcome to the cafe</html>'],
    ['a sign-in page after the first answer', (p, b) => (p === 'version.txt' ? b : '<html>Welcome</html>')],
  ]) {
    const d = device(t, ONE); d.site = TWO; d.alter = alter;
    const v = d.boot();
    assert.equal(await v.update({ online: true }), 'failed', what);
    assert.equal(d.read(d.boot()), 'one', what);
    d.alter = null; d.asked.length = 0;
    const again = d.boot();
    assert.equal(await again.update(), 'ready', what);
    if (half('src/new.js') && !/sign-in/.test(what)) assert.ok(!d.asked.includes('src/main.js'), `${what}: files already here are not fetched again`);
    assert.equal(d.read(d.boot()), 'two', what);
  }
});

test('a race stops a download, and a player going online takes over a quiet one', async t => {
  const d = device(t, ONE); d.site = TWO;
  let release; const held = new Promise(r => { release = r; });
  d.alter = async (p, b, signal) => { if (p === 'src/new.js') await Promise.race([held, new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)))]); return b; };
  const v = d.boot(), quiet = v.update();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(v.stop(), true);
  assert.equal(await quiet, 'failed'); assert.equal(v.stop(), false);
  const second = v.update(); await new Promise(r => setTimeout(r, 30));
  const online = v.update({ online: true }); release();
  assert.deepEqual(await Promise.all([second, online]), ['failed', 'ready']);
});

test('a version whose code does not work is dropped for the last good one and never fetched again', async t => {
  const d = device(t, ONE); d.site = TWO;
  await d.boot().update(); d.boot();                            // two has started: it is the good one now
  const BAD = build(id('3'), 300, { 'src/main.js': 'bad' }); d.site = BAD;
  let v = d.boot(); assert.equal(await v.update(), 'ready');
  v = d.launch(); v.loading(v.pick()); assert.equal(d.read(v), 'bad');
  v.failed(v.running, 'test', true); v.loading(v.pick());
  assert.equal(d.read(v), 'two');
  v.booted(v.running);
  assert.equal(await v.update({ online: true }), 'failed');     // the site still serves it: no loop
  assert.equal(await d.boot().update({ online: true }), 'failed');
  d.site = build(id('4'), 400, { 'src/main.js': 'four' });
  assert.equal(await v.update(), 'ready'); assert.equal(d.read(d.boot()), 'four');
});

test('one that was slow, or lost its process, steps back, and is tried again: at the next launch, a day later, or when a player goes online', async t => {
  const d = device(t, ONE); d.site = TWO;
  await d.boot().update();
  const fail = () => { const v = d.launch(); v.loading(v.pick()); assert.equal(d.read(v), 'two'); v.failed(v.running, 'slow'); v.loading(v.pick()); assert.equal(d.read(v), 'one'); v.booted(v.running); return v; };
  assert.equal(await fail().update(), 'current');               // not again while this launch lasts
  let v = fail();                                               // the next launch tries once more
  assert.equal(await v.update(), 'current'); assert.equal(d.read(d.boot()), 'one');
  assert.equal(await v.update({ online: true }), 'ready');      // a player who asks gets it at once
  v.loading(v.pick()); assert.equal(d.read(v), 'two'); v.failed(v.running, 'slow');
  fail();
  d.time += 23 * 3600000; assert.equal(await d.boot().update(), 'current');
  d.time += 2 * 3600000; assert.equal(await d.boot().update(), 'ready');
  // ended twice before the title, by whatever: the same
  for (const want of ['two', 'two', 'one']) { v = d.launch(); v.loading(v.pick()); assert.equal(d.read(v), want); }
  assert.equal(await v.update(), 'current'); assert.equal(await v.update({ online: true }), 'ready');
  // but leaving while it loads is not a try
  for (let i = 0; i < 5; i++) { v = d.launch(); v.loading(v.pick()); assert.equal(d.read(v), 'two'); v.left(); }
});

test('a version that has started before is not given up on after one bad start, whatever it was', async t => {
  const d = device(t, ONE); d.site = TWO;
  await d.boot().update(); d.boot();
  for (let i = 0; i < 3; i++) {
    const v = d.launch(); v.loading(v.pick()); v.failed(v.running, 'test', true); v.loading(v.pick()); assert.equal(d.read(v), 'one');
    assert.equal(await v.update(), 'current');
    assert.equal(d.read(d.boot()), 'two');
  }
  for (let i = 0; i < 2; i++) { const v = d.launch(); v.loading(v.pick()); assert.equal(d.read(v), 'two'); v.failed(v.running, 'test', true); }
  const v = d.boot(); assert.equal(d.read(v), 'one');           // twice in a row: not for a day, unless asked for
  assert.equal(await v.update(), 'current'); assert.equal(await v.update({ online: true }), 'ready'); assert.equal(d.read(d.boot()), 'two');
});

test('a file that went bad on the device is found when a version does not start, and fetched again', async t => {
  const d = device(t, ONE); d.site = TWO;
  await d.boot().update(); d.boot();
  const f = path.join(d.home, 'game', 'f', hash('two')), rot = () => fs.writeFileSync(f, '\0\0\0');
  rot();
  // the version it is in has started before; a newer one that uses the same file has not
  const THREE = build(id('3'), 300, { 'src/main.js': 'two', 'src/new.js': 'newer' }); d.site = THREE;
  assert.equal(await d.boot().update(), 'ready');
  let v = d.launch(); v.loading(v.pick()); assert.equal(v.running.sha, THREE.sha); assert.equal(d.read(v), '\0\0\0');
  v.failed(v.running, 'test', true); assert.ok(!fs.existsSync(f));
  v.loading(v.pick()); assert.equal(d.read(v), 'one'); v.booted(v.running);
  d.asked.length = 0;
  assert.equal(await v.update(), 'ready'); assert.deepEqual(d.asked.filter(p => p.startsWith('src/')), ['src/main.js']);
  v = d.boot(); assert.deepEqual([v.running.sha, d.read(v)], [THREE.sha, 'two']);
});

test('the app\u2019s own newer copy wins over a download, and an older one does not', async t => {
  const d = device(t, ONE); d.site = TWO;
  await d.boot().update(); d.boot();
  d.install(build(id('6'), 150, { 'src/main.js': 'app 1.1' }));
  assert.equal(d.read(d.boot()), 'two');
  d.install(build(id('7'), 250, { 'src/main.js': 'app 1.2' }));
  const v = d.boot();
  assert.equal(d.read(v), 'app 1.2');
  // newer than the site: quietly it stays, but Online takes what the site serves, and that lasts until the app changes
  assert.equal(await v.update(), 'current');
  assert.equal(await v.update({ online: true }), 'ready');
  assert.equal(d.read(d.boot()), 'two'); assert.equal(d.read(d.boot()), 'two');
  d.install(build(id('8'), 260, { 'src/main.js': 'app 1.3' }));
  assert.equal(d.read(d.boot()), 'app 1.3');
});

test('a site that goes back takes the apps back with it', async t => {
  const d = device(t, ONE), THREE = build(id('3'), 300, { 'src/main.js': 'three' });
  d.site = THREE; await d.boot().update(); const v = d.boot(); assert.equal(d.read(v), 'three');
  d.site = TWO; assert.equal(await v.update(), 'ready');
  assert.equal(d.read(d.boot()), 'two');
});

test('a changed picture may follow later when a player is waiting; code and new files may not', async t => {
  const d = device(t, ONE); d.site = TWO;
  let v = d.boot(); const seen = [];
  assert.equal(await v.update({ online: true, onProgress: (n, of) => seen.push([n, of]) }), 'ready');
  assert.ok(!d.asked.includes('assets/a.webp')); assert.deepEqual(seen.at(-1), [6, 6]);
  v = d.boot(); assert.deepEqual([d.read(v), d.read(v, 'assets/a.webp')], ['two', 'pic']);
  assert.equal(await v.update(), 'current');
  v = d.boot(); assert.equal(d.read(v, 'assets/a.webp'), 'PIC');
});

test('files lost or cut short on the device: the version is not used', async t => {
  const d = device(t, ONE); d.site = TWO; await d.boot().update(); d.boot();
  const f = path.join(d.home, 'game', 'f', hash('two'));
  fs.writeFileSync(f, 't'); assert.equal(d.read(d.boot()), 'one');
  assert.equal(await d.boot().update(), 'ready'); assert.equal(d.read(d.boot()), 'two');
  fs.writeFileSync(path.join(d.home, 'game', 'state.json'), '{"v":1,"nex'); assert.equal(d.read(d.boot()), 'one');
});

test('one file that cannot be had ends the whole download before it is reported', async t => {
  const d = device(t, ONE), files = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`src/f${i}.js`, `file ${i}`])); d.site = build(id('2'), 200, files);
  d.alter = async (p, b) => { if (p === 'src/f3.js') return null; if (p.startsWith('src/')) await new Promise(r => setTimeout(r, 400)); return b; };
  const v = d.boot(); assert.equal(await v.update({ online: true }), 'failed');
  assert.equal(v.job, null); const asked = d.asked.length;
  await new Promise(r => setTimeout(r, 900)); assert.equal(d.asked.length, asked);
});

test('a slow file is waited for as long as it keeps coming, and a silent one is not', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const d = device(t, ONE); d.site = TWO;
  // src/new.js comes one letter at a time, 20 s apart; with `stall`, nothing after the first
  const letters = async function* (signal, stall) { for (const c of 'new') { yield Buffer.from(c); await new Promise((ok, no) => { if (!stall) setTimeout(ok, 20000); signal.addEventListener('abort', () => no(signal.reason)); }); } };
  for (const stall of [false, true]) {
    const v = d.boot(), plain = v.fetch;
    v.fetch = async (url, o) => (url.includes('src/new.js') ? { status: 200, body: letters(o.signal, stall) } : plain(url, o));
    fs.rmSync(path.join(d.home, 'game'), { recursive: true, force: true });
    let answer = null; v.update({ online: true }).then(a => { answer = a; });
    for (let i = 0; i < 60 && !answer; i++) { await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); t.mock.timers.tick(5000); await new Promise(r => setImmediate(r)); }
    assert.equal(answer, stall ? 'failed' : 'ready');
  }
});

test('a full disk is a failed update', async t => {
  const d = device(t, ONE); d.site = TWO; const v = d.boot();
  v._write = () => { throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); };
  assert.equal(await v.update({ online: true }), 'failed'); assert.equal(d.read(d.boot()), 'one');
});

test('what only a new app can do, and an app that may not update itself', async t => {
  const d = device(t, ONE); d.site = build(id('2'), 200, {}, 'bbbbbbbb', 2);
  assert.equal(await d.boot().update({ online: true }), 'store');
  d.site = TWO; await d.boot().update(); assert.equal(d.read(d.boot()), 'two');
  const off = d.boot({ enabled: false });
  assert.equal(d.read(off), 'one'); assert.ok(!fs.existsSync(path.join(d.home, 'game')));
  assert.equal(await off.update({ online: true }), 'store');
});

test('a big update waits for a connection that is not metered, unless a player is waiting', async t => {
  const d = device(t, ONE); d.site = build(id('2'), 200, { 'assets/big.mp3': 'x'.repeat(11 << 20) }); d.metered = true;
  const v = d.boot(); assert.equal(await v.update(), 'failed'); assert.equal(await v.update({ online: true }), 'ready');
});

test('a list of files is refused unless every line of it is safe', () => {
  const good = JSON.parse(TWO.bundle), one = [hash('x'), 1];
  assert.ok(readManifest(TWO.bundle));
  for (const p of ['../x', 'a/../x', '/etc/passwd', 'a//b', '.hidden', 'a/.git/x', 'C:\\x', 'a\\b', 'a b', 'a/', '', 'é.js', 'x'.repeat(201)])
    assert.equal(readManifest(JSON.stringify({ ...good, files: { ...good.files, [p]: one } })), null, JSON.stringify(p));
  for (const bad of [{ v: 2 }, { sha: 'x' }, { at: 1.5 }, { race: '' }, { files: {} }, { files: { 'index.html': ['zz', 1] } }, { files: { 'index.html': [hash('x'), 21 << 20] } },
    { files: Object.fromEntries([['index.html', one], ...Array.from({ length: 5000 }, (_, i) => [`f${i}`, one])]) }, { files: Object.fromEntries([['index.html', one], ...Array.from({ length: 20 }, (_, i) => [`f${i}`, [hash(String(i)), 20 << 20]])]) }])
    assert.equal(readManifest(JSON.stringify({ ...good, ...bad })), null, JSON.stringify(bad).slice(0, 60));
});

test('what the site builder publishes is what the apps accept', { skip: !fs.existsSync(path.join(__dirname, '../game/bundle.json')) && 'no game copy here (npm run game)' }, () => {
  const m = readManifest(fs.readFileSync(path.join(__dirname, '../game/bundle.json'), 'utf8'));
  assert.ok(m && m.files.size > 400 && !m.files.has('sw.js'));
});
