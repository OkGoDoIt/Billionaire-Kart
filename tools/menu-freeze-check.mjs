#!/usr/bin/env node
/* Do the menus answer while a slow graphics card is still making shaders? Phones in Apple's hands stood still for 5 to 25
   seconds: the racers opened over an unfinished demo, and the picture quality changed in Options (Problem 2 in the admin).
   This Mac makes a shader in a moment, so a slow card is modelled: it makes them one after the other, MAKE ms each, and any
   question about a program waits for everything sent before it. Then the longest time that the page stood still is measured.
   Usage: node tools/menu-freeze-check.mjs [--root dir] [--verbose] */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';
import { takeSlot } from './slot.mjs';

await takeSlot('menu freeze check');
const args = process.argv.slice(2), VERBOSE = args.includes('--verbose');
const ROOT = resolve(args.includes('--root') ? args[args.indexOf('--root') + 1] : join(dirname(fileURLToPath(import.meta.url)), '..'));
const MAKE = 150, MOST = 800;   // ms a shader takes; ms the page may stand still (about five of them)
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const server = http.createServer(async (req, res) => {
  try {
    let p = normalize(join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname))); if (!p.startsWith(ROOT)) throw 0;
    if (p.endsWith('/') || p === ROOT) p = join(p, 'index.html');
    const d = await readFile(p); res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }); res.end(d);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await launchBrowser();
let fails = 0;
const ok = (cond, msg) => { if (!cond) fails++; console[cond ? 'log' : 'error'](`${cond ? 'ok  ' : 'FAIL'} ${msg}`); };

async function open(quality = 'medium') {
  const page = await (await browser.newContext({ viewport: { width: 874, height: 402 }, deviceScaleFactor: 2, hasTouch: true })).newPage();
  page.on('pageerror', e => ok(false, 'page error: ' + e.message));
  await page.addInitScript(({ MAKE, quality }) => {
    localStorage.setItem('billionaire-kart-v2', JSON.stringify({ settings: { quality } }));
    sessionStorage.setItem('bk-next-track', 'capitol-hill');
    const G = WebGL2RenderingContext.prototype, due = new WeakMap(), DONE = 0x91B1, asked = {};
    const S = window.__slow = { on: false, free: 0, made: 0, waits: [], last: performance.now(), still: 0 };
    Error.stackTraceLimit = 40;
    const wait = () => {
      const t0 = performance.now(), ms = S.free - t0;
      if (!S.on || ms <= 0) return;
      while (performance.now() < S.free);
      S.waits.push([Math.round(ms), new Error().stack.split('\n').filter(l => !l.includes('/vendor/')).slice(3, 8).map(l => l.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+\//, '')).join(' < ')]);
    };
    const link = G.linkProgram;
    G.linkProgram = function (p) { if (S.on) { S.free = Math.max(S.free, performance.now()) + MAKE; due.set(p, S.free); S.made++; } return link.call(this, p); };
    for (const name of ['getProgramParameter', 'getProgramInfoLog', 'getUniformLocation', 'getActiveUniform', 'getAttribLocation', 'getShaderInfoLog', 'getShaderParameter', 'checkFramebufferStatus', 'readPixels', 'getError']) {
      const real = asked[name] = G[name];
      G[name] = function (...a) { if (name === 'getProgramParameter' && a[1] === DONE) return performance.now() < (due.get(a[0]) || 0) ? false : real.apply(this, a); wait(); return real.apply(this, a); };
    }
    // the first draw with a program makes something of its own, in the same line
    const used = new WeakSet(), use = G.useProgram; let now = null;
    G.useProgram = function (p) { now = p; return use.call(this, p); };
    for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const real = G[name];
      G[name] = function (...a) { if (S.on && now && !used.has(now)) { used.add(now); S.free = Math.max(S.free, performance.now()) + MAKE / 3; } return real.apply(this, a); };
    }
    // the longest the page went without a turn
    const chan = new MessageChannel();
    chan.port1.onmessage = () => { const n = performance.now(); S.still = Math.max(S.still, n - S.last); S.last = n; setTimeout(() => chan.port2.postMessage(0), 4); };
    chan.port2.postMessage(0);
    S.reset = () => { S.still = 0; S.waits.length = 0; S.made = 0; };
  }, { MAKE, quality });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  return page;
}
const result = async (page, what, most = MOST) => {
  const r = await page.evaluate(() => ({ still: Math.round(__slow.still), made: __slow.made, waits: __slow.waits.slice() }));
  ok(r.still <= most, `${what}: the page stood still for ${r.still} ms at most, ${r.made} shaders made`);
  if (VERBOSE) for (const [ms, at] of r.waits.sort((a, b) => b[0] - a[0]).slice(0, 6)) console.log(`       ${ms} ms  ${at}`);
};
const quiet = page => page.waitForFunction(() => !BK.app.staging && !BK.app.wipe.active && !BK.gfx.restoring && performance.now() > __slow.free + 300, null, { timeout: 180000 });

const cases = {
  async racers() {
    const page = await open();
    await page.waitForFunction(() => window.BK?.app?.staging && BK.app.session, null, { polling: 10, timeout: 60000 });
    await page.evaluate(() => { __slow.on = true; BK.app.menus.reset('main'); });
    await page.waitForFunction(() => __slow.made >= 6, null, { polling: 5, timeout: 60000 });
    await page.evaluate(() => { __slow.reset(); BK.app.flow = { mode: 'timetrial', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' }; BK.app.menus.open('racers', { player: 0 }); });
    await page.waitForTimeout(600); await quiet(page);
    await result(page, 'opening the racers over an unfinished demo');
    ok(await page.evaluate(() => !!BK.app.showroom && !BK.app.session && !!BK.gfx.scene.environment), '  the studio is there');
  },
  async quality() {
    const page = await open();
    await page.waitForFunction(() => window.BK?.app?.staging && BK.app.session, null, { polling: 10, timeout: 60000 });
    await page.evaluate(() => { __slow.on = true; BK.app.menus.reset('main'); __slow.reset(); });
    await page.waitForTimeout(600); await quiet(page);
    await result(page, 'the demo made behind the main menu');
    for (const to of ['low', 'medium', 'high', 'low', 'ultra']) {
      await page.evaluate(to => { const A = BK.app; if (A.menus.screen.spec.name !== 'options') A.menus.open('options'); __slow.reset(); A.save.settings.quality = to; A.applySettings(); }, to);
      await page.waitForTimeout(400); await quiet(page);
      await result(page, `quality changed to ${to} in Options`);
      ok(await page.evaluate(to => BK.gfx.qualityName === to && !!BK.app.session && BK.gfx.shadowsOn === (to !== 'low'), to), `  ${to} is on, and the demo is there`);
    }
  },
  // several changes on top of one another (#710)
  async changes() {
    const page = await open('low');
    await page.waitForFunction(() => window.BK?.app?.session && !BK.app.staging, null, { polling: 50, timeout: 60000 });
    const r = await page.evaluate(async () => {
      const A = BK.app, g = BK.gfx, turn = ms => new Promise(r => setTimeout(r, ms)), to = q => { A.save.settings.quality = q; A.applySettings(); };
      A.menus.reset('main'); A.menus.open('options');
      // in an online race the picture is never held
      const attract = A.attract, net = A.session.net; A.attract = false; A.session.net = {}; to('high');
      const online = { held: g.restoring, name: g.qualityName, later: g.built !== g.q }; A.session.net = net; A.attract = attract; to('low');
      // up, and down again before the higher one is there: the canvas is not cleared while the picture is held
      __slow.on = true; to('high'); const size = [g.canvas.width, g.canvas.height].join(); to('low');
      const lowered = { held: g.restoring, kept: size === [g.canvas.width, g.canvas.height].join() };
      // one that ends does not let go what another still holds, and neither does one that fails
      let end; const slow = g.hold(() => new Promise(r => { end = r; })); await g.hold(async () => { throw new Error('test'); }).catch(() => {});
      const both = g.restoring; end(); await slow;
      return { online, lowered, both };
    });
    ok(!r.online.held && r.online.name === 'high' && r.online.later, 'an online race keeps its picture when the quality is raised, and has it from the next race on');
    ok(r.lowered.held && r.lowered.kept, 'raised and lowered at once, the canvas keeps its picture');
    ok(r.both, 'the picture waits for everything that holds it');
    await quiet(page);
    ok(await page.evaluate(() => BK.gfx.qualityName === 'low' && !!BK.app.session), '  and goes on in the quality chosen last');
  },
  // from Low, a higher tier needs every lit shader again
  async up() {
    const page = await open('low');
    await page.waitForFunction(() => window.BK?.app?.session && !BK.app.staging, null, { polling: 50, timeout: 60000 });
    await page.evaluate(() => { const A = BK.app; __slow.on = true; A.menus.reset('main'); A.menus.open('options'); __slow.reset(); A.save.settings.quality = 'high'; A.applySettings(); });
    await page.waitForTimeout(400); await quiet(page);
    await result(page, 'quality raised from Low to High in Options');
    ok(await page.evaluate(() => __slow.made > 10 && BK.gfx.qualityName === 'high' && BK.gfx.shadowsOn && BK.gfx.pixelRatio > 1), '  High is on, shadows too');
  },
};
await Promise.all(Object.entries(cases).map(([name, run]) => run().catch(e => ok(false, name + ': ' + e.stack))));
await browser.close(); server.close();
process.exit(fails ? 1 : 0);
