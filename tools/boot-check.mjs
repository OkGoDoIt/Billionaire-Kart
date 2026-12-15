#!/usr/bin/env node
/* The short, blocking browser check: the page boots to the title screen, a key press reaches the main menu,
   a race renders and follows viewport changes, and nothing errors or 404s on the way. CI runs it on every pull request and
   again on the exact folder it is about to publish, so a broken import or a file left out of the deploy can't go
   live. The full menus-to-results bot stays the local gate.
   Usage: node tools/boot-check.mjs [--root dir] */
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
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }));
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const t0 = Date.now();
  await page.goto(base, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'title', null, { timeout: 120000 });
  console.log(`boot-check: title screen after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  // the loading screen fades out once the title has drawn its first frame
  await page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 60000 }).catch(() => { throw new Error('the loading screen is still showing over the title'); });
  await page.waitForTimeout(800);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'main', null, { timeout: 20000 });
  console.log('boot-check: main menu');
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
} catch (e) { failed = true; console.error('boot-check: FAIL', e.message); }
await browser.close(); server.close();
// a favicon or an optional probe may 404 in a dev server; anything the game itself asked for may not
const real = [...missing].filter(p => !/favicon\.ico$/.test(p));
for (const p of real) console.error('boot-check: missing file', p);
for (const e of errors) console.error('boot-check:', e);
if (failed || real.length || errors.length) process.exit(1);
console.log('boot-check: ok');
