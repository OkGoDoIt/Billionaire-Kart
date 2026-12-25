#!/usr/bin/env node
/* Service-worker check (#88): the bots run with the service worker blocked, so this is the one check that
   runs with it ON. It proves the stale-while-revalidate deal in sw.js: replace an image at the same path
   and a returning visitor sees the new image by their second page load, with nobody bumping a version.

   How: serve this tree to a real Chromium, load the game so its own registration installs sw.js, then
   drive a small harness page on the same origin that fetches one backdrop and shows exactly the bytes it
   was served (hashed, so the screenshots are evidence, not decoration).
     visit 1 (first ever load)  -> served the original bytes; the SW caches them.
     [the fixture starts serving different art at the same path]
     visit 2 (returning load 1) -> still served the original bytes (cache answers at once),
                                   but the cache itself must hold the new bytes afterwards:
                                   the background refresh landed.
     visit 3 (returning load 2) -> served the new bytes. Done.
   The game leaves the SW off on localhost (index.html unregisters it there, so development never sees a
   stale file), so the browser is pointed at a stand-in hostname, swtest.localhost, that resolves to this
   machine. A localhost subdomain is a secure context in Chromium by default — service workers and
   crypto.subtle both work — and it is not one of the three hostnames index.html unregisters on
   ('localhost', '127.0.0.1', '[::1]'), so registration happens exactly as it does on the live https site.
   (An earlier version used swtest.local plus --unsafely-treat-insecure-origin-as-secure; that flag did
   not take effect in the headless build here — the page loaded but navigator.serviceWorker and
   crypto.subtle were both undefined — so the check now relies on the localhost rule instead.)
   Last, a version kept for the store builds (v/<race version>/): a file it shares with the game comes from this
   device, a file that differs and one that the list does not know come from the network, and none of it is kept.
   The fixture serves changed bytes from memory. Source assets are untouched.
   Usage: node tools/sw-check.mjs [--out dir] */
import './i18n/need-packs.mjs';
import http from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

await takeSlot('sw-check');   // a few heavy jobs at a time on this machine: see slot.mjs

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) { const k = args[i].slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
const out = opt.out || '/tmp/bk-sw-check';
const { mkdirSync } = await import('node:fs'); mkdirSync(out, { recursive: true });

const ASSET = 'assets/backdrops/datacenter-dash.webp';          // the backdrop #88 was filed about
const DONOR = 'assets/backdrops/mars-colony.webp';              // different art, swapped in at the same path
const assetPath = join(ROOT, ASSET);
const sha = buf => createHash('sha256').update(buf).digest('hex');
const origBytes = await readFile(assetPath), donorBytes = await readFile(join(ROOT, DONOR));
const H_ORIG = sha(origBytes), H_NEW = sha(donorBytes);
if (H_ORIG === H_NEW) { console.error('sw-check: donor art is identical to the asset; pick another donor'); process.exit(1); }

const HOST = 'swtest.localhost', PREFIX = '/Billionaire-Kart/';
const dynamic = ['admin', 'admin/settings', 'api/app', 'api/rooms/news?wait=1', 'healthz', 's/ABC.jpg', 'r/BCDF.jpg', 'version.txt', 'race.txt', 'bundle.json'];
const uncached = [...dynamic, 'src/transient.js', 'src/request-private.js', 'src/authorized.js'];
// The stamped site lists the game files. Include a missing picture and ensure
// neither it nor a missing manifest on localhost prevents installation.
const art = ['assets/items/missing.webp'];
for (const dir of ['portraits', 'faces', 'items', 'ui', 'tracks']) {
  for (const file of await readdir(join(ROOT, 'assets', dir))) if (file.endsWith('.webp')) art.push(`assets/${dir}/${file}`);
}
const manifest = JSON.stringify({ files: Object.fromEntries(art.map(path => [path, ['fixture', 1]])) });
let replacement = false, disconnected = false, gateway = false, rootBundleReads = 0;
const KEPT = 'v/aaaaaaaaaaaaaa/', asked = [];
const HARNESS = `<!doctype html><meta charset="utf-8"><title>sw-check</title>
<style>html,body{margin:0;height:100%;background:#111}img{width:100%;height:100%;object-fit:cover;display:block}
#cap{position:fixed;top:14px;left:14px;background:rgba(0,0,0,.78);color:#fff;font:16px/1.5 monospace;
padding:10px 14px;border-radius:8px;white-space:pre}</style>
<img id="art"><div id="cap">loading</div>
<script>
const label = new URLSearchParams(location.search).get('v') || '?';
async function digest(buf){ if (!crypto.subtle) return 'no-crypto-subtle-not-a-secure-context'; const h = await crypto.subtle.digest('SHA-256', buf); return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join(''); }
window.__probe = (async () => {
  const res = await fetch('${ASSET}');
  const buf = await res.arrayBuffer();
  const hash = await digest(buf);
  document.getElementById('art').src = URL.createObjectURL(new Blob([buf], { type: 'image/webp' }));
  const controlled = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  document.getElementById('cap').textContent =
    'SW CHECK #88\\nvisit: ' + label + '\\nserved bytes sha256: ' + hash.slice(0, 16) + '\\nSW controlling this page: ' + controlled;
  return { hash, controlled };
})();
window.__cacheHash = async () => {
  for (const name of await caches.keys()) {
    const hit = await (await caches.open(name)).match('${ASSET}');
    if (hit) return await digest(await hit.arrayBuffer());
  }
  return null;
};
</script>`;

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (disconnected) { req.socket.destroy(); return; }
  if (path === '/neighbor/sw.js' || path === '/legacy.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end('self.addEventListener("install",e=>e.waitUntil(self.skipWaiting()));'); return; }
  if (path === '/neighbor/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Sibling app</title>'); return; }
  // The root scope mirrors production, the nested one the previous site.
  const relative = path.startsWith(PREFIX) ? path.slice(PREFIX.length) : path.slice(1);
  if (gateway && ['src/main.js', 'src/absent.js'].includes(relative)) {
    res.writeHead(502, { 'Content-Type': 'text/html' }); res.end('gateway'); return;
  }
  if (path === PREFIX + 'sw.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    res.end("const __BK_BUILD__ = 'fixture';\n" + await readFile(join(ROOT, 'sw.js'), 'utf8')); return;
  }
  if (path === '/bundle.json') rootBundleReads++;
  if (path === PREFIX + 'bundle.json' && req.headers.host.startsWith('localhost:')) {
    res.writeHead(404); res.end(); return;
  }
  if (uncached.includes(relative + new URL(req.url, 'http://x').search)) {
    res.writeHead(200, { 'Cache-Control': relative === 'src/transient.js' ? 'private, no-store' : 'no-cache' });
    res.end(path === PREFIX + 'bundle.json' ? manifest : 'fresh'); return;
  }
  if (path.startsWith(PREFIX + KEPT)) {
    const file = path.slice((PREFIX + KEPT).length); asked.push(file);
    const body = file === 'bundle.json' ? JSON.stringify({ files: { 'src/core/util.js': [sha(await readFile(join(ROOT, 'src/core/util.js'))), 1], 'src/core/ghost.js': [sha('of another time'), 1] } }) : 'export const from = "the kept version";';
    res.writeHead(200, { 'Content-Type': file.endsWith('.json') ? 'application/json' : 'text/javascript', 'Cache-Control': 'no-cache' }); res.end(body); return;
  }
  if (path === PREFIX + '__swcheck.html') { res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); res.end(HARNESS); return; }
  try {
    let p = normalize(join(ROOT, decodeURIComponent(relative))); if (p === ROOT || p === ROOT + '/') p = join(ROOT, 'index.html');
    if (!p.startsWith(ROOT + '/')) { res.writeHead(404); res.end(); return; }
    const d = replacement && p === assetPath ? donorBytes : await readFile(p);
    res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'max-age=0, must-revalidate' });
    res.end(d);
  } catch { res.writeHead(404); res.end('nf'); }
});

const fails = [];
const check = (what, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`); if (!ok) fails.push(what); };
let browser;
try {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const PORT = server.address().port, ORIGIN = `http://${HOST}:${PORT}`, GAME = ORIGIN + PREFIX;
  // This machine sets proxy env vars, and the headless Chromium takes its proxy from them: the stand-in
  // hostname is not in no_proxy, so with the env inherited the browser sends the local test origin to
  // the egress proxy and gets an empty response (the local server never sees the request). Stripping
  // the proxy vars from the browser's own environment is what fixes it — --no-proxy-server alone does
  // not override them in this build. (Found by probe: same launch with the env stripped loads fine.)
  const browserEnv = { ...process.env };
  for (const k of ['http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY']) delete browserEnv[k];
  const flags = [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`, '--no-proxy-server'];
  try { browser = await chromium.launch({ channel: 'chrome', headless: true, env: browserEnv, args: [...flags, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] }); }
  catch { browser = await chromium.launch({ headless: true, env: browserEnv, args: [...flags, '--enable-unsafe-swiftshader'] }); }
  const ctx = await browser.newContext({ locale: 'es-MX', viewport: { width: 1280, height: 720 } });   // service workers left ON (the bots block them; this check must not)
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [] }));
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('warn  pageerror (game boot, not under test): ' + e.message));

  await page.goto(ORIGIN + '/neighbor/');
  const seed = async (p, scope) => p.evaluate(async ({ scope, paths }) => {
    const cache = await caches.open('billionaire-kart:' + scope);
    for (const path of paths) await cache.put(scope + path, new Response('expired'));
  }, { scope, paths: dynamic });
  const verify = async (p, scope) => {
    const result = await p.evaluate(async ({ scope, paths, bundle }) => {
      const cache = await caches.open('billionaire-kart:' + scope);
      const stored = async () => (await cache.keys()).filter(r => paths.some(path => r.url === scope + path)).length;
      const before = await stored();
      const replies = await Promise.all(paths.map(async path => {
        const opts = path === 'src/request-private.js' ? { cache: 'no-store' }
          : path === 'src/authorized.js' ? { headers: { Authorization: 'fixture' } } : {};
        return (await fetch(scope + path, opts)).text();
      }));
      return { before, after: await stored(), fresh: replies.every((s, i) => s === (paths[i] === 'bundle.json' ? bundle : 'fresh')) };
    }, { scope, paths: uncached, bundle: scope === GAME ? manifest : 'fresh' });
    check(`${new URL(scope).pathname} removes old private replies and never stores live, authenticated or no-store responses`,
      !result.before && !result.after && result.fresh);
  };
  await seed(page, GAME);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/neighbor/sw.js');
    await navigator.serviceWorker.ready;
    await (await caches.open('neighbor-demo-v1')).put('/neighbor/note', new Response('neighbor kept'));
    await (await caches.open('bk2-4')).put('/Billionaire-Kart/assets/old.webp', new Response('old art'));
    await (await caches.open('bk-v2')).put('/neighbor/keep', new Response('sibling in legacy cache'));
  });
  let siblingLoads = 0; page.on('load', () => siblingLoads++);
  const first = await ctx.newPage();
  await first.goto(GAME, { waitUntil: 'load', timeout: 90000 });
  await first.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/Billionaire-Kart/sw.js'), null, { timeout: 45000 });
  await verify(first, GAME);
  check('first game visit stores just its selected language in the shell cache', await first.evaluate(async scope => {
    const packs = (await (await caches.open('billionaire-kart:' + scope)).keys()).filter(r => r.url.includes('/i18n/packs/'));
    return document.documentElement.lang === 'es' && packs.length === 1 && packs[0].url === scope + 'i18n/packs/es.json';
  }, GAME));
  gateway = true;
  const recovered = await first.evaluate(async () => {
    const code = await fetch('src/main.js', { cache: 'reload' }), miss = await fetch('src/absent.js');
    return code.ok && code.headers.get('content-type') === 'text/javascript' && miss.status === 502;
  });
  gateway = false;
  check('a temporary gateway error uses only an exact installed module and preserves errors on misses', recovered);
  const worker = ctx.serviceWorkers().find(w => w.url().endsWith(PREFIX + 'sw.js'));
  await worker.evaluate(() => { caches.open = async () => { throw new Error('storage unavailable'); }; });
  try {
    check('network code and art still load when Cache Storage becomes unavailable', await first.evaluate(async () =>
      (await fetch('src/main.js')).ok && (await fetch('assets/backdrops/datacenter-dash.webp')).ok));
  } finally { await worker.evaluate(() => { delete caches.open; }); }
  const isolation = await first.evaluate(async () => {
    const cache = await caches.open('billionaire-kart:' + new URL('./', location.href).href);
    const read = async (name, url) => (await (await caches.open(name)).match(url))?.text();
    return { neighbor: await read('neighbor-demo-v1', '/neighbor/note'), kept: await read('bk-v2', '/neighbor/keep'), migrated: await (await cache.match('assets/old.webp'))?.text(),
      removed: !(await caches.keys()).includes('bk2-4'), scopes: (await navigator.serviceWorker.getRegistrations()).map(r => new URL(r.scope).pathname).sort() };
  });
  check('sibling registration and cache survived first worker activation', isolation.neighbor === 'neighbor kept' && isolation.scopes.join(' ') === '/Billionaire-Kart/ /neighbor/');
  check('the worker ignores requests to other apps on this origin', await first.evaluate(async () => {
    await fetch('/neighbor/');
    const cache = await caches.open('billionaire-kart:' + new URL('./', location.href).href);
    return !(await cache.match('/neighbor/'));
  }));
  check('old game art migrated, mixed-scope legacy cache preserved', isolation.migrated === 'old art' && isolation.kept === 'sibling in legacy cache' && isolation.removed);

  // A newly opened tab has never loaded the app. Disconnect the test server
  // itself as well as Chromium, to rule out a worker's independent network.
  check('activation left the open sibling tab alone', siblingLoads === 0 && page.url() === ORIGIN + '/neighbor/');
  await page.close();
  const cdp = await ctx.newCDPSession(first); await cdp.send('Network.enable'); await cdp.send('Network.clearBrowserCache'); await cdp.detach();
  await first.close(); disconnected = true; await ctx.setOffline(true);
  const cold = await ctx.newPage(), bootErrors = [];
  cold.on('pageerror', e => bootErrors.push(e.message));
  await cold.goto(GAME + '?first-offline-return', { waitUntil: 'load' });
  await cold.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'title', null, { timeout: 60000 });
  await cold.keyboard.press('Enter'); await cold.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main');
  const offline = await cold.evaluate(async () => {
    const module = await fetch('src/main.js'), missing = await fetch('src/never-downloaded.js').then(r => r.headers.get('content-type'), () => 'network error');
    const oldArt = await (await fetch('assets/old.webp')).text();
    return { oldArt, type: module.headers.get('content-type'), missing, menu: document.querySelector('nav')?.innerText, shell: typeof SHELL !== 'undefined' && SHELL.includes('src/main.js') };
  });
  const dead = await cold.evaluate(async () => {
    const { TRACKS, loadTrack } = await import('./src/content/tracks.js'), out = [];
    for (const t of TRACKS) await loadTrack(t.id).catch(e => out.push(`${t.id} (${e.message})`));
    return out;
  });
  check('every track loads offline after one visit' + (dead.length ? ': ' + dead.join(', ') : ''), !dead.length);
  check('first-visit offline relaunch keeps the playable menu in Spanish', !bootErrors.length && offline.menu?.includes('Gran Premio'));
  check('the offline startup list itself loads on the first return', offline.shell);
  check('an offline cache hit survives a failed background refresh', offline.oldArt === 'old art');
  check('offline JS retains its MIME type; missing module cannot receive the HTML shell', offline.type === 'text/javascript' && offline.missing === 'network error');
  await cold.waitForFunction(() => !document.getElementById('boot') && !BK.app.wipe.active);
  await cold.screenshot({path:join(out,'00-offline-menu.jpg'),type:'jpeg',quality:87});
  await cold.locator('.main-nav .btn.c3').click();
  await cold.waitForFunction(() => BK.app.menus.screen?.spec.name === 'racers' && !BK.app.wipe.active);
  const portraits = await cold.evaluate(async () => {
    const cards = [...document.querySelectorAll('.racer-tile img')];
    await Promise.allSettled(cards.map(img => img.decode()));
    return cards.length && cards.every(img => img.naturalWidth);
  });
  check('the first cold offline player can see every racer portrait', portraits);
  const offlineArt = await cold.evaluate(async paths => Promise.all(paths.map(async path => fetch(path).then(r => r.ok, () => false))), art);
  check('a missing optional image leaves the other menu, racer, and item art available offline', !offlineArt[0] && offlineArt.slice(1).every(Boolean));
  await cold.screenshot({path:join(out,'00-offline-racers.jpg'),type:'jpeg',quality:87});
  disconnected = false; await ctx.setOffline(false); await cold.close();
  const probePage = await ctx.newPage();
  // Local development unregisters only the game at this exact scope.
  const dev = await ctx.newPage(), localOrigin = `http://localhost:${PORT}`;
  await dev.goto(localOrigin + '/neighbor/');
  await dev.evaluate(async () => {
    await navigator.serviceWorker.register('/neighbor/sw.js'); await navigator.serviceWorker.ready;
    const game = await navigator.serviceWorker.register('/Billionaire-Kart/sw.js');
    const worker = game.installing || game.waiting || game.active;
    if (worker.state !== 'activated') await new Promise((resolve, reject) => worker.addEventListener('statechange', () => {
      if (worker.state === 'activated') resolve(); else if (worker.state === 'redundant') reject(Error('local fixture failed'));
    }));
  });
  await dev.goto(localOrigin + PREFIX);
  await dev.waitForFunction(async () => !(await navigator.serviceWorker.getRegistrations()).some(r=>r.scope.endsWith('/Billionaire-Kart/')));
  check('localhost unregisters only the game scope', await dev.evaluate(async () =>
    (await navigator.serviceWorker.getRegistrations()).some(r => r.scope.endsWith('/neighbor/'))));
  await dev.close();

  const visit = async (label, name) => {
    // A harness failure must be reported as failed checks below, not crash the run and lose the
    // other visits' evidence, so probe errors come back as a null hash.
    try {
      await probePage.goto(`${GAME}__swcheck.html?v=${encodeURIComponent(label)}`, { waitUntil: 'load' });
      const probe = await probePage.evaluate(() => window.__probe);
      await probePage.waitForTimeout(400);
      await probePage.screenshot({ path: join(out, name + '.jpg'), type: 'jpeg', quality: 85 });
      return probe;
    } catch (e) {
      console.log('warn  visit "' + label + '" probe failed: ' + e.message.split('\n')[0]);
      await probePage.screenshot({ path: join(out, name + '.jpg'), type: 'jpeg', quality: 85 }).catch(() => {});
      return { hash: null, controlled: false };
    }
  };

  const v1 = await visit('1 — first ever load', '01-first-visit');
  check('visit 1: served the original art', v1.hash === H_ORIG);
  check('visit 1: harness page is SW-controlled', v1.controlled);

  replacement = true;                          // the asset is replaced at the same path
  const v2 = await visit('2 — returning load 1 (art replaced)', '02-return-stale');
  check('visit 2: still served the original art at once (cache-first)', v2.hash === H_ORIG);
  let cacheHash = null;
  for (let i = 0; i < 20 && cacheHash !== H_NEW; i++) { cacheHash = await probePage.evaluate(() => window.__cacheHash()).catch(() => null); if (cacheHash !== H_NEW) await probePage.waitForTimeout(500); }
  check('visit 2: the background refresh put the new art in the cache', cacheHash === H_NEW);

  const v3 = await visit('3 — returning load 2', '03-return-new');
  check('visit 3: served the new art — a replaced file shows up by the second returning load', v3.hash === H_NEW);

  const kept = await probePage.evaluate(async folder => {
    const load = async path => { const m = await import(new URL(folder + path, location.href).href); return m.from || Object.keys(m).length > 3; };
    const out = { same: await load('src/core/util.js'), other: await load('src/core/ghost.js'), unlisted: await load('src/new.js') };
    const cache = await caches.open('billionaire-kart:' + new URL('./', location.href).href);
    return { ...out, stored: (await cache.keys()).filter(r => r.url.includes(folder)).length };
  }, KEPT);
  check('a kept version: a file it shares comes from this device, the others from its folder', kept.same === true && kept.other === 'the kept version' && kept.unlisted === 'the kept version' && asked.join() === 'bundle.json,src/core/ghost.js,src/new.js');
  check('and none of it is stored again', kept.stored === 0);
  disconnected = true; await ctx.setOffline(true);
  await probePage.goto(GAME + KEPT + '?go=online&room=BCDF', { waitUntil: 'load' });
  check('with no connection, a kept version\'s address leads to the game on this device', await probePage.waitForFunction(() => window.BK?.app?.menus?.screen && location.pathname.endsWith('/play'), null, { timeout: 60000 }).then(() => true, () => false));
  await ctx.close();

  disconnected = false;
  const site = await browser.newContext({ locale: 'vi-VN' }), root = await site.newPage();
  await root.goto(ORIGIN + '/neighbor/');
  await seed(root, ORIGIN + '/');
  // A returning player is controlled by an earlier worker that ignores language packs.
  await root.evaluate(async () => { await navigator.serviceWorker.register('/legacy.js'); await navigator.serviceWorker.ready; });
  await root.goto(ORIGIN + '/index.html', { waitUntil: 'load' });
  await root.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL === location.origin + '/sw.js' && navigator.serviceWorker.controller.state === 'activated', null, { timeout: 45000 });
  check('upgrading a pre-language worker saves the selected pack before closing the game', await root.waitForFunction(
    async () => !!await caches.match('/i18n/packs/vi.json', { cacheName: 'billionaire-kart:' + location.origin + '/' }),
    null, { timeout: 8000 }).then(() => true, () => false));
  check('an unstamped site installs without asking for the absent manifest', rootBundleReads === 0);
  await verify(root, ORIGIN + '/');
  disconnected = true; await site.setOffline(true);
  check('offline cannot replay live state, player information or a shared picture', await root.evaluate(async paths =>
    (await Promise.all(paths.map(path => fetch('/' + path).then(() => false, () => true)))).every(Boolean), uncached));
  await root.goto(ORIGIN + '/?app=1', { waitUntil: 'load' });
  check('installed game opens /play offline from the site root and keeps its query', await root.waitForFunction(() =>
    location.pathname === '/play' && location.search === '?app=1' && window.BK?.app?.menus?.screen, null, { timeout: 60000 }).then(() => true, () => false));
  check('the first offline restart after the worker upgrade keeps Vietnamese', await root.evaluate(() => document.documentElement.lang === 'vi'));
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}
console.log(fails.length ? `sw-check: FAIL (${fails.length})` : 'sw-check: ok');
process.exit(fails.length ? 1 : 0);
