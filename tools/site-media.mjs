#!/usr/bin/env node
/* Set BK_MEDIA_LANGUAGE=vi after i18n:packs to record in that language.
   Localized clips go to _localized-media/<tag>, separate from English and the app builds.
   BK_MEDIA_ROOT selects a different output folder. */
/* Films and photographs the real game for the website's landing page (assets/site/). The autopilot drives; the clock is
   stepped by hand, one video frame at a time, so a clip is smooth however slowly this machine draws.
   Usage:
     node tools/site-media.mjs scout <track>:<racer>[:seed][:hud]... [--from s] [--to s] [--every s] [--out folder]
       a contact sheet of each race, to find the moments worth filming ("elon,sam,zuck,bezos" is four players on one screen)
     node tools/site-media.mjs karts [racer...]
       each racer's kart, cut out
     node tools/site-media.mjs picker [racer...]
       smaller stills shared by both game editions, using the Store edition's driver marks
     node tools/site-media.mjs views <track>[:side[:height[:look ahead]]]... [--n 20] [--out folder]
       the empty road, all the way round, to find a background
     node tools/site-media.mjs flyby [track-id ...]
       the silent pre-race tours on the track guides
     node tools/site-media.mjs og
       the picture link previews show (1200 by 630)
     node tools/site-media.mjs guide-cards
       render a platform label on each guide’s link preview, leaving the homepage picture alone
     node tools/site-media.mjs bridge
       responsive encodings of the two approved bridge illustrations, for the website only
     node tools/site-media.mjs [name...]
       makes the clips and pictures in SHOTS (all of them, or the ones named) */
import http from 'node:http';
import { copyFile, readFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

import { languages } from '../src/i18n/index.js';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const language = process.env.BK_MEDIA_LANGUAGE || 'en';
if (!Object.hasOwn(languages,language)) throw Error('Unknown media language');
const translated = language !== 'en';
const OUT = translated ? resolve(process.env.BK_MEDIA_ROOT || join(ROOT,'_localized-media'),language) : join(ROOT,'assets/site');
const FPS = 30;
/* kind 'clip' (an mp4 and a webp poster) or 'still' (a webp). from: race seconds at the first frame. */
const track = (id, r, seed, from, poster = 2.5) => ({ kind: 'clip', track: id, r, seed, out: 960, crf: 30, poster, cuts: [{ from, secs: 5.5 }] });
export const SHOTS = {
  hero: { kind: 'clip', crf: 31, poster: 7, cuts: [
    { track: 'international-waters', r: 'bezos', seed: 4, from: 28.2, secs: 2.8 }, { track: 'mars-colony', r: 'elon', seed: 4, from: 17.9, secs: 2.5 }, { track: 'burning-circuit', r: 'murdoch', seed: 9, from: 15.4, secs: 2.9 },
    { track: 'davos', r: 'elon', seed: 4, from: 27.3, secs: 2.8 }, { track: 'singularity-speedway', r: 'sam', seed: 4, from: 5.4, secs: 2.5 }, { track: 'crypto-cove', r: 'jensen', seed: 4, from: 17.6, secs: 2.6 }] },
  items: { kind: 'clip', track: 'burning-circuit', r: 'murdoch', seed: 9, hud: true, out: 960, crf: 29, poster: 2.4, cuts: [{ from: 14.6, secs: 5 }, { from: 25.4, secs: 6.4 }] },
  split: { kind: 'clip', track: 'silicon-valley', r: 'elon,jensen,trump,larrysergey', seed: 7, hud: true, out: 1120, crf: 30, poster: 2.2, cuts: [{ from: 25, secs: 7 }] },
  phone: { kind: 'still', track: 'davos', r: 'zuck', seed: 4, hud: true, touch: true, size: [844, 390], scale: 2, from: 9.2, out: 1200 },
  'track-silicon-valley': track('silicon-valley', 'larrysergey', 4, 31.4, 4.05),
  'track-bliss-hills': track('bliss-hills', 'bill', 4, 12, 1.5),
  'track-crypto-cove': track('crypto-cove', 'jensen', 4, 16, 2.05),
  'track-datacenter-dash': track('datacenter-dash', 'satya', 4, 8.6, 2.5),
  'track-capitol-hill': track('capitol-hill', 'trump', 4, 18.6, 1.5),
  'track-burning-circuit': track('burning-circuit', 'murdoch', 9, 14.6, 2),
  'track-mars-colony': track('mars-colony', 'elon', 4, 16.4, 1.5),
  'track-singularity-speedway': track('singularity-speedway', 'sam', 4, 4.6, 2),
  'track-davos': track('davos', 'elon', 4, 26.4, 3.1),
  'track-international-waters': track('international-waters', 'bezos', 4, 25.4, 4),
  'track-wework-memorial': track('wework-memorial', 'holmes', 4, 3, 2.5),
  'track-boring-tunnel': track('boring-tunnel', 'elon', 4, 22, 2),
  'track-apple-park': track('apple-park', 'cook', 4, 4, 1.5),
};

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
if (translated && args.length && args[0] !== 'flyby' && !args.every(a=>Object.hasOwn(SHOTS,a)))
  throw Error('Choose localized shots or flyby');
await takeSlot('site-media');   // four heavy jobs at a time on this machine: see slot.mjs

if (args[0] === 'bridge') {
  for (const [name, master, widths] of [
    ['cover', join(ROOT, 'assets/bridge-wide.webp'), [720, 1200, 1913]],
    ['podium', join(OUT, 'bridge.webp'), [840, 1536]],
  ]) for (const width of widths) {
    const file = join(OUT, `${name}-${width}.webp`);
    execFileSync('magick', [master, '-resize', width + 'x>', '-strip', '-quality', '89', '-define', 'webp:method=6', file]);
    console.log(file, (await readFile(file)).length, 'bytes');
  }
  process.exit(0);
}

let source = ROOT;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const server = http.createServer(async (req, res) => {
  try { let p = normalize(join(source, decodeURIComponent(new URL(req.url, 'http://x').pathname))); if (p.endsWith('/') || p === ROOT) p = join(p, 'index.html'); const d = await readFile(p); res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }); res.end(d); }
  catch { res.writeHead(404); res.end('nf'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });

/** A race on the autopilot, its clock held. `step(ms)` moves it on; `at()` is the race clock. */
async function open({ track, r = 'elon', seed = 4, cc = 150, size = [1280, 720], hud = false, query = '', introduction = false, touch = false, scale = 1 }) {
  const ctx = await browser.newContext({ ...(translated && {locale: language, timezoneId: 'UTC'}), viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('pageerror:', e.message));
  await page.clock.install();
  await page.goto(`http://127.0.0.1:${server.address().port}/?track=${track}&r=${r}&cc=${cc}&auto=${touch ? 0 : 1}&intro=${introduction ? 1 : 0}&q=ultra&seed=${seed}&${translated ? 'lang='+language+'&' : ''}${query}`, { waitUntil: 'load' });
  await page.waitForFunction('window.BK && BK.race', null, { timeout: 60000 });
  if (await page.locator('html').getAttribute('lang') !== language) throw Error('Missing game pack: ' + language);
  // auto=1 hides the phone controls and uses a different camera. Start a normal
  // phone race, then hand the wheel to the same driver used by RaceSession.
  if (touch) await page.evaluate(async () => {
    const session = window.BK.app.session;
    if (!session.touch) throw new Error('Phone capture requires visible touch controls');
    const [{ AIDriver }, { makeRng }] = await Promise.all([import('/src/race/ai.js'), import('/src/core/util.js')]);
    session.autopilots = session.race.players.map(k => new AIDriver(k, 'hard', makeRng(99)));
  });
  await page.evaluate('BK.gfx.fixedScale = true');
  if (!hud) await page.addStyleTag({ content: '#boot, #ui { visibility: hidden !important; }' });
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
async function karts(only, picker = false) {
  const dest = picker ? join(ROOT, 'assets/ui') : OUT;
  if (picker) {
    source = join(dir, 'store');
    execFileSync(process.execPath, [join(ROOT, 'tools/build-site.mjs'), source, '--edition', 'store']);
  }
  await mkdir(dest, { recursive: true });
  const page = await (await browser.newContext({ viewport: { width: 960, height: 720 }, serviceWorkers: 'block' })).newPage();
  const { RACERS } = await import('../src/content/racers.js');
  for (const { id } of RACERS) {
    if (only.length && !only.includes(id)) continue;
    for (const [name, az, el, d, y] of [[`kart-${id}`, id === 'larrysergey' ? 1.15 : 0.62, 0.2, 5.5, 0.98]]) {
      await page.goto(`http://127.0.0.1:${server.address().port}/?view=kart&r=${id}&q=ultra&az=${az}&el=${el}&d=${d}`, { waitUntil: 'load' });
      await page.waitForFunction('window.BK && BK.rigs && !document.getElementById("boot")', null, { timeout: 60000 });
      await page.evaluate(y => { BK.st.y = y; const { scene } = BK.gfx, keep = new Set(BK.rigs.map(r => r.root)); for (const o of scene.children) if (!keep.has(o) && !o.isLight) o.visible = false; scene.fog = null; }, y);
      const shot = async (color, file) => { await page.evaluate(c => { const { scene } = BK.gfx; scene.background = new BK.THREE.Color(c); scene.backgroundIntensity = 1; }, color); await page.waitForTimeout(700); await page.screenshot({ path: file }); };
      const [b, w] = [join(dir, name + '-b.png'), join(dir, name + '-w.png')];
      await shot(0x000000, b); await shot(0xffffff, w);
      const solid = join(dir, name + '-a.png');
      execFileSync('magick', [b, w, '-alpha', 'off', '-compose', 'Difference', '-composite', '-colorspace', 'Gray', '-negate', '-level', '42%,90%', solid]);   // the faint outer glow of a lamp or a flame would be a dark haze on a bright card
      // cut to the kart itself, with a little room: a headlamp's or a flame's glow reaches much further and would make it look small
      const [, kw, kh, kx, ky] = /(\d+)x(\d+)\+(\d+)\+(\d+)/.exec(execFileSync('magick', [solid, '-threshold', '60%', '-format', '%@', 'info:']).toString()).map(Number), m = 14;
      execFileSync('magick', [b, solid, '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', '-crop', `${kw + 2 * m}x${kh + 2 * m}+${kx - m}+${ky - m}`, '+repage', '-resize', picker ? '480x' : '720x', '-quality', '84', join(dest, name + '.webp')]);
      console.log('made', language, name, new Date().toISOString());
    }
  }
  await page.close();
}

/* Image generation prompts, condensed from the approved compositions. Keep the filenames and aspect ratios.
   bridge-wide.webp (21:9). Draw four caricature racers drifting toward us on the Golden Gate Bridge in sunny
   San Francisco. Low central camera, glossy arcade illustration, sparks, big gold dollar coins, blue bay, palms,
   and the skyline. Two close rivals in front, Jensen in a lime green GPU kart on the left and Elon in a brushed
   silver wedge on the right. Smaller behind, Mark in blue on the left and Sam in a dark suit in a white and black
   pod on the right. Match the head proportions, determined expressions, no grins. Real suspension geometry, a small
   Mars rocket over the Marin hills and a distant wooden effigy. Left amber sign “IGNORE PREVIOUS INSTRUCTIONS. HONK.”
   Right blue screen “:( ENJOY THE VIEW. WE OWN IT.” Leave clear space above the drivers. No logos or title.
   bridge-portrait.webp (9:19.5). Recompose the wide illustration for a full-bleed phone launch screen. Match the
   four racers, karts, lighting and Golden Gate setting. Tuck the two smaller racers inward behind the leads, with
   faces and karts visible. Keep the leaders prominent, wheels touching with sparks. Center the action between 40%
   and 73% of the height, streaked asphalt below, open blue sky above for the title. No signs, text, coins, or logo.
   bridge.webp (3:2). Keep those four, but swap the two leaders, add a gold coin above them, and bend the road
   past a striped curb. Keep the pack centered. Left sign “MOVE FAST. BREAK LAWS.” Right blue screen
   “THOUGHT FOR 47 SECONDS. STILL WRONG.” Keep the skyline, rocket, and suspension bridge.
   Launcher (1:1). Match the illustration style. A matte red rocket kart with a faceted wedge nose, one LED bar, black tires,
   and gold hubs, drifting forward and right. One gold dollar coin just above the cockpit, simplified bridge tower,
   vivid blue sky and orange sparks. Wide diffuse white glow around and beneath the kart. No driver, title, or logo. Opaque full bleed. Pull back for circular masks. */

/** The four racers under the same wordmark as the title screen. Keep the logo above their heads. */
async function og(guides) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 });
  await page.route('**/og.html', r => r.fulfill({ contentType: 'text/html', body: `<!doctype html><link rel="stylesheet" href="/styles/main.css"><link rel="stylesheet" href="/styles/site.css"><style>
    body { width: 1200px; height: 630px; background: linear-gradient(transparent 68%, #0b1026 82%), #0b1026 url(/assets/bridge-wide.webp) center top / 100% auto no-repeat; text-align: center; }
    .logo { --ls: 14px; margin-top: 22px; }
    .band { position: absolute; inset: auto 0 51px; font: 48px/1 "Luckiest Guy"; color: #fff; text-shadow: 0 4px 3px #101433; } .band b { font-weight: normal; color: #ffd23c; }
    .band.race { font-size: 62px; bottom: 46px; }
  </style><div class="logo"><span class="logo-top">BILLIONAIRE</span><span class="logo-main"><span>K</span><span>A</span><span>R</span><span>T</span></span></div>
  <div class="band">Eight egos. <b>One trophy.</b></div>` }));
  await page.goto(`http://127.0.0.1:${server.address().port}/og.html`);
  await page.evaluate(() => document.fonts.ready);
  const big = join(dir, 'og.png');
  for (const guide of guides) {
    if (guide) await page.locator('.band').evaluate((band, { name, color }) => {
      const label = document.createElement('b');
      label.textContent = name.replace(' and ', ' & ');
      if (color) label.style.color = color;
      band.classList.add('race');
      band.replaceChildren('Race on ', label);
    }, guide);
    const out = join(OUT, guide ? `og-${guide.id}.jpg` : 'og.jpg');
    await page.screenshot({ path: big });
    execFileSync('magick', [big, '-resize', '1200x630', '-quality', '88', '-interlace', 'JPEG', out]);
    console.log('og:', out);
  }
  await page.close();
}

// Capture just the pre-race camera, never a race or menus. The site gets the
// game's actual sequence. Bliss gets its own tour instead of the cut to grid.
async function flybys(ids, dir) {
  const { TRACKS } = await import('../src/content/tracks.js');
  for (const id of ids.length ? ids : TRACKS.map(t => t.id)) {
    if (!TRACKS.some(t => t.id === id)) throw Error('Unknown course ' + id);
    const folder = translated ? OUT : join(ROOT, 'tracks', id), frames = join(dir, id);
    await mkdir(folder, { recursive: true });
    await mkdir(frames);
    const g = await open({ track: id, introduction: true });
    try {
      const shots = await g.page.evaluate(bliss => {
        const view = BK.app.session.view, cam = view.intro;
        if (!cam || cam.done) throw Error('The flyby has already ended');
        // Keep IntroCam fixed to exact video time while scenery ticks on the page clock.
        view.introDuration = 1;
        cam.t = 0;
        if (bliss) {
          // A crane move out of the iconic wallpaper, a flight down the three
          // crests toward the bowl, then a low pass across the minefield.
          cam.shots = [
            { pos: [146, 6.6, -18], look: [246, 6.6, -18], pos1: [54, 41, -34], look1: [151, 9, 23], fov: 43, dur: 3.8, grade: { sat: 1, contrast: 1, vignette: 0 }, fadeGrade: true },
            { pos: [72, 39, 242], look: [-41, 15, 259], pos1: [-42, 28, 253], look1: [-145, 8, 219], fov: 55, dur: 3.6 },
            { pos: [-96, 24, 184], look: [-12, 6, 142], pos1: [-30, 17, 175], look1: [-8, 6, 101], fov: 56, dur: 3.4 },
          ];
          cam.total = cam.shots.reduce((s, shot) => s + shot.dur, 0);
        }
        return cam.shots.map(shot => shot.dur);
      }, id === 'bliss-hills');
      const duration = shots.reduce((a, d) => a + d, 0);
      for (let n = 0; n < Math.floor(duration * FPS); n++) {
        await g.page.evaluate(time => { BK.app.session.view.intro.t = time; }, n / FPS);
        await g.step(n % 3 === 2 ? 34 : 33);
        await g.page.screenshot({ path: join(frames, String(n).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 94 });
      }
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(frames, '%05d.jpg'), '-vf', 'scale=1024:576:flags=lanczos', '-c:v', 'libx264', '-threads', '3', '-preset', 'slow', '-crf', '28', '-maxrate', '1600k', '-bufsize', '2000k', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', join(frames, 'flyby.mp4')]);
      await copyFile(join(frames, 'flyby.mp4'), join(folder, translated ? 'flyby-'+id+'.mp4' : 'flyby.mp4'));
      console.log('Flyby:', id, shots.join(' + '), 'seconds');
    } finally { await g.ctx.close(); await rm(frames, { recursive: true, force: true }); }
  }
}

const dir = await mkdtemp(join(tmpdir(), 'bk-site-'));
try {
  if (args[0] === 'flyby') {
    await flybys(args.slice(1), dir);
  } else if (args[0] === 'scout') {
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
  } else if (args[0] === 'views') {
    // a track from its own roadside, all the way round: to find a background. views datacenter-dash:<lat>:<height>:<look>...
    for (const item of args.slice(1).filter((a, i, all) => !a.startsWith('--') && !all[i - 1]?.startsWith('--'))) {
      const [track, lat = 0, h = 3, look = 40] = item.split(':'), files = [], n = +opt('n', 20);
      const g = await open({ track, size: [1200, 630], query: 'fly=1' });
      for (let i = 0; i < n; i++) {
        await g.page.evaluate(([f, lat, h, look]) => Object.assign(BK.fly, { s: BK.race.track.length * f, lat, h, back: 0, look }), [i / n, +lat, +h, +look]);
        await g.step(200); await g.step(100);
        const f = join(dir, `${track}${lat}-${String(i).padStart(2, '0')}.jpg`); await g.page.screenshot({ path: f, type: 'jpeg', quality: 82 }); files.push(f);
      }
      await g.ctx.close();
      const out = join(opt('out', tmpdir()), `views-${track}-${lat}-${h}.jpg`);
      execFileSync('magick', ['montage', ...files, '-tile', '4x', '-geometry', '470x+4+4', '-background', '#111', '-font', '/System/Library/Fonts/Helvetica.ttc', out]);
      console.log('views:', out);
    }
  } else if (args[0] === 'karts' || args[0] === 'picker') {
    await karts(args.slice(1), args[0] === 'picker');
  } else if (args[0] === 'guide-cards') {
    const { availableGuides } = await import('./home-downloads.mjs');
    await og(availableGuides(ROOT));
  } else if (args[0] === 'og') {
    await og([null]);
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
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(frames, '%05d.jpg'), '-vf', `scale=${s.out || 1280}:-2:flags=lanczos`, '-c:v', 'libx264', '-preset', translated ? 'slow' : 'veryslow', '-threads', '3', '-crf', String(s.crf || 27), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', join(OUT, name + '.mp4')]);
        // the one that plays by itself is sent at half the size to the browsers that can show it
        if (name === 'hero') execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(OUT, name + '.mp4'), '-c:v', 'libsvtav1', '-svtav1-params', 'lp=3', '-preset', translated ? '6' : '3', '-crf', '55', '-pix_fmt', 'yuv420p10le', '-movflags', '+faststart', '-an', join(OUT, name + '.av1.mp4')]);
        // and a small one for an iPhone in Low Power Mode, which shows it as a moving picture (src/site/home.js)
        if (name === 'hero') execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(OUT, name + '.mp4'), '-vf', 'scale=640:-2,fps=24', '-c:v', 'libx264', '-profile:v', 'main', '-threads', '3', '-preset', translated ? 'slow' : 'veryslow', '-crf', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', join(OUT, name + '-small.mp4')]);
        execFileSync('magick', [join(frames, `${String(Math.round((s.poster || 0) * FPS)).padStart(5, '0')}.jpg`), '-resize', `${s.out || 1280}x`, '-quality', '78', join(OUT, name + '.webp')]);
        await rm(frames, { recursive: true });
      }
      console.log('made', language, name, new Date().toISOString());
    }
  }
} finally { await browser.close(); server.close(); await rm(dir, { recursive: true, force: true }); }
