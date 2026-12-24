#!/usr/bin/env node
/* Paints the sky of Bliss Hills into the two pictures that the game shows (src/render/cloudcard.js):
     node tools/bliss-sky.mjs     needs cwebp
   Run it after a change to tools/bliss-sky.js, and look at the track from the start line and from the top of the hill. */
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

/* 3072 wide is as sharp as a large screen shows, and stays under the 16 MiB at which Chrome needs 30 ms to send a picture
   to the graphics card (src/render/textures.js). */
const PICTURES = { sky: [3072, 1134], dome: [3072, 495] };
await takeSlot('bliss sky');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), map = /<script type="importmap">([\s\S]*?)<\/script>/.exec(await readFile(join(ROOT, 'index.html'), 'utf8'))[0];
const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(map);
  const file = await readFile(join(ROOT, path)).catch(() => null);
  res.writeHead(file ? 200 : 404, { 'Content-Type': extname(path) === '.js' ? 'text/javascript' : 'application/octet-stream' }).end(file);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }), scratch = await mkdtemp(join(tmpdir(), 'bk-sky-'));
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  for (const [name, size] of Object.entries(PICTURES)) {
    const url = await page.evaluate(async ([name, size]) => (await import('/tools/bliss-sky.js')).paint(name, ...size), [name, size]);
    const png = join(scratch, name + '.png'), out = join(ROOT, `assets/backdrops/bliss-hills-${name}.webp`);
    await writeFile(png, Buffer.from(url.split(',')[1], 'base64'));
    execFileSync('cwebp', ['-quiet', '-q', '92', '-m', '6', '-sharp_yuv', png, '-o', out]);
    console.log(`${out.slice(ROOT.length + 1)}: ${size.join(' x ')}, ${Math.round((await stat(out)).size / 1024)} KB`);
  }
} finally { await browser.close(); server.close(); await rm(scratch, { recursive: true }); }
process.exit(0);
