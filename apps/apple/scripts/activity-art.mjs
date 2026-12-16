#!/usr/bin/env node
/* Takes the pictures of Game Center's activities and challenges from the App Store edition of the game, racing:
     apps/apple/AppStore/game-center/<id>.jpg   3840 x 2160, no transparency, sRGB, as Apple asks

   node tools/with-slot.mjs node apps/apple/scripts/activity-art.mjs            all of them
   node tools/with-slot.mjs node apps/apple/scripts/activity-art.mjs <id> …     only these, as "davos" or "friends"
   --sheet        also game-center-sheet.jpg, every picture with the part that Apple may cut to (2930 x 1534)
   --try <s,s,…>  small pictures at these race seconds instead, in the temp folder, to find a better moment

   The autopilot drives and the clock is stepped by hand, as in tools/site-media.mjs, so the same moment comes back.
   Apple writes the title and the description over the picture's lower edge, so the view is moved up a little. */
import http from 'node:http';
import { readFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..'), OUT = join(REPO, 'apps/apple/AppStore/game-center');
const { launchBrowser } = await import(join(REPO, 'tools/browser.mjs'));
const { TRACKS } = await import(join(REPO, 'src/content/tracks.js'));
const NEUTRAL = { 'apple-park': 'cupertino', 'wework-memorial': 'coworking' };   // as in gamekit.mjs, which writes its files when it is imported
const challengeId = track => `bk.challenge.tt150_${(NEUTRAL[track] ?? track).replaceAll('-', '_')}`;

/* Race seconds, racer, and seed of each picture. `front`: from this many meters ahead, looking back at the kart, or at the whole
   field with `pack`; `h` and `lat` say how high and how far to the side the camera is. */
const SHOTS = {
  friends: { track: 'silicon-valley', r: 'elon', seed: 4, at: 2.5, front: 16, h: 3.2, lat: 2, pack: true },
  trial: { track: 'mars-colony', r: 'elon', seed: 4, at: 12, front: 7, h: 1.7, lat: 2.5 },
  'silicon-valley': { r: 'larrysergey', seed: 4, at: 35.4 }, 'bliss-hills': { r: 'bill', seed: 4, at: 13.5 },
  'crypto-cove': { r: 'jensen', seed: 4, at: 18 }, 'datacenter-dash': { r: 'satya', seed: 4, at: 11.1 },
  'capitol-hill': { r: 'trump', seed: 4, at: 20.1 }, 'burning-circuit': { r: 'murdoch', seed: 9, at: 16.6 },
  'mars-colony': { r: 'elon', seed: 4, at: 17.9 }, 'singularity-speedway': { r: 'sam', seed: 4, at: 6.6 },
  davos: { r: 'elon', seed: 4, at: 29.5 }, 'international-waters': { r: 'bezos', seed: 4, at: 29.4 },
  'wework-memorial': { r: 'holmes', seed: 4, at: 5.5 }, 'boring-tunnel': { r: 'elon', seed: 4, at: 24 },
  'apple-park': { r: 'cook', seed: 4, at: 5.5 },
};
for (const t of TRACKS) if (!SHOTS[t.id]) { console.error(`activity-art: no picture for the track "${t.id}": add one to SHOTS`); process.exit(1); }
const idOf = key => ({ friends: 'bk.activity.friends', trial: 'bk.activity.trial' })[key] ?? challengeId(key);

const args = process.argv.slice(2), sheet = args.includes('--sheet') && !!args.splice(args.indexOf('--sheet'), 1);
const t = args.indexOf('--try'), tries = t < 0 ? null : args.splice(t, 2)[1].split(',').map(Number);
const keys = args.length ? args : Object.keys(SHOTS), dir = await mkdtemp(join(tmpdir(), 'bk-activity-'));
execFileSync('node', [join(REPO, 'tools/build-site.mjs'), dir, '--edition', 'store'], { stdio: ['ignore', 'ignore', 'inherit'] });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const server = http.createServer(async (req, res) => {
  try { let p = normalize(join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname))); if (p.endsWith('/')) p = join(p, 'index.html'); const d = await readFile(p); res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(d); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await launchBrowser();
try {
  await mkdir(OUT, { recursive: true });
  for (const key of keys) {
    const s = SHOTS[key], ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: tries ? 0.5 : 2, serviceWorkers: 'block' }), page = await ctx.newPage();
    page.on('pageerror', e => console.error('page:', e.message));
    await page.clock.install();
    await page.goto(`http://127.0.0.1:${server.address().port}/?track=${s.track ?? key}&r=${s.r}&cc=150&auto=1&intro=0&q=ultra&seed=${s.seed}${s.front ? '&fly=1' : ''}`, { waitUntil: 'load' });
    await page.waitForFunction('window.BK && BK.race', null, { timeout: 60000 });
    await page.evaluate('BK.gfx.fixedScale = true');
    await page.addStyleTag({ content: '#ui { visibility: hidden !important; }' });
    await page.waitForTimeout(500);
    await page.clock.pauseAt(await page.evaluate('Date.now() + 50'));
    const at = () => page.evaluate('BK.race.time');
    for (const time of tries ?? [s.at]) {
      while (await at() < time) await page.clock.runFor(Math.max(16, Math.min(400, Math.round((time - await at()) * 1000))));
      await page.evaluate(({ front, h, lat, pack }) => {
        const me = BK.race.players[0], cam = BK.session.view.views[0].camera, list = pack ? BK.race.karts : [me];
        if (front) Object.assign(BK.fly, { s: list.reduce((n, k) => n + k.raceDistance, 0) / list.length, lat, h, back: -front, look: 0 });
        cam.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.1, innerWidth, innerHeight);   // up by a tenth
      }, s);
      await page.clock.runFor(34);
      const file = tries ? join(tmpdir(), `bk-${key}-${time}.jpg`) : join(OUT, idOf(key) + '.jpg'), png = join(dir, 'shot.png');
      await page.screenshot({ path: png });
      execFileSync('magick', [png, '-alpha', 'off', '-colorspace', 'sRGB', '-density', '72', '-units', 'PixelsPerInch', '-quality', tries ? '80' : '92', file]);
      console.log(file, execFileSync('magick', ['identify', '-format', '%wx%h %[channels] %b', file]).toString());
    }
    await ctx.close();
  }
  if (sheet) {
    const tile = k => ['(', join(OUT, idOf(k) + '.jpg'), '-resize', '480x270!', '-fill', 'none', '-stroke', 'white', '-draw', 'rectangle 57,39 423,231', '-bordercolor', '#12142b', '-border', '5', ')'];
    const all = Object.keys(SHOTS), rows = Array.from({ length: Math.ceil(all.length / 4) }, (_, i) => ['(', ...all.slice(i * 4, i * 4 + 4).flatMap(tile), '+append', ')']).flat();
    execFileSync('magick', [...rows, '-background', '#12142b', '-append', '-quality', '80', join(OUT, '..', 'game-center-sheet.jpg')]);
  }
} finally { await browser.close(); server.close(); await rm(dir, { recursive: true, force: true }); }
