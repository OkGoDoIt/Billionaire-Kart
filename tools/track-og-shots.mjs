#!/usr/bin/env node
/* Capture each registered track's link-preview picture (or the ids given):
   assets/tracks/og/<id>.jpg, 1200x630 — the large-card shape every chat app
   shows uncropped. Same composed opening shot as the menu thumbnails
   (tools/track-thumbs.mjs), framed at preview size instead of shrunk.
   Run tools/gen-track-pages.mjs afterwards to (re)write the /t/ pages. */
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { languages } from '../src/i18n/index.js';
import { TRACKS } from './tracks.mjs';
import { takeSlot } from './slot.mjs';

await takeSlot('track-og-shots');   // a few heavy jobs at a time on this machine: see slot.mjs

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tags = (process.env.BK_SHOT_LANGUAGES || 'en').split(',');
if (!tags.every(tag => Object.hasOwn(languages,tag))) throw Error('Unknown language');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : TRACKS.map(t => t.id);
if (!ids.every(id => TRACKS.some(track=>track.id===id))) throw Error('Unknown track');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const server = http.createServer(async (req, res) => {
  try { let p = normalize(join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname))); if (p.endsWith('/') || p === ROOT) p = join(p, 'index.html'); const d = await readFile(p); res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(d); }
  catch { res.writeHead(404); res.end('nf'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
let browser;
try { browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }); }
catch { browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] }); }
const failed = [];
for (const locale of tags) {
  const folder = resolve(ROOT, 'assets/tracks/og',locale === 'en' ? '.' : locale);
  await mkdir(folder,{recursive:true});
  for (const id of ids) {
    const ctx = await browser.newContext({ locale, viewport: { width: 1200, height: 630 }, serviceWorkers: 'block' });
    try {
      const page = await ctx.newPage();
      const def = TRACKS.find(t => t.id === id), hero = def?.intro?.length && !def.thumbView;
      await page.goto(`http://127.0.0.1:${port}/?track=${id}&auto=1&q=ultra&seed=4${hero ? '' : '&intro=0&fly=1'}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.waitForFunction(hero ? 'window.BK && BK.race' : 'window.BK && BK.fly && BK.race', null, { timeout: 90000 });
      if (await page.locator('html').getAttribute('lang')!==locale) throw Error('Language pack did not load');
      if (hero) {
        await page.addStyleTag({ content: '#boot, #ui { visibility: hidden !important; }' });
        await page.evaluate('BK.gfx.fixedScale = true');
        await page.waitForTimeout(Math.min(1500, (def.intro[0].dur ?? 3) * 450));
      } else {
        await page.evaluate(`(() => { const tr = BK.race.track, d = tr.def.thumbView; BK.gfx.fixedScale = true;
          Object.assign(BK.fly, d ? { s: tr.sAtCp(d.at ?? 0), lat: d.lat ?? 10, h: d.h ?? 12, back: d.back ?? 0, look: d.look ?? 34 } : { s: tr.length * 0.44, lat: 13, h: 15, back: 0, look: 34 }); })()`);
        await page.waitForTimeout(2600);
      }
      await page.screenshot({ path: resolve(folder, id+'.jpg'), type: 'jpeg', quality: 86, timeout: 120000 });
      console.log('og:', locale, id);
    } catch (e) { console.error('og FAILED:', id, e.message.split('\n')[0]); failed.push(locale+'/'+id); }
    finally { await ctx.close(); }
  }
}
await browser.close(); server.close();
if (failed.length) { console.error('track-og-shots: failed:', failed.join(',')); process.exit(1); }
