'use strict';
/* The copies of the game on the device (docs/native/offline-updates.md). What must never happen: an app that cannot
   play, a version put together from two, or a file outside the folder. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { GameVersions, readManifest, keptRace } = require('../versions.js');

const hash = s => createHash('sha256').update(s).digest('hex'), id = c => c.repeat(40);
/** A build of the game: its files, and bundle.json for them. */
function build(sha, at, files, race = 'aaaaaaaa', contract = 1, edition) {
  const all = { 'index.html': '<html>', 'src/main.js': 'one', 'assets/a.webp': 'pic', ...files };
  return { sha, files: all, bundle: JSON.stringify({ v: 1, sha, at, contract, race, edition, files: Object.fromEntries(Object.entries(all).map(([p, d]) => [p, [hash(d), Buffer.byteLength(d)]])) }) };
}
/** A device with a shipped build, and a site that can be changed or broken. */
function device(t, shipped) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-versions-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const asked = [], world = { site: null, kept: {}, alter: null, home, asked, time: 1e12 };
  const install = b => {
    world.root = path.join(home, 'app-' + b.sha.slice(0, 4));
    for (const [p, d] of [...Object.entries(b.files), ['bundle.json', b.bundle]]) { fs.mkdirSync(path.dirname(path.join(world.root, p)), { recursive: true }); fs.writeFileSync(path.join(world.root, p), d); }
  };
  install(shipped);
  const fetch = async (url, { signal }) => {
    const p = url.slice('https://site/'.length).replace(/\?.*/, ''); asked.push(p);
    signal.throwIfAborted();
    const folder = /^v\/(\w+)\//.exec(p), b = folder ? world.kept[folder[1]] : world.site, name = folder ? p.slice(folder[0].length) : p;
    const plain = !b || !world.site ? null : folder ? (name === 'bundle.json' ? b.bundle : b.files[name]) : p === 'version.txt' ? b.sha + '\n' : p === 'bundle.json' ? b.bundle : b.files[p];
    const body = world.alter ? await world.alter(p, plain, signal) : plain;
    if (body == null) throw new TypeError('network');
    return { status: 200, body: new Blob([body]).stream() };
  };
  const launch = opts => new GameVersions({ shipped: world.root, dir: path.join(home, 'game'), origin: 'https://site', fetch, now: () => world.time, ...opts });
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
  assert.equal(v.checked, null, 'one that was stopped came to nothing: device.info does not call it failed');
  const second = v.update(); await new Promise(r => setTimeout(r, 30));
  const online = v.update({ online: true }); release();
  assert.deepEqual(await Promise.all([second, online]), ['failed', 'ready']);
  assert.equal(v.checked, null);
  d.alter = null; assert.equal(await v.update(), 'ready'); assert.deepEqual(v.checked, { result: 'ready', at: d.time });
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

test('a version the site has taken back is dropped before a launch can start it, whatever the site serves instead', async t => {
  const THREE = build(id('3'), 300, { 'src/main.js': 'three' }), FOUR = build(id('4'), 400, { 'src/main.js': 'four' }), OLD = build(id('9'), 50, { 'src/main.js': 'old' });
  const next = v => v.state.next?.sha[0] || null;
  // back to the copy the app came with, to a download that is running, and to one from before the app
  let d = device(t, ONE); d.site = TWO;
  let v = d.boot(); assert.equal(await v.update(), 'ready');
  d.site = ONE; d.asked.length = 0; assert.equal(await v.update(), 'current'); assert.deepEqual([next(v), d.asked], [null, ['version.txt']]);
  assert.equal(d.read(d.boot()), 'one');
  d.site = TWO; await v.update(); d.site = OLD; assert.equal(await v.update(), 'current'); assert.equal(d.read(d.boot()), 'one');
  d.site = TWO; await v.update(); v = d.boot(); d.site = THREE; assert.equal(await v.update(), 'ready');
  d.site = TWO; assert.equal(await v.update({ online: true }), 'current'); assert.equal(d.read(d.boot()), 'two');
  // back to one in between, which cannot be fetched just now: the one that was taken back does not start meanwhile
  d = device(t, ONE); d.site = FOUR; v = d.boot(); await v.update();
  d.site = THREE; d.alter = (p, b) => (p === 'src/main.js' ? null : b);
  assert.equal(await v.update(), 'failed'); assert.equal(d.read(d.boot()), 'one');
  // back to one that does not work here
  d.alter = null; d.site = THREE; await v.update(); v = d.launch(); v.loading(v.pick()); v.failed(v.running, 'test', true); v.loading(v.pick()); v.booted(v.running);
  d.site = FOUR; assert.equal(await v.update(), 'ready'); d.site = THREE; assert.equal(await v.update(), 'failed'); assert.equal(d.read(d.boot()), 'one');
  // and while a kept version runs: the way back leads to what the site serves
  d = await current(t); ({ v } = d); await v.update(toKept); use(v);
  d.site = THREE; assert.equal(await v.update(), 'ready'); d.site = TWO; assert.equal(await v.update(), 'current'); assert.equal(v.pick().sha, TWO.sha); use(v); assert.equal(d.read(v), 'two');
});

test('a step on the way to the newest version still starts when the newest one cannot be fetched', async t => {
  const d = device(t, ONE); d.site = TWO;
  const v = d.boot(); await v.update();
  d.site = build(id('3'), 300, { 'src/main.js': 'three' }); d.alter = (p, b) => (p === 'src/main.js' ? null : b);
  assert.equal(await v.update(), 'failed'); assert.equal(d.read(d.boot()), 'two');
});

test('a version that starts and then keeps crashing is put aside: not for a day, unless a player asks; a newer one at once', async t => {
  const d = device(t, ONE); d.site = TWO; await d.boot().update();
  const crash = () => { const v = d.boot(); assert.equal(d.read(v), 'two'); v.keptCrashing(v.running); v.loading(v.shipped); v.booted(v.running); return v; };
  let v = crash(); assert.equal(await v.update(), 'current');   // the site still serves it
  assert.equal(d.read(d.boot()), 'one'); assert.equal(await d.boot().update(), 'current');
  assert.equal(await v.update({ online: true }), 'ready'); v = crash();
  d.time += 25 * 3600000; assert.equal(await d.boot().update(), 'ready'); v = crash();
  d.site = build(id('3'), 300, { 'src/main.js': 'three' }); assert.equal(await v.update(), 'ready'); assert.equal(d.read(d.boot()), 'three');
  // the copy the app came with is never put aside; a damaged file is fetched again and nothing is held against the version
  const e = device(t, ONE); e.site = TWO; v = e.boot(); v.keptCrashing(v.running); assert.equal(v.state.later, null);
  await v.update(); v = e.boot(); fs.writeFileSync(path.join(e.home, 'game', 'f', hash('two')), 'tw0'); v.keptCrashing(v.running); v.loading(v.shipped); v.booted(v.running);
  assert.equal(await v.update(), 'ready'); assert.equal(e.read(e.boot()), 'two');
});

test('a deploy between the two answers does not bring in a version that was never asked about', async t => {
  const d = device(t, ONE); d.site = TWO; d.alter = (p, b) => (p === 'version.txt' ? id('4') + '\n' : b);
  assert.equal(await d.boot().update({ online: true }), 'failed'); assert.deepEqual(d.asked, ['version.txt', 'bundle.json']); assert.equal(d.read(d.boot()), 'one');
});

test('an app never takes another edition of the game, not even one that is on the device', async t => {
  const store = (sha, at, files, race) => build(sha, at, files, race, 1, 'store');
  for (const [own, other] of [[store, build], [build, store]]) {
    const d = device(t, own(id('1'), 100, {})), two = { 'src/main.js': 'two' };
    d.site = other(id('2'), 200, two); d.kept.cccccccc = other(id('5'), 150, two, 'cccccccc');
    const v = d.boot();
    for (const o of [{}, { online: true }, toKept]) assert.equal(await v.update(o), 'failed');
    assert.deepEqual([d.read(d.boot()), d.asked.filter(p => p.endsWith('main.js'))], ['one', []]);
    d.site = own(id('3'), 300, two); assert.equal(await v.update(), 'ready'); assert.equal(d.read(d.boot()), 'two');
    d.install(other(id('1'), 100, {})); assert.equal(d.read(d.boot()), 'one');   // the app was replaced by the other one, over the same folder
  }
  assert.equal(readManifest(JSON.stringify({ ...JSON.parse(TWO.bundle), edition: 7 })), null);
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

/* Versions kept for store builds: KEPT is what a store player has, TWO what the site serves. */
const KEPT = build(id('5'), 150, { 'src/main.js': 'kept', 'src/old.js': 'old', 'assets/b.webp': 'b' }, 'cccccccc');
const online = { online: true }, toKept = { online: true, kept: 'cccccccc' };
/** A device that is up to date, and a site that keeps KEPT. */
async function current(t) { const d = device(t, ONE); d.site = TWO; d.kept = { cccccccc: KEPT }; await d.boot().update(); d.v = d.boot(); d.asked.length = 0; return d; }
/** What update.use does, to the title. */
const use = v => { const w = v.wanted(); v.loading(w); v.booted(w); };

test('a kept version is fetched from its folder, is never what a launch picks, and the way back needs nothing from the site', async t => {
  const d = await current(t), { v } = d;
  assert.equal(await v.update(toKept), 'ready');
  assert.deepEqual(d.asked.sort(), ['v/cccccccc/assets/b.webp', 'v/cccccccc/bundle.json', 'v/cccccccc/src/main.js', 'v/cccccccc/src/old.js']);
  assert.deepEqual([d.read(v), v.visiting], ['two', null]);       // the page that asked goes on as it was
  assert.equal(d.read(d.boot()), 'two');                          // and so does a launch from here
  use(v);
  assert.deepEqual([d.read(v), d.read(v, 'src/old.js'), v.file('src/new.js'), v.visiting?.sha], ['kept', 'old', null, KEPT.sha]);
  assert.equal(d.read(d.boot()), 'two');
  // a reload after a crash, or a start the app makes by itself, is the usual one; waking up is not a change
  v.loading(v.running); assert.equal(v.visiting?.sha, KEPT.sha); assert.equal(v.pick().sha, TWO.sha);
  d.asked.length = 0;
  assert.equal(await v.update(online), 'ready');                  // the site's version is needed again: asked only which one that is
  assert.deepEqual(d.asked, ['version.txt']);
  use(v); assert.deepEqual([d.read(v), v.visiting], ['two', null]);
  // the next time it is here already, with no connection at all, also after a restart of the app; leaving Online just goes back
  d.site = null;
  for (const x of [v, d.boot()]) { assert.equal(await x.update(toKept), 'ready'); use(x); assert.equal(d.read(x), 'kept'); use(x); assert.deepEqual([d.read(x), d.read(x, 'assets/a.webp')], ['two', 'PIC']); }
});

test('a kept version the app came with, or runs already, is not fetched', async t => {
  const d = device(t, ONE); d.site = TWO;
  await d.boot().update(); const v = d.boot(); d.asked.length = 0;
  assert.equal(await v.update({ online: true, kept: 'bbbbbbbb' }), 'current');
  assert.equal(await v.update({ online: true, kept: 'aaaaaaaa' }), 'ready');
  assert.deepEqual(d.asked, []);
  use(v); assert.deepEqual([d.read(v), v.visiting?.sha], ['one', ONE.sha]);
  use(v); assert.deepEqual([d.read(v), v.visiting], ['two', null]);
  // that copy does not start: nothing is held against it, and the usual one is next
  await v.update({ online: true, kept: 'aaaaaaaa' }); use(v); v.failed(v.running, 'slow');
  assert.deepEqual([v.visiting, v.pick().sha, v.state.bad], [null, TWO.sha, []]);
  // an update that is ready but not loaded yet: that is an update, not a visit
  const e = device(t, ONE); e.site = TWO; const w = e.boot(); await w.update();
  assert.equal(await w.update({ online: true, kept: 'bbbbbbbb' }), 'ready'); use(w);
  assert.deepEqual([e.read(w), w.visiting], ['two', null]);
});

test('a deploy while on a kept version: the quiet check gets it, and the way back leads to it', async t => {
  const d = await current(t), { v } = d;
  await v.update(toKept); use(v); d.asked.length = 0;
  assert.equal(await v.update(), 'current'); assert.deepEqual(d.asked, ['version.txt']);   // the usual one is up to date
  d.site = build(id('4'), 400, { 'src/main.js': 'four' }, 'dddddddd');
  assert.equal(await v.update(), 'ready'); assert.equal(d.read(v), 'kept');
  assert.equal(d.read(v, 'src/old.js'), 'old');                   // its files stay while it runs
  assert.equal(await v.update(online), 'ready'); use(v); assert.equal(d.read(v), 'four');
  // and without the quiet check in between; the last kept version is still here after all that
  await v.update(toKept); use(v); d.site = build(id('6'), 500, { 'src/main.js': 'six' }, 'eeeeeeee'); d.asked.length = 0;
  assert.equal(await v.update(online), 'ready'); use(v); assert.equal(d.read(v), 'six');
  d.asked.length = 0; assert.equal(await v.update(toKept), 'ready'); assert.deepEqual(d.asked, []);
});

test('from one kept version straight to another: one at a time on the device', async t => {
  const d = await current(t), { v } = d, OTHER = build(id('8'), 120, { 'src/main.js': 'other' }, 'ffffffff'); d.kept.ffffffff = OTHER;
  await v.update(toKept); use(v);
  assert.equal(await v.update({ online: true, kept: 'ffffffff' }), 'ready'); assert.equal(d.read(v), 'kept');
  use(v); assert.deepEqual([d.read(v), v.visiting?.sha], ['other', OTHER.sha]);
  use(v); assert.equal(d.read(v), 'two');
  d.site = build(id('4'), 400, { 'src/main.js': 'four' }); await v.update();   // (a download tidies up)
  assert.ok(!fs.existsSync(path.join(d.home, 'game', KEPT.sha + '.json')) && fs.existsSync(path.join(d.home, 'game', OTHER.sha + '.json')));
});

test('a kept version that cannot be had changes nothing', async t => {
  const d = await current(t), { v } = d;
  for (const [what, alter] of [['gone', () => null], ['a sign-in page', () => '<html>Welcome</html>'], ['another version', (p, b) => (p.endsWith('bundle.json') ? TWO.bundle : b)], ['a missing file', (p, b) => (p.endsWith('old.js') ? null : b)], ['a wrong file', (p, b) => (p.endsWith('old.js') ? 'bad' : b)]]) {
    d.alter = alter;
    assert.equal(await v.update(toKept), 'failed', what);
    assert.deepEqual([v.wanted().sha, v.pick().sha], [TWO.sha, TWO.sha], what);
  }
  d.alter = null;
  assert.equal(await v.update(toKept), 'ready');                  // ready, and then the site's own was asked for after all
  d.site = build(id('4'), 400, { 'src/main.js': 'four' }); assert.equal(await v.update(online), 'ready'); assert.equal(v.wanted().sha, id('4'));
  d.kept.cccccccc = build(id('5'), 150, {}, 'cccccccc', 2);       // needs a newer app
  const e = device(t, ONE); e.site = TWO; e.kept = d.kept; assert.equal(await e.boot().update(toKept), 'store');
  assert.equal(await e.boot({ enabled: false }).update(toKept), 'store');
});

test('a kept version that does not start: the usual one loads; broken code is not tried again, a slow start is', async t => {
  for (const broken of [true, false]) {
    const d = await current(t), { v } = d;
    await v.update(toKept); v.loading(v.wanted()); assert.equal(d.read(v), 'kept');
    v.failed(v.running, 'test', broken); v.loading(v.pick()); v.booted(v.running);
    assert.deepEqual([d.read(v), v.visiting], ['two', null]);
    assert.equal(await v.update(toKept), broken ? 'failed' : 'ready');
    assert.equal(d.read(d.boot()), 'two');
    if (broken) continue;
    // one that has started before is not ruled out by one bad start, and a damaged file is fetched again
    use(v); v.failed(v.running, 'test', true); use(v); assert.equal(await v.update(toKept), 'ready');
    fs.writeFileSync(path.join(d.home, 'game', 'f', hash('kept')), 'kepX');
    v.loading(v.wanted()); v.failed(v.running, 'test', true); use(v); d.asked.length = 0;
    assert.equal(await v.update(toKept), 'ready'); assert.deepEqual(d.asked, ['v/cccccccc/bundle.json', 'v/cccccccc/src/main.js']);
  }
});

test('what update.get may name: nothing, or a race version with its own folder', () => {
  assert.equal(keptRace({}), null); assert.equal(keptRace(), null);
  assert.equal(keptRace({ race: '0123456789abcd', at: '/v/0123456789abcd/' }), '0123456789abcd');
  for (const bad of [{ race: '0123456789abcd' }, { at: '/v/0123456789abcd/' }, { race: '0123456789abcd', at: '/v/aaaaaaaaaaaaaa/' }, { race: '0123456789abcd', at: 'https://evil/v/0123456789abcd/' }, { race: '../../etc', at: '/v/../../etc/' }, { race: 7, at: '/v/7/' }, { race: ['0123456789abcd'], at: '/v/0123456789abcd/' }])
    assert.equal(keptRace(bad), undefined, JSON.stringify(bad));
});

test('one file that cannot be had ends the whole download before it is reported', async t => {
  const d = device(t, ONE), files = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`src/f${i}.js`, `file ${i}`])); d.site = build(id('2'), 200, files);
  d.alter = async (p, b) => { if (p === 'src/f3.js') return null; if (p.startsWith('src/')) await new Promise(r => setTimeout(r, 400)); return b; };
  const v = d.boot(); assert.equal(await v.update({ online: true }), 'failed');
  assert.equal(v.job, null); const asked = d.asked.length;
  await new Promise(r => setTimeout(r, 900)); assert.equal(d.asked.length, asked);
});

test('a slow file is waited for as long as it keeps coming, and a silent one is not', async t => {
  const later = setTimeout, disk = () => new Promise(r => later(r, 2));   // the files are written in real time
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const d = device(t, ONE); d.site = TWO;
  // src/new.js comes one letter at a time, 20 s apart; with `stall`, nothing after the first
  const letters = async function* (signal, stall) { for (const c of 'new') { yield Buffer.from(c); await new Promise((ok, no) => { if (!stall) setTimeout(ok, 20000); signal.addEventListener('abort', () => no(signal.reason)); }); } };
  for (const stall of [false, true]) {
    const v = d.boot(), plain = v.fetch;
    v.fetch = async (url, o) => (url.includes('src/new.js') ? { status: 200, body: letters(o.signal, stall) } : plain(url, o));
    fs.rmSync(path.join(d.home, 'game'), { recursive: true, force: true });
    let answer = null; v.update({ online: true }).then(a => { answer = a; });
    for (let i = 0; i < 60 && !answer; i++) { await disk(); t.mock.timers.tick(5000); await disk(); }
    assert.equal(answer, stall ? 'failed' : 'ready');
  }
});

test('a file that a virus scanner holds for a moment does not end an update', async t => {
  const busy = () => Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
  const { renameSync } = fs, { rename } = fs.promises, held = new Map();
  // every file is held twice, the list of files and the state too
  const twice = to => { const n = held.get(to) || 0; held.set(to, n + 1); if (n < 2) throw busy(); };
  t.after(() => { fs.renameSync = renameSync; fs.promises.rename = rename; });
  const d = device(t, ONE); d.site = TWO;
  const v = d.boot();
  fs.renameSync = (from, to) => { twice(to); renameSync(from, to); };
  fs.promises.rename = async (from, to) => { twice(to); return rename(from, to); };
  assert.equal(await v.update(), 'ready');
  assert.ok(held.size >= 5 && [...held.values()].every(n => n >= 3), 'each was held');
  assert.equal(d.read(d.boot()), 'two');
  assert.deepEqual(fs.readdirSync(path.join(d.home, 'game', 'f')).filter(f => f.endsWith('.part')), []);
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
