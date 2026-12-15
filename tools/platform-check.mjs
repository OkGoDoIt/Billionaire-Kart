#!/usr/bin/env node
/* The web side of the native apps (src/platform/), checked against a fake app. Each case loads the real game in
   Chromium; where a case has an app, a stand-in window.BKShell is injected before any page script runs (as the
   iPhone, Android, and desktop apps do) that records every message the page posts and keeps its own copy of the save
   with the apps' compare-and-set rule: a write lands only if its `base` is the app's current stamp for the key (or 0
   for a key it does not have); otherwise the app answers with its own copy as a 'store.changed' conflict.
   It checks:
     - without an app nothing changes: no BKShell, no messages, no extra storage, the get-the-app sheet still offered;
     - with one: app.boot (first), app.hello, app.ready; no get-the-app sheet or button; app.state and
       app.setBackHandling on every screen change (and 'race' while a race is on screen); the app's insets applied;
     - the save: the app's copy taken when this origin has none; this origin's copy offered with base 0, refused,
       merged, and written again on the app's stamp; two different copies merged (best of each record, the newer
       side's settings); ghosts keep the faster run; every later write carries the stamp it was based on; the probe
       page's test key stays out of the game's storage;
     - a full browser storage: the game still runs on the app's save, takes no stamp it could not store, and its next
       write is refused and merged, so the app's records survive it;
     - without the shared merge (src/moved.js) nothing is mirrored at all;
     - the bundled copy says so in app.hello.
   Usage: node tools/platform-check.mjs [--root dir] */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

await takeSlot('platform check');
const args = process.argv.slice(2);
const ROOT = resolve(args.includes('--root') ? args[args.indexOf('--root') + 1] : join(dirname(fileURLToPath(import.meta.url)), '..'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/__blank.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><title>blank</title>'); }
  try {
    let p = normalize(join(ROOT, path)); if (!p.startsWith(ROOT)) throw 0;
    if (p.endsWith('/') || p === ROOT) p = join(p, 'index.html');
    const d = await readFile(p); res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(d);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const swiftshader = { headless: true, args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] };
let browser;
if (process.env.CI || process.platform === 'linux') browser = await chromium.launch(swiftshader);
else try { browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }); }
catch { browser = await chromium.launch(swiftshader); }

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); };
const KEY = 'billionaire-kart-v2', GHOST = KEY + ':ghost:davos:100';
const save = (o = {}) => JSON.stringify(o);

/** The stand-in app, injected into the game page only. */
function fakeShell(cfg) {
  if (location.pathname !== '/') return;
  const posts = window.__posts = [];
  const kept = window.__native = JSON.parse(JSON.stringify(cfg.native || cfg.save || {}));
  let sink = null; const queue = [];
  const deliver = window.__deliver = m => { const s = JSON.stringify(m); if (sink) setTimeout(() => sink(s), 0); else queue.push(s); };
  window.BKShell = {
    v: 1, platform: cfg.platform || 'ios', os: cfg.os || 'ios', form: cfg.form || 'phone', store: 'dev', shellVersion: '1.0.0', shellBuild: '7',
    caps: cfg.caps || ['store', 'live', 'links'], mode: cfg.mode || 'live', liveOrigin: location.origin, liveAvailable: false,
    bundledBuild: '0'.repeat(40), launchUrl: null, save: cfg.save || {}, insets: cfg.insets,
    post(text) {
      const m = JSON.parse(text); posts.push(m);
      if (m.cmd === 'store.set') {
        const a = m.args, cur = kept[a.key];
        if (cur ? a.base === cur.at : a.base === 0) kept[a.key] = { v: a.value, at: a.at };
        else if (cur) deliver({ v: 1, ev: 'store.changed', data: { key: a.key, value: cur.v, at: cur.at, source: 'conflict' } });
      } else if (Number.isInteger(m.id)) deliver({ v: 1, re: m.id, ok: false, error: { code: 'unsupported', message: 'fake app' } });
    },
    listen(fn) { sink = fn; while (queue.length) fn(queue.shift()); },
  };
}

/** A fresh browser profile with `local` in this origin's storage, then the game with (or without) an app. */
async function open({ shell = null, local = {}, query = '', phone = false, fill = false, noMerge = false } = {}) {
  const ctx = await browser.newContext(phone
    ? { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }
    : { viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon\.ico$/.test(m.location()?.url || '')) errors.push('console: ' + m.text() + ' ' + (m.location()?.url || '')); });
  await page.goto(base + '__blank.html');
  await page.evaluate(l => { localStorage.clear(); for (const [k, v] of Object.entries(l)) localStorage.setItem(k, v); }, local);
  // fill this origin's storage to the last few bytes (the quota of a real browser: nothing more fits)
  if (fill) await page.evaluate(async () => {
    // this origin's save as the game itself last wrote it (cleaned), so a same-size write of it still fits
    const { cleanSave } = await import('/src/core/save.js'), k = 'billionaire-kart-v2', v = localStorage.getItem(k);
    if (v) localStorage.setItem(k, JSON.stringify(cleanSave(JSON.parse(v))));
    let i = 0;
    for (let size = 1 << 20; size >= 1;) { try { localStorage.setItem('fill:' + i++, 'x'.repeat(size)); } catch { size = Math.floor(size / 2); } }
  });
  if (shell) await ctx.addInitScript(fakeShell, shell);
  if (noMerge) await ctx.addInitScript(() => Object.defineProperty(window, 'BKSaveMerge', { configurable: true, get: () => undefined, set: () => {} }));
  await page.goto(base + query, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'title', null, { timeout: 120000 });
  return { ctx, page, errors };
}
const posts = page => page.evaluate(() => window.__posts || []);
const sets = (list, key) => list.filter(m => m.cmd === 'store.set' && m.args.key === key);
const stamps = page => page.evaluate(() => JSON.parse(localStorage.getItem('bk-store-at') || '{}'));
const stored = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), key);
const native = (page, key) => page.evaluate(k => { const e = window.__native[k]; return e ? { at: e.at, data: JSON.parse(e.v) } : null; }, key);
const toMain = async page => {
  await page.waitForTimeout(600);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.BK.app.menus.screen?.spec.name === 'main', null, { timeout: 20000 });
};
const clean = async (c, label) => { ok(!c.errors.length, `${label}: no page errors${c.errors.length ? ' (' + c.errors.join(' | ') + ')' : ''}`); await c.ctx.close(); };

try {
  // 1. no app: exactly the browser game
  {
    const c = await open({ phone: true, query: '?install=ios' });
    const { page } = c;
    await page.waitForTimeout(1500);
    const s = await page.evaluate(async () => {
      const P = (await import('/src/platform/platform.js')).default, store = await import('/src/platform/store.js');
      return { shell: 'BKShell' in window, native: P.native, mode: P.mode, has: P.has('store'), ctx: P.context(), sheet: !!document.querySelector('.install-overlay'),
        style: document.documentElement.getAttribute('style'), state: P.state({ screen: 'x' }), moved: store.importMoved(null, '').ok };
    });
    ok(!s.shell && !s.native && s.mode === 'web' && !s.has, 'no app: no BKShell, P.native false, mode web, no capabilities');
    ok(s.sheet, 'no app: a phone browser is still offered the get-the-app sheet (?install=ios)');
    ok(s.style === null && Object.keys(s.ctx).length === 0 && s.state === false, 'no app: no inset styles, no analytics extras, P.state sends nothing');
    await page.click('.install-play'); await page.waitForTimeout(300);
    if (await page.evaluate(() => BK.app.menus.screen.spec.name === 'title')) await toMain(page);
    await page.evaluate(() => BK.app.save.set('music', 0.4));
    const keys = await page.evaluate(() => Object.keys(localStorage).sort());
    ok(!keys.includes('bk-store-at') && keys.includes(KEY), 'no app: the save writes localStorage only, with no stamps: ' + keys.join(', '));
    await clean(c, 'no app');
  }

  // 2. an app: boot messages, no install offers, screen state, insets, analytics extras
  {
    const c = await open({ phone: true, query: '?install=ios', shell: { insets: { t: 11, r: 22, b: 33, l: 44 } } });
    const { page } = c;
    await page.waitForFunction(() => window.__posts.some(m => m.cmd === 'app.ready'), null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    let list = await posts(page);
    const at = cmd => list.findIndex(m => m.cmd === cmd);
    ok(list[0]?.cmd === 'app.boot' && list[0].args.step === 0, 'app: app.boot {step:0} is the first message');
    const hello = list[at('app.hello')];
    ok(hello && hello.args.contract === 1 && hello.args.web === '' && hello.args.mode === 'live' && at('app.hello') < at('app.ready'), 'app: app.hello {contract:1, web:"", mode:"live"} before app.ready');
    ok(list.every(m => m.v === 1 && typeof m.cmd === 'string' && m.args && typeof m.args === 'object'), 'app: every message is {v:1, cmd, args}');
    ok(!list.some(m => m.cmd === 'app.bootFailed'), 'app: no app.bootFailed');
    ok(!(await page.$('.install-overlay')), 'app: no get-the-app sheet on the title, even with ?install=ios');
    const insets = await page.evaluate(() => ['t', 'r', 'b', 'l'].map(k => getComputedStyle(document.documentElement).getPropertyValue('--safe-' + k).trim()));
    ok(insets.join() === '11px,22px,33px,44px', 'app: BKShell.insets set --safe-t/r/b/l: ' + insets.join(' '));
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'screen.insets', data: { t: 5, r: 0, b: 7, l: 0 } }));
    await page.waitForTimeout(100);
    ok(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--safe-b').trim()) === '7px', 'app: a screen.insets event updates them');
    await toMain(page);
    const main = await page.evaluate(() => document.querySelector('.menu-layer').innerText);
    ok(!/get the app|install app/i.test(main), 'app: no "Get the app" or "Install app" button on the main menu');
    await page.evaluate(() => BK.app.menus.open('options'));
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'options');
    ok(!/install app/i.test(await page.evaluate(() => document.querySelector('.menu-layer').innerText)), 'app: no Install app row in Options');
    // a race on screen: the attract race made the player's (the menus' close is what a race start does)
    await page.evaluate(() => { BK.app.menus.close(); BK.app.attract = false; });
    await page.waitForFunction(() => window.__posts.some(m => m.cmd === 'app.state' && m.args.screen === 'race'), null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    await page.evaluate(() => BK.app.toTitle());
    await page.waitForTimeout(300);
    list = await posts(page);
    const states = list.filter(m => m.cmd === 'app.state').map(m => m.args.screen);
    const backs = list.filter(m => m.cmd === 'app.setBackHandling').map(m => m.args.on);
    ok(states.join() === 'title,main,options,race,title', 'app: app.state on every screen change, once each: ' + states.join(' → '));
    ok(backs.join() === 'false,true,true,true,false', 'app: app.setBackHandling with each, on except on the title: ' + backs.join(' '));
    ok(list.findIndex(m => m.cmd === 'app.state') === list.findIndex(m => m.cmd === 'app.setBackHandling') - 1, 'app: app.setBackHandling follows its app.state');
    const ctxOut = await page.evaluate(async () => (await import('/src/platform/platform.js')).default.context());
    ok(ctxOut.standalone === true && ctxOut.browser === 'app' && ctxOut.app === 'ios' && ctxOut.app_form === 'phone' && ctxOut.app_store === 'dev' && ctxOut.app_version === '1.0.0' && ctxOut.bundled === false,
      'app: the analytics context names the app: ' + JSON.stringify(ctxOut));
    ok(await page.evaluate(async () => { const i = await import('/src/ui/install.js'); const c = i.installContext(); return c.standalone === true && c.app === 'ios' && i.installOffer() === null && i.installButton() === null && i.installPanel() === null; }),
      'app: install.js says installed (standalone, app: os) and offers nothing');
    await clean(c, 'app');
  }

  // 3. reconcile: only the app has the save (a fresh origin, a ghost too)
  {
    const N = { [KEY]: { v: save({ stats: { races: 7, wins: 2 }, best: { 'davos:100': { race: 80, racer: 'sam' } } }), at: 1000 }, [GHOST]: { v: save({ racer: 'sam', time: 61, step: 0.1, d: [] }), at: 1100 },
      [KEY + ':probe']: { v: save({ probe: 3 }), at: 1200 } };
    const c = await open({ shell: { save: N } });
    const { page } = c;
    const races = await page.evaluate(() => BK.app.save.data.stats.races);
    const st = await stamps(page), l = await stored(page, KEY), gl = await stored(page, GHOST);
    ok(races === 7 && l?.stats.races === 7 && l.best['davos:100'].race === 80, 'reconcile, only in the app: the game reads the app\'s save');
    ok(gl?.time === 61, 'reconcile, only in the app: a ghost comes too');
    ok(st[KEY] === 1000 && st[GHOST] === 1100, 'reconcile, only in the app: the app\'s stamps are kept');
    ok(await stored(page, KEY + ':probe') === null && !(KEY + ':probe' in st), 'reconcile: the probe page\'s test key is left in the app');
    ok(!(await posts(page)).some(m => m.cmd === 'store.set'), 'reconcile, only in the app: nothing is written back');
    // later writes carry the stamp they were based on, and chain
    await page.evaluate(() => BK.app.save.set('music', 0.33));
    await page.evaluate(() => BK.app.save.set('music', 0.44));
    const w = sets(await posts(page), KEY), n = await native(page, KEY);
    ok(w.length === 2 && w[0].args.base === 1000 && w[0].args.at > 1000 && w[1].args.base === w[0].args.at && w[1].args.at > w[0].args.at, `store.set carries base: ${w.map(m => m.args.base + '→' + m.args.at).join(', ')}`);
    ok(n?.data.settings.music === 0.44 && n.at === w[1].args.at && typeof w[1].args.value === 'string', 'store.set: the app took both writes');
    ok((await stamps(page))[KEY] === w[1].args.at, 'store.set: the stamp is kept for the next write');
    await page.evaluate(() => BK.app.save.setGhost('davos', 100, { racer: 'elon', time: 59, step: 0.1, d: [] }));
    const gw = sets(await posts(page), GHOST);
    ok(gw.length === 1 && gw[0].args.base === 1100 && (await native(page, GHOST))?.data.time === 59, 'store.set: a new ghost goes to the app on its stamp');
    await clean(c, 'only in the app');
  }

  // 4. reconcile: only this origin has the save, but the app does too (its snapshot missed it): refused, merged, written again
  {
    const L = save({ stats: { races: 3 }, best: { 'davos:100': { race: 70, racer: 'elon' } }, settings: { music: 0.25 } });
    const appCopy = { [KEY]: { v: save({ stats: { races: 9, wins: 4 }, trophies: { 'seed:100': { rank: 1, points: 40, stars: 3 } }, best: { 'davos:100': { race: 75, racer: 'zuck' } } }), at: 5000 } };
    const c = await open({ local: { [KEY]: L }, shell: { save: {}, native: appCopy } });
    const { page } = c;
    await page.waitForFunction(k => window.__posts.filter(m => m.cmd === 'store.set' && m.args.key === k).length >= 2, KEY, { timeout: 10000 }).catch(() => {});
    const w = sets(await posts(page), KEY), n = await native(page, KEY);
    ok(w[0]?.args.base === 0, 'reconcile, only here: offered to the app with base 0');
    ok(w[1]?.args.base === 5000, 'reconcile, only here: refused (the app had a copy), merged, and written again on the app\'s stamp');
    const d = await page.evaluate(() => BK.app.save.data);
    ok(d.stats.races === 9 && d.stats.wins === 4 && d.best['davos:100'].race === 70 && d.trophies['seed:100']?.rank === 1 && d.settings.music === 0.25,
      'reconcile, only here: the running game has both copies\' best (races 9, best 70, the trophy) and keeps its settings');
    ok(n?.data.stats.races === 9 && n.data.best['davos:100'].race === 70 && n.data.trophies['seed:100']?.rank === 1, 'reconcile, only here: the app ends with the merge');
    ok((await stamps(page))[KEY] === n?.at, 'reconcile, only here: stamps agree with the app');
    await clean(c, 'only here');
  }

  // 5. reconcile: both have a save and they differ (the app's is newer); ghosts keep the faster run
  {
    const L = save({ stats: { races: 3, coins: 900 }, best: { 'davos:100': { race: 50 }, 'capitol-hill:100': { race: 55 } }, settings: { music: 0.2 } });
    const N = { [KEY]: { v: save({ stats: { races: 5, coins: 100 }, best: { 'davos:100': { race: 40 }, 'mars-colony:100': { race: 60 } }, settings: { music: 0.9 } }), at: 2000 },
      [GHOST]: { v: save({ racer: 'sam', time: 60, step: 0.1, d: [] }), at: 2100 } };
    const c = await open({ local: { [KEY]: L, [GHOST]: save({ racer: 'elon', time: 50, step: 0.1, d: [] }), 'bk-store-at': save({ [KEY]: 1000, [GHOST]: 1000 }) }, shell: { save: N } });
    const { page } = c;
    const d = await page.evaluate(() => BK.app.save.data), l = await stored(page, KEY);
    ok(d.stats.races === 5 && d.stats.coins === 900 && d.best['davos:100'].race === 40 && d.best['capitol-hill:100'].race === 55 && d.best['mars-colony:100'].race === 60,
      'reconcile, both differ: every record keeps the better side (races 5, coins 900, three best times)' + (d.stats.races === 5 && d.stats.coins === 900 ? '' : ' ' + JSON.stringify(d)));
    ok(d.settings.music === 0.9, 'reconcile, both differ: settings come from the newer copy (the app\'s)');
    ok(JSON.stringify(l) === JSON.stringify(d), 'reconcile, both differ: localStorage holds the merge the game read');
    const w = sets(await posts(page), KEY), n = await native(page, KEY);
    ok(w.length === 1 && w[0].args.base === 2000 && n?.data.best['capitol-hill:100']?.race === 55, 'reconcile, both differ: the merge is written to the app on its stamp (base 2000)');
    const g = sets(await posts(page), GHOST);
    ok(g.length === 1 && g[0].args.base === 2100 && (await native(page, GHOST))?.data.time === 50 && (await stored(page, GHOST)).time === 50, 'reconcile, both differ: the faster ghost (50 s, this origin\'s) wins and goes to the app');
    await clean(c, 'both differ');
  }

  // 6. reconcile: both differ, this origin's copy is newer: its settings win; the app's same copy needs no write
  {
    const L = save({ stats: { races: 2 }, settings: { music: 0.1 } });
    const N = { [KEY]: { v: save({ stats: { races: 6 }, settings: { music: 0.8 } }), at: 2000 } };
    const c = await open({ local: { [KEY]: L, 'bk-store-at': save({ [KEY]: 3000 }) }, shell: { save: N } });
    const { page } = c;
    const d = await page.evaluate(() => BK.app.save.data), w = sets(await posts(page), KEY);
    ok(d.settings.music === 0.1 && d.stats.races === 6 && w.length === 1 && w[0].args.base === 2000, 'reconcile, this side newer: its settings, the higher race count, written on the app\'s stamp');
    await clean(c, 'this side newer');
  }
  {
    const same = save({ stats: { races: 4 } });
    const c = await open({ local: { [KEY]: same }, shell: { save: { [KEY]: { v: same, at: 4000 } } } });
    ok(!sets(await posts(c.page), KEY).length && (await stamps(c.page))[KEY] === 4000, 'reconcile, the same save: nothing sent, the app\'s stamp adopted');
    await clean(c, 'same save');
  }

  // 7. a full storage: the app's save is the one the game runs on, and the first write merges instead of replacing it
  {
    const N = { [KEY]: { v: save({ stats: { races: 12, wins: 5 }, best: { 'davos:100': { race: 44, racer: 'sam' } }, trophies: { 'seed:100': { rank: 1, points: 40, stars: 3 } }, settings: { music: 0.9 } }), at: 1000 },
      [GHOST]: { v: save({ racer: 'sam', time: 61, step: 0.1, d: [] }), at: 1100 } };
    const c = await open({ fill: true, shell: { save: N } });
    const { page } = c;
    const d = await page.evaluate(() => BK.app.save.data);
    const full = await stored(page, KEY) === null && await stored(page, GHOST) === null;
    ok(full, 'full storage: the app\'s copies did not fit in this origin\'s storage (the case is real)');
    ok(d.stats.races === 12 && d.best['davos:100']?.race === 44 && d.trophies['seed:100']?.rank === 1, 'full storage: the game still runs on the app\'s save' + (d.stats.races === 12 ? '' : ' ' + JSON.stringify(d.stats)));
    await page.evaluate(() => BK.app.save.set('music', 0.33));
    await page.waitForFunction(k => { const e = window.__native[k]; return e && JSON.parse(e.v).settings?.music === 0.33; }, KEY, { timeout: 10000 }).catch(() => {});
    const w = sets(await posts(page), KEY), n = await native(page, KEY);
    ok(w[0]?.args.base !== 1000, 'full storage: the app\'s stamp was not taken without its copy (first write on base ' + w[0]?.args.base + ')');
    ok(n?.data.stats.races === 12 && n.data.best['davos:100']?.race === 44 && n.data.trophies['seed:100']?.rank === 1 && n.data.settings.music === 0.33,
      'full storage: after the first write the app keeps its records and has the new setting: ' + JSON.stringify(n?.data.stats) + ' music ' + n?.data.settings?.music);
    await page.evaluate(() => BK.app.save.setGhost('davos', 100, { racer: 'elon', time: 65, step: 0.1, d: [] }));
    await page.waitForTimeout(300);
    ok((await native(page, GHOST))?.data.time === 61, 'full storage: a slower ghost does not replace the app\'s faster one');
    await clean(c, 'full storage');
  }
  {
    // an older, smaller copy here, a newer bigger one in the app, each with a record the other lacks: the merge does not
    // fit here, a same-size write of the old copy would
    const N = { [KEY]: { v: save({ stats: { races: 12 }, best: { 'davos:100': { race: 44 }, 'mars-colony:100': { race: 60 }, 'capitol-hill:100': { race: 58 } }, trophies: { 'seed:100': { rank: 1, points: 40, stars: 3 } }, settings: { music: 0.9 } }), at: 1700000000500 } };
    const c = await open({ fill: true, local: { [KEY]: save({ stats: { races: 2 }, best: { 'davos:150': { race: 30 } }, settings: { music: 0.25 } }), 'bk-store-at': save({ [KEY]: 1700000000000 }) }, shell: { save: N } });
    const { page } = c;
    const d = await page.evaluate(() => BK.app.save.data);
    ok((await stored(page, KEY))?.stats.races === 2, 'full storage, older copy here: the merge did not fit in this origin\'s storage (the case is real)');
    ok(d.stats.races === 12 && d.best['mars-colony:100']?.race === 60 && d.best['davos:150']?.race === 30 && d.trophies['seed:100']?.rank === 1, 'full storage, older copy here: the game runs on the merge, not the old copy');
    await page.evaluate(() => BK.app.save.set('music', 0.33));
    await page.waitForFunction(k => { const e = window.__native[k]; return e && JSON.parse(e.v).settings?.music === 0.33; }, KEY, { timeout: 10000 }).catch(() => {});
    const n = await native(page, KEY);
    ok(n?.data.stats.races === 12 && n.data.best['mars-colony:100']?.race === 60 && n.data.best['capitol-hill:100']?.race === 58 && n.data.best['davos:150']?.race === 30 && n.data.trophies['seed:100']?.rank === 1 && n.data.settings.music === 0.33,
      'full storage, older copy here: after the first write the app keeps its records and has the new setting: ' + JSON.stringify(n?.data.stats) + ' ' + Object.keys(n?.data.best || {}).join(','));
    await clean(c, 'full storage, older copy');
  }

  // 8. no shared merge loaded: nothing mirrored, rather than a merge that drops records
  {
    const N = { [KEY]: { v: save({ stats: { races: 7 } }), at: 1000 } };
    const c = await open({ noMerge: true, local: { [KEY]: save({ stats: { races: 2 } }) }, shell: { save: N } });
    const { page } = c;
    await page.evaluate(() => BK.app.save.set('music', 0.5));
    await page.waitForTimeout(300);
    ok(!sets(await posts(page), KEY).length && !(await page.evaluate(() => localStorage.getItem('bk-store-at'))) && (await native(page, KEY))?.data.stats.races === 7,
      'no shared merge: no store.set, no stamps, the app\'s copy untouched');
    await clean(c, 'no merge');
  }

  // 9. the bundled copy
  {
    const c = await open({ shell: { mode: 'bundled', platform: 'android', os: 'android', form: 'tablet', caps: [] } });
    const list = await posts(c.page), hello = list.find(m => m.cmd === 'app.hello');
    const P = await c.page.evaluate(async () => { const P = (await import('/src/platform/platform.js')).default; return { mode: P.mode, form: P.form, has: P.has('store'), ctx: P.context() }; });
    ok(hello?.args.mode === 'bundled' && P.mode === 'bundled' && P.ctx.bundled === true && P.form === 'tablet', 'bundled: app.hello and P say bundled; the form comes from the app');
    ok(!P.has && !list.some(m => m.cmd === 'store.set') && !(await c.page.evaluate(() => localStorage.getItem('bk-store-at'))), 'an app without the store capability: no mirroring, no stamps');
    await clean(c, 'bundled');
  }
} catch (e) { fails++; console.error('platform-check: FAIL', e.message); }
await browser.close(); server.close();
if (fails) { console.error(`platform-check: ${fails} failed`); process.exit(1); }
console.log('platform-check: ok');
