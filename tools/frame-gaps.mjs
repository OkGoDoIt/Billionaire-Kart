#!/usr/bin/env node
/* Frame pacing of a real race in real Chrome: records the gap between every pair of animation frames, lists each
   long one with where the race was and what the frame was doing, and counts frames over 33 ms and over 50 ms.
   A long frame is a visible hitch, however good the average frame rate is.
   Usage: node tools/frame-gaps.mjs --url "?track=silicon-valley&r=elon&auto=1&intro=0&seed=4" --cold
     --warm 12 --secs 60   seconds left out at the start, then seconds measured (every long frame is listed either way)
     --cold                compile every shader from scratch, as on a player's first race. Without it a machine that
                           has run the game before reuses what it compiled then, and the hitches that cost hide.
     --births              name the draw that makes each shader program after the first two frames. Wraps every
                           draw, so never time with it.
     --check               exit 1 when a frame after the warm-up is over 50 ms, or (with --births) a shader is made mid-race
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
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

await takeSlot('frame-gaps');   // two heavy jobs at a time on this machine: see slot.mjs

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) { const k = args[i].slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
const ROOT = resolve(opt.root || join(dirname(fileURLToPath(import.meta.url)), '..'));
const WARM = +(opt.warm ?? 12), SECS = +(opt.secs ?? 60), NEED_IDLE = +(opt.idle ?? 80);
const [W, H] = String(opt.size || '1280x800').split('x').map(Number);

/** Percent of the whole machine's CPU that is idle, from the second sample of top (the first is since boot). */
function idlePct() {
  if (process.platform !== 'darwin') return null;
  try { const m = execFileSync('top', ['-l', '2', '-n', '0', '-s', '1'], { encoding: 'utf8' }).match(/CPU usage:.*?([\d.]+)% idle/g); return +m.at(-1).match(/([\d.]+)% idle/)[1]; }
  catch { return null; }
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
  const R = window.__fg = { frames: [], hitches: [], loaf: [], longtasks: [], births: [], gl: {}, parts: {}, wrapped: false };
  const raf = window.requestAnimationFrame.bind(window);
  let curTs = -1, cur = null, prev = null;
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
        if (gap > 25) R.hitches.push({ at: +prev.ts.toFixed(1), gap: +gap.toFixed(1), work: +prev.work.toFixed(1), due: +(ts - prev.ts).toFixed(1), late: +(started - ts).toFixed(1), before: prev.c0, after: prev.c, gl: snapshot(prev.gl), parts: snapshot(prev.parts) });
      }
      curTs = ts; cur = { ts, started, work: 0, c0: prev ? prev.c : counters() };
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
    if (opts.births) {
      // which draw made each new shader program: slow (it wraps every draw), so only for finding out, never for timing
      const r = g.renderer, draw = r.renderBufferDirect, progs = r.info.programs;
      const path = o => { const a = []; for (let p = o; p && a.length < 6; p = p.parent) a.push(p.name || p.type); return a.join(' < '); };
      r.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
        const n = progs.length, t0 = performance.now();
        draw.call(this, camera, scene, geometry, material, object, group);
        if (progs.length !== n) {
          const p = progs[progs.length - 1], race = B.race;
          R.births.push({ frame: R.frames.length / 3, at: +t0.toFixed(1), ms: +(performance.now() - t0).toFixed(1), raceT: race ? +race.time.toFixed(2) : 0, state: race?.state, program: p.name, key: p.cacheKey, object: path(object), kind: object.isInstancedMesh ? 'instanced' : object.isSkinnedMesh ? 'skinned' : object.isPoints ? 'points' : object.isSprite ? 'sprite' : object.isLine ? 'line' : 'mesh', material: (material.name || '') + ':' + material.type, transparent: material.transparent, shadowPass: !scene });
        }
      };
    }
  }
  try {
    new PerformanceObserver(l => { for (const e of l.getEntries()) R.loaf.push({ at: +e.startTime.toFixed(1), dur: +e.duration.toFixed(1), blocking: +e.blockingDuration.toFixed(1), renderStart: +e.renderStart.toFixed(1), styleStart: +e.styleAndLayoutStart.toFixed(1), scripts: e.scripts.map(x => ({ at: +x.startTime.toFixed(1), dur: +x.duration.toFixed(1), invoker: x.invoker, type: x.invokerType, fn: x.sourceFunctionName, src: (x.sourceURL || '').split('/').slice(-2).join('/'), layout: +x.forcedStyleAndLayoutDuration.toFixed(1) })) }); }).observe({ type: 'long-animation-frame', buffered: true });
  } catch { /* an older browser */ }
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) R.longtasks.push({ at: +e.startTime.toFixed(1), dur: +e.duration.toFixed(1) }); }).observe({ type: 'longtask', buffered: true }); } catch { /* not supported */ }
  // a connected controller on the host must not pause the race
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] });
}

const idle = await waitForIdle();
if (idle.busy) console.error(`frame-gaps: the machine never went ${NEED_IDLE}% idle (last readings ${idle.before.join(', ')}); these numbers are not clean`);

const headless = !!opt.headless;
const launch = { channel: 'chrome', headless, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--enable-precise-memory-info',
  '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', `--window-size=${W},${H + 90}`, '--window-position=40,40'] };
let browser, exitCode = 0;
try {
  browser = await chromium.launch(launch);
  const ctx = await browser.newContext({ viewport: opt.dpr || headless ? { width: W, height: H } : null, ...(opt.dpr ? { deviceScaleFactor: +opt.dpr } : {}), serviceWorkers: 'block' });
  await ctx.addInitScript(recorder, { births: !!opt.births, cold: opt.cold ? Math.random() : 0 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  if (opt.trace) await browser.startTracing(page, { categories: String(opt.cats || 'devtools.timeline,v8,disabled-by-default-v8.gc,blink.user_timing,gpu,gpu.angle,viz,cc,toplevel,benchmark').split(',') });
  const url = base + String(opt.url === true ? '' : opt.url || '?track=silicon-valley&r=elon&auto=1&intro=0&seed=4').replace(/^\//, '');
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('window.BK && BK.session', null, { timeout: 60000 });
  await page.waitForTimeout((WARM + SECS) * 1000);
  const data = await page.evaluate(() => {
    const R = window.__fg, B = window.BK, g = B.gfx, gl = g.renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return { frames: R.frames, hitches: R.hitches, births: R.births, programs: g.renderer.info.programs.length, loaf: R.loaf, longtasks: R.longtasks, now: performance.now(),
      info: { canvas: `${g.canvas.width}x${g.canvas.height}`, css: `${innerWidth}x${innerHeight}`, dpr: devicePixelRatio, quality: g.qualityName, scale: g.scale, gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '', ua: navigator.userAgent, visible: document.visibilityState, raceState: B.race.state, raceT: +B.race.time.toFixed(1) } };
  });
  if (opt.trace) await writeFile(opt.trace, await browser.stopTracing());
  await browser.close(); browser = null;
  const idleAfter = idlePct();

  // frames are (timestamp, gap to the next frame, work) triples; the race session exists from t0, the warm-up ends WARM seconds later
  const F = []; for (let i = 0; i < data.frames.length; i += 3) F.push({ ts: data.frames[i], gap: data.frames[i + 1], work: data.frames[i + 2] });
  const end = data.now, from = end - SECS * 1000;
  const M = F.filter(f => f.ts >= from);
  const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : 0; };
  const gaps = M.map(f => f.gap), work = M.map(f => f.work);
  const summary = {
    frames: M.length, seconds: SECS, avgFps: +(M.length / SECS).toFixed(1),
    gapMs: { p50: pct(gaps, 0.5), p95: pct(gaps, 0.95), p99: pct(gaps, 0.99), max: +Math.max(0, ...gaps).toFixed(1) },
    workMs: { p50: pct(work, 0.5), p95: pct(work, 0.95), p99: pct(work, 0.99), max: +Math.max(0, ...work).toFixed(1) },
    over33ms: gaps.filter(g => g > 33).length, over50ms: gaps.filter(g => g > 50).length,
  };
  const hitches = data.hitches.map(h => ({ ...h, measured: h.at >= from, sinceEnd: +((h.at - end) / 1000).toFixed(2), secs: +((h.at - (end - (WARM + SECS) * 1000)) / 1000).toFixed(2) }));
  const result = { label: opt.label || '', url: String(opt.url || ''), cold: !!opt.cold, when: new Date().toISOString(), headless, warm: WARM, systemIdlePct: { before: idle.before, after: idleAfter, waitedSecs: idle.waitedSecs }, info: data.info, summary, hitches, programs: data.programs, births: data.births, loaf: data.loaf, longtasks: data.longtasks, errors };
  if (opt.out) await writeFile(opt.out, JSON.stringify(result, null, 1));

  const delta = h => {
    const a = h.before, b = h.after, d = [];
    for (const k of ['programs', 'textures', 'geometries']) if (b[k] !== a[k]) d.push(`${k} ${a[k]}→${b[k]}`);
    if (b.scale !== a.scale || b.pr !== a.pr) d.push(`scale ${a.scale}→${b.scale}`);
    if (b.heap < a.heap - 2e6) d.push(`heap ${((b.heap - a.heap) / 1e6).toFixed(0)} MB`);
    if (b.state !== a.state) d.push(`state ${a.state}→${b.state}`);
    return d.join(', ');
  };
  const top = (bag, n = 4) => Object.entries(bag).sort((x, y) => y[1][1] - x[1][1]).slice(0, n).map(([k, [c, ms]]) => `${k} ${ms}ms${c > 1 ? '×' + c : ''}`).join(', ');
  console.log(`${opt.label ? opt.label + ': ' : ''}${url.replace(base, '')}`);
  console.log(`  ${headless ? 'headless' : 'visible'} Chrome${opt.cold ? ', shaders compiled from scratch' : ''}, canvas ${data.info.canvas} (window ${data.info.css} at ${data.info.dpr}x, ${data.info.quality}, scale ${data.info.scale}), ${data.info.gpu}`);
  console.log(`  machine idle before ${idle.before ? idle.before.join('/') : '?'}%, after ${idleAfter ?? '?'}%; race ${data.info.raceState} at ${data.info.raceT}s`);
  console.log(`  ${SECS}s after a ${WARM}s warm-up: ${summary.frames} frames, ${summary.avgFps} fps; gap p50 ${summary.gapMs.p50} p95 ${summary.gapMs.p95} p99 ${summary.gapMs.p99} max ${summary.gapMs.max} ms; work p50 ${summary.workMs.p50} p99 ${summary.workMs.p99} max ${summary.workMs.max} ms`);
  console.log(`  frames over 33 ms: ${summary.over33ms}, over 50 ms: ${summary.over50ms}; shader programs ${data.programs}`);
  for (const h of hitches) {
    if (h.gap <= 33 && !opt.all) continue;
    const c = h.after;
    console.log(`  ${h.measured ? ' ' : 'w'} ${String(h.secs.toFixed(2)).padStart(6)}s  gap ${String(h.gap).padStart(6)} ms  work ${String(h.work).padStart(6)} ms  race ${c.state} ${c.raceT}s lap ${c.lap} ${c.lapPct}% P${c.rank}  [${delta(h)}]\n            parts: ${top(h.parts, 6)}\n            gl: ${top(h.gl, 5)}`);
  }
  const late = (data.births || []).filter(b => b.frame >= 2);
  if (opt.births) {
    console.log(`  shader programs made after the first two frames: ${late.length} of ${data.programs}`);
    for (const b of late) console.log(`    ${String(b.ms).padStart(6)} ms  race ${b.state} ${b.raceT}s  ${b.program} on ${b.kind} "${b.object}" (${b.material}${b.transparent ? ', transparent' : ''}${b.shadowPass ? ', shadow pass' : ''})`);
  }
  if (errors.length) console.log('  ERRORS:\n  ' + [...new Set(errors)].slice(0, 8).join('\n  '));
  if (opt.check && (summary.over50ms || errors.length || late.length)) exitCode = 1;
} catch (e) { console.error('frame-gaps: ' + (e.stack || e)); exitCode = 2; }
finally { await browser?.close().catch(() => {}); server.close(); }
process.exit(exitCode);
