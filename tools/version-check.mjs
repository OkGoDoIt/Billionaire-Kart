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
   Builds and starts the server itself, on its own port (BK_PORT, 5213) and database, and removes both. Needs Playwright's
   Chromium and WebKit (npx playwright install chromium webkit).
   Usage: node tools/version-check.mjs [--out dir] */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, openSync, symlinkSync, renameSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { takeSlot } from './slot.mjs';
import { siteMaker } from './site-variants.mjs';

await takeSlot('version check');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--out'), out = resolve(i > 0 ? process.argv[i + 1] : join(tmpdir(), 'bk-version-check'));
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const PORT = +process.env.BK_PORT || 5213, DB = `billionaire_kart_version_check_${process.pid}`, BASE = `http://localhost:${PORT}/`, PROJECT = join(ROOT, 'server/src/BillionaireKart.Server');
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); };

const make = siteMaker(join(out, 'sites'));
const A = make('a', 'same'), B = make('b', 'race', 10), C = make('c', 'words', 20), D = make('d', 'fit', 30);
ok(A.race !== B.race && A.race === C.race, `a change to race code changes the race version, a change to words does not (${A.race}, ${B.race}, ${C.race})`);
const current = join(out, 'current');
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
    env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', ConnectionStrings__Kart: `Host=localhost;Database=${DB}`, Kart__StaticRoot: current, Kart__SiteRoot: '', Kart__KeyDirectory: join(out, 'keys') } });
  server = startServer();
  const health = () => fetch(BASE + 'healthz').then(r => r.json()).catch(() => null);
  const serverUp = async () => { for (let n = 0; !(await health()); n++) { if (n > 120 || server.exitCode != null) throw new Error(`the server did not start; see ${join(out, 'server.log')}`); await new Promise(r => setTimeout(r, 250)); } };
  await serverUp();
  const serverHas = async race => { for (let n = 0; n < 40; n++) { if ((await health())?.race === race) return true; await new Promise(r => setTimeout(r, 250)); } return false; };
  ok(await serverHas(A.race), 'the server takes its race version from the site');

  try { browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }); }
  catch { browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] }); }
  const player = async (name, at = browser) => {
    const ctx = await at.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }));
    const page = await ctx.newPage();
    page.loads = 0; page.who = name;
    page.on('pageerror', e => ok(false, `${name}: page error ${e.message}`));
    page.on('load', () => { page.loads++; });
    return page;
  };
  const screen = (p, name, ms = 60000) => p.waitForFunction(n => window.BK?.app?.menus?.screen?.spec.name === n, name, { timeout: ms }).then(() => true, () => false);
  const title = async (p, url = '') => { await p.goto(BASE + 'play' + url); await screen(p, 'title'); await p.waitForTimeout(700); p.loads = 0; await p.keyboard.press('Enter'); };
  const version = p => p.evaluate(async () => (await import('/src/core/version.js')).raceVersion());
  const inRoom = (p, code, name) => p.waitForFunction(([c, n]) => { const o = window.BK?.app?.online; return o?.conn?.ready && !o.updating && o.room?.code === c && o.mine()?.connected && BK.app.menus.screen?.spec.name === n; }, [code, name], { timeout: 60000 }).then(() => true, () => false);
  const words = p => p.evaluate(() => document.querySelector('.menu-layer')?.innerText.replace(/\s+/g, ' ').trim());
  const press = (p, label) => p.evaluate(l => [...document.querySelectorAll('.menu-layer .btn')].find(b => b.querySelector('.btn-label')?.textContent === l).click(), label);
  const online = p => p.evaluate(() => BK.app.online?.state);
  const ready = p => p.waitForFunction(() => window.BK?.app?.online?.state === 'ready', null, { timeout: 60000 }).then(() => true, () => false);
  const shot = (p, name) => p.screenshot({ path: join(out, name + '.png') });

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
  await press(one, 'Race with Friends');
  ok(await one.waitForFunction(() => window.BK?.app?.online?.room && BK.app.online.conn.ready, null, { timeout: 60000 }).then(() => true, () => false) && await version(one) === B.race, 'a page in the hub across a deploy asks for a room, moves, and gets its room with no second tap');
  let code = await one.evaluate(() => BK.app.online.room.code);
  const pick = async p => { if (await screen(p, 'onlineRacers', 10000)) await p.evaluate(() => document.querySelector('.r-go').click()); };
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
  await one.evaluate(() => { const c = BK.app.online.conn; c.send({ t: 'rules', rules: { cpus: false, pick: 'host' } }); c.send({ t: 'track', id: 'silicon-valley' }); });
  await one.waitForTimeout(500);
  await one.evaluate(() => BK.app.online.conn.send({ t: 'start' }));
  const racing = p => p.waitForFunction(() => BK.app.session?.net && !BK.app.attract && BK.app.session.race.time > 3, null, { timeout: 60000 }).then(() => true, () => false);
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
  ok(/Race in progress\. You are in the next one\./.test(said) && !/Reconnecting|Waiting for the host/.test(said), `and is told a race is on: "${said}"`);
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
  await press(two, 'Race with Friends');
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
  await press(four, 'Online'); await ready(four); await press(four, 'Race with Friends');
  await four.waitForFunction(() => BK.app.online.room, null, { timeout: 20000 });
  await pick(four);
  code = await four.evaluate(() => BK.app.online.room.code);
  for (const site of [B, A]) {
    four.loads = 0;
    deploy(site); await serverHas(site.race);
    ok(await inRoom(four, code, 'onlineRoom') && four.loads === 1 && await version(four) === site.race, `Safari: a deploy in the lobby, and back in the room after one reload (${four.loads} reloads, ${await version(four)})`);
  }
  await shot(four, 'safari');
} catch (e) { ok(false, e.stack || String(e)); }
finally { await browser?.close().catch(() => {}); await safari?.close().catch(() => {}); }
console.log(fails ? `version-check: ${fails} failed` : 'version-check: ok');
process.exit(fails ? 1 : 0);
