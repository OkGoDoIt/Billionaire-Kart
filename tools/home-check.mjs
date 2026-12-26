#!/usr/bin/env node
/* The website's front page, and the way through it to the game. What must hold:
   - every racer, track, and item is on it, at every size, with nothing wider than the screen and no name cut short;
   - a game already on someone's Home Screen, progress from the old address, and links to rooms, challenges, and tracks
     open the game and not this page, offline too;
   - the live numbers are the server's, and with none, or no answer, the page claims nothing;
   - browser play stays first, with the right public guide or mobile installation steps beside it.
   The server here is a stand-in that answers / and /play as nginx does (ops/nginx/billionaire-kart.conf, read below).
   Usage: node tools/home-check.mjs [--root dir] [--shots dir] */
import http from 'node:http';
import { readFile, mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { RACERS } from '../src/content/racers.js';
import { TRACKS } from '../src/content/tracks.js';
import { results as licenses } from './quiz-copy.mjs';
import { ITEMS } from '../src/race/items.js';
import { tmpdir } from 'node:os';
import { availableGuides, withDownloads, withGuidePicker, withGuideSitemap, withMobileQr } from './home-downloads.mjs';
import { device, inAppBrowser } from '../src/platform/browser.js';
import { wayOut } from '../src/platform/way-out.js';
import { takeSlot } from './slot.mjs';

const args = process.argv.slice(2), opt = k => (args.includes('--' + k) ? args[args.indexOf('--' + k) + 1] : null);
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..'), ROOT = resolve(opt('root') || REPO), SHOTS = opt('shots');
for (const generator of ['gen-home', 'gen-track-pages', 'gen-guides', 'gen-quiz']) execFileSync('node', [join(REPO, 'tools', generator + '.mjs'), '--check'], { stdio: 'inherit' });
await takeSlot('home-check');
if (SHOTS) await mkdir(SHOTS, { recursive: true });

let fails = 0;
const ok = (cond, msg) => { if (cond) console.log('ok   ' + msg); else { fails++; console.error('FAIL ' + msg); } };

/* A local browser cannot report an app installed for the production origin. Exercise
   the published click handler with a real cancelable event and no external launches. */
{
  const { connectRaces } = await import(pathToFileURL(join(ROOT, 'src/site/warm.js')));
  const host = 'billionaire-kart.okgodoit.com', origin = 'https://' + host, race = 'apple-park';
  const href = `${origin}/play?race=${race}&quick=1`, id = 'com.okgodoit.billionairekart';
  const manifest = JSON.parse(await readFile(join(ROOT, 'manifest.webmanifest'), 'utf8'));
  const apple = JSON.parse(await readFile(join(ROOT, '.well-known/apple-app-site-association'), 'utf8'));
  ok(manifest.related_applications.some(a => a.platform === 'play' && a.id === id) &&
    apple.applinks.details.some(d => d.appIDs.includes('R73F7TNT65.' + id) && d.components.some(c =>
      !c.exclude && c['/'] === '/play' && c['?']?.race === '?*' && c['?'].quick === '1')), 'both app associations cover the race links');

  const originals = Object.getOwnPropertyDescriptors(globalThis);
  async function tap(getInstalledRelatedApps, extra = {}, userAgent = 'Android', url = href) {
    const link = Object.assign(new EventTarget(), { href: url, dataset: { race } });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent, getInstalledRelatedApps } });
    globalThis.location = { host, origin };
    globalThis.document = { querySelectorAll: () => [link] };
    await connectRaces();
    const event = Object.assign(new Event('click', { cancelable: true }), extra);
    return link.dispatchEvent(event) ? !location.href && link.href : location.href;
  }
  try {
    const installed = async () => [{ platform: 'play', id }];
    ok(await tap(installed) === `intent://${host}/play?race=${race}#Intent;scheme=https;package=${id};S.browser_fallback_url=${encodeURIComponent(href)};end`,
      'an installed Android game gets the track picker and falls back to the same guided web race');
    const pick = `${origin}/play?race=${race}&racer=cook&quick=1`;
    ok(await tap(installed, {}, 'Android', pick) === `intent://${host}/play?race=${race}&racer=cook#Intent;scheme=https;package=${id};S.browser_fallback_url=${encodeURIComponent(pick)};end`,
      'the installed app and the web fallback both keep the chosen driver');
    for (const [key, value] of Object.entries({ ctrlKey: true, metaKey: true, shiftKey: true, altKey: true, button: 1 }))
      ok(await tap(installed, { [key]: value }) === href, `the browser keeps modified clicks (${key})`);
    const others = async () => [{ platform: 'webapp', id }, { platform: 'play', id: 'other' }];
    ok(await tap(others) === href && await tap() === href && await tap(async () => { throw Error(); }) === href &&
      await tap(installed, {}, 'iPhone') === href, 'web apps, unrelated apps, unavailable detection, and iOS keep the HTTPS link');
  } finally {
    for (const key of ['navigator', 'location', 'document']) {
      if (originals[key]) Object.defineProperty(globalThis, key, originals[key]); else delete globalThis[key];
    }
  }
}

/* ---------- the stand-in server ---------- */
const conf = await readFile(join(REPO, 'ops/nginx/billionaire-kart.conf'), 'utf8');
const gameLink = new RegExp(/"~(.+?)" \/index\.html;/.exec(conf)[1]);   // the live rule itself, so the two cannot differ
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4' };
let api = {}, down = false;
const missing = new Set();
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), path = decodeURIComponent(url.pathname);
  if (down) return req.socket.destroy();
  if (path.startsWith('/api/') || path === '/healthz') { const a = api[path]; res.writeHead(a ? 200 : 503, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(a || {})); }
  const file = path === '/play' ? '/index.html' : path === '/' ? (gameLink.test(url.search.slice(1)) ? '/index.html' : '/home.html') : path.endsWith('/') ? path + 'index.html' : path;
  try {
    const p = normalize(join(ROOT, file)); if (!p.startsWith(ROOT)) throw 0;
    const d = await readFile(p), head = { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' };
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (range) { const a = +range[1], b = range[2] ? +range[2] : d.length - 1; res.writeHead(206, { ...head, 'Content-Range': `bytes ${a}-${b}/${d.length}` }); return res.end(d.subarray(a, b + 1)); }
    res.writeHead(200, head); res.end(d);
  } catch { missing.add(path); res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
// a name of its own: the game never keeps an offline copy on localhost (tools/sw-check.mjs)
const base = `http://kart.localhost:${server.address().port}`;
const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(https?|all)_proxy$/i.test(k)) delete env[k];
const flags = ['--host-resolver-rules=MAP kart.localhost 127.0.0.1', '--no-proxy-server'];
let browser;
if (process.env.CI || process.platform === 'linux') browser = await chromium.launch({ headless: true, env, args: [...flags, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
else browser = await chromium.launch({ channel: 'chrome', headless: true, env, args: [...flags, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1';
const EMPTY = { '/api/leaderboard': { rows: [], me: null }, '/api/stats': { finishes: 0, laps: 0, hits: 0, track: null, racer: null, records: [] } };
const BUSY = {
  // the longest name there is, and the biggest numbers
  '/api/leaderboard': { rows: [[107, 9999, 1.02e12], [4, 4821, 6.1e7], [0, 77, 2.4e7], [47, 3120, 8.2e6], [150, 615, 9.4e5]].map(([title, number, valuation], i) => ({ rank: i + 1, handle: { title, number }, valuation, current: valuation, races: 3, me: false })), me: null },
  '/api/stats': { finishes: 1284201, laps: 3852603, hits: 9120344, track: 'singularity-speedway', racer: 'larrysergey', records: TRACKS.map(t => ({ track: t.id, cc: 150, seconds: 117.65, racer: 'elon', handle: { title: 107, number: 9999 } })) },
};
async function open(path, { size = [1280, 800], ua, touch = false, standalone = false, scale = 1, init, before, calm = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale, hasTouch: touch, isMobile: touch, userAgent: ua, serviceWorkers: 'block', reducedMotion: calm ? 'reduce' : 'no-preference' });
  if (init) await ctx.addInitScript(init);
  if (standalone) await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { configurable: true, value: true }));
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/503/.test(m.text())) errors.push(m.text()); });
  await before?.(page);
  await page.goto(base + path, { waitUntil: before ? 'commit' : 'domcontentloaded' });
  return { ctx, page, errors };
}
/** Scroll the whole way, so everything that waits to be seen has been. */
const walk = page => page.evaluate(async () => { document.documentElement.style.scrollBehavior = 'auto'; for (let y = 0; y < document.body.scrollHeight; y += innerHeight * 0.7) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } await Promise.race([Promise.all([...document.images].filter(i => i.getClientRects().length).map(i => i.decode().catch(() => {}))), new Promise(r => setTimeout(r, 15000))]); await new Promise(r => setTimeout(r, 400)); });
/** What does not fit: the page sideways, any words cut short or spilling out of their box, any picture that failed. */
const faults = page => page.evaluate(() => {
  const out = [], wide = document.documentElement.scrollWidth - innerWidth;
  if (wide > 0) out.push(`the page is ${wide} px too wide`);
  const previews = [...document.querySelectorAll('.track .film')];
  for (const frame of previews) {
    if (Math.abs(frame.clientWidth - previews[0].clientWidth) > 1 || Math.abs(frame.clientHeight - previews[0].clientHeight) > 1) out.push(`${frame.closest('.track').id} has a different preview size`);
  }
  for (const e of document.querySelectorAll('body *')) {
    if (!e.getClientRects().length) continue;
    const s = getComputedStyle(e), text = [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim());
    if (!text || s.clipPath !== 'none') continue;
    if (s.textOverflow === 'ellipsis') out.push(`"${e.textContent.trim().slice(0, 40)}" may be cut with an ellipsis`);
    const r = document.createRange(); r.selectNodeContents(e);
    const t = r.getBoundingClientRect(), box = (e.closest('.racer, .track, .btn, .items li, .rich-list li, .facts div, .panel, .pair > *') || document.body).getBoundingClientRect();
    if (t.left < box.left - 1 || t.right > box.right + 1) out.push(`"${e.textContent.trim().slice(0, 40)}" spills out of its box`);
  }
  for (const i of document.images) if (i.getClientRects().length && !i.naturalWidth) out.push(`picture missing: ${i.src}`);
  return out;
});

try {
  /* ---------- every size, with nobody racing yet and with a crowd ---------- */
  // a phone's height here is what Safari leaves between its bars
  const sizes = [['phone-small', [375, 553], true], ['phone', [390, 664], true], ['phone-narrow', [320, 700], true], ['phone-sideways', [844, 390], true], ['tablet', [820, 1180], true], ['laptop', [1280, 720], false], ['desktop', [1440, 900], false], ['wide', [2200, 1200], false]];
  for (const [name, size, touch] of sizes) for (const [state, answers] of [['empty', EMPTY], ['busy', BUSY]]) {
    api = answers;
    const { ctx, page, errors } = await open('/', { size, touch, ua: touch ? IPHONE : undefined, scale: touch ? 2 : 1 });
    await page.waitForTimeout(900);
    const peek = await page.evaluate(() => { const r = [...document.querySelectorAll('.racer .driver-art')].map(i => i.getBoundingClientRect()); return { play: document.querySelector('.hero .play').getBoundingClientRect().bottom <= innerHeight, racers: r.filter(b => b.top < innerHeight - 40).length }; });
    ok(peek.play && peek.racers >= 2, `${name}, ${state}: Play and the first racers show before anyone scrolls (${peek.racers})`);
    if (SHOTS && state === 'empty') await page.screenshot({ path: join(SHOTS, `${name}-top.jpg`), type: 'jpeg', quality: 84 });
    await walk(page);
    const bad = await faults(page);
    ok(!bad.length, `${name}, ${state}: everything fits${bad.length ? ': ' + [...new Set(bad)].slice(0, 6).join('; ') : ''}`);
    if (state === 'empty') {
      const said = await page.evaluate(() => ({ text: document.body.innerText, facts: document.querySelector('.facts').hidden, rows: document.querySelectorAll('.rich-list li').length, vacant: !!document.querySelector('.vacant').offsetParent }));
      ok(said.facts && !said.rows && said.vacant, `${name}: with no races, no numbers, and first place is open`);
    } else {
      const rows = await page.evaluate(() => ({ rows: [...document.querySelectorAll('.rich-list li')].map(l => l.innerText.replace(/\s+/g, ' ')), facts: [...document.querySelectorAll('.facts b')].map(b => b.textContent), records: [...document.querySelectorAll('.record')].filter(r => !r.hidden).length }));
      ok(rows.rows.length === 5 && rows.facts.join() === '1,284,201,3,852,603,9,120,344' && rows.records === TRACKS.length, `${name}: the numbers are the server's`);
    }
    ok(!errors.length, `${name}, ${state}: the console is clean${errors.length ? ': ' + errors.slice(0, 3).join('; ') : ''}`);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-${state}.jpg`), type: 'jpeg', quality: 78, fullPage: true });
    await ctx.close();
  }

  /* ---------- what is on it ---------- */
  {
    api = {};   // the server does not answer
    const { ctx, page } = await open('/');
    await walk(page);
    const seen = await page.evaluate(() => ({ racers: [...document.querySelectorAll('.racer h3')].map(e => e.textContent), tracks: [...document.querySelectorAll('.track h4')].map(e => e.textContent), items: [...document.querySelectorAll('.items h3')].map(e => e.textContent), text: document.body.innerText, panel: !!document.querySelector('.rich .panel').offsetParent, links: [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')), ld: JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent) }));
    const same = (a, b) => a.length === b.length && b.every(x => a.includes(x));
    ok(same(seen.racers, RACERS.map(r => r.name)), 'every racer is there by full name');
    ok(same(seen.tracks, TRACKS.map(t => t.name)), 'every track is there by full name');
    ok(same(seen.items, Object.values(ITEMS).filter(i => !i.base).map(i => i.name)), 'every item is there');
    ok(!seen.panel && !/nobody has raced/i.test(seen.text), 'with no answer from the server, the page claims nothing about who has raced');
    ok(!/app store|google play/i.test(seen.text) && !seen.links.some(h => !h || h === '#'), 'no store without a link, and no dead links');
    ok(seen.ld['@graph'].some(g => [g['@type']].flat().includes('VideoGame') && g.offers.price === '0'), 'search engines are told what it is');

    const first = page.locator('.racer').first();
    await first.evaluate(e => e.scrollIntoView({ block: 'center' }));
    const layout = () => first.evaluate(el => ['.driver', '.kart', 'q'].map(sel => el.querySelector(sel).getBoundingClientRect().toJSON()));
    const [portrait, kart, quote] = await layout();
    await first.hover();
    await first.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)));
    const [grown, parked, hoveredQuote] = await layout();
    ok(grown.top < (await first.boundingBox()).y && Math.abs(grown.bottom - portrait.bottom) < 1 &&
      JSON.stringify([kart, quote]) === JSON.stringify([parked, hoveredQuote]), 'the portrait clears the top of the card while its base, kart, and quote stay put');

    // Exercise the actual hit targets. A video once covered its button after the first press.
    if (!await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028"'))) console.log('skip films: this browser (plain Chromium, on CI) has no H.264');
    else {
      const play = async id => {
        const frame = page.locator('#track-' + id + ' .film');
        await frame.locator('button').click();
        await page.waitForSelector('#track-' + id + ' .film.on');
        return page.evaluate(() => [...document.querySelectorAll('.film:not(.hero-film) video')].filter(v => !v.paused).map(v => v.closest('.track')?.id));
      };
      ok((await play('davos')).join() === 'track-davos' && (await play('apple-park')).join() === 'track-apple-park', 'a film plays when pressed, and only one at a time');
      await page.mouse.move(1, 1);
      const film = page.locator('#track-apple-park .film');
      ok(await film.locator('video').evaluate(v => !v.paused), 'a pressed preview keeps playing when the pointer leaves');
      await film.locator('button').click();
      ok(await film.locator('video').evaluate(v => v.paused), 'a second press stops the preview');
    }
    await ctx.close();
  }

  // A browser refusal is temporary. A visitor's Pause must stick, including
  // after a trip offscreen. No video-frame callback is guaranteed on iPhone.
  {
    const { page, ctx, errors } = await open('/tracks/apple-park/', { size: [390, 744], touch: true, init: () => {
      let touched = false;
      addEventListener('touchend', () => { touched = true; }, true);
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (touched) return play.call(this);
        window.refused = true;
        return Promise.reject(new DOMException('Tap to play', 'NotAllowedError'));
      };
      HTMLVideoElement.prototype.requestVideoFrameCallback = () => 1;
    } });
    if (await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028"'))) {
      await page.waitForFunction(() => window.refused);
      const frame = page.locator('.flyby');
      await page.locator('h1').tap();
      await page.waitForFunction(() => document.querySelector('.flyby video').currentTime > 0.1 &&
        +getComputedStyle(document.querySelector('.flyby .vista')).opacity < 0.05);
      await frame.getByRole('button', { name: 'Pause flyby' }).tap();
      await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
      await page.waitForTimeout(250);
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await page.locator('h1').tap();
      ok(await frame.locator('video').evaluate(v => v.paused), 'a deliberate pause survives scrolling back and another touch');
      await frame.tap();
      await page.waitForFunction(() => !document.querySelector('.flyby video').paused);
      ok(!errors.length, 'a blocked guide recovers on touch, reveals the flyby, and accepts taps on the picture');
    }
    await ctx.close();
  }

  // The card itself races. The separate guide and share controls must still
  // point to the same guide, even over the stretched link.
  {
    const { page, ctx, errors } = await open('/', { size: [390, 744], touch: true, calm: true });
    const routes = await page.locator('.track').evaluateAll(cards => cards.map(card => {
      const id = card.id.slice('track-'.length), race = card.querySelector('.go');
      return race.pathname === '/play' && race.search === '?race=' + id + '&quick=1' &&
        card.querySelector('.guide-link')?.pathname === '/tracks/' + id + '/' &&
        card.querySelector('.track-share').dataset.url === 'https://billionaire-kart.okgodoit.com' + card.querySelector('.guide-link').pathname;
    }));
    ok(routes.length === TRACKS.length && routes.every(Boolean), 'every track has its own guided race, guide, and share link');
    const picks = await page.locator('.racer').evaluateAll(cards => cards.map(a => [a.id, a.pathname, a.search]));
    ok(licenses.every(({ id, track }) => picks.some(([card, path, query]) => card === 'racer-' + id && path === '/play' &&
      query === '?race=' + track + '&racer=' + id + '&quick=1')), 'each racer card starts on the course from that driver’s license');
    const card = page.locator('#track-bliss-hills');
    await card.evaluate(c => c.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const targets = await card.evaluate(c => ['.film', 'h4', '.about p', '.go', '.guide-link', '.track-share', '.film button'].map(sel => {
      const rect = c.querySelector(sel).getBoundingClientRect();
      const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('a,button');
      return target === c.querySelector(['.film', 'h4', '.about p'].includes(sel) ? '.go' : sel);
    }));
    ok(targets.every(Boolean), 'the artwork, name, and description race without covering the other controls');
    await page.evaluate(() => { navigator.share = async data => { window.lastShare = data; }; });
    await card.locator('.track-share').tap();
    const share = await page.evaluate(() => window.lastShare);
    await card.locator('.guide-link').tap();
    await page.waitForURL('**/tracks/bliss-hills/');
    await page.waitForFunction(() => document.querySelector('link[rel=prefetch][href$="/assets/backdrops/bliss-hills.webp"]') ||
      performance.getEntriesByType('resource').some(r => r.name.endsWith('/assets/backdrops/bliss-hills.webp')));
    ok(await page.locator('.flyby video').evaluate(v => v.paused && !v.currentSrc), 'the guide respects reduced motion without fetching its flyby');
    ok(share?.url === await page.locator('meta[property="og:url"]').getAttribute('content') &&
      share.title === await page.title(), 'the landing page shares the guide URL and title');
    // A guide visit should teach even a returning player without rewriting their controls.
    await page.addInitScript(() => {
      localStorage.setItem('billionaire-kart-v2', JSON.stringify({ settings: { touchSteer: false, motionAsked: true } }));
      window.prompted = false;
      window.DeviceMotionEvent ||= class extends Event {};
      DeviceMotionEvent.requestPermission = Element.prototype.requestFullscreen = async () => { window.prompted = true; return 'denied'; };
    });
    await page.locator('.mast a[data-race]').tap();
    await page.waitForFunction(() => {
      const s = window.BK?.app?.session;
      return s && !BK.app.staging && s.race.countdown < 2.6;
    }, null, { timeout: 90000 });
    const start = await page.evaluate(() => {
      const a = BK.app, s = a.session, k = s.race.players[0], hint = s.guides[0]?.card;
      const box = hint?.getBoundingClientRect();
      return s.phase === 'countdown' && !a.menus.visible && s.config.trackId === 'bliss-hills' && k?.racer.id === 'bill' &&
        s.config.cc === 150 && s.config.level === 'easy' && k.assist.steer && k.autoTrick && !a.input.motion.enabled &&
        hint?.innerText && box.width > 0 && box.height > 0 && box.top >= 0 && box.bottom <= innerHeight;
    });
    ok(start, 'Play on a guide goes straight to the assisted starting grid with visible driving instructions');
    ok(await page.evaluate(() => {
      // Some browsers deliver an empty sample before the first usable reading.
      dispatchEvent(new Event('devicemotion'));
      dispatchEvent(Object.assign(new Event('devicemotion'), { rotationRate: { beta: 0 } }));
      return BK.app.flickReady() && !window.prompted;
    }), 'an existing sensor grant starts tricks without asking again');
    const leave = page.getByRole('button', { name: /Main menu/i });
    ok(await leave.evaluate(b => !b.getAnimations({ subtree: true }).length), 'the grid exit stays still with reduced motion');
    await leave.tap();
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main', null, { timeout: 60000 });
    ok(await page.evaluate(() => !window.prompted && !BK.app.flow.quick && !BK.app.save.settings.touchSteer) && !errors.length,
      'the grid exit returns to the main menu without a permission prompt or changing saved controls');
    await ctx.close();
  }

  // A mouse and keyboard get Pause without the touch driving zones.
  {
    const { page, ctx, errors } = await open('/', { size: [1440, 900] });
    await page.locator('#racer-sam').click();
    await page.waitForFunction(() => window.BK?.app?.session?.race.time > 3, null, { timeout: 90000 });
    const pause = page.getByRole('button', { name: 'Pause', exact: true });
    const menu = page.getByRole('button', { name: /Main menu/i });
    await pause.click();
    const resume = page.getByRole('button', { name: 'Resume' });
    await resume.waitFor();
    const time = await page.evaluate(() => BK.race.time);
    await page.waitForTimeout(250);
    ok(await page.evaluate(t => BK.app.session.paused && BK.race.time === t, time) &&
      !await menu.isVisible() && !await pause.isVisible(), 'desktop Pause stops the race and hides both shortcuts');
    await resume.click();
    await page.waitForFunction(t => BK.race.time > t + .2, time);
    await page.setViewportSize({ width: 820, height: 430 });
    ok(await pause.isVisible() && !await menu.isVisible(), 'a small window keeps Pause after the grid exit expires');
    await page.setViewportSize({ width: 1024, height: 576 });
    // The viewport can change a frame before the race HUD follows it.
    await page.waitForFunction(() => document.querySelector('.hud').offsetWidth === innerWidth);
    await page.evaluate(() => { BK.app.session.huds[0].feed('Race message'); });
    ok(await menu.isVisible() && await page.locator('.hud-feed-row').first().isVisible() &&
      await page.evaluate(() => {
        const rect = sel => document.querySelector(sel).getBoundingClientRect();
        const pause = rect('.tc-pause');
        return rect('.quick-menu').right < pause.left && pause.right < rect('.hud-time').left && pause.bottom < rect('.hud-map').top;
      }), 'the desktop exit leaves race messages, Pause, the clock, and the map clear');
    await menu.click();
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main');
    ok(await page.evaluate(() => !BK.app.flow.quick) && !await pause.count() && !errors.length,
      'Main menu still works mid-race and removes the race controls');
    await ctx.close();
  }

  // Tablets keep the grid shortcut through rotation, including with a held item.
  {
    const { page, ctx, errors } = await open('/', { size: [1180, 820], touch: true });
    await page.locator('#racer-sam').tap();
    const menu = page.getByRole('button', { name: /Main menu/i });
    await menu.waitFor({ timeout: 90000 });
    await page.waitForFunction(() => BK.race.time > .1);
    const grid = await menu.boundingBox();
    ok(grid && Math.abs(grid.x + grid.width / 2 - 590) < 2, 'the tablet menu starts centered through GO');
    await page.waitForFunction(() => BK.race.time > 3.3);
    await page.evaluate(() => {
      BK.race.players[0].item = 'antitrust';
      BK.app.session.huds[0].feed('Race message', 30000);
    });
    await page.locator('.hud-item-info.show').first().waitFor();
    for (const [width, height] of [[1180, 820], [600, 960], [820, 1180]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => document.querySelector('.hud').offsetWidth === innerWidth);
      ok(await menu.evaluate((b, start) => {
        const r = b.getBoundingClientRect();
        const clear = [...document.querySelectorAll('.tc-pause, .hud-bl, .hud-item-info.show, .hud-feed-row, .hud-map')].every(el => {
          const box = el.getBoundingClientRect();
          return box.left >= r.right || box.right <= r.left || box.top >= r.bottom || box.bottom <= r.top;
        });
        return clear && r.width < start.width && r.height >= 44 && r.left + r.width / 2 > innerWidth / 2 &&
          [...b.querySelectorAll('img')].filter(img => img.naturalWidth && img.offsetWidth).length === 3 &&
          b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }, grid), 'the smaller tablet shortcut keeps its portraits and clears the race controls at ' + width);
    }
    await menu.tap();
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main');
    ok(!errors.length && !await menu.count(), 'the tablet shortcut exits to the main menu');
    await ctx.close();
  }

  // Demis on Bliss Hills would be Bill if the chosen driver got lost.
  // Run through the podium with an AI at the wheel and gamepad access blocked.
  {
    const { page, ctx, errors } = await open('/', {
      size: [390, 844], touch: true, ua: IPHONE, init: () => {
        Object.defineProperty(navigator, 'getGamepads', { value() { throw new DOMException('Blocked', 'SecurityError'); } });
        window.prompted = false;
        window.DeviceMotionEvent ||= class extends Event {};
        DeviceMotionEvent.requestPermission = Element.prototype.requestFullscreen = async () => { window.prompted = true; return 'denied'; };
      },
    });
    await page.locator('#racer-demis').tap();
    await page.waitForFunction(() => window.BK?.app?.session?.config.quick && !BK.app.staging, null, { timeout: 90000 });
    ok(await page.evaluate(() => {
      const s = BK.app.session;
      return s.phase === 'countdown' && s.quickMenu && !BK.app.menus.visible && !location.search &&
        s.config.trackId === 'bliss-hills' && s.race.players[0].racer.id === 'demis' &&
        new Set(s.race.karts.map(k => k.racer.id)).size === 8;
    }), 'a lineup tap starts the selected driver at the lights with seven distinct rivals');
    await page.waitForFunction(() => BK.race.time > .25);
    ok(await page.evaluate(() => {
      const app = BK.app, button = app.session.quickMenu;
      if (!button) return false;
      const { x, y, width, height } = button.getBoundingClientRect();
      const reachable = () => button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      const playing = reachable();
      app.pause();
      const covered = !reachable();
      app.resume();
      return playing && covered && reachable() && height >= 44;
    }), 'the menu is tappable after GO and yields to pause until the driver resumes');
    await page.waitForFunction(() => window.BK?.app?.session?.race?.time > 3, null, { timeout: 90000 });
    ok(await page.evaluate(() => {
      const s = BK.app.session;
      return !window.prompted && !BK.app.input.motion.enabled && !s.quickMenu && s.guides[0].card.offsetHeight > 0 &&
        !document.querySelector('.install-overlay') && !BK.app.menus.visible;
    }) && await page.getByRole('button', { name: 'Pause', exact: true }).count() === 1,
      'the menu clears the road, leaving one touch pause button and the driving instructions');
    await page.evaluate(async () => {
      const { AIDriver } = await import('/src/race/ai.js'), { makeRng } = await import('/src/core/util.js');
      const race = BK.app.session.race, pilot = new AIDriver(race.players[0], 'easy', makeRng(99));
      for (let i = 0; i < 36000 && race.state !== 'done'; i++) {
        race.step(1 / 60, [pilot.think(1 / 60)]);
        for (const kart of race.karts) kart.events.length = 0;
        race.events.length = 0;
      }
    });
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'results' && !BK.app.wipe?.active, null, { timeout: 60000 });
    const finish = page.locator('.finish');
    ok(await finish.locator('[data-command=shareResult]').isVisible() && await finish.locator('[data-command=again]').isVisible(),
      'a guide finish keeps replay and the shareable results poster');
    // The offer follows the device in hand. One finish can stand in for all of them: only what the browser says changes.
    const offer = finish.locator('.finish-install');
    const as = (userAgent, coarse, points = 0) => page.evaluate(([userAgent, coarse, points]) => {
      const real = window.realMedia ||= window.matchMedia.bind(window);
      window.matchMedia = q => q === '(pointer: coarse)' ? { matches: coarse } : real(q);
      for (const [k, value] of Object.entries({ userAgent, maxTouchPoints: points, userAgentData: undefined })) Object.defineProperty(navigator, k, { configurable: true, value });
      dispatchEvent(new Event('online'));
      const b = document.querySelector('.finish-install');
      return b.hidden ? null : b.querySelector('.btn-label').textContent;
    }, [userAgent, coarse, points]);
    const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';
    const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36';
    const PIXEL = 'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36';
    await ctx.route('**/download/*/', r => r.abort());
    // A computer goes straight to its guide. A phone or tablet has two good choices, so it is asked first, with the real app on top.
    for (const [id, label, asks, ...what] of [['windows', 'Download for Windows', null, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0', false],
      ['mac', 'Download for Mac', null, MAC, false], ['linux', 'Download for Linux', null, LINUX, false], ['ios', 'Get the app', 'Install with TestFlight', MAC, true, 5],
      ['ios', 'Get the app', 'Install with TestFlight', IPHONE, true, 5], ['android', 'Get the app', 'Download for Android', PIXEL, true, 5]]) {
      const shown = await as(...what), opens = ctx.waitForEvent('request', { predicate: r => r.url().includes('/download/'), timeout: 10000 });
      const beside = await page.evaluate(() => { const [a, b] = [':is([data-command=again], [data-command=next]):not(.go)', '.finish-install'].map(q => { const e = document.querySelector('.finish ' + q);   // after a win the white one is Race again, after a loss Next track
        return { top: Math.round(e.getBoundingClientRect().top), paint: getComputedStyle(e).backgroundImage }; }); return a.top === b.top && a.paint === b.paint; });
      await offer.click();
      const choices = asks && await page.locator('.install-sheet .btn').allTextContents();
      if (asks) await page.locator('.install-sheet .btn').first().click();
      const went = (await opens).url();
      ok(shown === label && beside && went === `https://billionaire-kart.okgodoit.com/download/${id}/` && (!asks || choices.join() === [asks, 'Add to Home Screen', 'Back to results'].join()),
        `a finish on ${id} offers "${shown}" beside the other way to race on, in the same white${asks ? `, then ${choices.join(', ')}` : ''}, and opens ${went}`);
      if (asks) await page.locator('.install-play').click();
      ok(await as(...what) === null, 'and rests once it has been followed');
      await page.evaluate(() => localStorage.removeItem('bk-guide-seen'));
    }
    // Add to Home Screen is still there in full, one press further, and Back returns to the choice
    await as(IPHONE, true, 5); await offer.click();
    await page.locator('.install-have').click();
    const steps = await page.locator('.install-steps li').count(), title = await page.locator('.install-sheet h2').textContent();
    await page.locator('.install-back').click();
    ok(steps === 3 && title === 'Add to Home Screen' && await page.locator('.install-sheet h2').textContent() === 'Get the app', 'Add to Home Screen shows its three steps, and Back returns to both choices');
    await page.locator('.install-play').click();
    for (const p of ctx.pages()) if (p !== page) await p.close();
    ok(await as(LINUX, true, 10) === null, 'an Android tablet that asks for desktop pages is not offered Linux');
    await as(MAC, false);
    await ctx.setOffline(true); await page.waitForFunction(() => document.querySelector('.finish-install').hidden);
    await ctx.setOffline(false); await page.waitForFunction(() => !document.querySelector('.finish-install').hidden);
    ok(await finish.locator('[data-command=again]').isVisible() && await finish.locator('[data-command=next]').isVisible(), 'the offer leaves without a connection and comes back with it, and racing on stays');
    await page.evaluate(() => localStorage.setItem('bk-install', '{"installed":true}'));
    ok(await as(MAC, false) === null, 'someone who installed the web app is offered nothing');
    await page.evaluate(() => localStorage.removeItem('bk-install'));
    ok(await as(IPHONE + ' Instagram 412.0', true, 5) === 'How to install' && await as(IPHONE + ' BytedanceWebview/d8a21c6', true, 5) === 'How to install', 'an in-app browser gets the way out of it first');
    await offer.tap();
    await page.locator('.install-play').tap();
    await finish.locator('[data-command=next]').tap();
    await page.waitForFunction(() => BK.app.session?.config.trackId === 'crypto-cove' && !BK.app.staging, null, { timeout: 60000 });
    ok(await page.evaluate(() => BK.app.flow.quick && BK.race.players[0].racer.id === 'demis' && !window.prompted) && !errors.length,
      'install help returns to the podium and the next course keeps the selected driver');
    const menu = page.getByRole('button', { name: /Main menu/i });
    await menu.waitFor();
    await menu.press('Space');
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main');
    ok(await page.evaluate(() => !BK.app.flow.quick && !BK.app.flow.pickedRacer) && !errors.length,
      'Space activates the focused shortcut and clears the lineup pick');
    await ctx.close();
  }

  /* ---------- Back in a browser, during a race ---------- */
  {
    const { page, ctx, errors } = await open('/', { size: [390, 844], touch: true, ua: 'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36' });
    const back = () => page.evaluate(() => history.back()), paused = on => page.waitForFunction(on => BK.app.session?.paused === on, on, { timeout: 15000 });
    await page.locator('#racer-demis').tap();
    await page.waitForFunction(() => window.BK?.app?.session?.config.quick && !BK.app.staging, null, { timeout: 90000 });
    await page.waitForFunction(() => BK.race.time > .5);
    await page.touchscreen.tap(300, 600);
    await back(); await paused(true);
    const at = await page.evaluate(() => ({ screen: BK.app.menus.screen.spec.name, time: BK.race.time, path: location.pathname }));
    ok(at.screen === 'pause' && at.time > .5 && at.path !== '/', 'Back in a race pauses it, and the race is still there');
    await page.getByRole('button', { name: 'Resume' }).tap(); await paused(false);
    await page.waitForFunction(t => BK.race.time > t + .5, at.time);
    await back(); await paused(true);
    ok(await page.evaluate(() => BK.app.menus.screen.spec.name === 'pause'), 'and again after Resume');
    await page.getByRole('button', { name: 'Options' }).tap();
    await page.waitForFunction(() => BK.app.menus.screen.spec.name === 'options');
    await back(); await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'pause');
    ok(await page.evaluate(() => BK.app.session.paused), 'from a screen over the pause menu it goes back to the menu');
    await back(); await page.waitForURL(u => u.pathname === '/', { timeout: 30000 });
    ok(!errors.length, 'and from the pause menu Back leaves, as it always has');
    await page.locator('#racer-demis').tap();
    await page.waitForFunction(() => window.BK?.app?.session?.config.quick && !BK.app.staging, null, { timeout: 90000 });
    await page.touchscreen.tap(300, 600);
    await page.evaluate(() => { BK.app.pause(); BK.app.quitToMenu(); });
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main');
    await back(); await page.waitForURL(u => u.pathname === '/', { timeout: 30000 });
    ok(!errors.length, 'after a race, one Back leaves the menus');
    await ctx.close();
  }

  /* ---------- a browser that zooms in all the same (Safari ignores user-scalable=no) ---------- */
  for (const where of ['/play', '/pad/']) {
    const { page, ctx, errors } = await open(where, { size: [402, 714], touch: true, ua: IPHONE });
    if (where === '/play') await page.waitForFunction(() => window.BK?.app?.menus?.screen, null, { timeout: 90000 }); else await page.waitForSelector('.pad > *');
    const zoom = z => page.evaluate(z => { Object.defineProperty(visualViewport, 'scale', { configurable: true, get: () => z }); visualViewport.dispatchEvent(new Event('resize')); }, z), meta = () => page.evaluate(() => document.querySelector('meta[name=viewport]').content), asked = await meta();
    ok(await page.evaluate(() => !document.body.dispatchEvent(new Event('gesturestart', { bubbles: true, cancelable: true }))), where + ' refuses a pinch');
    // Chromium does as the page asks, so what Safari would report is made up. The rest was tried in Safari itself.
    await page.evaluate(() => { window.asks = []; new MutationObserver(() => asks.push(document.querySelector('meta[name=viewport]').content)).observe(document.querySelector('meta[name=viewport]'), { attributes: true }); });
    await zoom(2);
    await page.waitForFunction(() => document.documentElement.classList.contains('zoomed'), null, { timeout: 5000 });
    ok(await page.evaluate(() => /pinch-zoom|manipulation/.test(getComputedStyle(document.body).touchAction)), where + ' lets a pinch take a zoom back');
    if (where === '/play') { await page.waitForTimeout(200); ok(await page.evaluate(() => { const s = document.querySelector('#stage'); return s.offsetWidth === 402 && s.offsetHeight === 714; }), 'the game keeps its size meanwhile'); }
    await page.waitForFunction(() => asks.length > 1, null, { timeout: 5000 });
    const [first] = await page.evaluate(() => asks);
    ok(/minimum-scale=[\d.]+, maximum-scale/.test(first), where + ' asks for its own size again');
    await zoom(1);
    await page.waitForFunction(() => !document.documentElement.classList.contains('zoomed'), null, { timeout: 5000 });
    await page.waitForTimeout(500);
    ok(await meta() === asked && await page.evaluate(() => getComputedStyle(document.body).touchAction) === 'none' && !errors.length, where + ' is as it was afterwards');
    await ctx.close();
  }

  /* ---------- whether the offers are seen and used ---------- */
  {
    // the game sends its statistics only to a server it knows: the live one, or a development port
    let counting, port = 5330;
    while (!counting) counting = await new Promise(done => { const s = http.createServer(server.listeners('request')[0]).once('error', () => { port++; done(null); }); s.listen(port, '127.0.0.1', () => done(s)); });
    api = { ...EMPTY, '/api/tally': {} };
    const { page, ctx, errors } = await open('/support/', { size: [390, 760], touch: true, ua: IPHONE });
    const sent = [], events = name => sent.filter(e => e.n === name).map(e => `${e.p.on} ${e.p.kind} ${e.p.to}`);
    page.on('request', r => { if (r.url().endsWith('/api/tally')) for (const e of JSON.parse(r.postData()).e) if (!sent.some(x => x.s === e.s)) sent.push(e); });
    await ctx.route('**/download/*/', r => r.abort());
    await page.goto(`http://127.0.0.1:${port}/play`);
    await page.locator('.install-have').click();          // Add to Home Screen, and back to the choice
    await page.locator('.install-back').click();
    await page.locator('.install-do').click();            // the real app
    await page.locator('.install-play').click();
    for (let i = 0; i < 2; i++) await page.evaluate(() => { const m = BK.app.menus; m.reset('main'); m.open('options'); m.reset('main'); m.open('howto'); m.reset('main'); });
    await page.locator('.screen-main .row .btn').last().click();
    await page.locator('.install-overlay').waitFor();
    for (let i = 0; i < 150 && events('app_offer_open').length < 3; i++) await page.waitForTimeout(100);
    const shown = events('app_offer').sort(), pressed = events('app_offer_open');
    ok(shown.join() === ['howto', 'menu', 'options', 'sheet'].map(on => on + ' testflight ios').join(), `each place counts its offer once a visit, however often it is drawn: ${shown}`);
    ok(pressed.join() === 'sheet homescreen ios,sheet testflight ios,menu testflight ios' && !errors.length, `and each press says which choice it was: ${pressed}`);
    await ctx.close(); counting.close();
  }

  /* ---------- the film behind the title, and the game behind Play ---------- */
  {
    const film = page => page.evaluate(() => { const f = document.querySelector('.hero-film'), v = f.querySelector('video'); return { on: !!v && !v.paused && +getComputedStyle(v).opacity > 0.9, says: document.querySelector('.hero-pause').getAttribute('aria-label') }; });
    const until = async (page, want) => { let s; for (let i = 0; i < 60; i++) { s = await film(page); if (want(s)) return true; await page.waitForTimeout(100); } console.log('  ', JSON.stringify(s)); return false; };
    const a = await open('/');
    ok(await until(a.page, s => s.on && s.says === 'Pause the film'), 'the film at the top plays by itself');
    await a.page.click('.hero-pause'); ok(await until(a.page, s => !s.on && s.says === 'Play the film'), 'and stops when asked');
    await a.page.click('.hero-pause'); ok(await until(a.page, s => s.on && s.says === 'Pause the film'), 'and goes on again');
    const put = away => a.page.evaluate(away => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => away }); document.dispatchEvent(new Event('visibilitychange')); }, away);
    await put(true); ok(await until(a.page, s => s.says === 'Play the film'), 'it rests while the page is out of sight');
    await put(false); ok(await until(a.page, s => s.on && s.says === 'Pause the film'), 'and goes on when the page is back');
    // Play opens a game that is here already: the track picked in advance, and nothing big left to fetch
    const next = await (async () => { for (let i = 0; i < 100; i++) { const t = await a.page.evaluate(() => sessionStorage.getItem('bk-next-track')); if (t) return t; await a.page.waitForTimeout(100); } })();
    await a.page.waitForTimeout(2500);
    ok(await a.page.evaluate(t => performance.getEntriesByType('resource').some(r => r.name.endsWith(`/src/tracks/${t}.js`)) && performance.getEntriesByType('resource').some(r => r.name.endsWith('/vendor/three/build/three.core.js')), next), 'the game is fetched while someone looks around');
    const splash = () => document.querySelector('link[rel=prefetch][href$="/assets/bridge-wide.webp"]') !== null ||
      performance.getEntriesByType('resource').some(r => r.name.endsWith('/assets/bridge-wide.webp'));
    ok(!await a.page.evaluate(splash), 'reading the homepage skips the full-size game splash');
    await a.page.locator('.ways .play').first().focus();
    await a.page.waitForFunction(splash);
    await a.page.goto(base + '/play'); ok(await a.page.evaluate(() => BKBoot.track) === next && !await a.page.evaluate(() => sessionStorage.getItem('bk-next-track')), 'and opens on the track that was fetched');
    ok(!a.errors.length, `the console is clean${a.errors.length ? ': ' + a.errors.slice(0, 3).join('; ') : ''}`);
    await a.ctx.close();
    // the film starts with the page, so on a real connection it is moving before the script comes in (this hid it once)
    const late = await open('/', { before: page => page.route('**/src/site/home.js', async r => { for (let i = 0; i < 100 && !await page.evaluate(() => { const v = document.querySelector('.hero-film video'); return v && !v.paused && v.currentTime > 0.2; }).catch(() => false); i++) await new Promise(res => setTimeout(res, 50)); await r.continue(); }) });
    await late.page.waitForSelector('.hero-pause', { state: 'attached' });
    ok(await until(late.page, s => s.on && s.says === 'Pause the film'), 'a film that started before the script is seen too');
    await late.ctx.close();
    // a browser that refuses until it is touched (an iPhone in Low Power Mode)
    const b = await open('/', { size: [390, 664], touch: true, init: () => { let touched = false; addEventListener('touchend', () => { touched = true; }, true); const real = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (touched) return real.call(this); this.pause(); return Promise.reject(new DOMException('no', 'NotAllowedError')); }; new MutationObserver(() => { for (const v of document.querySelectorAll('video[autoplay]')) v.removeAttribute('autoplay'); }).observe(document, { childList: true, subtree: true }); } });
    ok(await until(b.page, s => !s.on && s.says === 'Play the film'), 'a film the browser refuses says so');
    await b.page.touchscreen.tap(195, 260); ok(await until(b.page, s => s.on && s.says === 'Pause the film'), 'and starts at the first touch');
    await b.ctx.close();
    // Removing an autoplay video after parsing it can still start the download.
    const trips = [];
    const saver = await open('/', {
      size: [390, 844], scale: 2, touch: true,
      before: page => page.on('request', r => trips.push(new URL(r.url()).pathname)),
      init: () => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }),
    });
    await saver.page.waitForSelector('.hero-pause:visible');
    await saver.page.locator('.cover').evaluate(i => i.decode());
    ok(!trips.some(p => p.endsWith('.mp4') || p.endsWith('bridge-wide.webp')) && trips.filter(p => p.includes('/cover-')).length === 1,
      'data saving gets one sized picture without downloading the film');
    await saver.page.locator('#racer-elon').focus();
    ok(!trips.some(p => p === '/play' || p.includes('/backdrops/')), 'data saving also skips race prefetch on a driver card');
    await saver.page.locator('.hero-pause').tap();
    ok(await until(saver.page, s => s.on), 'a tap still plays the film with data saving on');
    await saver.ctx.close();
    const c = await open('/', { calm: true });
    await c.page.waitForTimeout(600); ok(!await c.page.evaluate(() => document.querySelector('.hero-film video')) && (await film(c.page)).says === 'Play the film', 'someone who asked for less motion gets the picture');
    const racer = c.page.locator('.racer').first();
    await racer.hover();
    ok(await racer.evaluate(el => [...el.querySelectorAll('img')].every(i => getComputedStyle(i).transform === 'none')), 'hover leaves the artwork still with reduced motion');
    const elon = c.page.locator('#racer-elon');
    await elon.focus();
    ok(await elon.evaluate(a => {
      const files = [...document.querySelectorAll('link[rel=prefetch]')].map(link => link.href);
      return files.includes(a.href) && files.filter(url => url.endsWith('/assets/backdrops/mars-colony.webp')).length === 1;
    }), 'focusing a driver fetches that race and its panorama once');
    const item = c.page.locator('.pickup').first();
    await item.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const positions = () => c.page.locator('.pickup').evaluateAll(icons => icons.flatMap(icon => {
      const r = icon.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    }));
    const resting = await positions();
    await item.hover();
    ok(await c.page.locator('.item-tip:visible').count() === 1, 'hover reveals just one item description');
    ok((await positions()).every((v, i) => Math.abs(v - resting[i]) < 1), 'the card opens around the item without moving the grid');
    await c.page.keyboard.press('Escape');
    ok(!await c.page.locator('.item-tip:visible').count(), 'Escape dismisses the card');
    ok(await item.evaluate(el => !el.getAnimations({ subtree: true }).length), 'hovering over an item leaves the art still with reduced motion');
    await c.page.locator('.track').first().hover();
    await c.page.waitForTimeout(350);
    ok(!await c.page.locator('.track video').count(), 'hover does not play a film with reduced motion');
    await item.click();
    await c.page.waitForURL('**/support/#item-*');
    const tip = c.page.locator('.item-guide details[open]');
    ok(await tip.locator('p').isVisible() && await tip.locator('b').textContent() === ITEMS.boost.name,
      'an item opens its full tip on Support, including the enclosing question');
    await c.ctx.close();
  }

  /* ---------- from the lineup to a license and back to a race ---------- */
  {
    const { ctx, page, errors } = await open('/', { size: [390, 844], touch: true, ua: IPHONE, calm: true });
    for (const [hash, tab] of [['phone-controller','pair'], ['gamepads','pads'], ['friends','phones']]) {
      await page.locator('.together a[href="download/tv/#' + hash + '"]').tap();
      await page.waitForURL('**/download/tv/#' + hash);
      const panel = page.locator('#instructions [data-variant="' + tab + '"]');
      await panel.waitFor();
      ok(await page.locator('#instructions input:checked').inputValue() === tab &&
        await page.locator('#how').evaluate(el => el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom < innerHeight),
        'Homepage opens the selected guide in view for ' + hash);
      await page.goBack();
    }
    await page.locator('.exam').tap();
    await page.waitForURL('**/quiz/');
    const choices = page.locator('.round:visible .answers a');
    await choices.first().tap();
    await page.goBack();
    ok(await page.locator('.start').isVisible(), 'Back undoes a quiz answer');
    // Satya shares a course with Holmes, the default driver for a track-only link.
    for (const i of [0, 1, 0, 0]) await choices.nth(i).tap();
    await page.waitForURL('**/quiz/satya/');
    await page.locator('.again').tap();
    await page.waitForURL('**/quiz/');
    ok(await page.locator('.start').isVisible() && !errors.length, 'a shared result leads back to the first question');
    await page.goBack();
    await page.locator('.actions .play').tap();
    await page.waitForFunction(() => window.BK?.app?.session?.config.quick && !BK.app.staging, null, { timeout: 90000 });
    ok(await page.evaluate(() => {
      const s = BK.app.session;
      return !BK.app.menus.visible && s.phase === 'countdown' && s.config.trackId === 'wework-memorial' &&
        s.race.players[0].racer.id === 'satya';
    }) && !errors.length, 'Race as starts the countdown with the license’s driver and course');
    await ctx.close();
  }

  /* ---------- available guides and the way in ---------- */
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15';
  const android = 'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36';
  for (const [ua, touches, hint, want] of [
    [mac, 0, '', 'mac'], [mac, 5, '', 'ios'], [mac.replace('Version/18.1', 'Chrome/158.0.0.0'), 16, 'macOS', 'mac'], [IPHONE, 5, '', 'ios'], [android, 5, '', 'android'],
    ['Linux x86_64', 5, 'Android', 'android'], ['X11; CrOS x86_64', 0, '', 'other'],
    ['X11; Linux x86_64', 0, 'Chrome OS', 'other'], ['Windows Phone; Android', 1, '', 'other'],
    ['Android TV; Linux', 0, 'Android', 'tv'], ['Linux; Steam Deck', 10, 'Linux', 'steam'],
    ['Windows NT 10.0; ARM64', 10, '', 'windows'], ['Linux x86_64', 0, '', 'linux'],
    ['', 0, 'macOS', 'mac'], ['', 0, '', 'other'],
  ]) ok(device({ userAgent: ua, maxTouchPoints: touches, userAgentData: { platform: hint } }) === want,
    `platform from ${ua || 'no UA'}, ${touches} touches and ${hint || 'no hint'}: ${want}`);
  // A browser inside another app cannot install the game, so the sheet has other steps there.
  const iOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ', droid = 'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) ';
  for (const [name, ua, want] of [
    ['Threads on an iPhone', iOS + 'Mobile/22H355 Barcelona 460.0.0.30.64 (iPhone17,1; iOS 18_7; en_US; en; scale=3.00; 1206x2622; IABMV/1)', true],
    ['Threads on Android', droid.replace('Pixel 10', 'Pixel 10; wv') + 'Version/4.0 Chrome/159.0.0.0 Mobile Safari/537.36 Barcelona 459.0.0.50.69 Android', true],
    ['Facebook on Android', droid + 'Version/4.0 Chrome/159.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/591.1.0.72.94;]', true],
    ['WeChat on an iPhone', iOS + 'Mobile/15E148 MicroMessenger/8.0.60', true],
    ['an app nobody has listed, on an iPhone', iOS + 'Mobile/15E148', true], ['and on Android', droid.replace('Pixel 10', 'Pixel 10; wv') + 'Version/4.0 Chrome/159.0.0.0 Mobile Safari/537.36', true],
    ['LINE, which says Safari', iOS + 'Version/18.0 Mobile/15E148 Safari/604.1 Line/15.1.0', true],
    ['Safari', iOS + 'Version/27.2 Mobile/15E148 Safari/604.1', false], ['Chrome on an iPhone', iOS + 'CriOS/156.0.8078.116 Mobile/15E148 Safari/604.1', false], ['Firefox on an iPhone', iOS + 'FxiOS/150.0 Mobile/15E148 Safari/605.1.15', false],
    ['Chrome on Android', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36', false], ['Samsung Internet', droid + 'SamsungBrowser/30.0 Chrome/150.0.0.0 Mobile Safari/537.36', false],
    ['Safari on a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15', false],
  ]) ok(inAppBrowser(ua) === want, `${name} is ${want ? 'a browser inside an app' : 'a browser of its own'}`);

  // A press leads out of it, in the way each app allows, with everything the address says.
  const at = 'https://game.test/play?room=BCDF&utm_source=ig', wv = droid.replace('Pixel 10', 'Pixel 10; wv') + 'Version/4.0 Chrome/159.0.0.0 Mobile Safari/537.36 ';
  for (const [name, ua, want] of [
    ['Threads on an iPhone', iOS + 'Mobile/22H355 Barcelona 460.0.0.30.64', 'barcelona://extbrowser/?url=' + encodeURIComponent(at + '&out=threads-tap')],
    ['Instagram on an iPhone', iOS + 'Mobile/22H355 Instagram 441.0.0.30.64', 'instagram://extbrowser/?url=' + encodeURIComponent(at + '&out=instagram-tap')],
    ['Facebook on an iPhone, from a window', iOS + 'Mobile/15E148 [FBAN/FBIOS;FBAV/591.0]', 'x-safari-' + at + '&out=facebook-tap', true],
    ['Threads on Android', wv + 'Barcelona 459.0.0.50.69 Android', `intent://${at.slice(8)}&out=threads-tap#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end`],
    ['LINE', iOS + 'Mobile/15E148 Safari/604.1 Line/15.1.0', at + '&out=line-tap&openExternalBrowser=1'],
    ['WeChat, which holds everybody', iOS + 'Mobile/15E148 MicroMessenger/8.0.60'], ['an unknown app on Android, which would show an error', wv], ['Safari', iOS + 'Version/27.2 Mobile/15E148 Safari/604.1'],
  ]) { const way = wayOut(at, ua); ok(way?.href === want && !!way?.window === (ua.includes('FBAN')), `${name}: ${want ? 'a press leads out' : 'no way out'}`); }
  {
    const { page, ctx, errors } = await open('/?utm_source=fb&utm_content=story&fbclid=Secret', { ua: iOS + 'Mobile/15E148 [FBAN/FBIOS;FBAV/591.0]', touch: true, size: [390, 760], init: () => { window.open = url => { sessionStorage.setItem('opened', url); return null; }; } });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.locator('.hero a.btn.go').first().tap();
    const to = await page.evaluate(() => sessionStorage.getItem('opened'));
    ok(to?.startsWith('x-safari-http') && /\/play\?/.test(to) && to.includes('utm_source=fb') && to.includes('utm_content=story') && to.includes('out=facebook-tap') && !to.includes('Secret'), `Play inside Facebook opens the phone's own browser with the tags of the link: ${to}`);
    ok(await page.waitForURL(/\/play/, { timeout: 8000 }).then(() => true, () => false) && !errors.length, 'and plays there if the app ignores it');
    await ctx.close();
  }

  // The game's own buttons open a guide at its app steps. Nothing downloads until someone asks for it there.
  for (const [id, hash, steps, ua] of [['ios', 'install', '#primarySteps', IPHONE], ['android', 'install', '#apkFile', android], ['windows', 'install', '#win-pc', 'Windows NT 10.0; Win64; x64'], ['linux', 'install', '#options', 'X11; Linux x86_64']]) {
    const { page, ctx, errors } = await open(`/download/${id}/#${hash}`, { ua, touch: /ios|android/.test(id), size: /ios|android/.test(id) ? [390, 760] : [1280, 760] });
    let downloads = 0; page.on('download', () => downloads++);
    const seen = await page.waitForFunction(q => { const e = document.querySelector(q), r = e?.getBoundingClientRect(); return e?.checkVisibility() && r.top >= 0 && r.top < innerHeight; }, steps, { timeout: 15000 }).then(() => true, () => false);
    ok(seen && !downloads && !errors.length, `the ${id} guide opens at its app steps when the game sends someone there${errors.length ? ': ' + errors[0] : ''}`);
    await ctx.close();
  }

  // Start with the actual homepage and vary only the guides in the release.
  const site = await mkdtemp(join(tmpdir(), 'bk-guides-'));
  try {
    const home = await readFile(join(ROOT, 'home.html'), 'utf8');
    const sitemap = await readFile(join(ROOT, 'sitemap.xml'), 'utf8');
    const onlyMac = withDownloads(home, site);
    const macMap = withGuideSitemap(sitemap, availableGuides(site));
    const slugs = ['windows', 'android', 'ios', 'linux', 'steam', 'tv'];
    for (const slug of slugs) {
      const dir = join(site, 'download', slug);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'index.html'), '<title>Installation guide</title>');
    }
    const all = withDownloads(onlyMac, site);
    const allMap = withGuideSitemap(macMap, availableGuides(site));
    const guideUrls = xml => [...xml.matchAll(/<loc>([^<]*\/download\/[^<]*)<\/loc>/g)].map(m => m[1]).sort();
    const urlFor = id => `https://billionaire-kart.okgodoit.com/download/${id}/`;
    const expected = ['mac', ...slugs].map(urlFor).sort();
    ok(guideUrls(sitemap).join() === availableGuides(ROOT).map(g => g.url || urlFor(g.id)).sort().join(),
      'the sitemap matches the guides available in this release');
    ok(guideUrls(allMap).join() === expected.join() && withGuideSitemap(allMap, availableGuides(site)) === allMap,
      'the sitemap contains each published platform guide once across repeated builds');
    await rm(join(site, 'download'), { recursive: true });
    ok(guideUrls(macMap).join() === urlFor('mac') &&
      withGuideSitemap(allMap, availableGuides(site)) === macMap, 'withdrawing local guides keeps the canonical Mac address in the sitemap');
    ok(withDownloads(all, site) === onlyMac, 'withdrawing guides in a later release also removes their links');
    api = EMPTY;
    for (const [ua, width, touch, body, target, installed] of [
      [mac, 1280, false, onlyMac, 'mac'], [IPHONE, 390, true, onlyMac, 'install'],
      ['iPad; CPU OS 18_0 like Mac OS X', 820, false, onlyMac, 'install'],
      [android, 360, true, onlyMac, 'install'], [android, 390, true, onlyMac, null, true],
      ['X11; CrOS', 1280, false, onlyMac, null], [mac, 820, true, all, 'ios'],
      [mac, 1440, false, all, 'mac'], [android, 320, true, all, 'android'],
      ['X11; Linux x86_64', 1366, false, all, 'linux'], ['Linux; Steam Deck', 800, true, all, 'steam'],
      ['Android TV', 960, false, all, 'tv'], ['Windows NT 10.0', 1024, false, all, 'windows'],
    ]) {
      const ctx = await browser.newContext({ viewport: { width, height: 800 }, userAgent: ua, hasTouch: touch, isMobile: touch, serviceWorkers: 'block', reducedMotion: 'reduce' });
      await ctx.addInitScript(({ touch, installed, pad }) => {
        Object.defineProperty(navigator, 'maxTouchPoints', { value: touch ? 5 : 0 });
        if (pad) Object.defineProperty(navigator, 'userAgentData', { value: undefined });   // no browser on an iPad has it, and this one would say macOS
        if (installed) localStorage.setItem('bk-install', '{"installed":true}');
      }, { touch, installed, pad: ua === mac && touch });
      const page = await ctx.newPage();
      // The Mac publisher shares the homepage origin in production. Stand in for
      // its guide without fetching a real installer or leaving the test server.
      const localHome = body.replaceAll('https://billionaire-kart.okgodoit.com/download/mac/', '/download/mac/');
      await page.route(base + '/', r => r.fulfill({ contentType: 'text/html', body: localHome }));
      await page.goto(base + '/');
      // Page load can precede language negotiation and the platform-specific buttons.
      await page.locator('.hero details.downloads').waitFor({ state: 'detached' });
      const menu = page.locator('.hero button.downloads');
      if (body === all) {
        if (touch) await menu.tap(); else await menu.press('Enter');
        const dialog = page.locator('.hero dialog'), first = dialog.locator('a').first();
        ok(await first.isVisible() && await dialog.evaluate(d => d.scrollWidth <= d.clientWidth),
          'the other guides open by touch or keyboard without sideways scrolling');
        if (touch) await dialog.getByRole('button', { name: 'Close' }).tap();
        else {
          await page.keyboard.press('Tab');
          const ink = a => a.querySelector('b') && getComputedStyle(a.querySelector('b')).color;
          const color = await first.evaluate(ink);
          await first.hover();
          ok(color === await first.evaluate(ink) && color === await page.locator('.hero .play').evaluate(a => getComputedStyle(a).color),
            'platform buttons keep the same dark label as Play on focus and hover');
          await page.keyboard.press('Escape');
        }
        ok(!await dialog.isVisible() && (touch || await menu.evaluate(b => document.activeElement === b)), 'closing returns to the page');
      }
      const correct = await page.evaluate(({ target, ids }) => ['.hero', '.end'].every(sel => {
        const root = document.querySelector(sel), [play, second, extra] = root.querySelectorAll('.ways a');
        const paths = [...root.querySelectorAll('[data-store]')].map(a => new URL(a.href).pathname).sort();
        return root.querySelector('[data-store="mac"]')?.hash === (target === 'mac' ? '#dmg' : '') &&
          play.pathname === '/play' && !play.search && !extra &&
          (target === 'install' ? second?.search === '?get=app' : target ? second?.dataset.store === target : !second) &&
          paths.join() === ids.map(id => '/download/' + id + '/').sort().join() &&
          (!root.querySelector('button.downloads') || root.querySelectorAll('dialog a').length > 1) &&
          document.documentElement.scrollWidth <= innerWidth;
      }), { target, ids: body === all ? ['mac', ...slugs] : ['mac'] });
      ok(correct, `${width}px: play first, ${target || 'no second button'}, every public guide once at both ends`);
      if (target === 'mac') {
        await page.route(base + '/download/mac/**', r => r.fulfill({ contentType: 'text/html', body: '<title>Mac</title>' }));
        ok(await page.evaluate(() => !sessionStorage.getItem('bk-mac-dmg-intent')), 'showing Mac options requests no download');
        if (body === all) await page.locator('.end .store').press('Enter');
        else await page.locator('.hero .store').click();
        await page.waitForURL(base + '/download/mac/#dmg');
        ok(await page.evaluate(() => Number(sessionStorage.getItem('bk-mac-dmg-intent')) > Date.now() - 30000),
          'a Mac download click opens the DMG instructions with a fresh request in this tab');
      }
      if (target === null && !touch) {
        // A late browser offer enables a real desktop install, usable only once.
        await page.evaluate(() => {
          window.prompts = 0;
          dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt() { window.prompts++; } }));
        });
        await page.locator('.hero .install').click();
        ok(await page.evaluate(() => window.prompts === 1 && !document.querySelector('.ways .install')), 'one prompt for both desktop install buttons');
      }
      if (target === 'install') {
        await page.evaluate(() => sessionStorage.setItem('bk-sheet-seen', '1'));
        if (touch) await page.locator('.hero .install').tap();
        else await page.locator('.hero .install').click();
        await page.locator('.install-sheet').waitFor({ timeout: 90000 });
        ok(await page.locator('.install-steps, .install-do').first().isVisible(), 'explicit Home Screen request reopens the installation sheet');
      }
      await ctx.close();
    }
  } finally { await rm(site, { recursive: true, force: true }); }

  // Follow the real Steam Deck link. A browser install offer is single-use,
  // and a decline must leave the steps and the game available.
  if (availableGuides(ROOT).some(g => g.id === 'steam')) {
    const { ctx, page, errors } = await open('/', { ua: 'X11; Linux Steam Deck', touch: true, calm: true });
    try {
      const channel = 'https://billionaire-kart.okgodoit.com/download/linux.json';
      let release = null;
      await page.route(channel, route => route.fulfill({
        contentType: 'application/json', body: JSON.stringify(release), headers: { 'Access-Control-Allow-Origin': '*' }
      }));
      if (ROOT === REPO) {
        const source = await readFile(join(ROOT, 'download/steam/index.html'), 'utf8');
        await page.route(base + '/download/steam/', route => route.fulfill({
          contentType: 'text/html', body: withGuidePicker(source, availableGuides(ROOT), 'steam')
        }));
      }
      const destinations = await page.locator('.hero [data-store]').evaluateAll(links => links.map(a => a.href).sort());
      await page.locator('.hero .ways [data-store=steam]').tap();
      await page.waitForURL(base + '/download/steam/');
      await page.waitForSelector('#primary:visible');
      ok(await page.locator('#platform').evaluate((picker, urls) =>
        picker.hidden === (urls.length < 2) && new URL(picker.value, location.href).href === location.href &&
        [...picker.options].map(o => new URL(o.value, location.href).href).sort().join() === urls.join(), destinations),
        'the guide selects itself and offers exactly the public homepage destinations');
      await page.evaluate(() => {
        window.prompts = 0;
        dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
          prompt() { window.prompts++; }, userChoice: Promise.resolve({ outcome: 'dismissed' })
        }));
      });
      await page.tap('#primary');
      await page.waitForSelector('#guide[open]');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#guide[open]');
      ok(await page.isHidden('#linuxSetup') && await page.evaluate(() => window.prompts === 1 &&
        document.querySelector('.actions > :first-child').href === 'https://billionaire-kart.okgodoit.com/play') &&
        !errors.length, 'Steam Deck offers browser play and falls back to the guide after one install prompt');
      const root = 'https://github.com/OkGoDoIt/Billionaire-Kart/releases/download/linux-v1.0.0-123/';
      const name = 'billionaire-kart-linux-amd64.deb';
      release = { version: '1.0.0', build: 123, tag: 'linux-v1.0.0-123', name, url: root + name,
        commit: 'a'.repeat(40), sha256: 'b'.repeat(64) };
      await page.reload();
      await page.tap('#linuxSetup');
      ok(await page.isVisible('#archive') && await page.getAttribute('#archive', 'href') === root + 'billionaire-kart-linux-x64.tar.gz',
        'Deck gets only the x64 folder from the promoted release');
      for (const [width, height] of [[390, 844], [844, 390], [1280, 800]]) {
        await page.setViewportSize({ width, height });
        ok(await page.evaluate(async () => {
          await document.fonts.ready;
          const box = selector => document.querySelector(selector).getBoundingClientRect();
          const stage = box('.stage'), guide = box('#linuxGuide');
          const linux = box('#linuxSetup'), web = box('#primary');
          const steps = [...document.querySelectorAll('#linuxGuide ol > li')].map(li => li.getBoundingClientRect());
          const across = steps.every((r, i) => r.top === steps[0].top && (!i || r.left >= steps[i - 1].right));
          const down = steps.every((r, i) => r.left === steps[0].left && (!i || r.top >= steps[i - 1].bottom));
          return steps.length === 4 && (innerWidth >= 1280 ? across : down) &&
            Math.abs(stage.left - guide.left) < 1 && Math.abs(stage.right - guide.right) < 1 &&
            guide.height > 0 && Math.abs(linux.top - web.top) < 2 && linux.right <= web.left &&
            Math.min(linux.height, web.height) >= 44 && document.documentElement.scrollWidth <= innerWidth;
        }), `${width}px: Deck steps follow a single axis, with paired actions and a page-width guide`);
      }
      await page.tap('#primary');
      ok(await page.isHidden('#archive') && await page.isVisible('#guide'), 'switching to Chrome hides Linux steps');
      await page.tap('#linuxSetup');
      release = null;
      const refresh = page.waitForResponse(channel);
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
      await refresh;
      ok(await page.isHidden('#linuxSetup') && await page.isHidden('#archive') &&
        !await page.getAttribute('#archive', 'href') && await page.isVisible('#primary') && !errors.length,
        'returning to a withdrawn release removes the download and keeps web installation');
    } finally { await ctx.close(); }
  }

  // Stand in for each platform owner's page even before the guide is public.
  // Decode the rendered code, including the browser's scaling and quiet zone.
  for (const id of ['ios', 'android']) {
    const guide = '/download/' + id + '/';
    const ctx = await browser.newContext({ userAgent: mac, serviceWorkers: 'block' });
    try {
      const page = await ctx.newPage();
      await page.route(base + guide + '**', r => r.fulfill({ contentType: 'text/html',
        body: withMobileQr('<body><main><div class="actions"><a href="/play">Play</a></div></main></body>') }));
      await page.goto(base + guide + '?ref=private#private');
      await page.addScriptTag({ path: join(REPO, 'vendor/jsqr/jsQR.js') });
      const code = await page.locator('.mobile-qr .code svg').screenshot();
      const decoded = await page.evaluate(async png => {
        const image = new Image(); image.src = 'data:image/png;base64,' + png; await image.decode();
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
        canvas.width = image.width; canvas.height = image.height; ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, image.width, image.height);
        return window.jsQR(pixels.data, pixels.width, pixels.height)?.data;
      }, code.toString('base64'));
      ok(decoded === 'https://billionaire-kart.okgodoit.com' + guide, id + ' QR opens only that guide without the computer’s parameters');
      await page.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 }));
      await page.reload();
      ok(!await page.locator('.mobile-qr').count() && await page.locator('.actions a').isVisible(), 'desktop-mode iPad keeps Play and skips the QR');
    } finally { await ctx.close(); }
  }

  /* ---------- straight on to the game ---------- */
  const inGame = page => page.waitForFunction(() => location.pathname === '/play' && !!window.BK?.app?.menus?.screen, null, { timeout: 90000 }).then(() => true, () => false);
  api = { '/healthz': { ok: true, protocol: 1, minProtocol: 1 }, ...EMPTY };
  for (const [what, path, more] of [
    ['a game put on an iPhone Home Screen before this page existed', '/', { standalone: true, ua: IPHONE, touch: true, size: [844, 390] }],
    ['one put there since', '/?app=1', { standalone: true, ua: IPHONE, touch: true, size: [844, 390] }],
    ['progress arriving from the old address', '/#moved=' + Buffer.from(JSON.stringify({ 'billionaire-kart-v2': JSON.stringify({ stats: { races: 7 } }) })).toString('base64url')],
    ['an invitation', '/?room=BCDF'], ['a challenge', '/?c=Abcdefghij12'],
    ['an invitation with an old course attached', '/play?room=BCDF&race=apple-park&quick=1'],
    ['an invitation with a driver attached', '/play?room=BCDF&race=apple-park&racer=cook&quick=1'],
  ]) {
    const { ctx, page, errors } = await open(path, more);
    const title = () => page.evaluate(() => document.title);
    const there = await page.waitForFunction(() => !!window.BK?.app?.menus?.screen, null, { timeout: 90000 }).then(() => true, () => false);
    ok(there && await title() === 'Billionaire Kart', `${what} opens the game${errors.length ? ': ' + errors[0] : ''}`);
    if (what.startsWith('progress')) ok(await page.evaluate(() => BK.app.save.data.stats.races === 7 && !location.hash), 'and the progress came along');
    if (what.startsWith('an invitation')) ok(/BCDF/.test(await page.evaluate(() => document.querySelector('.press')?.textContent || '')), 'and the room is waiting on the title');
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/t/davos/', { init: () => {
      Object.defineProperty(window, 'launchQueue', { value: { setConsumer(fn) { window.launch = fn; } } });
    } });
    const ready = await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'racers' && BK.app.flow.track === 'davos', null, { timeout: 90000 }).then(() => true, () => false);
    ok(ready, 'sharing a track opens the driver picker on that course');
    await page.evaluate(() => window.launch({ targetURL: location.origin + '/play?race=apple-park&racer=cook&quick=1' }));
    await page.waitForFunction(() => BK.app.flow.track === 'apple-park');
    ok(await page.evaluate(() => !BK.app.flow.quick && BK.app.menus.screen?.spec.name === 'racers' &&
      document.querySelector('.racer-tile.sel span')?.textContent === 'Cook'),
      'a returning installed web app opens the picker with the requested course and driver');
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/play?race=davos&racer=trump');
    await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'racers', null, { timeout: 90000 }).catch(() => {});
    const at = await page.evaluate(() => ({ sel: document.querySelector('.racer-tile.sel span')?.textContent, track: BK.app.flow.track, query: location.search }));
    ok(at.sel === 'Trump' && at.track === 'davos' && !at.query, 'a racer and a track chosen on the page are chosen in the game');
    await page.evaluate(() => document.querySelector('.r-go').click());
    ok(await page.waitForFunction(() => BK.app.session && !BK.app.attract && BK.app.session.config.trackId === 'davos', null, { timeout: 60000 }).then(() => true, () => false), 'and the race is on that track');
    await ctx.close();
  }

  /* ---------- offline: the Home Screen game, installed before, opened on a plane ---------- */
  {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, userAgent: IPHONE });
    ctx.setDefaultNavigationTimeout(120000);   // a runner with no GPU can take over 30 s to leave a page with the game running
    const first = await ctx.newPage();
    await first.goto(base + '/play', { waitUntil: 'load' });
    await first.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 120000 });
    await first.close(); down = true;
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { configurable: true, value: true }));
    const page = await ctx.newPage();
    await page.goto(base + '/').catch(() => {});
    ok(await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'title', null, { timeout: 90000 }).then(() => true, () => false), 'with no connection, a Home Screen game still opens');
    down = false; await ctx.close();
    // and when this page was the last thing kept for that address
    const again = await browser.newContext({ viewport: { width: 844, height: 390 }, userAgent: IPHONE }), a = await again.newPage();
    again.setDefaultNavigationTimeout(120000);
    await a.goto(base + '/play', { waitUntil: 'load' }); await a.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 120000 });
    await a.goto(base + '/', { waitUntil: 'load' }); await a.close(); down = true;
    await again.addInitScript(() => Object.defineProperty(navigator, 'standalone', { configurable: true, value: true }));
    const b = await again.newPage();
    await b.goto(base + '/').catch(() => {});
    ok(await inGame(b), 'the same after this page had been visited');
    down = false; await again.close();
  }
  ok(!missing.size, `nothing asked for was missing${missing.size ? ': ' + [...missing].join(', ') : ''}`);
} catch (e) { fails++; console.error('FAIL ' + e.stack); }
finally { await browser.close(); server.close(); }
console.log(fails ? `home-check: ${fails} failure(s)` : 'home-check: ok');
process.exit(fails ? 1 : 0);
