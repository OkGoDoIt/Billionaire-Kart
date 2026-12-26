#!/usr/bin/env node
/* Does a race that is over let go of its memory? Races every track once, then asks which of the finished races the page
   still holds. A race on another track is what counts: one track again and again hides it, because each race then takes
   the place of the one before (25 Dec 2026: a tour of the tracks left over 200 MB behind, and nothing had noticed).
   Usage: node tools/tour-check.mjs [--root dir] */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';
import { takeSlot } from './slot.mjs';

await takeSlot('tour check');
const args = process.argv.slice(2);
const ROOT = resolve(args.includes('--root') ? args[args.indexOf('--root') + 1] : join(dirname(fileURLToPath(import.meta.url)), '..'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const server = http.createServer(async (req, res) => {
  try {
    let p = normalize(join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname))); if (!p.startsWith(ROOT)) throw 0;
    if (p.endsWith('/') || p === ROOT) p = join(p, 'index.html');
    const d = await readFile(p); res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }); res.end(d);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await launchBrowser({ draw: false });
let fails = 0;
const ok = (cond, msg) => { if (!cond) fails++; console[cond ? 'log' : 'error'](`${cond ? 'ok  ' : 'FAIL'} ${msg}`); };
try {
  const page = await (await browser.newContext({ viewport: { width: 874, height: 402 }, serviceWorkers: 'block' })).newPage();
  page.on('pageerror', e => ok(false, 'page error: ' + e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
  await page.waitForFunction('window.BK && BK.app?.menus.screen && BK.race', null, { timeout: 60000 });
  const ids = await page.evaluate(async () => { const { TRACKS, loadTrack } = await import('./src/content/tracks.js'); for (const t of TRACKS) await loadTrack(t.id); window.__races = []; return TRACKS.map(t => t.id); });
  const cdp = await page.context().newCDPSession(page);
  for (const id of [...ids, ids[0]]) {
    await page.evaluate(id => BK.app._race({ trackId: id, cc: 100, level: 'normal', players: [{ racerId: 'zuck', device: 'any' }], auto: true, intro: false, mode: 'race' }, ''), id);
    await page.waitForFunction(id => !BK.app.staging && !BK.app.wipe.active && !BK.app.attract && BK.race?.track.def.id === id && BK.session.view.time > 0, id, { timeout: 60000 });
    await page.evaluate(id => { __races.push([id, new WeakRef(BK.session.view)]); }, id);
  }
  await page.waitForTimeout(1000);
  for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(200); }
  const held = await page.evaluate(() => __races.slice(0, -1).filter(([, view]) => view.deref()).map(([id]) => id));
  ok(held.length === 0, `${ids.length} finished races are gone` + (held.length ? `, but the page still holds ${held.length}: ${held.join(', ')}` : ''));
  console.log(`     heap at the end: ${await page.evaluate('Math.round(performance.memory.usedJSHeapSize / 1e6)')} MB`);
} finally { await browser.close(); server.close(); }
console.log(`tour-check: ${fails ? fails + ' failed' : 'ok'}`);
process.exit(fails ? 1 : 0);
