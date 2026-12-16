#!/usr/bin/env node
/* Films and photographs the real game for the website's landing page (assets/site/). The autopilot drives; the clock is
   stepped by hand, one video frame at a time, so a clip is smooth however slowly this machine draws.
   Usage:
     node tools/site-media.mjs scout <track> [--r racer] [--seed n] [--from s] [--to s] [--every s] [--size WxH] [--hud] [--query k=v&k=v] [--out sheet.jpg]
       a contact sheet of one race, to find the moments worth filming
     node tools/site-media.mjs [name...]
       makes the clips and pictures in SHOTS (all of them, or the ones named) */
import http from 'node:http';
import { readFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), OUT = join(ROOT, 'assets/site');
const FPS = 30;
/* kind 'clip' (an mp4 and a webp poster) or 'still' (a webp). from: race seconds at the first frame. */
export const SHOTS = {};

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
await takeSlot('site-media');   // two heavy jobs at a time on this machine: see slot.mjs

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const server = http.createServer(async (req, res) => {
  try { let p = normalize(join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname))); if (p.endsWith('/') || p === ROOT) p = join(p, 'index.html'); const d = await readFile(p); res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }); res.end(d); }
  catch { res.writeHead(404); res.end('nf'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });

/** A race on the autopilot, its clock held. `step(ms)` moves it on; `at()` is the race clock. */
async function open({ track, r = 'elon', seed = 4, cc = 150, size = [1280, 720], hud = false, query = '', touch = false, scale = 1 }) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('pageerror:', e.message));
  await page.clock.install();
  await page.goto(`http://127.0.0.1:${server.address().port}/?track=${track}&r=${r}&cc=${cc}&auto=1&intro=0&q=ultra&seed=${seed}&${query}`, { waitUntil: 'load' });
  await page.waitForFunction('window.BK && BK.race', null, { timeout: 60000 });
  await page.evaluate('BK.gfx.fixedScale = true');
  if (!hud) await page.addStyleTag({ content: '#ui { visibility: hidden !important; }' });
  await page.waitForTimeout(500);
  await page.clock.pauseAt(await page.evaluate('Date.now() + 50'));
  // the page's own animations are not on that clock: hold them, and move them on by hand
  const step = async ms => {
    await page.clock.runFor(ms);
    await page.evaluate(ms => { const seen = window.__seen ||= new WeakSet(); for (const a of document.getAnimations()) { if (!seen.has(a)) { seen.add(a); a.pause(); } else a.currentTime = (a.currentTime || 0) + ms; if (a.effect && a.currentTime >= a.effect.getComputedTiming().endTime) a.finish(); } }, ms);
  };
  const at = () => page.evaluate('BK.race.time');
  const runTo = async t => { while (await at() < t) await step(Math.max(16, Math.min(400, Math.round((t - await at()) * 1000)))); };
  return { page, ctx, step, at, runTo };
}

const dir = await mkdtemp(join(tmpdir(), 'bk-site-'));
try {
  if (args[0] === 'scout') {
    const size = opt('size', '1280x720').split('x').map(Number);
    const g = await open({ track: args[1], r: opt('r', 'elon'), seed: +opt('seed', 4), cc: +opt('cc', 150), hud: args.includes('--hud'), size, query: opt('query', ''), touch: args.includes('--touch') });
    const from = +opt('from', 2), to = +opt('to', 60), every = +opt('every', 2), files = [];
    for (let t = from; t <= to; t += every) {
      await g.runTo(t);
      const f = join(dir, `s${String(files.length).padStart(3, '0')}.jpg`);
      await g.page.screenshot({ path: f, type: 'jpeg', quality: 80 }); files.push(f);
    }
    const out = opt('out', join(tmpdir(), `scout-${args[1]}.jpg`));
    execFileSync('magick', ['montage', ...files.flatMap((f, i) => ['-label', `${from + i * every}s`, f]), '-tile', '5x', '-geometry', '380x+4+4', '-background', '#111', '-fill', 'white', '-font', '/System/Library/Fonts/Helvetica.ttc', out]);
    console.log('sheet:', out);
  } else {
    await mkdir(OUT, { recursive: true });
    const only = args.filter(a => SHOTS[a]);
    for (const [name, s] of Object.entries(SHOTS)) {
      if (only.length && !only.includes(name)) continue;
      if (s.kind === 'still') {
        const g = await open(s); await g.runTo(s.from);
        const f = join(dir, name + '.png'); await g.page.screenshot({ path: f });
        execFileSync('magick', [f, ...(s.out ? ['-resize', `${s.out}x`] : []), '-quality', '82', join(OUT, name + '.webp')]);
        await g.ctx.close();
      } else {
        const frames = join(dir, name); await mkdir(frames); let n = 0;
        for (const cut of s.cuts) {
          const g = await open({ ...s, ...cut }); await g.runTo(cut.from);
          const count = Math.round(cut.secs * FPS);
          for (let i = 0; i < count; i++) { await g.page.screenshot({ path: join(frames, `${String(n++).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 95 }); await g.step(i % 3 === 2 ? 34 : 33); }
          await g.ctx.close();
        }
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(frames, '%05d.jpg'), '-vf', `scale=${s.out || 1280}:-2:flags=lanczos`, '-c:v', 'libx264', '-preset', 'veryslow', '-crf', String(s.crf || 27), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', join(OUT, name + '.mp4')]);
        execFileSync('magick', [join(frames, `${String(Math.round((s.poster || 0) * FPS)).padStart(5, '0')}.jpg`), '-resize', `${s.out || 1280}x`, '-quality', '78', join(OUT, name + '.webp')]);
        await rm(frames, { recursive: true });
      }
      console.log('made', name);
    }
  }
} finally { await browser.close(); server.close(); await rm(dir, { recursive: true, force: true }); }
