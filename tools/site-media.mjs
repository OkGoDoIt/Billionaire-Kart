#!/usr/bin/env node
/* Films and photographs the real game for the website's landing page (assets/site/). The autopilot drives; the clock is
   stepped by hand, one video frame at a time, so a clip is smooth however slowly this machine draws.
   Usage:
     node tools/site-media.mjs scout <track>:<racer>[:seed][:hud]... [--from s] [--to s] [--every s] [--out folder]
       a contact sheet of each race, to find the moments worth filming ("elon,sam,zuck,bezos" is four players on one screen)
     node tools/site-media.mjs karts [racer...]
       each racer's kart, cut out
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
const track = (id, r, seed, from, poster = 2.5) => ({ kind: 'clip', track: id, r, seed, out: 960, crf: 30, poster, cuts: [{ from, secs: 5.5 }] });
export const SHOTS = {
  hero: { kind: 'clip', crf: 31, poster: 0.9, cuts: [
    { track: 'international-waters', r: 'bezos', seed: 4, from: 28.2, secs: 2.8 }, { track: 'mars-colony', r: 'elon', seed: 4, from: 17.9, secs: 2.5 }, { track: 'burning-circuit', r: 'murdoch', seed: 9, from: 15.4, secs: 2.9 },
    { track: 'davos', r: 'elon', seed: 4, from: 27.3, secs: 2.8 }, { track: 'singularity-speedway', r: 'sam', seed: 4, from: 5.4, secs: 2.5 }, { track: 'crypto-cove', r: 'jensen', seed: 4, from: 17.6, secs: 2.6 }] },
  items: { kind: 'clip', track: 'burning-circuit', r: 'murdoch', seed: 9, hud: true, out: 960, crf: 29, poster: 2.4, cuts: [{ from: 14.6, secs: 5 }, { from: 25.4, secs: 6.4 }] },
  split: { kind: 'clip', track: 'silicon-valley', r: 'elon,jensen,trump,larrysergey', seed: 7, hud: true, out: 1120, crf: 30, poster: 2.2, cuts: [{ from: 25, secs: 7 }] },
  phone: { kind: 'still', track: 'davos', r: 'zuck', seed: 4, hud: true, touch: true, size: [844, 390], scale: 2, from: 9.2, out: 1200 },
  'track-silicon-valley': track('silicon-valley', 'larrysergey', 4, 31.4),
  'track-bliss-hills': track('bliss-hills', 'bill', 4, 12),
  'track-crypto-cove': track('crypto-cove', 'jensen', 4, 16),
  'track-datacenter-dash': track('datacenter-dash', 'satya', 4, 8.6),
  'track-capitol-hill': track('capitol-hill', 'trump', 4, 18.6),
  'track-burning-circuit': track('burning-circuit', 'murdoch', 9, 14.6),
  'track-mars-colony': track('mars-colony', 'elon', 4, 16.4),
  'track-singularity-speedway': track('singularity-speedway', 'sam', 4, 4.6),
  'track-davos': track('davos', 'elon', 4, 26.4),
  'track-international-waters': track('international-waters', 'bezos', 4, 25.4),
  'track-wework-memorial': track('wework-memorial', 'holmes', 4, 3),
  'track-boring-tunnel': track('boring-tunnel', 'elon', 4, 22),
  'track-apple-park': track('apple-park', 'cook', 4, 4),
};

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
await takeSlot('site-media');   // four heavy jobs at a time on this machine: see slot.mjs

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

/** Each racer's kart on nothing: drawn once on black and once on white, and the difference is how solid each pixel is. */
async function karts(only) {
  await mkdir(OUT, { recursive: true });
  const page = await (await browser.newContext({ viewport: { width: 960, height: 720 }, serviceWorkers: 'block' })).newPage();
  const { RACERS } = await import('../src/content/racers.js');
  for (const { id } of RACERS) {
    if (only.length && !only.includes(id)) continue;
    for (const [name, az, el, d, y] of [[`kart-${id}`, id === 'larrysergey' ? 1.15 : 0.62, 0.2, 5.5, 0.98], ...(id === 'elon' ? [['kart-behind', Math.PI, 0.3, 5.2, 0.85]] : [])]) {
      await page.goto(`http://127.0.0.1:${server.address().port}/?view=kart&r=${id}&q=ultra&az=${az}&el=${el}&d=${d}`, { waitUntil: 'load' });
      await page.waitForFunction('window.BK && BK.rigs && !document.getElementById("boot")', null, { timeout: 60000 });
      await page.evaluate(y => { BK.st.y = y; const { scene } = BK.gfx, keep = new Set(BK.rigs.map(r => r.root)); for (const o of scene.children) if (!keep.has(o) && !o.isLight) o.visible = false; scene.fog = null; }, y);
      const shot = async (color, file) => { await page.evaluate(c => { const { scene } = BK.gfx; scene.background = new BK.THREE.Color(c); scene.backgroundIntensity = 1; }, color); await page.waitForTimeout(700); await page.screenshot({ path: file }); };
      const [b, w] = [join(dir, name + '-b.png'), join(dir, name + '-w.png')];
      await shot(0x000000, b); await shot(0xffffff, w);
      const solid = join(dir, name + '-a.png');
      execFileSync('magick', [b, w, '-alpha', 'off', '-compose', 'Difference', '-composite', '-colorspace', 'Gray', '-negate', '-level', '4%,96%', solid]);
      execFileSync('magick', [b, solid, '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', '-trim', '+repage', '-resize', '720x', '-quality', '84', join(OUT, name + '.webp')]);
      console.log('made', name);
    }
  }
  await page.close();
}

const dir = await mkdtemp(join(tmpdir(), 'bk-site-'));
try {
  if (args[0] === 'scout') {
    // several races in one go: scout davos:elon mars-colony:sam:hud:players=…
    const folder = opt('out', tmpdir()), from = +opt('from', 2), to = +opt('to', 40), every = +opt('every', 2);
    for (const item of args.slice(1).filter((a, i, all) => !a.startsWith('--') && !all[i - 1]?.startsWith('--'))) {
      const [track, r = 'elon', ...more] = item.split(':'), hud = more.includes('hud'), seed = +(more.find(m => /^\d+$/.test(m)) || 4);
      const g = await open({ track, r, seed, hud }), files = [];
      for (let t = from; t <= to; t += every) {
        await g.runTo(t);
        const f = join(dir, `${track}-${String(files.length).padStart(3, '0')}.jpg`);
        await g.page.screenshot({ path: f, type: 'jpeg', quality: 80 }); files.push(f);
      }
      await g.ctx.close();
      const out = join(folder, `${track}-${r.split(',').length > 1 ? 'split' : r}-${seed}.jpg`);
      execFileSync('magick', ['montage', ...files, '-tile', '5x', '-geometry', '380x+4+4', '-background', '#111', '-font', '/System/Library/Fonts/Helvetica.ttc', out]);
      console.log('sheet:', out, `${from}s, every ${every}s`);
    }
  } else if (args[0] === 'karts') {
    await karts(args.slice(1));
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
