#!/usr/bin/env node
/* How long a new player waits for the title, on a connection of a given speed: serves the game the way the live site
   does (HTTP/2, gzip, revalidated code, a service worker) but holds every response for one round trip and shares one
   pipe of the given width between them, then times a first visit with nothing cached and a second one.
   Usage: node tools/load-time.mjs [--net 4000,120] [--runs 3] [--mobile] [--cpu 4] [--root dir]
     --net kbit,ms   the connection: its speed in kbit/s and its round trip in ms (default 4000,120, an ordinary phone)
     --runs 3        how many times to do it; the middle one is reported
     --mobile        a phone's screen; --cpu 4 slows the page's own thread 4x
     --root dir      time another checkout, or the built site (_site)
     --gzip 6        how hard the server compresses code, 1 to 9 (default 6, as in ops/nginx/billionaire-kart.conf)
     --files         list what the first visit fetched before the title, in order
     --max 9         exit 1 when the first visit takes longer than that many seconds */
import http2 from 'node:http2';
import { createHash, createPublicKey } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, stat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

await takeSlot('load-time');
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) { const k = args[i].slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
const ROOT = resolve(opt.root || join(dirname(fileURLToPath(import.meta.url)), '..'));
const [KBIT, RTT] = String(opt.net || '4000,120').split(',').map(Number), RUNS = +(opt.runs || 3), GZIP = +(opt.gzip || 6);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// a certificate of its own for this run: browsers only speak HTTP/2 over TLS
const dir = await mkdtemp(join(tmpdir(), 'bk-load-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=bk.test', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem')], { stdio: 'ignore' });
const key = await readFile(join(dir, 'k.pem')), cert = await readFile(join(dir, 'c.pem'));
// Chrome is told to trust this one key. Telling it to ignore certificate errors instead would also stop it caching anything.
const pin = createHash('sha256').update(createPublicKey(key).export({ type: 'spki', format: 'der' })).digest('base64');
await rm(dir, { recursive: true });

// one pipe shared by every response: each piece waits for the pipe to be free, then takes its size's worth of time
let free = 0, sent = 0, requests = 0;
const log = [];
async function pipe(stream, body) {
  for (let at = 0; at < body.length && !stream.destroyed; at += 4096) {
    const piece = body.subarray(at, at + 4096), now = performance.now();
    free = Math.max(free, now) + piece.length * 8 / KBIT; sent += piece.length;
    if (free - now > 1) await sleep(free - now);
    if (!stream.destroyed) stream.write(piece);
  }
  if (!stream.destroyed) stream.end();
}
const packed = new Map();
const server = http2.createSecureServer({ key, cert });
server.on('stream', async (stream, headers) => {
  stream.on('error', () => {});
  requests++;
  const path = normalize(decodeURIComponent(new URL(headers[':path'], 'https://x').pathname)).replace(/^([/\\]|\.\.)+/, '') || 'index.html';
  await sleep(RTT);
  try {
    const file = join(ROOT, path), s = await stat(file), tag = `"${s.mtimeMs.toString(36)}-${s.size.toString(36)}"`, ext = extname(file);
    const base = { 'content-type': MIME[ext] || 'application/octet-stream', etag: tag, 'cache-control': 'no-cache' };
    log.push([path, headers['if-none-match'] === tag ? 304 : 200, performance.now()]);
    if (headers['if-none-match'] === tag) { stream.respond({ ':status': 304, ...base }, { endStream: true }); return; }
    const squeeze = /\.(html|js|css|json|webmanifest)$/.test(ext);
    if (!packed.has(tag + path)) packed.set(tag + path, squeeze ? gzipSync(await readFile(file), { level: GZIP }) : await readFile(file));
    stream.respond({ ':status': 200, ...base, ...(squeeze ? { 'content-encoding': 'gzip' } : {}) });
    await pipe(stream, packed.get(tag + path));
  } catch { if (!stream.destroyed && !stream.headersSent) stream.respond({ ':status': 404 }, { endStream: true }); }
});
server.on('sessionError', () => {});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const url = `https://bk.test:${server.address().port}/`;
const flags = ['--host-resolver-rules=MAP bk.test 127.0.0.1', `--ignore-certificate-errors-spki-list=${pin}`, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'chrome', args: flags }).catch(() => chromium.launch({ args: flags }));

async function visit(context) {
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (opt.cpu) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: +opt.cpu });
  await page.addInitScript(() => {   // when each start light comes on, and when the loading screen lifts
    const at = window.__load = {};
    new MutationObserver(() => {
      const b = document.getElementById('boot'); if (!b) return;
      const n = +b.getAttribute('aria-valuenow'); if (n && at[n] == null) at[n] = performance.now();
      if (b.classList.contains('go') && at.title == null) at.title = performance.now();
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  const before = sent, asked = requests, from = performance.now(), mark = log.length;
  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__load?.title != null, null, { timeout: 180000 });
  const at = await page.evaluate(() => window.__load), bytes = sent - before, files = requests - asked;
  if (opt.files && !first.length) for (const [path, status, t] of log.slice(mark)) console.log(`    ${((t - from) / 1000).toFixed(2).padStart(6)} s  ${status}  ${path}`);
  await page.waitForTimeout(500);
  return { page, errors, title: at.title / 1000, code: at[3] / 1000, kb: bytes / 1024, files };
}
const middle = list => list.slice().sort((a, b) => a.title - b.title)[list.length >> 1];
const first = [], again = [];
for (let i = 0; i < RUNS; i++) {
  const context = await browser.newContext({ ...(opt.mobile ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } }) });
  const a = await visit(context); first.push(a);
  // let the offline copy finish, then come back
  await a.page.evaluate(() => navigator.serviceWorker?.ready).catch(() => {});
  let quiet = sent; do { quiet = sent; await sleep(1500); } while (sent !== quiet);
  await a.page.close();
  const b = await visit(context); again.push(b);
  for (const e of [...a.errors, ...b.errors]) { console.error('  page error:', e); process.exitCode = 1; }
  await context.close();
}
await browser.close(); server.close(); server.closeAllConnections?.();
const say = (name, list) => { const m = middle(list); console.log(`  ${name.padEnd(13)} title after ${m.title.toFixed(1)} s (${list.map(v => v.title.toFixed(1)).join(', ')}); code in after ${m.code.toFixed(1)} s; ${Math.round(m.kb)} KB and ${m.files} requests by then`); return m; };
console.log(`load-time: ${KBIT} kbit/s, ${RTT} ms round trip${opt.cpu ? `, processor ${opt.cpu}x slower` : ''}`);
const m = say('first visit', first); say('second visit', again);
if (opt.max && m.title > +opt.max) { console.error(`load-time: the first visit took longer than ${opt.max} s`); process.exitCode = 1; }
process.exit();
