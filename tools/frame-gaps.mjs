#!/usr/bin/env node
/* Frame pacing of a real race in a real browser: records the gap between every pair of animation frames, lists each
   long one with where the race was and what the frame was doing, and counts frames over 33 ms and over 50 ms.
   A long frame is a visible hitch, however good the average frame rate is.
   Usage: node tools/frame-gaps.mjs --url "?track=silicon-valley&r=elon&auto=1&intro=0&seed=4" --cold
     --warm 12 --secs 60   seconds left out at the start, then seconds measured (every long frame is listed either way)
     --secs done           measure until the race is over, plus --tail seconds (default 4; the race starts again 5 s
                           after it ends, so --tail 14 takes in tearing one race down and setting the next up)
     --cold                compile every shader from scratch, as on a player's first race. Without it a machine that
                           has run the game before reuses what it compiled then, and the hitches that cost hide.
     --cpu 4               slow the page's own thread 4x (Chrome's throttle): a stand-in for a weaker processor.
                           It does not slow the graphics card.
     --net 1500,150        slow the network to 1500 kbit/s with 150 ms of latency, so assets arrive mid-race
     --mobile              a phone: 844x390 at 3x with touch (the game then picks Medium quality)
     --browser webkit      Safari's engine instead of Chrome (no --cpu, --net, --profile, --alloc, or --trace there)
     --profile             where the page's own time goes: the functions with the most time of their own
     --alloc               what makes garbage: the functions that allocate the most memory
     --live                what the page still holds at the end, by the function that allocated it
     --births              name the draw that makes each shader program after a race's first two frames. Wraps every
                           draw, so never time with it.
     --check               exit 1 when a frame after the warm-up is over 50 ms, or (with --births) a shader is made mid-race
     --eval "js"           run this in the page once the race exists (to force a state under test)
     --probe "js"          evaluate this in the page at the end and print what it returns
     --flow                the whole game instead of one race: title, menus, a Quick Race with its flyover (one lap,
                           driven by the autopilot), and the results screen; each long frame names the step it was in
     --races 4             let that many races run back to back (add laps=1 to the URL), and two seconds into each one
                           collect garbage and report what the page still holds: a leak grows from race to race
     --size 1280x800 --dpr 1 --headless --idle 80 --label name --out run.json --all (list frames over 25 ms too)
     --trace trace.json [--cats a,b]   save a Chrome trace of the run; each long frame is marked "fg-hitch:<ms>"
     --root dir            time the game in another checkout (the same race before and after a change)
   The window is visible by default, because a hidden page is not paced by the display. Sound is muted.
   Timing means nothing on a busy machine: the tool waits for three readings of --idle percent idle or more
   before it starts, prints how idle the machine was before and after, and runs one browser at a time. */
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { takeSlot } from './slot.mjs';

await takeSlot('frame-gaps');   // a few heavy jobs at a time on this machine: see slot.mjs

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) { const k = args[i].slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
const ROOT = resolve(opt.root || join(dirname(fileURLToPath(import.meta.url)), '..'));
const WARM = +(opt.warm ?? 12), TO_END = opt.secs === 'done', NEED_IDLE = +(opt.idle ?? 80);
let SECS = TO_END ? 0 : +(opt.secs ?? 60);
const WEBKIT = opt.browser === 'webkit', MOBILE = !!opt.mobile;
const [W, H] = String(opt.size || (MOBILE ? '844x390' : '1280x800')).split('x').map(Number);

/** Percent of the whole machine's CPU that is idle, from the second sample of top (the first is since boot). */
function idlePct() {
  if (process.platform !== 'darwin') return null;
  try { const m = execFileSync('top', ['-l', '2', '-n', '0', '-s', '1'], { encoding: 'utf8' }).match(/CPU usage:.*?([\d.]+)% idle/g); return +m.at(-1).match(/([\d.]+)% idle/)[1]; }
  catch { return null; }
}
/** Other things drawing on this graphics card right now: they spoil frame timing without making the CPU look busy. */
function gpuNeighbours() {
  if (process.platform !== 'darwin') return [];
  try { return execFileSync('ps', ['-axo', '%cpu=,comm='], { encoding: 'utf8' }).split('\n').map(l => l.trim().match(/^([\d.]+)\s+(.*)$/)).filter(m => m && +m[1] > 8 && /SimMetalHost|Simulator\.app|SimRenderServer|qemu-system|Electron|Unity|Blender/.test(m[2])).map(m => `${m[2].split('/').pop()} ${m[1]}%`); }
  catch { return []; }
}
async function waitForIdle() {
  const seen = [];
  for (let tries = 0; tries < 60; tries++) {
    const v = idlePct(); if (v == null) return { before: null, waitedSecs: 0 };
    seen.push(v);
    if (seen.length >= 3 && seen.slice(-3).every(x => x >= NEED_IDLE)) return { before: seen.slice(-3), waitedSecs: (seen.length - 3) * 2 };
    if (seen.length >= 3) console.error(`frame-gaps: machine is ${v}% idle, waiting for ${NEED_IDLE}%`);
  }
  return { before: seen.slice(-3), waitedSecs: 120, busy: true };
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  try {
    let p = normalize(join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!p.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    if (p.endsWith('/') || p === ROOT) p = join(p, 'index.html');
    const data = await readFile(p);
    res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

/* Runs in the page before the game. Wraps requestAnimationFrame to record, per displayed frame, the frame's own
   timestamp, the time spent inside the page's frame callbacks ("work"), and a few counters; times the WebGL calls
   that can block (shader compile and link, texture and buffer uploads, read-backs); and, once the game is up, times
   the parts of the game's frame. All of it costs a few microseconds a frame. */
function recorder(opts) {
  const R = window.__fg = { frames: [], hitches: [], loaf: [], longtasks: [], births: [], uploads: [], touched: [], timeline: [], totals: {}, picks: 0, pickBy: {}, pickWho: {}, marks: [], gl: {}, parts: {}, wrapped: false, sessions: 0, builds: [] };
  const raf = window.requestAnimationFrame.bind(window);
  let curTs = -1, cur = null, prev = null, lastTick = -1e9, lastSession = null;
  const count = (bag, name, ms) => { const e = bag[name] || (bag[name] = [0, 0]); e[0]++; e[1] += ms; };
  const snapshot = bag => { const o = {}; for (const k in bag) if (bag[k][1] >= 0.5) o[k] = [bag[k][0], +bag[k][1].toFixed(2)]; return o; };
  const counters = () => {
    const B = window.BK, g = B?.gfx, i = g?.renderer.info, race = B?.race, k = race?.players[0];
    return {
      programs: i?.programs?.length ?? 0, textures: i?.memory.textures ?? 0, geometries: i?.memory.geometries ?? 0, calls: i?.render.calls ?? 0,
      scale: g?.scale ?? 0, pr: g?.pixelRatio ?? 0, heap: performance.memory ? performance.memory.usedJSHeapSize : 0,
      state: race ? race.state : '', phase: B?.session?.phase ?? '', raceT: race ? +race.time.toFixed(2) : 0,
      lap: k ? k.lap : 0, lapPct: k && race ? Math.round(100 * (((k.s % race.track.length) + race.track.length) % race.track.length) / race.track.length) : 0, rank: k ? k.rank : 0,
    };
  };
  const endFrame = () => {
    if (!cur) return;
    cur.c = counters(); cur.gl = R.gl; cur.parts = R.parts; R.gl = {}; R.parts = {};
    for (const k in cur.parts) { const t = R.totals[k] || (R.totals[k] = [0, 0]); t[0] += cur.parts[k][0]; t[1] += cur.parts[k][1]; }
    for (const k in cur.gl) { const t = R.totals['gl.' + k] || (R.totals['gl.' + k] = [0, 0]); t[0] += cur.gl[k][0]; t[1] += cur.gl[k][1]; }
    // once a second: what the page is holding, to see whether it grows from race to race
    if (cur.ts - lastTick >= 1000) {
      lastTick = cur.ts;
      const c = cur.c;
      R.timeline.push([Math.round(cur.ts), c.heap, c.textures, c.geometries, c.programs, document.getElementsByTagName('*').length, document.getElementsByTagName('canvas').length, R.sessions, c.raceT, c.scale, c.calls]);
    }
    prev = cur;
  };
  window.requestAnimationFrame = cb => raf(ts => {
    if (ts !== curTs) {
      // a new displayed frame: close the last one, and if the gap since it was long, keep everything about it
      endFrame();
      const started = performance.now();
      if (prev) {
        // the frame's timestamp is when it was due, which hides a frame that ran late; take the longer of the two gaps
        const gap = Math.max(ts - prev.ts, started - prev.started);
        R.frames.push(prev.ts, gap, prev.work);
        if (gap > 25) performance.mark('fg-hitch:' + gap.toFixed(1));
        if (gap > 25) R.hitches.push({ frame: R.frames.length / 3 - 1, at: +prev.ts.toFixed(1), gap: +gap.toFixed(1), work: +prev.work.toFixed(1), due: +(ts - prev.ts).toFixed(1), late: +(started - ts).toFixed(1), before: prev.c0, after: prev.c, gl: snapshot(prev.gl), parts: snapshot(prev.parts) });
      }
      curTs = ts; cur = { ts, started, work: 0, c0: prev ? prev.c : counters() };
      // a race that was not there last frame: it was built in the frame before this one
      if (window.BK?.session && window.BK.session !== lastSession) { lastSession = window.BK.session; R.sessions++; R.builds.push(R.frames.length / 3); }
      if (!R.wrapped && window.BK?.session) wrapGame();
    }
    const t0 = performance.now();
    try { cb(ts); } finally { cur.work += performance.now() - t0; }
  });

  const timed = (obj, name, label, bag = 'parts') => {
    const fn = obj?.[name]; if (typeof fn !== 'function' || fn.__fg) return;
    const w = function (...a) { const t0 = performance.now(); try { return fn.apply(this, a); } finally { count(R[bag], label, performance.now() - t0); } };
    w.__fg = true; obj[name] = w;
  };
  for (const proto of [window.WebGL2RenderingContext?.prototype, window.WebGLRenderingContext?.prototype]) {
    if (!proto) continue;
    if (opts.cold) {
      /* A player's first race compiles every shader from scratch; after that the system keeps the compiled code,
         so a second run on the same machine hides the cost. Put a number unique to this run into each shader
         (far too small to change a pixel) so nothing compiled before can be reused. */
      const kinds = new WeakMap(), create = proto.createShader, source = proto.shaderSource, main = /void\s+main\s*\(\s*(void)?\s*\)/;
      proto.createShader = function (type) { const sh = create.call(this, type); if (sh) kinds.set(sh, type); return sh; };
      proto.shaderSource = function (sh, src) {
        if (main.test(src)) {
          const vertex = kinds.get(sh) === this.VERTEX_SHADER, salt = (1 + opts.cold).toFixed(9) + 'e-12';
          if (vertex) src = src.replace(main, 'void fgMain()') + `\nvoid main() { fgMain(); gl_Position.z += gl_Position.w * ${salt}; }\n`;
          else if (/\bpc_fragColor\b/.test(src)) src = src.replace(main, 'void fgMain()') + `\nvoid main() { fgMain(); pc_fragColor.x += ${salt}; }\n`;
        }
        return source.call(this, sh, src);
      };
    }
    for (const name of ['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getUniformLocation', 'getActiveUniform', 'getActiveAttrib', 'getAttribLocation',
      'texImage2D', 'texSubImage2D', 'texStorage2D', 'texImage3D', 'texSubImage3D', 'texStorage3D', 'compressedTexImage2D', 'generateMipmap', 'bufferData', 'bufferSubData',
      'readPixels', 'getError', 'finish', 'flush', 'clientWaitSync', 'checkFramebufferStatus', 'renderbufferStorageMultisample', 'renderbufferStorage', 'blitFramebuffer', 'getExtension', 'copyTexImage2D', 'copyTexSubImage2D'])
      timed(proto, name, name, 'gl');
    // every texture upload after the first two frames: how big, from what, how long
    for (const name of ['texImage2D', 'texSubImage2D']) {
      const fn = proto[name];
      proto[name] = function (...a) {
        const f = R.frames.length / 3; if (f < 2 || R.uploads.length >= 4000) return fn.apply(this, a);
        const t0 = performance.now(); try { return fn.apply(this, a); } finally {
          const src = a[a.length - 1]; let d = ['none', 0, 0, ''];
          if (src && typeof src === 'object') {
            if (src instanceof HTMLCanvasElement) d = ['canvas', src.width, src.height, ''];
            else if (src instanceof HTMLImageElement) d = ['image', src.naturalWidth, src.naturalHeight, src.src.split('/').slice(-2).join('/')];
            else if (window.ImageBitmap && src instanceof ImageBitmap) d = ['bitmap', src.width, src.height, ''];
            else if (ArrayBuffer.isView(src)) d = ['data', a.length >= 9 ? a[4] : 0, a.length >= 9 ? a[5] : 0, ''];
          }
          if (d[1] > 16 || d[2] > 16) R.uploads.push([f, +(performance.now() - t0).toFixed(2), ...d]);   // not the 8x8 bone textures every skinned kart sends each frame
        }
      };
    }
  }
  function wrapGame() {
    const B = window.BK, s = B.session, g = B.gfx; R.wrapped = true;
    const P = o => o && Object.getPrototypeOf(o);
    timed(P(s), 'frame', 'session.frame'); timed(P(s.race), 'step', 'race.step'); timed(P(s.view), 'update', 'view.update'); timed(P(s.view), 'snapshot', 'view.snapshot');
    timed(P(B.app.audio), 'frame', 'audio.frame'); timed(P(s.huds[0]), 'update', 'hud.update'); if (s.board) timed(P(s.board), 'update', 'board.update');
    timed(P(g), 'render', 'gfx.render'); timed(P(g), 'resize', 'gfx.resize'); timed(P(g.composer), 'render', 'composer.render');
    timed(P(g.viewsPass), 'render', 'pass.views'); timed(P(g.bloom), 'render', 'pass.bloom'); timed(P(g.grade), 'render', 'pass.grade'); timed(P(g.output), 'render', 'pass.output');
    timed(g.renderer, 'render', 'renderer.render'); timed(g.renderer.shadowMap, 'render', 'shadowMap.render');
    if (s.autopilots?.[0]) timed(P(s.autopilots[0]), 'think', 'ai.think');
    // who asks for a texture to be uploaded again mid-race: the first lines of game code on the stack
    const TP = B.THREE.Texture.prototype, d0 = Object.getOwnPropertyDescriptor(TP, 'needsUpdate');
    if (d0?.set) Object.defineProperty(TP, 'needsUpdate', { configurable: true, set(v) {
      d0.set.call(this, v);
      const f = R.frames.length / 3;
      const img = this.image;
      if (v === true && f >= 2 && R.touched.length < 3000 && img && (img.width > 16 || img.height > 16)) {
        const  where = (new Error().stack || '').split('\n').slice(2).map(l => l.trim()).filter(l => /\/src\//.test(l)).slice(0, 2).map(l => l.replace(/^at /, '').replace(/https?:\/\/[^/]+\//, '')).join(' <- ');
        R.touched.push([f, B.race ? +B.race.time.toFixed(2) : 0, img ? (img.width || 0) + 'x' + (img.height || 0) : '?', where]);
      }
    } });
    // how often three.js works out which shader a material needs: once per material is normal, every frame is waste
    const MP = B.THREE.Material.prototype, key0 = MP.customProgramCacheKey;
    MP.customProgramCacheKey = function () { if (R.frames.length >= 6) { R.picks++; const k = this.type.replace('Mesh', '').replace('Material', '') + (this.name ? ':' + this.name : ''); R.pickBy[k] = (R.pickBy[k] || 0) + 1; } return key0.call(this); };
    if (opts.births) {
      // which draw made each new shader program: slow (it wraps every draw), so only for finding out, never for timing
      const r = g.renderer, draw = r.renderBufferDirect, progs = r.info.programs;
      const path = o => { const a = []; for (let p = o; p && a.length < 6; p = p.parent) a.push(p.name || p.type); return a.join(' < '); };
      r.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
        const n = progs.length, t0 = performance.now(), p0 = R.picks;
        draw.call(this, camera, scene, geometry, material, object, group);
        if (R.picks !== p0) { const k = `${object.isInstancedMesh ? 'instanced' : object.isSkinnedMesh ? 'skinned' : object.isSprite ? 'sprite' : object.isPoints ? 'points' : 'mesh'} "${path(object)}" ${material.type}${scene ? '' : ' (shadow pass)'}`; R.pickWho[k] = (R.pickWho[k] || 0) + 1; }
        if (progs.length !== n) {
          const p = progs[progs.length - 1], race = B.race;
          R.births.push({ frame: R.frames.length / 3, at: +t0.toFixed(1), ms: +(performance.now() - t0).toFixed(1), raceT: race ? +race.time.toFixed(2) : 0, state: race?.state, program: p.name, key: p.cacheKey, object: path(object), kind: object.isInstancedMesh ? 'instanced' : object.isSkinnedMesh ? 'skinned' : object.isPoints ? 'points' : object.isSprite ? 'sprite' : object.isLine ? 'line' : 'mesh', material: (material.name || '') + ':' + material.type, transparent: material.transparent, shadowPass: !scene });
        }
      };
    }
  }
  try {
    if (!PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) throw 0;
    new PerformanceObserver(l => { for (const e of l.getEntries()) R.loaf.push({ at: +e.startTime.toFixed(1), dur: +e.duration.toFixed(1), blocking: +e.blockingDuration.toFixed(1), renderStart: +e.renderStart.toFixed(1), styleStart: +e.styleAndLayoutStart.toFixed(1), scripts: e.scripts.map(x => ({ at: +x.startTime.toFixed(1), dur: +x.duration.toFixed(1), invoker: x.invoker, type: x.invokerType, fn: x.sourceFunctionName, src: (x.sourceURL || '').split('/').slice(-2).join('/'), layout: +x.forcedStyleAndLayoutDuration.toFixed(1) })) }); }).observe({ type: 'long-animation-frame', buffered: true });
  } catch { /* an older browser */ }
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) R.longtasks.push({ at: +e.startTime.toFixed(1), dur: +e.duration.toFixed(1) }); }).observe({ type: 'longtask', buffered: true }); } catch { /* not supported */ }
  // a connected controller on the host must not pause the race
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] });
}

const idle = await waitForIdle(), neighboursBefore = gpuNeighbours();
if (idle.busy) console.error(`frame-gaps: the machine never went ${NEED_IDLE}% idle (last readings ${idle.before.join(', ')}); these numbers are not clean`);

const headless = !!opt.headless;
const launch = WEBKIT ? { headless } : { channel: 'chrome', headless, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--enable-precise-memory-info',
  '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', `--window-size=${W},${H + 90}`, '--window-position=40,40'] };
let browser, exitCode = 0;
try {
  browser = await (WEBKIT ? webkit : chromium).launch(launch);
  const emulate = MOBILE || opt.dpr || headless || WEBKIT;
  const ctx = await browser.newContext({ viewport: emulate ? { width: W, height: H } : null, ...(MOBILE ? { deviceScaleFactor: +(opt.dpr || 3), hasTouch: true, isMobile: !WEBKIT } : opt.dpr ? { deviceScaleFactor: +opt.dpr } : {}), serviceWorkers: 'block' });
  await ctx.addInitScript(recorder, { births: !!opt.births, cold: opt.cold ? Math.random() : 0 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const cdp = WEBKIT ? null : await ctx.newCDPSession(page);
  if (opt.cpu) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +opt.cpu });
  if (opt.net) { const [kbps, latency] = String(opt.net).split(',').map(Number); await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: latency || 0, downloadThroughput: kbps * 125, uploadThroughput: kbps * 125 }); }
  if (opt.live) { await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.startSampling', { samplingInterval: 32768 }); }   // what is still held at the end, by who allocated it
  if (opt.trace) await browser.startTracing(page, { categories: String(opt.cats || 'devtools.timeline,v8,disabled-by-default-v8.gc,blink.user_timing,gpu,gpu.angle,viz,cc,toplevel,benchmark').split(',') });
  const url = base + String(opt.flow ? (opt.url === true || !opt.url ? '' : opt.url) : opt.url === true ? '' : opt.url || '?track=silicon-valley&r=elon&auto=1&intro=0&seed=4').replace(/^\//, '');
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(opt.flow ? '!!(window.BK && BK.app && BK.app.menus.screen && BK.session)' : '!!(window.BK && BK.session)', null, { timeout: 180000 });   // a boolean: a handle to the session itself would keep the first race alive
  if (opt.eval) await page.evaluate(String(opt.eval)).catch(e => errors.push('eval: ' + e.message));
  await page.waitForTimeout(WARM * 1000);
  const t0 = await page.evaluate('performance.now()');
  let profiledFrom = 0;
  if (opt.profile) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); profiledFrom = await page.evaluate('performance.now()'); await cdp.send('Profiler.start'); }
  if (opt.alloc) { await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true }); }
  const held = [];
  if (opt.flow) {
    // the path a player takes, with the keyboard, as tools/bot.mjs walks it
    const step = async (label, keys = [], wait = 900) => { await page.evaluate(l => window.__fg.marks.push([performance.now(), l]), label); for (const k of keys) { await page.keyboard.press(k); await page.waitForTimeout(280); } await page.waitForTimeout(wait); };
    await step('title screen', [], 2500);
    await step('main menu', ['Enter']);
    await step('player count', ['ArrowDown', 'Enter']);
    await step('racer select', ['Enter'], 1500);
    await step('browsing racers', ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowLeft'], 600);
    await step('race setup', ['Enter']);
    await step('track select', ['Enter', 'Enter']);
    await step('wipe into the race', ['Enter'], 0);
    await page.waitForFunction('!!BK.race && !BK.app.attract', null, { timeout: 30000 });
    await step('flyover', [], 0);
    await page.waitForFunction('BK.session.phase !== "intro"', null, { timeout: 40000 });
    await step('countdown', [], 0);
    await page.evaluate(`(async () => { const { AIDriver } = await import('./src/race/ai.js'); const { makeRng } = await import('./src/core/util.js'); const s = BK.session; s.race.laps = 1; s.autopilots = s.race.players.map(k => new AIDriver(k, 'hard', makeRng(5))); })()`);
    await page.waitForFunction('BK.session.phase === "racing"', null, { timeout: 20000 });
    await step('racing', [], 0);
    await page.waitForFunction('BK.race.players[0].finished', null, { timeout: 240000, polling: 250 });
    await step('past the line', [], 0);
    await page.waitForFunction('BK.app.menus.screen?.spec.name === "results"', null, { timeout: 60000 });
    await step('results screen', [], 5000);
  } else if (opt.races) {
    for (let n = 1; n <= +opt.races; n++) {
      await page.waitForFunction(k => window.__fg.sessions >= k, n, { timeout: 600000, polling: 500 });
      await page.waitForTimeout(2000);
      await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage');
      const dom = await cdp.send('Memory.getDOMCounters');
      held.push({ race: n, ...dom, ...await page.evaluate(() => { const i = window.BK.gfx.renderer.info; return { heapMB: +(performance.memory.usedJSHeapSize / 1e6).toFixed(1), textures: i.memory.textures, geometries: i.memory.geometries, programs: i.programs.length, canvases: document.getElementsByTagName('canvas').length }; }) });
    }
  } else if (TO_END) {
    // the first race, to its end: the page starts another one five seconds later
    await page.waitForFunction(() => window.BK.race.state === 'done' || window.__fg.sessions > 1, null, { timeout: +(opt.max || 480) * 1000, polling: 250 });
    await page.waitForTimeout(+(opt.tail ?? 4) * 1000);
  } else await page.waitForTimeout(SECS * 1000);
  const probed = opt.probe ? await page.evaluate(String(opt.probe)).catch(e => 'probe failed: ' + e.message) : undefined;
  const cpuProfile = opt.profile ? (await cdp.send('Profiler.stop')).profile : null;
  if (opt.live) { await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage'); }
  const heapProfile = opt.alloc || opt.live ? (await cdp.send('HeapProfiler.stopSampling')).profile : null;
  const data = await page.evaluate(() => {
    const R = window.__fg, B = window.BK, g = B.gfx, gl = g.renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return { frames: R.frames, hitches: R.hitches, births: R.births, uploads: R.uploads, touched: R.touched, timeline: R.timeline, totals: R.totals, sessions: R.sessions, builds: R.builds, marks: R.marks, picks: R.picks, pickBy: R.pickBy, pickWho: R.pickWho, programs: g.renderer.info.programs.length, loaf: R.loaf, longtasks: R.longtasks, now: performance.now(),
      info: { canvas: `${g.canvas.width}x${g.canvas.height}`, css: `${innerWidth}x${innerHeight}`, dpr: devicePixelRatio, quality: g.qualityName, scale: g.scale, gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '', ua: navigator.userAgent, visible: document.visibilityState, raceState: B.race?.state || 'none', raceT: +(B.race?.time || 0).toFixed(1) } };
  });
  SECS = +((data.now - t0) / 1000).toFixed(1);
  if (opt.trace) await writeFile(opt.trace, await browser.stopTracing());
  await browser.close(); browser = null;
  const idleAfter = idlePct(), neighbours = [...new Set([...neighboursBefore, ...gpuNeighbours()])];

  // frames are (timestamp, gap to the next frame, work) triples; the race session exists from t0, the warm-up ends WARM seconds later
  const F = []; for (let i = 0; i < data.frames.length; i += 3) F.push({ ts: data.frames[i], gap: data.frames[i + 1], work: data.frames[i + 2] });
  const end = data.now, from = t0;
  const M = F.filter(f => f.ts >= from);
  const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : 0; };
  const gaps = M.map(f => f.gap), work = M.map(f => f.work);
  const summary = {
    frames: M.length, seconds: SECS, avgFps: +(M.length / SECS).toFixed(1),
    gapMs: { p50: pct(gaps, 0.5), p95: pct(gaps, 0.95), p99: pct(gaps, 0.99), max: +Math.max(0, ...gaps).toFixed(1) },
    workMs: { p50: pct(work, 0.5), p95: pct(work, 0.95), p99: pct(work, 0.99), max: +Math.max(0, ...work).toFixed(1) },
    over25ms: gaps.filter(g => g > 25).length, over33ms: gaps.filter(g => g > 33).length, over50ms: gaps.filter(g => g > 50).length, over100ms: gaps.filter(g => g > 100).length,
  };
  const stepAt = at => { let name = ''; for (const [t, l] of data.marks) if (t <= at + 1) name = l; return name; };
  const hitches = data.hitches.map(h => ({ ...h, step: stepAt(h.at + h.gap), measured: h.at >= from, sinceEnd: +((h.at - end) / 1000).toFixed(2), secs: +((h.at - (from - WARM * 1000)) / 1000).toFixed(2) }));
  /* Where the page's own time went: each function's own time (not its callees'), from Chrome's sampling profiler. */
  let hot = null;
  if (cpuProfile) {
    const self = new Map(), byId = new Map(cpuProfile.nodes.map(n => [n.id, n])); let total = 0, idleUs = 0;
    cpuProfile.samples.forEach((id, i) => { const dt = cpuProfile.timeDeltas[i] || 0, f = byId.get(id).callFrame, name = f.functionName || '(anonymous)';
      if (name === '(idle)') { idleUs += dt; return; }
      total += dt; const key = `${name} ${f.url.split('/').slice(-2).join('/')}:${f.lineNumber + 1}`; self.set(key, (self.get(key) || 0) + dt); });
    hot = { busyMs: +(total / 1000).toFixed(0), idleMs: +(idleUs / 1000).toFixed(0), top: [...self].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, us]) => [k, +(us / 1000).toFixed(1), +(100 * us / total).toFixed(1)]) };
    // and inside each long frame: which functions the page's thread was in, callers included, during that gap
    const parent = new Map(); for (const n of cpuProfile.nodes) for (const c of n.children || []) parent.set(c, n.id);
    const label = id => { const f = byId.get(id).callFrame; return `${f.functionName || '(anonymous)'} ${f.url.split('/').slice(-2).join('/')}:${f.lineNumber + 1}`; };
    const times = []; let t = cpuProfile.startTime; cpuProfile.samples.forEach((id, i) => { t += cpuProfile.timeDeltas[i] || 0; times.push(t); });
    hot.inGap = (from, to) => {   // page milliseconds
      const a = cpuProfile.startTime + (from - profiledFrom) * 1000, b = cpuProfile.startTime + (to - profiledFrom) * 1000, own = new Map(), incl = new Map(); let busy = 0;
      cpuProfile.samples.forEach((id, i) => {
        if (times[i] < a || times[i] > b) return; const dt = cpuProfile.timeDeltas[i] || 0, name = byId.get(id).callFrame.functionName;
        if (name === '(idle)') return; busy += dt;
        own.set(label(id), (own.get(label(id)) || 0) + dt);
        const seen = new Set(); for (let n = id; n !== undefined; n = parent.get(n)) { const l = label(n); if (!seen.has(l)) { seen.add(l); incl.set(l, (incl.get(l) || 0) + dt); } }
      });
      const fmt = m => [...m].filter(([k]) => !/^\((root|program)\)/.test(k)).sort((x, y) => y[1] - x[1]).slice(0, 7).map(([k, us]) => `${k} ${(us / 1000).toFixed(0)}ms`).join(', ');
      return busy < 5000 ? '' : `\n            own time: ${fmt(own)}\n            under: ${fmt(incl)}`;
    };
  }
  /* What made garbage: bytes allocated by each function itself, from Chrome's sampling heap profiler (collected objects included). */
  let garbage = null;
  if (heapProfile) {
    const self = new Map(); let total = 0;
    const walk = n => { if (n.selfSize) { total += n.selfSize; const f = n.callFrame, key = `${f.functionName || '(anonymous)'} ${f.url.split('/').slice(-2).join('/')}:${f.lineNumber + 1}`; self.set(key, (self.get(key) || 0) + n.selfSize); } for (const c of n.children || []) walk(c); };
    walk(heapProfile.head);
    garbage = { totalMB: +(total / 1e6).toFixed(1), mbPerSec: +(total / 1e6 / SECS).toFixed(2), top: [...self].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, bytes]) => [k, +(bytes / 1e6).toFixed(2), +(100 * bytes / total).toFixed(1)]) };
  }
  const result = { label: opt.label || '', url: String(opt.url || ''), cold: !!opt.cold, when: new Date().toISOString(), headless, warm: WARM, systemIdlePct: { before: idle.before, after: idleAfter, waitedSecs: idle.waitedSecs }, gpuNeighbours: neighbours, info: data.info, summary, hitches, programs: data.programs, births: data.births, uploads: data.uploads, touched: data.touched, timeline: data.timeline, totals: data.totals, sessions: data.sessions, hot, garbage, held, probed, picks: data.picks, pickBy: data.pickBy, cpu: +(opt.cpu || 1), net: opt.net || '', browser: WEBKIT ? 'webkit' : 'chrome', loaf: data.loaf, longtasks: data.longtasks, errors };
  if (opt.out) await writeFile(opt.out, JSON.stringify(result, null, 1));

  const delta = h => {
    const a = h.before, b = h.after, d = [];
    for (const k of ['programs', 'textures', 'geometries']) if (b[k] !== a[k]) d.push(`${k} ${a[k]}→${b[k]}`);
    if (b.scale !== a.scale || b.pr !== a.pr) d.push(`scale ${a.scale}→${b.scale}`);
    if (b.heap < a.heap - 2e6) d.push(`heap ${((b.heap - a.heap) / 1e6).toFixed(0)} MB`);
    if (b.state !== a.state) d.push(`state ${a.state}→${b.state}`);
    return d.join(', ');
  };
  const upIn = f => { const u = data.uploads.filter(x => x[0] === f); if (!u.length) return ''; const by = new Map(); for (const x of u) { const k = `${x[3]}x${x[4]} ${x[2]}${x[5] ? ' ' + x[5] : ''}`; const e = by.get(k) || [0, 0]; e[0]++; e[1] += x[1]; by.set(k, e); } return '\n            uploads: ' + [...by].sort((a, b) => b[1][1] - a[1][1]).slice(0, 6).map(([k, [n, ms]]) => `${k}${n > 1 ? ' ×' + n : ''} ${ms.toFixed(1)}ms`).join(', '); };
  const top = (bag, n = 4) => Object.entries(bag).sort((x, y) => y[1][1] - x[1][1]).slice(0, n).map(([k, [c, ms]]) => `${k} ${ms}ms${c > 1 ? '×' + c : ''}`).join(', ');
  console.log(`${opt.label ? opt.label + ': ' : ''}${url.replace(base, '')}`);
  console.log(`  ${headless ? 'headless' : 'visible'} ${WEBKIT ? 'WebKit' : 'Chrome'}${opt.cold ? ', shaders compiled from scratch' : ''}${opt.cpu ? `, CPU ${opt.cpu}x slower` : ''}${opt.net ? `, network ${opt.net}` : ''}, canvas ${data.info.canvas} (window ${data.info.css} at ${data.info.dpr}x, ${data.info.quality}, scale ${data.info.scale}), ${data.info.gpu}`);
  console.log(`  machine idle before ${idle.before ? idle.before.join('/') : '?'}%, after ${idleAfter ?? '?'}%; race ${data.info.raceState} at ${data.info.raceT}s`);
  if (neighbours.length) console.log(`  NOT CLEAN: also drawing on this graphics card: ${neighbours.join(', ')}`);
  console.log(`  ${SECS}s after a ${WARM}s warm-up: ${summary.frames} frames, ${summary.avgFps} fps; gap p50 ${summary.gapMs.p50} p95 ${summary.gapMs.p95} p99 ${summary.gapMs.p99} max ${summary.gapMs.max} ms; work p50 ${summary.workMs.p50} p99 ${summary.workMs.p99} max ${summary.workMs.max} ms`);
  console.log(`  frames over 25 ms: ${summary.over25ms}, over 33 ms: ${summary.over33ms}, over 50 ms: ${summary.over50ms}, over 100 ms: ${summary.over100ms}; shader programs ${data.programs}`);
  // the game's frame by part, averaged over every frame of the run (warm-up included)
  const nF = Math.max(1, F.length), partLine = Object.entries(data.totals).filter(([k]) => !k.startsWith('gl.')).sort((a, b) => b[1][1] - a[1][1]).slice(0, 9).map(([k, [, ms]]) => `${k} ${(ms / nF).toFixed(2)}`).join(', ');
  const glLine = Object.entries(data.totals).filter(([k, v]) => k.startsWith('gl.') && v[1] / nF >= 0.02).sort((a, b) => b[1][1] - a[1][1]).slice(0, 4).map(([k, [n, ms]]) => `${k.slice(3)} ${(ms / nF).toFixed(2)} (${(n / nF).toFixed(1)} calls)`).join(', ');
  console.log(`  mean ms a frame: ${partLine}${glLine ? '; in WebGL calls: ' + glLine : ''}`);
  const tl = data.timeline, row = r => r ? `heap ${(r[1] / 1e6).toFixed(0)} MB, ${r[2]} textures, ${r[3]} geometries, ${r[4]} programs, ${r[5]} elements, ${r[6]} canvases, ${r[10]} draw calls` : '?';
  if (tl.length) {
    console.log(`  held at ${(( tl[0][0] - (from - WARM * 1000)) / 1000).toFixed(0)}s: ${row(tl[0])}`);
    for (let n = 2; n <= data.sessions; n++) { const at = tl.filter(r => r[7] === n)[2]; if (at) console.log(`  race ${n}, 2s in: ${row(at)}`); }
    console.log(`  held at the end: ${row(tl.at(-1))}`);
    const heaps = tl.filter(r => r[0] >= from).map(r => r[1]); let drops = 0; for (let i = 1; i < heaps.length; i++) if (heaps[i] < heaps[i - 1] - 1e6) drops++;
    if (heaps.length > 4 && heaps[0]) console.log(`  heap fell by over 1 MB between ${drops} of ${heaps.length - 1} one-second samples`);
  }
  if (data.picks) console.log(`  shader choices worked out again: ${(data.picks / Math.max(1, F.length - 6)).toFixed(1)} a frame (${Object.entries(data.pickBy).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k} ${(n / Math.max(1, F.length - 6)).toFixed(1)}`).join(', ')})`);
  if (opt.births) for (const [k, n] of Object.entries(data.pickWho).sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`    ${(n / Math.max(1, F.length - 6)).toFixed(2)} a frame  ${k}`);
  for (const h of held) console.log(`  race ${h.race}, after collecting garbage: heap ${h.heapMB} MB, ${h.textures} textures, ${h.geometries} geometries, ${h.programs} programs, ${h.nodes} DOM nodes, ${h.jsEventListeners} listeners, ${h.canvases} canvases`);
  if (probed !== undefined) console.log('  probe: ' + (typeof probed === 'string' ? probed : JSON.stringify(probed)));
  if (hot) { console.log(`  page thread busy ${hot.busyMs} ms of ${hot.busyMs + hot.idleMs} ms; most time of their own:`); for (const [k, ms, pc] of hot.top.slice(0, +(opt.top || 28))) console.log(`    ${String(pc).padStart(5)}%  ${String(ms).padStart(8)} ms  ${k}`); }
  if (garbage) { console.log(opt.live ? `  still held after collecting garbage: ${garbage.totalMB} MB; most by:` : `  allocated ${garbage.totalMB} MB in ${SECS}s (${garbage.mbPerSec} MB/s); most by:`); for (const [k, mb, pc] of garbage.top.slice(0, +(opt.top || 22))) console.log(`    ${String(pc).padStart(5)}%  ${String(mb).padStart(7)} MB  ${k}`); }
  for (const h of hitches) {
    if (h.gap <= 33 && !opt.all) continue;
    const c = h.after;
    console.log(`  ${h.measured ? ' ' : 'w'} ${String(h.secs.toFixed(2)).padStart(6)}s  gap ${String(h.gap).padStart(6)} ms  work ${String(h.work).padStart(6)} ms  ${h.step ? '[' + h.step + '] ' : ''}race ${c.state} ${c.raceT}s lap ${c.lap} ${c.lapPct}% P${c.rank}  [${delta(h)}]\n            parts: ${top(h.parts, 6)}\n            gl: ${top(h.gl, 5)}${upIn(h.frame)}${hot?.inGap && h.gap > 40 ? hot.inGap(h.at, h.at + h.gap) : ''}`);
  }
  const ups = data.uploads.filter(u => F[u[0]] && F[u[0]].ts >= from);
  if (ups.length) {
    const ms = ups.reduce((a, u) => a + u[1], 0), framesWith = new Set(ups.map(u => u[0])).size;
    console.log(`  texture uploads after the warm-up: ${ups.length} in ${framesWith} frames, ${ms.toFixed(0)} ms in all; largest: ${[...ups].sort((a, b) => b[1] - a[1]).slice(0, 4).map(u => `${u[3]}x${u[4]} ${u[2]}${u[5] ? ' ' + u[5] : ''} ${u[1]}ms`).join(', ')}`);
  }
  if (data.touched.length) {
    const by = new Map(); for (const t of data.touched) { const k = t[2] + ' ' + t[3]; const e = by.get(k) || [0, t[1], t[1]]; e[0]++; e[2] = t[1]; by.set(k, e); }
    console.log(`  textures marked for upload after the first two frames, by who asked:`);
    for (const [k, [n, first, last]] of [...by].sort((a, b) => b[1][0] - a[1][0]).slice(0, 30)) console.log(`    ${String(n).padStart(5)}x  race ${first}s${n > 1 ? ' to ' + last + 's' : ''}  ${k}`);
  }
  // late: not in the frame a race was built in (behind the wipe), nor in its first two frames
  const late = (data.births || []).filter(b => b.frame >= 2 && !(data.builds || []).some(f => b.frame >= f - 1 && b.frame <= f + 1));
  if (opt.births) {
    console.log(`  shader programs made after a race's first two frames: ${late.length} of ${data.programs}`);
    for (const b of late) console.log(`    ${String(b.ms).padStart(6)} ms  race ${b.state} ${b.raceT}s  ${b.program} on ${b.kind} "${b.object}" (${b.material}${b.transparent ? ', transparent' : ''}${b.shadowPass ? ', shadow pass' : ''})`);
  }
  if (errors.length) console.log('  ERRORS:\n  ' + [...new Set(errors)].slice(0, 8).join('\n  '));
  if (opt.check && (summary.over50ms || errors.length || late.length)) exitCode = 1;
} catch (e) { console.error('frame-gaps: ' + (e.stack || e)); exitCode = 2; }
finally { await browser?.close().catch(() => {}); server.close(); }
process.exit(exitCode);
