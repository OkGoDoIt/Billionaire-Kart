#!/usr/bin/env node
/* Local end-to-end check for docs/problems.md. The game, browser, server, and Postgres database are all our own.
   node tools/problem-check.mjs [--shots DIRECTORY] */
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, openSync, rmSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';
import { readManifest } from '../apps/desktop/versions.js';

await takeSlot('problem check');
const { values: { shots } } = parseArgs({ options: { shots: { type: 'string' } } });
const ROOT = resolve(import.meta.dirname, '..'), project = join(ROOT, 'server/src/BillionaireKart.Server');
const temp = mkdtempSync(join(tmpdir(), 'bk-problem-')), data = 'bk_problems_' + process.pid;
const base = 'http://127.0.0.1:5286', site = join(temp, 'site'), token = randomUUID();
let browser, server, database = false;
const cleanup = () => {
  if (server?.exitCode === null) server.kill('SIGKILL');
  if (database) { execFileSync('dropdb', ['--force', data]); database = false; }
};
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));
async function until(label, predicate) {
  const start = Date.now();
  while (Date.now() - start < 60000) {
    if (await predicate()) { console.log('PASS', label, Date.now() - start, 'ms'); return; }
    await sleep(200);
  }
  throw Error('Timed out waiting for ' + label);
}
try {
  assert(!await fetch(base + '/healthz').then(() => true, () => false), 'port used by someone else');
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  execFileSync('dotnet', ['build', project, '-v', 'q', '-nologo'], { stdio: 'inherit' });
  execFileSync(process.execPath, [join(ROOT, 'tools/build-site.mjs'), site, '--stamp'], { stdio: 'inherit' });
  const bundle = readManifest(readFileSync(join(site, 'bundle.json'), 'utf8'));
  assert(bundle?.sha === sha && bundle.files.size > 400 && !bundle.files.has('sw.js'), 'the desktop app accepts the stamped release');
  assert(readFileSync(join(site, 'src/core/tally.js'), 'utf8').includes(sha), 'the app reports its own commit');
  assert(JSON.parse(readFileSync(join(site, 'maps/store/src/core/tally.js.map'), 'utf8')).mappings);
  console.log('Race', readFileSync(join(site, 'race.txt'), 'utf8').trim());
  execFileSync('createdb', [data]); database = true;
  const log = openSync(join(temp, 'server.log'), 'w');
  server = spawn('dotnet', [join(project, 'bin/Debug/net10.0/BillionaireKart.Server.dll'), '--urls', base], { cwd: project, stdio: ['ignore', log, log],
    env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', ConnectionStrings__Kart: 'Host=localhost;Database=' + data, Kart__StaticRoot: site, Kart__SiteRoot: site,
      Kart__KeyDirectory: join(temp, 'keys'), Kart__MapDirectory: join(temp, 'maps'), Kart__AdminToken: token } });
  await until('local server', async () => {
    if (server.exitCode != null) throw Error('Server stopped');
    return fetch(base + '/healthz').then(r => r.ok, () => false);
  });
  const cmd = (...args) => spawnSync(process.execPath, [join(ROOT, 'tools/problems.mjs'), '--port', '5286', '--check', ...args], { encoding: 'utf8' });
  assert.equal(cmd().status, 0);
  assert.equal((await fetch(base + '/ops/problems')).status, 404);
  assert.equal((await fetch(base + '/ops/problems', { headers: { 'X-BK-Command': 'problems', 'X-Forwarded-For': '127.0.0.1' } })).status, 404);
  const summary = async () => (await fetch(base + '/ops/problems?tests=true', { headers: { 'X-BK-Command': 'problems' } })).json();
  const reports = () => JSON.parse(execFileSync('psql', ['-d', data, '-XAtqc', "SELECT coalesce(json_agg(json_build_object('kind', p.kind, 'props', r.props, 'stack', r.stack, 'build', r.build)), '[]') FROM problem_reports r JOIN problems p ON p.id = r.problem_id"], { encoding: 'utf8' }));
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
    .catch(() => chromium.launch({ args: ['--enable-unsafe-swiftshader'] }));
  const context = await browser.newContext({ viewport: { width: 874, height: 402 }, serviceWorkers: 'block' });
  await context.route('**/*', r => new URL(r.request().url()).origin === base ? r.continue() : r.abort());
  const open = async () => {
    const page = await context.newPage();
    page.on('pageerror', e => { if (!e.message.includes('Synthetic failure')) console.error(e.message); });
    await page.goto(base + '/play?go=create');
    await page.waitForFunction(() => window.BK?.app?.online?.room?.phase === 'lobby');
    await page.evaluate(() => BK.app.online.conn.send({ t: 'racer', id: 'elon' }));
    await page.waitForFunction(() => BK.app.online.mine()?.racer);
    return page;
  };
  // The second driver needs a separate cookie and must stay through the flyover.
  const race = async p => {
    const code = await p.evaluate(() => BK.app.online.room.code);
    const other = await browser.newPage({ serviceWorkers: 'block' });
    await other.route('**/*', r => new URL(r.request().url()).origin === base ? r.continue() : r.abort());
    await other.goto(base + '/play?go=online&room=' + code);
    await other.waitForFunction(() => window.BK?.app?.online?.room?.phase === 'lobby');
    await other.evaluate(() => BK.app.online.conn.send({ t: 'racer', id: 'sam' }));
    await p.waitForFunction(() => BK.app.online.room.members.some(m => m.racer === 'sam'));
    await p.evaluate(() => BK.app.online.conn.send({ t: 'start' }));
    for (const driver of [p, other]) {
      await driver.waitForFunction(() => BK.app.online.room.phase === 'track');
      await driver.evaluate(() => BK.app.online.conn.send({ t: 'track', id: 'datacenter-dash' }));
    }
    await other.waitForFunction(() => BK.app.online.room.phase === 'race');
    return other;
  };
  const page = await open();
  const rival = await race(page);
  await page.waitForFunction(() => BK.app.session?.net && BK.app.session.race.time > 0, null, { timeout: 60000 });
  await rival.close();
  await page.evaluate(() => {
    setTimeout(() => { throw Error('Synthetic failure at ' + location.origin + '/play?room=BCDF'); });
    BK.app.online.conn.t.close();
    const gfx = BK.gfx, upload = gfx.sendTextures.bind(gfx), draw = gfx.composer.render.bind(gfx.composer);
    const check = window.__recovery = { uploads: 0, interruptedDraws: 0, frames: 0 };
    gfx.sendTextures = async (...args) => {
      check.uploads++;
      await upload(...args);
    };
    gfx.composer.render = (...args) => {
      if (gfx.contextLost || gfx.restoring) check.interruptedDraws++;
      else if (check.uploads) check.frames++;
      return draw(...args);
    };
    const ext = gfx.renderer.getContext().getExtension('WEBGL_lose_context');
    ext.loseContext();
    setTimeout(() => ext.restoreContext(), 1200);
  });
  await until('script failure, lost connection, and lost drawing surface', async () => {
    const s = await summary();
    return ['Error', 'Online', 'Picture'].every(kind => s.problems.some(p => p.kind === kind));
  });
  assert(!/BCDF|Synthetic failure/.test(JSON.stringify(reports())), 'no error values or room codes in reports');
  assert(reports().every(r => r.build === sha), 'report build is the commit of the script that ran');
  const loss = reports().find(r => r.kind === 'Online').props;
  assert(Number.isInteger(loss.code_no) && loss.code_no >= 1000 && loss.code_no < 5000 && typeof loss.clean === 'boolean' && loss.timeout === false,
    'a WebSocket close retains its status separately from a client timeout');
  await page.waitForFunction(() => BK.app.online.conn.ready && window.__recovery.frames >= 2);
  const recovery = await page.evaluate(() => window.__recovery);
  assert.equal(recovery.uploads, 1, 'recovery used the batched race upload once');
  assert.equal(recovery.interruptedDraws, 0, 'no full-scene draw while the graphics context is missing or being restored');
  await page.evaluate(() => BK.app.online.conn.send({ t: 'leave' }));
  await page.close();

  // Stop the renderer during a real build. Pause JavaScript after the first trail write so faster machines
  // cannot finish drawing the grid before Chrome receives Page.crash.
  const doomed = await open(), cdp = await context.newCDPSession(doomed);
  await cdp.send('Debugger.enable');
  const paused = new Promise(resolve => cdp.once('Debugger.paused', resolve));
  await doomed.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, text) {
      save.call(this, key, text);
      if (key.includes(':trail:') && JSON.parse(text).step === 'karts') debugger;
    };
  });
  const secondRival = await race(doomed);
  const timeout = new AbortController();
  await Promise.race([paused, sleep(60000, null, { signal: timeout.signal }).then(() => { throw Error('No build step'); })]);
  timeout.abort();
  const crashed = doomed.waitForEvent('crash', { timeout: 10000 });
  cdp.send('Page.crash').catch(() => {});
  await crashed;
  await doomed.close();
  await secondRival.close();
  const restarted = await context.newPage();
  await restarted.goto(base + '/play');
  await until('the next launch reports a crash with the track and last stage of the prior visit', async () => reports().some(({ kind, props }) =>
    kind === 'Crash' && props.track === 'datacenter-dash' && props.online && props.step === 'karts' && props.doing === 'building'));
  await until('the restarted game sends a new visit too', async () => (await summary()).now.visits >= 3);
  await restarted.close();
  assert.equal(cmd().status, 0, 'tests are separate');
  const check = cmd('--tests');
  assert.equal(check.status, 1);
  assert.match(check.stdout, /\/admin\/problem\?id=/);
  console.log('PASS local command and alert status');

  // A lost context during the title demo must not put the whole course back on the GPU in one task.
  // Interrupt the first recovery as well, between mesh uploads. Count actual buffer transfers by task.
  const title = await context.newPage(), faults = [];
  title.on('pageerror', e => faults.push(e.message));
  title.on('console', m => { if (m.type() === 'error') faults.push(m.text()); });
  await title.setViewportSize({ width: 402, height: 874 });
  await title.addInitScript(() => {
    sessionStorage.setItem('bk-next-track', 'capitol-hill');
    const stats = window.uploads = [[]], gl = WebGL2RenderingContext.prototype, send = gl.bufferData;
    let bytes = 0;
    gl.bufferData = function (...args) {
      const n = args[1]?.byteLength;
      if (n && !bytes) {
        const pass = stats.at(-1);
        setTimeout(() => {
          pass.push(bytes); bytes = 0;
          if (stats.length === 2 && window.BK?.gfx.restoring && pass.at(-1) > 1024 * 1024) window.lose();
        });
      }
      if (n) bytes += n;
      return send.apply(this, args);
    };
    window.lose = () => {
      const gfx = BK.gfx, ext = gfx.renderer.getContext().getExtension('WEBGL_lose_context');
      gfx.canvas.addEventListener('webglcontextlost', () => {
        stats.push([]);
        setTimeout(() => ext.restoreContext(), 250);
      }, { once: true });
      ext.loseContext();
    };
  });
  await title.goto(base + '/play?q=medium');
  await title.waitForFunction(() => window.BK?.app.attract && !document.getElementById('boot'));
  assert.equal(await title.evaluate(() => BK.session.def.id), 'capitol-hill');
  await title.evaluate(() => window.lose());
  await title.waitForFunction(() => uploads.length === 3 && !BK.gfx.contextLost && !BK.gfx.restoring && BK.gfx.renderer.info.render.calls > 20);
  await title.keyboard.press('Enter');
  await title.waitForFunction(() => BK.app.menus.screen.spec.name === 'main');
  const [initial, interrupted, restored] = await title.evaluate(() => uploads);
  for (const pass of [initial, restored]) {
    const total = pass.reduce((a, b) => a + b, 0);
    assert(total > 20 * 1024 * 1024 && Math.max(...pass) < total / 2, 'Capitol Hill uploaded in separate tasks');
  }
  assert(interrupted.length && interrupted.length < restored.length, 'a second loss canceled the first recovery');
  assert.deepEqual(faults, []);
  await title.close();
  console.log('PASS Capitol Hill title, interrupted recovery, and main menu');

  const admin = await context.newPage(), errors = [];
  admin.on('pageerror', e => errors.push(e.message));
  admin.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await admin.goto(base + '/admin/problems?tests=true');
  await admin.locator('#token').fill(token);
  await admin.getByRole('button', { name: 'Sign in' }).click();
  await admin.waitForURL('**/admin/problems*');
  // one crash of one player is no alarm: that takes several people (ProblemBook, and its own tests)
  const checkNav = async () => assert.equal((await admin.locator('header nav a[href="/admin/problems"]').innerText()).replace(/\s+/g, ''), 'Problems');
  await admin.goto(base + '/admin/problems');
  await checkNav();
  const { problems } = await summary();
  const id = problems.find(p => p.kind === 'Crash').id;
  const detail = base + '/admin/problem?id=' + id + '&tests=true';
  const online = problems.find(p => p.kind === 'Online').id;
  // The reports above are entirely synthetic. No screenshots of live records.
  for (const [width, height, colorScheme] of [[390, 844, 'light'], [820, 1180, 'dark'], [1280, 900, 'light']]) {
    await admin.setViewportSize({ width, height });
    await admin.emulateMedia({ colorScheme });
    await admin.goto(base + '/admin/problem?id=' + online + '&tests=true');
    await admin.locator('#report').waitFor();
    assert((await admin.locator('.facts-list').innerText()).includes(String(loss.code_no)), 'the connection report shows the socket code');
    assert(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'online report overflows at width ' + width);
    if (shots) {
      mkdirSync(shots, { recursive: true });
      await admin.screenshot({ path: join(shots, 'online-' + width + '.png'), fullPage: true });
    }
    await admin.goto(base + '/admin/problems?tests=true');
    for (const name of ['problems', 'detail']) {
      if (name === 'detail') await admin.locator('a.problem[href*="id=' + id + '&"]').click();
      await admin.locator(name === 'detail' ? '#report' : '.problems').waitFor();
      if (name === 'problems') await checkNav();
      if (width === 390) {
        const scrolls = await admin.locator('.scroll.plain').last().evaluate(el => {
          el.scrollLeft = el.scrollWidth;
          const right = el.scrollLeft > 0 && el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
          el.scrollLeft = 0;
          return right;
        });
        assert(scrolls, name + ' table scrolls to the last column');
      }
      assert(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + ' overflows at width ' + width);
      if (shots) {
        mkdirSync(shots, { recursive: true });
        await admin.screenshot({ path: join(shots, name + '-' + width + '.png'), fullPage: true });
      }
      await admin.evaluate(() => window.scrollBy(0, innerHeight));
    }
  }
  await admin.getByRole('button', { name: 'Mark as fixed' }).click();
  await admin.reload();
  assert(!(await summary()).problems.some(p => p.id === id));
  await admin.goto(detail);
  await admin.getByRole('button', { name: 'Open again' }).click();
  assert((await summary()).problems.some(p => p.id === id));
  await admin.getByRole('link', { name: 'Limits' }).click();
  const threshold = admin.locator('#v-ProblemNewPeople');
  await threshold.fill('10');
  await Promise.all([admin.waitForResponse(r => r.request().method() === 'POST'), admin.locator('#ProblemNewPeople button').click()]);   // it saves without a new page
  await admin.reload();
  assert.equal(await threshold.inputValue(), '10');
  assert.equal(cmd('--tests').status, 0, 'saved limit controls the alert');
  assert.deepEqual(errors, []);
  console.log('PASS admin pages at three widths and status changes across reload');
  console.log('problem-check: ok');
} catch (e) {
  console.error('Server log:', join(temp, 'server.log'));
  process.exitCode = 1;
  throw e;
} finally {
  await browser?.close();
  cleanup();
  if (!process.exitCode) rmSync(temp, { recursive: true, force: true });
}
