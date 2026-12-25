#!/usr/bin/env node
/* The short, blocking browser check: the page boots to the title screen, a key press reaches the main menu,
   a race renders and follows viewport changes, split screen leaves nothing between its panes, and nothing errors or 404s on the way. CI runs it on every pull request and
   again on the exact folder it is about to publish, so a broken import or a file left out of the deploy can't go
   live. The full menus-to-results bot stays the local gate.
   With --app, only what matters for a copy that is in people's phones already, as an app from a store runs it: every line in
   its i18n/live.json is shown, the title comes up, a race starts on each track named and goes to its results on the last one,
   and Online opens. tools/live.mjs asks that of each live update before it signs it (docs/native/live-updates.md).
   Usage: node tools/boot-check.mjs [--root dir] [--app [track,…]] */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

await takeSlot('boot check');
const args = process.argv.slice(2);
const ROOT = resolve(args.includes('--root') ? args[args.indexOf('--root') + 1] : join(dirname(fileURLToPath(import.meta.url)), '..'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const missing = new Set();
const server = http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  try {
    let p = normalize(join(ROOT, path)); if (!p.startsWith(ROOT)) throw 0;
    if (p.endsWith('/') || p === ROOT) p = join(p, 'index.html');
    const d = await readFile(p); res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(d);
  } catch { missing.add(path); res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const swiftshader = { headless: true, args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] };
let browser;
if (process.env.CI || process.platform === 'linux') browser = await chromium.launch(swiftshader);
else try { browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }); }
catch { browser = await chromium.launch(swiftshader); }

const errors = [];
let failed = false;

/** Inside a stand-in for the app, with one for the server behind Online. */
async function inApp() {
  const SITE = 'http://localhost:59999', ME = '00000000-0000-0000-0000-000000000001';   // nothing listens there
  const lines = JSON.parse(await readFile(join(ROOT, 'i18n/live.json'), 'utf8').catch(() => '{}')), other = Object.keys(lines).find(tag => tag !== 'en');
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await ctx.addInitScript(([site, me]) => {
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] });
    window.BKShell = { v: 1, platform: 'ios', os: 'ios', form: 'phone', store: 'appstore', shellVersion: '1.0.0', shellBuild: '1', caps: ['store'], mode: 'bundled', liveOrigin: site, languages: ['en'], save: {}, listen() {}, post() {} };
    window.WebSocket = class {
      constructor() { this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 20); }
      send(d) { if (JSON.parse(d).t === 'hello') setTimeout(() => this.onmessage?.({ data: JSON.stringify({ t: 'welcome', you: me, now: 0 }) }), 20); }
      close() { this.readyState = 3; }
    };
  }, [SITE, ME]);
  await ctx.route(SITE + '/**', r => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    const json = { '/healthz': { ok: true, protocol: 1, minProtocol: 1 }, '/api/nearby': { rooms: [] }, '/api/session': { id: ME, token: 't', handle: { title: 1, number: 2 }, rating: { valuation: 1000000, races: 0 } } }[new URL(r.request().url()).pathname];
    return r.fulfill(json && r.request().method() !== 'OPTIONS' ? { headers, json } : { status: 204, headers });
  });
  const page = await ctx.newPage(), screen = (name, what, timeout = 120000) => page.waitForFunction(n => window.BK?.app?.menus?.screen?.spec.name === n, name, { timeout }).catch(() => { throw new Error(what); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(base + (other ? '?lang=' + other : ''), { timeout: 120000 });
  await screen('main', 'the title and the main menu did not come up');   // in an app the title goes on by itself
  console.log('boot-check: title and main menu' + (other ? `, in ${other}` : ''));
  const named = args[args.indexOf('--app') + 1];
  for (const track of !named || named.startsWith('--') ? ['silicon-valley'] : named.split(',')) {
    await page.evaluate(id => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' }; A.motionNeedsTap = false; A.startSingle(id); }, track);
    await page.waitForFunction(id => BK.app.session?.config.trackId === id && !BK.app.attract && BK.app.session.phase === 'racing' && BK.app.session.race.time > BK.app.session.race.countdown + 3, track, { timeout: 180000 }).catch(() => { throw new Error('the race never started on ' + track); });
    console.log('boot-check: racing on ' + track);
  }
  await page.evaluate(async () => {
    const { AIDriver } = await import('/src/race/ai.js'), { makeRng } = await import('/src/core/util.js'), s = BK.app.session;
    s.race.laps = 1; s.autopilots = s.race.players.map(k => new AIDriver(k, 'hard', makeRng(5)));
  });
  await screen('results', 'the race did not come to its results', 240000);
  console.log('boot-check: and to its results');
  await page.evaluate(() => BK.app.quitToMenu());
  await screen('main', 'the results did not lead back to the menu', 60000);
  await page.waitForFunction(() => BK.app.onlineState === 'ok', null, { timeout: 30000 }).catch(() => { throw new Error('Online did not find the server'); });
  await page.evaluate(() => { BK.app.goOnline(); });
  await page.waitForFunction(() => BK.app.online?.state === 'ready' && BK.app.menus.screen?.spec.name === 'online', null, { timeout: 30000 }).catch(() => { throw new Error('Online did not open'); });
  console.log('boot-check: Online');
  // last, because it changes the language under the page
  const lost = Object.keys(lines).length ? await page.evaluate(async all => {
    const { loadLanguage, t } = await import('/src/i18n/index.js'), lost = [];
    for (const [tag, lines] of Object.entries(all)) {
      await loadLanguage(tag);
      for (const [line, now] of Object.entries(lines)) if (t(line) !== (now.other ?? now)) lost.push(`${tag}: ${line}`);
    }
    return lost;
  }, lines) : [];
  if (lost.length) throw new Error('corrected lines that this copy does not show: ' + lost.join(' | '));
  console.log(`boot-check: ${Object.values(lines).flatMap(Object.keys).length} corrected lines`);
}

check: try {
  if (args.includes('--app')) { await inApp(); break check; }
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }));
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  // WebGL unavailable, then available on the default GPU only. Retry on the same page.
  await page.addInitScript(() => {
    if (location.search !== '?graphics-check') return;
    const get = HTMLCanvasElement.prototype.getContext;
    const retry = sessionStorage.getItem('retry');
    sessionStorage.setItem('retry', '1');
    window.requests = [];
    HTMLCanvasElement.prototype.getContext = function (name, options) {
      if (this.id === 'game' && name === 'webgl2') {
        window.requests.push(options?.powerPreference || 'default');
        if (!retry || options?.powerPreference === 'high-performance') return null;
      }
      return get.call(this, name, options);
    };
  });
  await page.goto(base + '?graphics-check', { timeout: 120000 });
  await page.locator('#boot.failed button').waitFor();
  if (await page.evaluate(() => !!window.BK || !!localStorage.getItem('billionaire-kart-tally:boot')))
    throw Error('Unavailable graphics started a game or left a second, anonymous failure');
  await page.locator('#boot.failed button').click();
  await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'title', null, { timeout: 120000 });
  if (await page.evaluate(() => requests.slice(0, 2).join() !== 'high-performance,default' || BK.gfx.renderer.getContext().isContextLost()))
    throw Error('The game did not retry on the default GPU');
  console.log('boot-check: unavailable graphics and retry with the default GPU');
  // One lost file stops a game made of modules. The page gets it and begins again by itself, once; a file that is held back
  // for good (an ad blocker) shows Reload at once, with its name in the report (#713).
  for (const [times, what] of [[2, 'a file lost on the way'], [99, 'a file that a blocker holds back']]) {
    const own = await browser.newContext({ serviceWorkers: 'block' }), p = await own.newPage(), told = [];
    let left = times, loads = 0;
    await p.route('**/src/render/paint-queue.js', r => left-- > 0 ? r.abort() : r.continue());
    await p.route('**/api/problem', r => { told.push(r.request().postDataJSON()); return r.fulfill({ status: 204 }); });
    p.on('load', () => loads++);
    await p.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }));
    await p.goto(base, { waitUntil: 'commit', timeout: 120000 });
    if (times === 2) await p.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'title', null, { timeout: 120000 }).catch(() => { throw Error('the page did not begin again after ' + what); });
    else {
      await p.locator('#boot.failed button').waitFor({ timeout: 30000 });
      const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('billionaire-kart-tally:boot')));
      if (kept?.src !== 'src/render/paint-queue.js' || kept.reason !== 'module') throw Error('the report does not say which file is missing: ' + JSON.stringify(kept));
      if (loads > 1) throw Error('the page loaded again although the file cannot come');
    }
    await own.close();
    console.log('boot-check: ' + what);
  }
  const t0 = Date.now();
  // A bookmark from another version still boots and never requests missing game files.
  await page.goto(base + '?track=retired-track&r=retired-racer&racer=constructor', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'title', null, { timeout: 120000 });
  console.log(`boot-check: title screen after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  // the loading screen fades out once the title has drawn its first frame
  await page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 60000 }).catch(() => { throw new Error('the loading screen is still showing over the title'); });
  // A still title should not run the demo behind the cover. Changing the preference revives the same race.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const clock = await page.evaluate(async () => {
    const frame = () => new Promise(requestAnimationFrame);
    await frame();
    const race = BK.race, now = race.time - race.countdown;
    await frame(); await frame(); await frame();
    if (race.time - race.countdown !== now) throw new Error('the demo kept running behind the still title');
    return now;
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(t => BK.race.time - BK.race.countdown > t, clock, { timeout: 60000 });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'main', null, { timeout: 20000 });
  console.log('boot-check: main menu');
  // Forward-filled tile animations used to stay alive both during race loading and after the wipe had gone.
  await page.evaluate(async () => {
    const wipe = BK.app.wipe, count = () => wipe.el.getAnimations({ subtree: true }).length;
    wipe.cancel();
    const calls = [];
    const first = wipe.through(() => calls.push(['first', count()]), { cover: 200, reveal: 240 });
    const started = count();
    const tile = wipe.el.querySelector('.wipe-cell');
    if (!tile.offsetWidth || tile.offsetWidth !== tile.offsetHeight) throw new Error('checkerboard tiles must be square');
    const second = wipe.through(() => calls.push(['second', count()]));
    await Promise.all([first, second]);
    if (!started || started > wipe.cols + wipe.rows - 1) throw new Error('the checkerboard needs one animation per diagonal');
    if (calls.map(([swap]) => swap).join() !== 'first,second' || calls.some(([, n]) => n) || count() || wipe.active)
      throw new Error('the checkerboard lost a scene change or retained animations');
  });
  // A shared link opens the comparison without a title tap. Reading a
  // different option with a mouse or keyboard must never select it.
  await page.goto(base + '?go=steering', { waitUntil: 'load', timeout: 120000 });
  const modes = page.locator('.screen-steering .chip');
  await modes.first().waitFor({ timeout: 60000 });
  await page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 60000 });
  const before = await page.locator('.steering-detail').innerText();
  await modes.last().hover({ timeout: 15000 });
  if (await page.locator('.steering-detail').innerText() === before || await page.evaluate(() => BK.app.save.settings.touchHandling) !== 'classic')
    throw new Error('steering preview did not explain the hovered mode independently of the selection');
  await modes.last().click();
  if (await page.evaluate(() => BK.app.save.settings.touchHandling) !== 'grip') throw new Error('the steering choice was not applied');
  console.log('boot-check: steering link, hover, and selection');
  // A stationary finger sends no moves. Replay sparse and dense deliveries of the
  // same 80 px flick on one grip, with event times independent of the host's FPS.
  await page.evaluate(async () => {
    const { TouchControls } = await import('./src/ui/touch.js');
    let uses = 0;
    const controls = new TouchControls(document.body, { touch: {}, motion: {}, tilt: {} }, { item: 'boost' },
      { practice: () => uses++, haptics: { control() {} } });
    const send = (time, y, type = 'pointermove') => {
      const e = new PointerEvent(type, { pointerId: 1, clientY: y, pointerType: 'touch' });
      Object.defineProperty(e, 'timeStamp', { value: time });
      controls.$.pedalZone.dispatchEvent(e);
      controls.sync(1 / 60);
    };
    try {
      send(1, 249, 'pointerdown');
      send(501, 184); send(521, 169);
      if (uses !== 1 || controls.t.throttle !== 1) throw Error('sparse flick after holding gas');
      send(600, 249); send(650, 169); // inside the repeat guard
      if (uses !== 1) throw Error('a flick fired twice');
      send(700, 249);
      send(1200, 238); send(1220, 215); send(1240, 184); send(1260, 169);
      if (uses !== 2 || controls.t.throttle !== 1) throw Error('second flick on held gas');
      send(1800, 309); send(2300, 249);
      send(2800, 229); send(3300, 209); send(3800, 189);
      if (uses !== 2 || controls.t.throttle !== 1) throw Error('brake release or slow slide used an item');
    } finally { controls.dispose(); }
  });
  console.log('boot-check: held gas, sparse flick, repeat, brake release, and slow slide');
  await page.goto(base + '?track=silicon-valley&r=elon&auto=1&intro=0&seed=4', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.BK?.app?.session?.race, null, { timeout: 120000 });
  // CI's software renderer runs the countdown far slower than real time, so wait on the race clock, not the wall clock
  const started = Date.now();
  await page.waitForFunction(() => window.BK.app.session.race.time > 0.5, null, { timeout: 150000 }).catch(() => { throw new Error('the race never started'); });
  console.log(`boot-check: race running after ${((Date.now() - started) / 1000).toFixed(1)} s`);

  // A phone can return from the system overlay with a new visible size before the layout viewport catches up.
  // Keep the layout viewport upright while exposing the new landscape dimensions to the game.
  await page.setViewportSize({ width: 390, height: 844 });
  const checkViewport = async (w, h, signal) => {
    await page.evaluate(({ w, h, signal }) => {
      Object.defineProperties(visualViewport, { width: { value: w, configurable: true }, height: { value: h, configurable: true } });
      (signal === 'resize' ? visualViewport : window).dispatchEvent(new Event(signal));
    }, { w, h, signal });
    await page.waitForFunction(({ w, h }) => {
      const { gfx } = window.BK, { canvas, composer, pixelRatio } = gfx;
      const gl = gfx.renderer.getContext();
      const bw = Math.floor(w * pixelRatio), bh = Math.floor(h * pixelRatio);
      // The canvas and its drawing buffer fit the visible area. The race is drawn into buffers of the same shape,
      // the same size or smaller: dynamic resolution shrinks those, not the canvas (a slow machine, CI among them).
      const rw = gfx.renderWidth, rh = gfx.renderHeight;
      return [canvas, document.getElementById('ui')].every(el => el.clientWidth === w && el.clientHeight === h)
        && gl.drawingBufferWidth === bw && gl.drawingBufferHeight === bh
        && composer.readBuffer.width === rw && composer.readBuffer.height === rh
        && rw > 1 && rw <= bw && rh <= bh && Math.abs(rw / rh - bw / bh) < 0.02;
    }, { w, h }, { timeout: 10000 }).catch(() => { throw new Error(`game layers did not fit the ${w}×${h} visible area after ${signal}`); });
  };
  await checkViewport(844, 390, 'resize');
  await checkViewport(390, 760, 'pageshow');
  console.log('boot-check: canvas and UI follow the visible viewport on rotation and restore');

  // Split screen with three players: the empty quarter and the gaps are black in every frame. What was left there once
  // had bloom added to it frame after frame, until it overflowed and the whole picture went black. Fill the buffer with
  // light, draw the panes, and read it back.
  await page.setViewportSize({ width: 960, height: 540 });
  await page.goto(base + '?track=silicon-valley&r=elon,sam,bezos&auto=1&intro=0&seed=4&q=medium', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.BK?.app?.session?.race?.time > 0 && BK.gfx.views.length === 3, null, { timeout: 150000 });
  const left = await page.evaluate(() => {
    const { gfx, THREE } = BK, r = gfx.renderer, rt = gfx.composer.readBuffer, W = rt.width, H = rt.height;
    if (!rt.samples || !gfx.bloom.enabled) return { skipped: gfx.q.label };
    rt.scissorTest = false; rt.viewport.set(0, 0, W, H); r.setRenderTarget(rt); r.setClearColor(0xffffff, 1); r.clear(); r.render(new THREE.Scene(), new THREE.Camera());
    const at = (x, y) => { const px = new Uint16Array(4); r.readRenderTargetPixels(rt, Math.floor(x * W), Math.floor(y * H), 1, 1, px); return px[0] + px[1] + px[2]; };
    const spots = [0.1, 0.3, 0.7, 0.9].flatMap(x => [0.1, 0.3, 0.7, 0.9].map(y => [x, y])).filter(([x, y]) => !gfx.views.some(({ rect: [a, b, w, h] }) => x >= a && x <= a + w && y >= b && y <= b + h));
    const lit = spots.map(([x, y]) => at(x, y));
    gfx.viewsPass.render(r, null, rt); r.setRenderTarget(null);
    return { spots: spots.length, lit: Math.min(...lit), after: Math.max(...spots.map(([x, y]) => at(x, y))) };
  });
  if (left.skipped || !left.spots || !left.lit) throw new Error(`split screen: nothing to check (${JSON.stringify(left)})`);
  if (left.after) throw new Error(`split screen: ${left.after} left outside the panes after a frame`);
  console.log('boot-check: split screen leaves nothing outside its panes');
} catch (e) { failed = true; console.error('boot-check: FAIL', e.message); }
await browser.close(); server.close();
// a favicon or an optional probe may 404 in a dev server; anything the game itself asked for may not
const real = [...missing].filter(p => !/favicon\.ico$/.test(p));
for (const p of real) console.error('boot-check: missing file', p);
for (const e of errors) console.error('boot-check:', e);
if (failed || real.length || errors.length) process.exit(1);
console.log('boot-check: ok');
