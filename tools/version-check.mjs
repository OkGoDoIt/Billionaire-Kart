#!/usr/bin/env node
/* One version per race, end to end: the real server on Postgres, a site that gets deployed while people play, and real
   browsers (docs/native/offline-updates.md, the state table; docs/online-protocol.md, "One version per race"). The
   rules themselves are in the server's VersionTests; this is what players see.
     - a page that is current goes straight in;
     - a tab left open across a deploy gets the new version when Online is pressed, and lands in Online with no tap;
     - a deploy while a room is in its lobby: everyone moves and is back in the same room;
     - a deploy during a race: the race goes on, the results show, then both move and see the same results again;
     - someone who leaves the room while the results are up before a move is not put back into it;
     - an old tab that opens a friend's room link gets the new version and then the room;
     - a friend who opens the link during a race from before the deploy is told a race is on;
     - a tab from before files recorded themselves, and one that the new online module does not fit, both move;
     - a deploy that also restarts the server: the room has gone, and the hub says so;
     - Safari, which reuses scripts the page before had preloaded, is current after one reload as well;
     - a page that keeps getting one old file never loops and never gets in: it says so, and Try again works once the
       file is right.
   Then the same server with two real versions side by side: the site's, and the one a store build carries, which cannot
   change (the second state table in the same document; the numbers there are K1 and so on):
     - a store player, left behind by a deploy, makes a friends' room; a browser joins by link, moves, and they race, each
       on files of the same version; when the store player leaves, the browser is back on the site's version;
     - a store player joins a browser's room; leaving Online leads back to the main menu of the current game;
     - Find a Race brings the two together, in whichever order they come;
     - a page that is reloaded, or that is closed and opened again, on a kept version;
     - two store builds of different versions; a store build whose version is no longer kept;
     - a move that has lost its point is called off: the store player leaves while the others read the results or fetch the
       version, or one of the others leaves the room;
     - a kept version that lacks a file, that does not start, or that has gone; with strangers and with friends;
     - an app that updates, whose kept version does not start: it is tried once, and again only when asked;
     - Safari there and back.
   Builds and starts the server itself, on its own port (BK_PORT, 5213) and database, and removes both. Needs Playwright's
   Chromium and WebKit (npx playwright install chromium webkit).
   Usage: node tools/version-check.mjs [--out dir] [--kept: only the second part]
   --apple runs against the registered App Store edition and its actual web counterpart, with a later site deploy and a restart. */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, openSync, symlinkSync, renameSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { takeSlot } from './slot.mjs';
import { siteMaker } from './site-variants.mjs';
import { build, keep, readList } from './keep-versions.mjs';
import { checkArchive } from '../apps/apple/scripts/check-archive.mjs';

// Outside the local server range (src/core/server.js) the game runs
// offline, so waiting for a room there would only time out.
const PORT = Number(process.env.BK_PORT || 5213);
if (!Number.isInteger(PORT) || PORT < 5200 || PORT > 5399) throw new Error('BK_PORT must be 5200–5399 for online play on localhost');
await takeSlot('version check');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apple = process.argv.includes('--apple');
const i = process.argv.indexOf('--out'), out = resolve(i > 0 ? process.argv[i + 1] : join(tmpdir(), apple ? 'bk-version-check-apple' : 'bk-version-check'));
// --out is for evidence. Never recursively delete a caller's directory, or another run's game.
mkdirSync(out, { recursive: true });
const scratch = mkdtempSync(join(tmpdir(), 'bk-version-sites-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
const DB = `billionaire_kart_version_check_${process.pid}`, BASE = `http://localhost:${PORT}/`, PROJECT = join(ROOT, 'server/src/BillionaireKart.Server');
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); };

const make = siteMaker(join(scratch, 'sites'));
const A = make('a', 'same'), B = make('b', 'race', 10), C = make('c', 'words', 20), D = make('d', 'fit', 30);
ok(A.race !== B.race && A.race === C.race, `a change to race code changes the race version, a change to words does not (${A.race}, ${B.race}, ${C.race})`);
const current = join(scratch, 'current');
const deploy = site => { symlinkSync(site.dir, current + '.new'); renameSync(current + '.new', current); };

let server = null, browser = null, safari = null;
const cleanUp = () => { try { server?.kill('SIGKILL'); } catch { /* gone */ } try { execFileSync('dropdb', ['--if-exists', '--force', DB], { stdio: 'ignore' }); } catch { /* best effort */ } };
process.on('exit', cleanUp);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));

try {
  if (await fetch(BASE + 'healthz').then(() => true, () => false)) throw new Error(`something else is using port ${PORT}`);
  execFileSync('dotnet', ['build', PROJECT, '-v', 'q', '-nologo'], { stdio: ['ignore', 'ignore', 'inherit'] });
  execFileSync('createdb', [DB]);
  deploy(A);
  const log = openSync(join(out, 'server.log'), 'w');
  const startServer = () => spawn('dotnet', [join(PROJECT, 'bin/Debug/net10.0/BillionaireKart.Server.dll'), '--urls', BASE], { cwd: PROJECT, stdio: ['ignore', log, log],
    env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', ConnectionStrings__Kart: `Host=localhost;Database=${DB}`, Kart__StaticRoot: current, Kart__SiteRoot: '', Kart__KeyDirectory: join(scratch, 'keys') } });
  server = startServer();
  const health = () => fetch(BASE + 'healthz').then(r => r.json()).catch(() => null);
  const serverUp = async () => { for (let n = 0; !(await health()); n++) { if (n > 120 || server.exitCode != null) throw new Error(`the server did not start; see ${join(out, 'server.log')}`); await new Promise(r => setTimeout(r, 250)); } };
  await serverUp();
  const serverHas = async race => { for (let n = 0; n < 40; n++) { if ((await health())?.race === race) return true; await new Promise(r => setTimeout(r, 250)); } return false; };
  ok(await serverHas(A.race), 'the server takes its race version from the site');

  const launch = () => chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
    .catch(() => chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] }));
  browser = await launch();
  const player = async (name, on = null, mobile = false) => {
    const ctx = await (on || browser).newContext(mobile ? { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }));
    const page = await ctx.newPage();
    page.loads = 0; page.who = name;
    page.on('pageerror', e => ok(false, `${name}: page error ${e.message}`));
    page.on('load', () => { page.loads++; });
    return page;
  };
  const screen = (p, name, ms = 60000) => p.waitForFunction(n => window.BK?.app?.menus?.screen?.spec.name === n, name, { timeout: ms }).then(() => true, () => false);
  const enterTitle = async p => {
    // The title can appear before main.js finishes reading the room link.
    await p.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'title' && !document.getElementById('boot'), null, { timeout: 60000 });
    p.loads = 0; await p.keyboard.press('Enter');
  };
  const title = async (p, url = '') => { await p.goto(BASE + (url ? '' : 'play') + url);   // a link opens the game at /, as links always have; without one the game is at /play
    await enterTitle(p); };
  const version = p => p.evaluate(async () => (await import(new URL('src/core/version.js', location.href).href)).raceVersion());
  const inRoom = (p, code, name) => p.waitForFunction(([c, n]) => { const o = window.BK?.app?.online; return o?.conn?.ready && !o.updating && o.room?.code === c && o.mine()?.connected && BK.app.menus.screen?.spec.name === n; }, [code, name], { timeout: 60000 }).then(() => true, () => false);
  const words = p => p.evaluate(() => document.querySelector('.menu-layer')?.innerText.replace(/\s+/g, ' ').trim());
  const press = (p, label) => p.evaluate(l => [...document.querySelectorAll('.menu-layer .btn')].find(b => b.querySelector('.btn-label')?.textContent === l).click(), label);
  const online = p => p.evaluate(() => BK.app.online?.state);
  const ready = p => p.waitForFunction(() => window.BK?.app?.online?.state === 'ready', null, { timeout: 60000 }).then(() => true, () => false);
  const shot = (p, name) => p.screenshot({ path: join(out, name + '.png') });

  // The Online hub no longer starts legacy rooms. A party link still does, including after a version move.
  const createRoom = (p, party) => p.evaluate(c => c ? BK.app.online.enter({ go: 'create', party: c }) : BK.app.online.create(), party);
  const pick = async p => {
    // A new room opens before the picker. Joining by link can go straight to the picker.
    await p.waitForFunction(() => ['onlineRoom', 'onlineRacers'].includes(window.BK?.app?.menus?.screen?.spec.name), null, { timeout: 10000 });
    if (await p.evaluate(() => BK.app.menus.screen.spec.name === 'onlineRoom')) {
      if (await p.evaluate(() => !!BK.app.online.mine()?.racer)) return;
      await press(p, 'Pick a racer');
    }
    if (await screen(p, 'onlineRacers', 10000)) await p.evaluate(() => document.querySelector('.r-go').click());
  };
  const raceTogether = async (a, b, hostOnly = false) => {
    await a.evaluate(() => {
      const c = BK.app.online.conn;
      c.send({ t: 'rules', rules: { cpus: false } });
      c.send({ t: 'start' });
    });
    await Promise.all((hostOnly ? [a] : [a, b]).map(async p => {
      await p.waitForFunction(() => BK.app.online.room?.phase === 'track');
      await p.evaluate(() => BK.app.online.conn.send({ t: 'track', id: 'silicon-valley' }));
    }));
  };
  const racing = p => p.waitForFunction(() => BK.app.session?.net && !BK.app.attract && BK.app.session.race.time > 3, null, { timeout: 60000 }).then(() => true, () => false);
  let code = null;

  if (!apple && !process.argv.includes('--kept')) {
  // current already: straight in, the page never reloads
  const one = await player('one'), two = await player('two');
  await title(one); await screen(one, 'main');
  await one.waitForFunction(() => BK.app.onlineState === 'ok');
  const t0 = Date.now();
  await press(one, 'Online');
  ok(await ready(one) && one.loads === 0 && await version(one) === A.race, `a current page goes straight in (${Date.now() - t0} ms to the hub)`);

  // a tab open across a deploy
  await title(two); await screen(two, 'main');
  deploy(B); await serverHas(B.race);
  const t1 = Date.now();
  await press(two, 'Online');
  ok(await two.waitForFunction(r => window.BK?.app?.online?.state === 'ready', null, { timeout: 60000 }).then(() => true, () => false) && await version(two) === B.race && two.loads >= 1 && await screen(two, 'online', 100),
    `a tab left open across a deploy moves to the new version and lands in Online by itself (${Date.now() - t1} ms)`);
  ok(await two.evaluate(() => !location.search), 'and its address is clean again');

  // the first page has been in the hub all along: it is moved when it asks for a room, and gets the room
  await createRoom(one, '950-001');
  ok(await one.waitForFunction(() => window.BK?.app?.online?.room && BK.app.online.conn.ready, null, { timeout: 60000 }).then(() => true, () => false) && await version(one) === B.race, 'a page in the hub across a deploy asks for a room, moves, and gets its room with no second tap');
  code = await one.evaluate(() => BK.app.online.room.code);
  await pick(one);

  // an old tab with a friend's link
  deploy(A); await serverHas(A.race);   // (and a rollback, for the room: everyone moves back)
  ok(await inRoom(one, code, 'onlineRoom') && await version(one) === A.race, 'a rollback while the room is in its lobby: back in the same room on the version the site serves');
  await title(two, `?room=${code}&netauto=1&netlaps=1`);
  await pick(two);
  ok(await inRoom(two, code, 'onlineRoom'), 'a friend on the same version joins by link');
  deploy(B); await serverHas(B.race);
  await one.waitForFunction(() => /Updating the game/.test(document.querySelector('.ol-pill')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  await one.screenshot({ path: join(out, 'lobby-updating.png'), timeout: 3000 }).catch(() => {});   // the page may be gone before it is taken
  ok((await Promise.all([inRoom(one, code, 'onlineRoom'), inRoom(two, code, 'onlineRoom')])).every(Boolean) && await version(one) === B.race && await version(two) === B.race, 'a deploy in the lobby: both are back in the room on the new version');
  ok(await one.evaluate(() => BK.app.online.room.members.length === 2 && BK.app.online.room.host === BK.app.online.you && !!BK.app.online.mine().racer), 'with the same host, seats, and racers');

  // a deploy during a race (one lap, every kart on the autopilot)
  for (const p of [one, two]) await p.evaluate(() => { BK.app.online.auto = true; BK.app.online.laps = 1; });
  await raceTogether(one, two);
  ok((await Promise.all([one, two].map(racing))).every(Boolean), 'a race starts');
  one.loads = two.loads = 0;
  deploy(A); await serverHas(A.race);
  await one.waitForTimeout(6000);
  ok(one.loads === 0 && two.loads === 0 && await one.evaluate(() => BK.app.session?.net && BK.app.session.race.state !== 'done' && !document.querySelector('.ol-pill')), 'a deploy during the race: it goes on, and nobody is told');
  ok(await version(one) === B.race, 'on the version it began on');
  const late = await player('late');
  await title(late, `?room=${code}`);
  ok(await late.waitForFunction(c => BK.app.online?.room?.code === c && BK.app.menus.screen?.spec.name === 'onlineRoom', code, { timeout: 60000 }).then(() => true, () => false), 'a friend on the new version opens the link during that race and gets the room');
  const said = await words(late);
  ok(await late.evaluate(() => BK.app.online.room.phase === 'race' && !!document.querySelector('.ol-foot .ol-wait')?.innerText.trim()) && !/Reconnecting/.test(said), `and is told a race is on: "${said}"`);
  await late.waitForTimeout(1500); await shot(late, 'late-friend');
  await late.context().close();
  ok((await Promise.all([one, two].map(p => p.waitForFunction(() => BK.app.menus.screen?.spec.name === 'onlineResults', null, { timeout: 240000 }).then(() => true, () => false)))).every(Boolean), 'the results show');
  await shot(one, 'results-before');
  const table = p => p.evaluate(() => JSON.stringify(BK.app.online.room.last.results.map(r => [r.racer, r.rank, r.time])));
  const was = await table(one);
  await one.waitForTimeout(3500);
  ok(one.loads === 0, 'and stay for a few seconds');
  ok((await Promise.all([one, two].map(p => inRoom(p, code, 'onlineResults')))).every(Boolean) && await version(one) === A.race && await version(two) === A.race, 'then both move to the new version and are back at the results');
  ok(await table(one) === was && await table(two) === was, 'the same results');
  await shot(one, 'results-after');

  // the next deploy, with those results still up: one of them leaves while the game waits to move
  deploy(B); await serverHas(B.race); two.loads = 0;
  await two.waitForFunction(() => /Updating the game/.test(document.querySelector('.ol-pill')?.textContent || ''), null, { timeout: 10000 });
  await press(two, 'Leave');
  ok(await inRoom(one, code, 'onlineResults') && await version(one) === B.race, 'a deploy at the results moves the one who stays');
  await two.waitForFunction(() => !/Updating/.test(document.querySelector('.ol-pill')?.textContent || '') && window.BK?.app?.online?.state === 'ready', null, { timeout: 60000 }).catch(() => {});
  ok(two.loads === 1 && await version(two) === B.race && await two.evaluate(() => !BK.app.online.room && BK.app.menus.screen?.spec.name === 'online'), 'and the one who left is current too, at the hub, not back in the room');

  // a deploy that also restarts the server: the rooms have gone, and nobody is sent looking for one
  await createRoom(two);
  await two.waitForFunction(() => BK.app.online.room && BK.app.online.conn.ready, null, { timeout: 20000 });
  await pick(two); two.loads = 0;
  const stopped = new Promise(r => server.on('exit', r)); server.kill('SIGINT'); await stopped;
  deploy(A); server = startServer(); await serverUp();
  ok(await two.waitForFunction(() => window.BK?.app?.online?.state === 'ready' && BK.app.online.conn?.ready && /That room closed for an update\./.test(document.querySelector('.menu-layer')?.innerText || ''), null, { timeout: 60000 }).then(() => true, () => false) && await version(two) === A.race && two.loads === 1,
    `a restart with a deploy: current, at the hub, and told why: "${await words(two)}"`);
  await two.waitForTimeout(1500); await shot(two, 'room-closed');

  // a tab whose files were loaded before they recorded themselves
  const before = await player('before');
  await before.route('**/*.js', async r => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace(/\n;\(globalThis\.BKR\?\?=.*\n/, '\n') }); });
  await title(before); await screen(before, 'main'); await before.waitForFunction(() => BK.app.onlineState === 'ok');
  await before.unroute('**/*.js');
  await press(before, 'Online');
  ok(await ready(before) && before.loads === 1 && await version(before) === A.race, 'a tab from before files recorded themselves moves before it can race');
  await before.context().close();

  // a tab that the new online module does not fit
  const misfit = await player('misfit');
  await title(misfit); await screen(misfit, 'main'); await misfit.waitForFunction(() => BK.app.onlineState === 'ok');
  deploy(D); await serverHas(D.race);
  await press(misfit, 'Online');
  ok(await ready(misfit) && misfit.loads === 1 && await version(misfit) === D.race && await misfit.evaluate(() => globalThis.fits === true), 'a tab that the new online module does not fit moves by itself, and is in Online');
  await misfit.context().close();

  // one file stuck in some cache: never in, never round in circles, and fine once the file is right
  const three = await player('three');
  const stale = readFileSync(join(B.dir, 'src/race/kart.js'), 'utf8');
  await three.route('**/src/race/kart.js', r => r.fulfill({ contentType: 'text/javascript', body: stale }));
  await title(three); await screen(three, 'main'); await three.waitForFunction(() => BK.app.onlineState === 'ok');
  await press(three, 'Online');
  ok(await three.waitForFunction(() => window.BK?.app?.online?.state === 'stuck', null, { timeout: 60000 }).then(() => true, () => false), 'a page with one old file is turned away');
  await three.waitForTimeout(4000);
  ok(three.loads === 1 && await online(three) === 'stuck' && /Couldn’t update the game/.test(await words(three)), `after one reload it stops and says so: "${await words(three)}"`);
  await shot(three, 'stuck');
  await three.unroute('**/src/race/kart.js');
  ok(await version(three) === 'mixed', 'its own version says so too');
  await press(three, 'Try again');
  ok(await three.waitForFunction(() => window.BK?.app?.online?.state === 'ready', null, { timeout: 60000 }).then(() => true, () => false), 'Try again works once the file is right');
  await browser.close();

  // Safari's engine, in its lobby and at its hub
  deploy(A); await serverHas(A.race);
  safari = await webkit.launch({ headless: true });
  const four = await player('four', safari);
  await title(four); await screen(four, 'main'); await four.waitForFunction(() => BK.app.onlineState === 'ok');
  await press(four, 'Online'); await ready(four); await createRoom(four);
  await four.waitForFunction(() => BK.app.online.room, null, { timeout: 20000 });
  await pick(four);
  code = await four.evaluate(() => BK.app.online.room.code);
  for (const site of [B, A]) {
    four.loads = 0;
    deploy(site); await serverHas(site.race);
    ok(await inRoom(four, code, 'onlineRoom') && four.loads === 1 && await version(four) === site.race, `Safari: a deploy in the lobby, and back in the room after one reload (${four.loads} reloads, ${await version(four)})`);
  }
  await shot(four, 'safari');
  await four.context().close();
  }

  // ---------- two versions side by side ----------
  if (!browser.isConnected()) browser = await launch();
  safari ||= await webkit.launch({ headless: true });
  const step = msg => console.log(`     ${msg}`);
  let K = A, appFiles = A;
  const N = B;
  const archive = join(scratch, 'Test.xcarchive');
  const checkUpload = (app, options) => checkArchive(app, archive, BASE + 'healthz', options);
  let keptStats;
  const deployKept = () => { keptStats = keep(N.dir, K.dir); deploy(N); };
  if (apple) {
    const list = readList(readFileSync(join(ROOT, 'apps/store-versions.json'), 'utf8'));
    const ios = list.findLast(e => e.store === 'appstore'), mac = list.findLast(e => e.store === 'macappstore');
    if (!ios || !mac || ios.commit !== mac.commit || ios.race !== mac.race) throw new Error('Expected one Apple release commit across iPhone, iPad, and Mac');
    const frozen = store => {
      const dir = build(ios.commit, join(scratch, store ? 'apple' : 'web'), store);
      const manifest = JSON.parse(readFileSync(join(dir, 'bundle.json'), 'utf8'));
      if (manifest.race !== ios.race || (manifest.edition === 'store') !== store) throw new Error('Wrong frozen game or edition');
      return { dir, race: manifest.race, sha: manifest.sha };
    };
    K = frozen(false); appFiles = frozen(true);
    if (K.race === N.race) throw new Error('This case needs a different web race version');
    step(`Apple ${ios.version} at ${ios.commit} with web race ${N.race}`);
    // TestFlight can deliver the app before its race version has been deployed.
    for (const product of ['BillionaireKart.app', 'Billionaire Kart.app/Contents/Resources']) {
      const dir = join(archive, 'Products/Applications', product);
      mkdirSync(dir, { recursive: true });
      symlinkSync(appFiles.dir, join(dir, 'Game'));
    }
    deploy(K);
    ok(await serverHas(K.race) && await checkUpload('ios').then(() => false, e => e.message.includes(K.race) && e.message.includes('--add testflight')),
      'the current race alone cannot go to TestFlight because the next deploy could remove it');
    deploy(N);
    ok(await serverHas(N.race) && await checkUpload('mac').then(() => false, e => e.message.includes(K.race)),
      'a healthy server without the archived race blocks the upload');
    ok(await checkUpload('ios', { entry: ios, waitMs: 20000, onWait: deployKept }) === K.race,
      'the pending iOS upload resumes after the registered release deploys');
    ok(await checkUpload('mac', { entry: { ...mac, race: N.race } }).then(() => false, e => e.message.includes('does not match')),
      'an archive with the wrong race for its registration cannot be uploaded');
  } else deployKept();
  const folder = `/v/${K.race}/`;
  const keeps = async (...races) => { for (let n = 0; n < 40; n++) { if (JSON.stringify((await health())?.kept) === JSON.stringify(races)) return true; await new Promise(r => setTimeout(r, 250)); } return false; };
  ok(await serverHas(N.race) && await keeps(K.race), `the site serves ${N.race} and keeps ${K.race}: ${keptStats.files} files, ${keptStats.linked} of them shared, ${Math.round(keptStats.bytes / 1024)} KB more`);
  if (apple) ok(await checkUpload('mac') === K.race, 'the same archive can go to TestFlight once its race is kept');

  /* A store build as the server sees it: the game from its own files at an app's own address, with no way to update them. */
  const APP = 'https://appassets.androidplatform.net', TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json', webp: 'image/webp', png: 'image/png', mp3: 'audio/mpeg', woff2: 'font/woff2' };
  const storeApp = async (name, site, shell = {}) => {
    const page = await player(name), files = page.runs = { site };
    await page.context().route(APP + '/**', r => {
      const path = new URL(r.request().url()).pathname.slice(1) || 'index.html';
      if (files.hang && path === 'src/main.js') { r.fulfill({ contentType: 'text/javascript', body: 'await new Promise(() => {});' }); return; }
      try { r.fulfill({ contentType: TYPES[path.split('.').pop()] || 'application/octet-stream', body: readFileSync(join(files.site.dir, path)) }); } catch { r.fulfill({ status: 404 }); }
    });
    await page.context().addInitScript(([site, more]) => {
      if (!location.host.startsWith('appassets.')) return;
      window.BKShell = { v: 1, platform: 'ios', os: 'ios', form: 'desktop', store: 'appstore', shellVersion: '1.0.0', shellBuild: '1', caps: [], mode: 'bundled', liveOrigin: site, bundledBuild: '', launchUrl: null, save: {}, post() {}, listen() {},
        ...more, ...JSON.parse(sessionStorage.getItem('test-shell') || '{}') };
      if (more.caps) Object.assign(window.BKShell, { post: text => window.__post(text), listen: fn => { window.__hear = fn; } });
    }, [BASE.slice(0, -1), shell]);
    await page.context().grantPermissions(['local-network-access'], { origin: APP }).catch(() => {});   // Chrome asks before a page of a public address talks to this machine
    page.on('console', m => { if (m.type() === 'error') console.log(`     ${name}: ${m.text()}`); });
    // Both a frozen store game with a timed title and a current app reveal Main on their own.
    await page.goto(APP + '/');
    await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'main' && !document.getElementById('boot'), null, { timeout: 60000 });
    page.loads = 0;
    await page.waitForFunction(() => BK.app.onlineState === 'ok', null, { timeout: 20000 });
    await press(page, 'Online');
    return page;
  };
  /* An app that updates, as its page sees it: it fetches the kept version at once, loads it when asked, and goes back to its
     usual one when told, or when the kept one `hangs` (here after a second, not ten). page.runs.starts counts the loads. */
  const updatingApp = async name => {
    let page, coming = false;
    const load = async (kept, url) => {
      Object.assign(page.runs, { site: kept ? K : N, hang: kept && page.runs.hangs, starts: (page.runs.starts || 0) + (kept ? 1 : 0) });
      await page.evaluate(s => sessionStorage.setItem('test-shell', s), JSON.stringify({ kept, launchUrl: url }));
      await page.goto(APP + '/', { waitUntil: 'commit' }).catch(() => {});
      if (page.runs.hang) setTimeout(() => load(false, url), 1000);
    };
    const context = browser.contexts().length;
    const opened = storeApp(name, N, { store: null, caps: ['updates', 'updates.kept'] });
    for (let n = 0; browser.contexts().length === context && n < 100; n++) await new Promise(r => setTimeout(r, 10));
    await browser.contexts().at(-1).exposeBinding('__post', ({ page: p }, text) => {
      const m = JSON.parse(text);
      if (m.cmd === 'update.get') { coming = !!m.args.race; p.evaluate(id => window.__hear(JSON.stringify({ re: id, ok: true, value: { result: 'ready' } })), m.id).catch(() => {}); }
      else if (m.cmd === 'update.use') { const kept = coming; coming = false; setTimeout(() => load(kept, m.args.url ?? null)); }
    });
    page = await opened;
    return page;
  };
  const at = p => new URL(p.url()).pathname;
  const ranOn = p => p.evaluate(() => Object.values(globalThis.BKR).length && [...new Set(performance.getEntriesByType('resource').map(e => e.name).filter(n => /\.js$/.test(n)).map(n => (/\/v\/[0-9a-f]+\//.exec(n) || ['/'])[0]))].join());
  const friendsRoom = async p => { await createRoom(p); await p.waitForFunction(() => BK.app.online.room && BK.app.online.conn.ready, null, { timeout: 20000 }); await pick(p); return p.evaluate(() => BK.app.online.room.code); };
  const others = (p, n) => p.waitForFunction(n => BK.app.online.room?.members.filter(m => m.connected).length === n, n, { timeout: 60000 }).then(() => true, () => false);
  const moved = async (p, race, path) => (await p.waitForFunction(([path, r]) => location.pathname === path && window.BK?.app?.online?.conn?.ready && !BK.app.online.updating && BK.app.online.conn.opts.race === r, [path, race], { timeout: 60000 }).then(() => true, () => false)) && await version(p) === race;

  // K1, K4: the store player's room, and a friend's link opened at the site's front door
  const shop = await storeApp('store app', appFiles);
  ok(await ready(shop) && await shop.evaluate(() => BK.app.online.conn.opts.move === 'none') && await version(shop) === K.race, 'K1: a store build from before the deploy goes straight into Online');
  code = await friendsRoom(shop);
  const pal = await player('friend', null, apple);
  await title(pal, `?room=${code}`);
  const palMoved = await moved(pal, K.race, folder); await pick(pal);
  ok(palMoved && await inRoom(pal, code, 'onlineRoom'), 'K4: a friend on the current version opens the link, moves, and is in the store player’s room');
  ok(pal.loads === 1, `with one page load (${pal.loads})`);
  ok(await others(shop, 2) && shop.loads === 0 && await ranOn(pal) === folder, `every script of the friend’s page is the kept version’s (${await ranOn(pal)})`);
  ok(await pal.evaluate(c => location.search === `?go=online&room=${c}` && document.querySelector('link[rel=manifest]').href === location.origin + '/manifest.webmanifest', code), 'its address holds the way back, and installing it would install the game itself');
  await pal.waitForFunction(() => !document.getElementById('boot') && !BK.app.wipe.active);
  await shot(pal, 'kept-room-friend'); await shot(shop, 'kept-room-store');
  // The current page may know Watch links
  // while the web archive corresponding to an older store release does not.
  const supportsWatch = site => JSON.parse(readFileSync(join(site.dir, 'bundle.json'), 'utf8')).watchLinks;
  if (apple && supportsWatch(N)) {
    const viewer = await player('spectator', null, true);
    await title(viewer); await screen(viewer, 'main');
    await viewer.waitForFunction(() => BK.app.onlineState === 'ok');
    await press(viewer, 'Online'); await ready(viewer);
    await press(viewer, 'Watch a race'); await screen(viewer, 'onlineWatch');
    await press(viewer, 'Watch friends'); await screen(viewer, 'onlineJoin');
    for (const key of code) await viewer.locator('.ol-key').filter({ hasText: key }).first().tap();
    if (supportsWatch(K)) {
      const unseated = () => viewer.evaluate(c => {
        const o = BK.app.online;
        return o.room?.watching && !o.mine() && o.room.code === c && o.room.members.length === 2 && location.search === '?go=online&watch=' + c;
      }, code);
      ok(await moved(viewer, K.race, folder) && await screen(viewer, 'onlineWatching') && await unseated(), 'the viewer moves to the store game without taking a seat');
      await viewer.reload();
      ok(await screen(viewer, 'onlineWatching') && await unseated(), 'a reload keeps the same spectator role');
      await viewer.getByRole('button', { name: 'Stop watching', exact: true }).tap();
      ok(await screen(viewer, 'online') && await viewer.evaluate(() => !BK.app.online.room && !location.search.includes('watch=')), 'leaving clears the watch link');
      await viewer.keyboard.press('Escape');
      await viewer.waitForFunction(() => location.pathname === '/play' && window.BK?.app?.menus?.screen?.spec.name === 'main');
      ok(await version(viewer) === N.race, 'Back goes to the current game');
    } else {
      await viewer.waitForFunction(() => BK.app.online?.state === 'ready' && !!BK.app.online.notice);
      ok(at(viewer) === '/play' && viewer.loads === 0 && await screen(viewer, 'online'), 'an older archive without watch links cannot turn a viewer into a driver');
    }
    ok(shop.loads === 0 && await others(shop, 2), 'watching leaves the store room and its drivers in place');
    await viewer.context().close();
  }
  // K26
  pal.loads = 0; await pal.reload();
  ok(await inRoom(pal, code, 'onlineRoom') && at(pal) === folder && pal.loads === 1, 'K26: a reload there is back in the room, with no tap');
  // they race, on the same files
  let hostOnly = false;
  if (apple) {
    // A room can connect perfectly even though a rule in the submitted UI is being ignored.
    await press(shop, 'Change rules'); await screen(shop, 'onlineRules');
    const hostPick = shop.getByRole('button', { name: 'Host picks', exact: true });
    hostOnly = await hostPick.isVisible();
    if (hostOnly) await hostPick.click();
    await shop.locator('.ol-cc [data-cc="100"]').click();
    await pal.waitForFunction(host => {
      const r = BK.app.online.room?.rules;
      return r?.cc === 100 && (host ? r.pick === 'host' : r.pick !== 'host');
    }, hostOnly, { timeout: 10000 });
    ok(true, 'the joining browser receives the submitted game’s engine class and ' + (hostOnly ? 'host pick' : 'vote'));
    await shop.waitForFunction(() => !BK.app.wipe.active);
    await shot(shop, 'kept-rules-store');
    await press(shop, 'Done'); await screen(shop, 'onlineRoom');
  }
  for (const p of [shop, pal]) await p.evaluate(() => { BK.app.online.auto = true; });
  await raceTogether(shop, pal, hostOnly);
  ok((await Promise.all([shop, pal].map(racing))).every(Boolean), 'the two race');
  if (apple) ok((await Promise.all([shop, pal].map(p => p.evaluate(() => BK.race.track.id === 'silicon-valley' && BK.app.online.room.rules.cc === 100)))).every(Boolean),
    'both players drive the chosen track at 100cc');
  const karts = await Promise.all([shop, pal].map(p => p.evaluate(() => { const kv = BK.app.session.race.karts; return kv.length; })));
  ok(karts.join() === '2,2' && await version(pal) === await version(shop), `on one version (${await version(shop)})`);
  await shot(pal, 'kept-race-friend'); await shot(shop, 'kept-race-store');
  if (apple) {
    // A second deployment while a frozen build and a mobile browser are driving.
    const next = K.race === A.race ? make('newer', 'fit', 50) : A;
    keep(next.dir, K.dir);
    shop.loads = pal.loads = 0;   // K26 deliberately reloaded the friend's page
    const time = await shop.evaluate(() => BK.race.time);
    deploy(next);
    ok(await serverHas(next.race) && await keeps(K.race), 'the new site still serves the frozen race');
    await shop.waitForFunction(t => BK.race?.time > t + 1, time);
    const together = await Promise.all([shop, pal].map(async p => await racing(p) && await version(p) === K.race));
    ok(shop.loads === 0 && pal.loads === 0 && together.every(Boolean),
      `a website deploy leaves both racers on the submitted game (reloads ${shop.loads}, ${pal.loads})`);
    deploy(N); await serverHas(N.race);
  }
  // K10, K9: the store player goes in the middle of it
  pal.loads = 0;
  await shop.evaluate(() => BK.app.online.leaveRace());
  await pal.waitForTimeout(4000);
  ok(pal.loads === 0, 'K10: the store player leaves during the race, and the friend’s race goes on');
  await pal.evaluate(() => { const A = BK.app; A.online.leaveRoom(); A.online.toScene(() => A.online.show('online')); });
  await screen(pal, 'online');
  ok(at(pal) === folder && pal.loads === 0, 'a hub on the kept version: nothing to load until it is needed');
  await createRoom(pal, '950-002');
  ok(await moved(pal, N.race, '/play') && await pal.waitForFunction(() => BK.app.online.room, null, { timeout: 20000 }).then(() => true, () => false) && pal.loads === 1, 'a room of their own is on the current version, with no second tap');
  await pick(pal);

  // K5, K9: the other way round
  code = await pal.evaluate(() => BK.app.online.room.code); pal.loads = 0;
  await shop.waitForFunction(() => BK.app.menus.screen?.spec.name === 'online', null, { timeout: 20000 });
  await shop.evaluate(c => BK.app.online.join(c), code); await pick(shop);
  ok(await inRoom(pal, code, 'onlineRoom') && await moved(pal, K.race, folder) && await pal.evaluate(() => BK.app.online.room.host === BK.app.online.you && !!BK.app.online.mine().racer), 'K5: a store player joins a browser’s room, and the host is back in it on their version, still the host');
  await shop.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); });
  ok(await moved(pal, N.race, '/play') && await inRoom(pal, code, 'onlineRoom') && pal.loads === 2, 'K9: they leave, and the room goes back by itself');

  if (apple) {
    await shop.evaluate(c => BK.app.online.join(c), code);
    await pick(shop);
    ok(await inRoom(shop, code, 'onlineRoom') && await inRoom(pal, code, 'onlineRoom'), 'both players rejoin before a restart');
    const stopped = new Promise(r => server.once('exit', r)); server.kill('SIGINT'); await stopped;
    server = startServer(); await serverUp();
    await shop.waitForFunction(() => BK.app.online?.conn?.ready && !BK.app.online.room && BK.app.menus.screen?.spec.name === 'online', null, { timeout: 60000 });
    ok(shop.loads === 0 && await version(shop) === K.race, 'a server restart returns the submitted build to the hub without a reload');
    code = await friendsRoom(shop);
    ok(await inRoom(shop, code, 'onlineRoom'), 'the submitted build can immediately host again');
    await shop.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); });
    await pal.context().close();
  } else {
  // K28: the store player is gone again before the host's page has left
  await pal.route('**' + folder + 'vendor/three/build/three.core.js', async r => { await new Promise(t => setTimeout(t, 2500)); await r.continue().catch(() => {}); });
  await pal.waitForTimeout(500); pal.loads = 0;
  await shop.evaluate(c => BK.app.online.join(c), code);
  ok(await pal.waitForFunction(() => /Updating the game/.test(document.querySelector('.menu-layer')?.innerText || ''), null, { timeout: 5000 }).then(() => true, () => false), 'a store player comes into the lobby, and the host’s page gets ready to move');
  await shop.evaluate(() => BK.app.online.leaveRoom());
  ok(await inRoom(pal, code, 'onlineRoom'), 'K28: they go before it has moved: the host is back in the lobby');
  await pal.waitForTimeout(4000);
  ok(pal.loads === 0 && at(pal) === '/play' && await inRoom(pal, code, 'onlineRoom') && !(await pal.evaluate(() => document.querySelector('.ol-pill'))), 'and stays there, without one page load');
  await pal.unrouteAll({ behavior: 'ignoreErrors' });
  await pal.evaluate(() => BK.app.online.conn.t.close());
  ok(await pal.waitForFunction(() => !BK.app.online.conn.ready, null, { timeout: 3000 }).then(() => true, () => false) && await inRoom(pal, code, 'onlineRoom') && pal.loads === 0, 'a connection that drops after that comes back as usual');
  await shop.evaluate(c => BK.app.online.join(c), code);
  ok(await moved(pal, K.race, folder) && await inRoom(pal, code, 'onlineRoom') && pal.loads === 1, 'the next store player to come is met as ever');
  await shop.evaluate(() => BK.app.online.leaveRoom()); await moved(pal, N.race, '/play'); await inRoom(pal, code, 'onlineRoom');

  // K6, K28: a store player comes during a race. At the results one friend leaves, the store player goes, and another comes
  const guest = await player('guest');
  await title(guest, `?room=${code}`); await pick(guest); await inRoom(guest, code, 'onlineRoom');
  for (const p of [pal, guest]) await p.evaluate(() => { BK.app.online.auto = true; BK.app.online.laps = 1; });
  await raceTogether(pal, guest);
  ok((await Promise.all([pal, guest].map(racing))).every(Boolean), 'two friends on the current version race');
  await shop.evaluate(c => BK.app.online.join(c), code); pal.loads = guest.loads = 0;
  ok((await Promise.all([pal, guest].map(p => p.waitForFunction(() => BK.app.menus.screen?.spec.name === 'onlineResults', null, { timeout: 240000 }).then(() => true, () => false)))).every(Boolean) && pal.loads + guest.loads === 0, 'K6: a store player comes meanwhile, and the race goes on to its results');
  await guest.waitForTimeout(1200); await press(guest, 'Leave'); await guest.waitForTimeout(800);
  await shop.evaluate(() => BK.app.online.leaveRoom());
  ok(await inRoom(pal, code, 'onlineResults') && !(await pal.evaluate(() => document.querySelector('.ol-pill'))), 'K28: the store player leaves while the results are being read: the one who stayed goes on reading');
  await pal.waitForTimeout(5500);
  ok(pal.loads === 0 && await pal.evaluate(() => BK.app.menus.screen?.spec.name === 'onlineResults'), 'and is not moved when the time is up');
  ok(guest.loads === 0 && at(guest) === '/play' && await online(guest) === 'ready' && await screen(guest, 'online', 100), 'the one who left is at the hub, and not moved either');
  await createRoom(guest);
  ok(await guest.waitForFunction(() => BK.app.online.room && BK.app.online.mine()?.connected, null, { timeout: 10000 }).then(() => true, () => false) && guest.loads === 0, 'and has a room of their own at once');
  await guest.context().close();
  await shop.evaluate(c => BK.app.online.join(c), code);
  ok(await moved(pal, K.race, folder) && await inRoom(pal, code, 'onlineResults') && pal.loads === 1, 'K6: one who comes and stays: after five seconds the move, and the same results');
  await shop.evaluate(() => BK.app.online.leaveRoom()); await moved(pal, N.race, '/play');
  ok(await inRoom(pal, code, await pal.evaluate(() => BK.app.online.room.phase === 'results' ? 'onlineResults' : 'onlineRoom')), 'K9: and back again after they leave');

  // K30
  await shop.evaluate(() => BK.app.online.show('online'));
  code = await friendsRoom(shop);
  await pal.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); });
  await pal.evaluate(c => BK.app.online.join(c), code);
  await moved(pal, K.race, folder); await pick(pal); await inRoom(pal, code, 'onlineRoom');
  await pal.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); });
  await pal.waitForTimeout(300); await pal.keyboard.press('Escape');
  ok(await pal.waitForFunction(() => location.pathname === '/play' && window.BK?.app?.menus?.screen?.spec.name === 'main' && !document.getElementById('boot'), null, { timeout: 60000 }).then(() => true, () => false) && await version(pal) === N.race && await pal.evaluate(() => !location.search), 'K30: leaving Online on the kept version leads to the main menu of the current game');
  await shot(pal, 'back-at-the-menu');

  // K14: strangers, the store player first. (The waits are long enough for this machine to load a page.)
  await shop.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); });
  await press(shop, 'Find a Race'); await shop.waitForFunction(() => BK.app.online.room?.public, null, { timeout: 20000 });
  await pal.waitForFunction(() => BK.app.onlineState === 'ok'); await press(pal, 'Online'); await ready(pal); pal.loads = 0;
  const pub = await shop.evaluate(() => BK.app.online.room.code);
  await pal.route('**' + folder + 'vendor/three/build/three.core.js', async r => { await new Promise(t => setTimeout(t, 2500)); await r.continue(); });   // a slow line, so there is something to see
  await press(pal, 'Find a Race');
  ok(await pal.waitForFunction(() => /^Online Updating the game$/.test(document.querySelector('.menu-layer')?.innerText.replace(/\s+/g, ' ').trim() || '') && document.querySelector('.ol-update .ol-bar')?.getAttribute('aria-valuenow') > 50, null, { timeout: 10000 }).then(() => true, () => false), 'the move shows "Updating the game", and how far it is');
  await pal.waitForTimeout(600); await shot(pal, 'kept-public-moving');
  await pal.unrouteAll({ behavior: 'ignoreErrors' });
  ok(await moved(pal, K.race, folder) && await pal.waitForFunction(c => BK.app.online.room?.code === c && BK.app.online.mine()?.connected, pub, { timeout: 30000 }).then(() => true, () => false) && pal.loads === 1, 'K14: Find a Race leads to the store player who waits alone, after one move');
  ok(await shop.evaluate(() => BK.app.online.room.members.length === 2 && BK.app.online.room.phase !== 'race'), 'K15: whose race waited');
  await shot(shop, 'kept-public-store');
  for (const p of [pal, shop]) await p.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); });
  await press(pal, 'Find a Race');
  ok(await moved(pal, N.race, '/play') && await pal.waitForFunction(() => BK.app.online.room?.public, null, { timeout: 30000 }).then(() => true, () => false), 'with nobody on that version left, the next race is on the current one');
  pal.loads = 0;
  await press(shop, 'Find a Race');
  ok(await moved(pal, K.race, folder) && await others(shop, 2) && pal.loads === 1, 'K14: and a store player who comes second gets that company too');
  for (const p of [pal, shop]) await p.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); });

  // K12: another store build, on a third version
  code = await friendsRoom(shop);
  const K2 = make('k2', 'race', 5);   // the same change as N with another page around it would be the same race version: so N itself stands in
  ok(K2.race === N.race, 'two commits with the same race code have one race version');
  const shop2 = await storeApp('store app 2', N);
  await ready(shop2); await shop2.evaluate(c => BK.app.online.join(c), code);
  // This is an invitation, not a code typed into the keypad. A mismatch leaves the visitor outside the room.
  ok(await screen(shop2, 'onlineNoRoom', 20000) && await shop2.evaluate(() =>
    !BK.app.online.room && BK.app.menus.screen.spec.params.why === 'version' &&
    [...document.querySelectorAll('.ol-state button')].some(b => b.textContent.includes('Try again'))),
    `K12: two store builds that cannot meet: "${await words(shop2)}"`);
  await shop2.waitForTimeout(800); await shot(shop2, 'another-version');
  await shop2.keyboard.press('Escape');
  ok(await screen(shop2, 'online', 5000), 'and Back leads to the hub');
  await shop2.context().close();

  // K23: a file of the kept version is missing. Friends are told; strangers get a race without it
  // The offline shell does not name this essential multiplayer dependency.
  const hidden = join(N.dir, folder, 'src/net/codec.js');
  renameSync(hidden, hidden + '.gone');
  const lost = await player('lost');
  await title(lost, `?room=${code}`);
  ok(await lost.waitForFunction(() => BK.app.online?.state === 'stuck', null, { timeout: 60000 }).then(() => true, () => false) && lost.loads === 0 && at(lost) === '/play' && /Couldn’t update the game/.test(await words(lost)), `K23: a kept version that lacks a file, on the way to a friend: "${await words(lost)}", and the page is still there`);
  ok(await shop.waitForFunction(() => BK.app.online.room.members.length === 1, null, { timeout: 3000 }).then(() => true, () => false), 'and the friend is not kept waiting');
  renameSync(hidden + '.gone', hidden);
  await press(lost, 'Try again');
  const lostMoved = await moved(lost, K.race, folder); await pick(lost);
  ok(lostMoved && await inRoom(lost, code, 'onlineRoom'), 'Try again goes for the same room, and gets in once the file is there');
  await lost.context().close();
  await shop.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); });
  await press(shop, 'Find a Race'); await shop.waitForFunction(() => BK.app.online.room?.public, null, { timeout: 20000 });
  renameSync(hidden, hidden + '.gone');
  const stranger = await player('stranger');
  await title(stranger); await screen(stranger, 'main'); await stranger.waitForFunction(() => BK.app.onlineState === 'ok'); await press(stranger, 'Online'); await ready(stranger);
  await press(stranger, 'Find a Race');
  ok(await stranger.waitForFunction(r => BK.app.online?.conn?.ready && BK.app.online.room?.public && BK.app.online.mine()?.connected && BK.app.online.conn.opts.race === r, N.race, { timeout: 60000 }).then(() => true, () => false) && stranger.loads === 0, 'K23: with strangers, the player gets a race on the current version instead, without a word');
  renameSync(hidden + '.gone', hidden);

  // K24: it loads and does not start. (Served broken by the network: the files on disk stay right.)
  await shop.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); });
  code = await friendsRoom(shop);
  const broken = await player('broken');
  await broken.route('**' + folder + 'src/game/app.js', r => r.fulfill({ contentType: 'text/javascript', body: 'throw new Error("not today")' }));
  broken.removeAllListeners('pageerror');
  await title(broken, `?room=${code}`);
  ok(await broken.waitForFunction(() => location.pathname === '/play' && window.BK?.app?.online?.state === 'stuck', null, { timeout: 60000 }).then(() => true, () => false) && await version(broken) === N.race && /Couldn’t update the game/.test(await words(broken)), 'K24: a kept version that does not start: the current game loads, and says so');
  await broken.waitForTimeout(3000);
  ok(broken.loads <= 2 && await online(broken) === 'stuck', `and does not go round in circles (${broken.loads} page loads)`);
  await broken.unrouteAll(); await press(broken, 'Try again');
  ok(await moved(broken, K.race, folder), 'Try again takes it there once it starts');
  await broken.evaluate(() => { BK.app.online.leaveRoom(); });
  await broken.context().close(); await stranger.context().close();

  // K24 in an app. It goes back to its usual version by itself, and nobody tells the page why
  const native = await updatingApp('app'); await ready(native);
  ok(await native.evaluate(() => BK.app.online.conn.opts.move === 'any') && await version(native) === N.race, 'an app that updates is current, and can load any version');
  native.runs.hangs = true;
  code = await shop.evaluate(() => BK.app.online.room.code);
  await native.evaluate(c => BK.app.online.join(c), code);
  ok(await native.waitForFunction(() => window.BK?.app?.online?.state === 'stuck', null, { timeout: 60000 }).then(() => true, () => false) && native.runs.starts === 1, `K24: an app’s kept version does not start: "${await words(native)}"`);
  await native.waitForTimeout(5000);
  ok(native.runs.starts === 1 && await online(native) === 'stuck', `and it is not started again by itself (${native.runs.starts})`);
  native.runs.hangs = false; await press(native, 'Try again');
  ok(await native.waitForFunction(() => window.BKShell?.kept && window.BK?.app?.online?.conn?.ready, null, { timeout: 60000 }).then(() => true, () => false) && await version(native) === K.race && await native.evaluate(c => BK.app.online.room?.code === c, code), 'Try again takes it there once it starts');
  await native.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); }); await native.waitForTimeout(300); await native.keyboard.press('Escape');
  ok(await native.waitForFunction(() => window.BKShell?.kept === false && window.BK?.app?.menus?.screen?.spec.name === 'main' && !document.getElementById('boot') && BK.app.onlineState === 'ok', null, { timeout: 60000 }).then(() => true, () => false), 'K30: and leaving Online takes it back');
  await shop.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); });
  await press(shop, 'Find a Race'); await shop.waitForFunction(() => BK.app.online.room?.public, null, { timeout: 20000 });
  native.runs.hangs = true; native.runs.starts = 0;
  await press(native, 'Online'); await ready(native); await press(native, 'Find a Race');
  ok(await native.waitForFunction(() => window.BK?.app?.online?.conn?.ready && BK.app.online.room?.public && BK.app.online.mine()?.connected, null, { timeout: 60000 }).then(() => true, () => false) && native.runs.starts === 1 && await version(native) === N.race, `K24: with strangers, one try, and then a race on the current version (${native.runs.starts})`);
  await native.context().close();

  // K25: an address that was kept somewhere
  await pal.goto(BASE + `v/${'0'.repeat(14)}/?go=online`);
  ok(await moved(pal, N.race, '/play') && await screen(pal, 'online'), 'K25: the address of a kept version that is gone leads to the current game, and into Online');
  await pal.goto(BASE + folder.slice(1));
  ok(await screen(pal, 'title') && at(pal) === '/play', 'and a kept version opened for anything but a race does too');

  // K2: the store build's version is dropped
  await shop.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); });
  rmSync(join(N.dir, 'v'), { recursive: true }); await keeps();
  await createRoom(shop);
  ok(await shop.waitForFunction(() => BK.app.online?.state === 'store' && !BK.app.online.presence, null, { timeout: 20000 }).then(() => true, () => false), `K2: no longer kept: "${await words(shop)}"`);
  await shot(shop, 'update-needed');
  keep(N.dir, K.dir); await keeps(K.race);
  await shop.keyboard.press('Escape'); await screen(shop, 'main'); await press(shop, 'Online'); await ready(shop);

  }

  // Safari there and back
  code = await friendsRoom(shop);
  const five = await player('five', safari);
  await title(five, `?room=${code}`);
  const fiveMoved = await moved(five, K.race, folder); await pick(five);
  ok(fiveMoved && await inRoom(five, code, 'onlineRoom') && five.loads === 1, 'Safari: to the store player’s room, with one page load');
  await shot(five, 'safari-kept');
  await shop.evaluate(() => { BK.app.online.leaveRoom(); BK.app.online.show('online'); });
  ok(await moved(five, N.race, '/play') && await inRoom(five, code, 'onlineRoom') && five.loads === 2, 'Safari: and back in the same room on the current version');

  if (apple) {
    // Two shipped file sets, neither of which can move. Keep the newer one as
    // the site version too, so a mistaken "old" message to it cannot go unnoticed.
    await five.context().close();
    await shop.context().close();
    const clients = [];
    // Pin the regression even after these builds leave the release list.
    for (const [number, commit] of [[2363, '3fbe63530a50e99571e26af5d2562e6ecbb010da'], [2389, 'c0380f114be6de1594619daa6d1a2f70423631ef']]) {
      const web = commit === K.sha ? K.dir : build(commit, join(scratch, 'web-' + number));
      const dir = commit === appFiles.sha ? appFiles.dir : build(commit, join(scratch, 'store-' + number), true);
      const { edition, race, sha } = JSON.parse(readFileSync(join(dir, 'bundle.json'), 'utf8'));
      if (edition !== 'store' || race !== readFileSync(join(web, 'race.txt'), 'utf8').trim() || sha !== commit)
        throw new Error('Wrong archive for ' + number);
      clients.push({ number, web, dir, race });
    }
    const [older, newer] = clients;
    keep(newer.web, older.web);
    keep(newer.web, newer.web);
    deploy({ dir: newer.web });
    ok(await serverHas(newer.race) && older.race !== newer.race, 'distinct Store builds, site on ' + newer.race);
    const host = await storeApp('2363', older), guest = await storeApp('2389', newer);
    ok(await ready(host) && await ready(guest), 'both fixed builds can go online');
    code = await friendsRoom(host);
    await guest.evaluate(c => BK.app.online.join(c), code);
    await pick(guest);
    ok(await others(host, 2) && await others(guest, 2), '2363 and 2389 see both drivers');
    await host.waitForFunction(() => BK.app.online.room.members.every(m => m.racer));
    for (const p of [host, guest]) await p.evaluate(() => { BK.app.online.auto = true; BK.app.online.laps = 1; });
    await raceTogether(host, guest);
    for (const [p, client] of [[host, older], [guest, newer]]) {
      ok(await racing(p) && await version(p) === client.race && await p.evaluate(() =>
        BK.app.online.conn.opts.move === 'none' && BK.race.karts.length === 2 && BK.race.track.id === 'silicon-valley'),
        client.number + ' is driving the same race with its own game files');
      await shot(p, 'together-' + client.number);
    }
    const results = await Promise.all([host, guest].map(async p => {
      await p.waitForFunction(() => BK.app.online.room?.phase === 'results', null, { timeout: 240000 });
      return p.evaluate(() => BK.app.online.room.last.results);
    }));
    ok(!host.loads && !guest.loads && results[0].length === 2 && JSON.stringify(results[0]) === JSON.stringify(results[1]),
      'both builds finish with the same results and no version reload');
    await host.waitForFunction(() => BK.app.menus.screen?.spec.name === 'onlineResults' && !BK.app.wipe.active);
    await shot(host, 'together-results');
  }
  step(`pictures in ${out}`);
} catch (e) { ok(false, e.stack || String(e)); }
finally { await browser?.close().catch(() => {}); await safari?.close().catch(() => {}); }
console.log(fails ? `version-check: ${fails} failed` : 'version-check: ok');
process.exit(fails ? 1 : 0);
