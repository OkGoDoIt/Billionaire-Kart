#!/usr/bin/env node
/* The web side of the native apps (src/platform/), checked against a fake app. Each case loads the real game in
   Chromium; where a case has an app, a stand-in window.BKShell is injected before any page script runs (as the
   iPhone, Android, and desktop apps do) that records every message the page posts and keeps its own copy of the save
   with the apps' compare-and-set rule: a write lands if its `base` is the app's current stamp for the key, or if the
   app does not have the key at all; otherwise the app answers with its own copy as a 'store.changed' conflict.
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
     - the bundled copy says so in app.hello;
     - haptics (W5): a touch player's scripted race sends haptic.play for the count, go, a hit, a boost, a wall, and the
       finish, never more than 30 a second, none with Vibration off and none in the title's attract race, and pausing
       sends haptic.stop; controllers
       the app maps (pads.changed) rumble through pad.rumble with the mapped slot and the game's numbers; without an app
       vibrationActuator gets exactly the calls it got before W5 (a recorded sequence);
     - a TV remote (form 'tv', keys as an Android WebView delivers them: key 'Enter' / 'ArrowDown' … with no code)
       starts the game from the title, moves through the main menu, opens and leaves Options, starts a race, and
       Play/Pause pauses and resumes it (and does nothing on a menu); the remote joins no one; a race hint never names
       a key there: the remote's buttons with the remote alone, the controller's with one connected. With the remote
       alone the kart accelerates by itself, Down brakes, Left steers, and Back pauses; a controller turns that off.
     - links (W3): a room link through link.open lands on the online join flow with its code (from a menu at once, from
       the title); a track link opens Quick Race's racer select on that track; a #moved= link opens
       "Bring in your progress?", whose Bring it in merges (counts, the save, the app's copy, ghosts) and whose Not now
       changes nothing; a damaged link, or one with nothing to bring, shows nothing; the launch link is taken once, and
       a link sent during boot is kept; a link during a race waits for the race to end; one held through a Quick Race
       waits on its results until the player leaves them; one held through a cup race leaves the cup and its results
       alone, and a room taken mid-race (openRoomLink, as the installed game's claim does) waits with it; a progress
       link held with another is kept apart and asked first; a link while the player is in an online room waits until
       they leave it, and a link to that same room does nothing; ?go=online opens the online hub;
     - lifecycle: the app's back event walks back through the menus and pauses a race; its pause event pauses a race;
     - the copy on the device (every app's page): Online shows when the server answers, at the app's address for it; an
       older player cookie becomes its token; room links and QR codes name the public site; a challenge link with no
       server says so; told it is out of date, it gets the update with its progress shown and carries on to what was
       asked for, and "failed", "store", and an app without 'updates' each say one clear thing;
     - device.info: never asked of an app without 'deviceInfo'; an app that never answers it, or sends a device.changed
       the page has no words for, changes nothing for the player;
     - the App Store's edition: a launch makes no player and leaves no note that the device has the game, one switch in
       Options turns statistics off and on, its two pages open outside the game, and a friends' room takes and shows typed
       names as everywhere else, while a public room shows none;
     - the loading screen reveals Main in a phone, tablet, or desktop app, even while the demo is being built;
       browsers, TVs, controllers, and challenges keep their prompts; an app's sound starts without a tap;
     - motion: an app with 'motionGranted' shows no flick card, gets flicks (and tilt to steer, if it is on) when the app
       says it may ask ('motion.ask') or else at the first tap, and leaves Automatic alone; a browser keeps its card;
     - Controller and Keyboard (Options, How to play) come and go with the thing itself, in a browser too;
     - orientation, chrome, and keepAwake notices at race start and end when the app offers them; none without;
     - P.state does no JSON work when handed the object it was handed last;
     - app-only rows and buttons (W4b): Quit only with 'quit' (app.quit); Full screen follows window.changed and sends
       window.setMode; Vibration only where it does something (a browser: only a controller that rumbles) and Off
       silences the device and the controllers (an app tablet without 'haptics' gets none for its own vibration); Play
       on TV setup before connection, display changes, handset steering, and gamepad fallback; Share sends
       share.open with just the link or the offline picture (shared, cancelled, failed); Save picture sends media.saveImage
       ("Saved to Photos" on iOS, "Picture saved" on Android, "Not saved"); a TV has no touch controls, assist, touch
       rows, or Share, and its room name changes with a button; ui.textInput only on a controller's confirm, never on focus, and
       a TV app that answers it gives the name (cut, saved, and sent), or changes nothing; a desktop app hides the
       pointer while racing.
     - the menu bar of a Mac app: which items each screen offers, and that each does what its button does;
     - achievements, the Time Trial board, and app.state (W6): without an app a finished race adds no stats keys; with
       an app that offers services and says the player is signed in, a prepared save earns exactly its rows at boot,
       stored as numeric stats keys (ach:<id>) that survive a reload, another copy on the app's save, and a merge with
       an older copy of the game (tools/save-fixture.mjs); each unlock is sent once per page load, progress for the
       counting rows; nothing is sent signed out (until services.changed signs in), without services, in the attract
       race, or on an autopilot; scripted races unlock the race rows through the karts' and the race's own events,
       racers finished with are counted (racer:<id>); only a new 150cc Time Trial best above its track's floor is
       submitted, in milliseconds; online results earn going_public and unicorn_status; app.state carries mode and room.
   Usage: node tools/platform-check.mjs [--root dir] [--only w6|device|motion|motors|menubar|away|title|rooms|nearby|words|navigation|w4b|tv|remote|ghosts] */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';
import gamecenterCases from './platform-cases/gamecenter.mjs';
import { takeSlot } from './slot.mjs';

await takeSlot('platform check');
const args = process.argv.slice(2);
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;   // --only w6: the W6 cases alone; --only device: the copy on the device and Online; --only menubar: a Mac app's menu bar; --only name: the name in a friends' room; --only rooms: playing together (tools/platform-cases/rooms.mjs); --only pick: the track pick and the rules; --only away: leaving the game for another app and coming back; --only couch: playing on one screen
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

const browser = await launchBrowser({ draw: false });

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); };
const KEY = 'billionaire-kart-v2', GHOST = KEY + ':ghost:davos:100';
const save = (o = {}) => JSON.stringify(o);
const pack = obj => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
const GHOST2 = KEY + ':ghost:mars-colony:100';
const RUN = [0, 0, 0, 0, 1, 0, 1, 0.1];   // two samples of a ghost's run (src/core/ghost.js)

/** The stand-in app, injected into the game page only. */
function fakeShell(cfg) {
  if (location.pathname !== '/') return;
  const posts = window.__posts = [];
  const kept = window.__native = JSON.parse(JSON.stringify(cfg.native || cfg.save || {}));
  let sink = null; const queue = [];
  // events the app sends while the page is still booting (before anything in the game listens for them)
  for (const e of cfg.early || []) queue.push(JSON.stringify({ v: 1, ev: e.ev, data: { ...e.data, url: e.data.url && location.origin + e.data.url } }));
  const deliver = window.__deliver = m => { const s = JSON.stringify(m); if (sink) setTimeout(() => sink(s), 0); else queue.push(s); };
  window.BKShell = {
    v: 1, platform: cfg.platform || 'ios', os: cfg.os || 'ios', form: cfg.form || 'phone', store: cfg.store || 'dev', shellVersion: '1.0.0', shellBuild: '7',
    caps: cfg.caps || ['store', 'live', 'links'], mode: cfg.mode || 'live', liveOrigin: cfg.site || location.origin, player: cfg.player,
    bundledBuild: '0'.repeat(40), kept: cfg.kept, otherAudio: cfg.otherAudio, launchUrl: cfg.launchUrl ? (cfg.site || location.origin) + cfg.launchUrl : null, save: cfg.save || {}, insets: cfg.insets, ...cfg.more,
    post(text) {
      const m = JSON.parse(text); m.t = performance.now(); posts.push(m);
      if (m.cmd === 'app.ready') {
        const app = window.BK.app;
        window.__titleSound = !!app.audio.ctx;
        // Other cases drive the title by hand. Keep it here, including on reload, before Playwright gets control.
        if (!cfg.passes) app.titled = true;
        else {
          if (cfg.pads) deliver({ v: 1, ev: 'pads.changed', data: { pads: cfg.pads } });
          // Sample the very first screen uncovered by the loading fade, even on a slow test runner.
          const boot = document.getElementById('boot');
          const observe = new MutationObserver(() => {
            if (!boot.classList.contains('out')) return;
            observe.disconnect();
            window.__reveal = { screen: app.menus.screen?.spec.name, wipe: app.wipe.active };
          });
          observe.observe(boot, { attributes: true, attributeFilter: ['class'] });
        }
      }
      if (m.cmd === 'store.set') {
        const a = m.args, cur = kept[a.key];
        if (!cur || a.base === cur.at) kept[a.key] = { v: a.value, at: a.at };
        else deliver({ v: 1, ev: 'store.changed', data: { key: a.key, value: cur.v, at: cur.at, source: 'conflict' } });
      } else if (Number.isInteger(m.id) && cfg.hold?.includes(m.cmd)) {
        window.__answer = (cmd, value) => deliver({ v: 1, re: m.id, ok: true, value });
      } else if (Number.isInteger(m.id)) {
        // a request the case set an answer for (window.__replies, or cfg.replies): { ok: true, value } or { ok: false, error }
        const r = (window.__replies || cfg.replies || {})[m.cmd];
        deliver(r ? { v: 1, re: m.id, ...r } : { v: 1, re: m.id, ok: false, error: { code: 'unsupported', message: 'fake app' } });
      }
    },
    listen(fn) { sink = fn; while (queue.length) fn(queue.shift()); },
  };
}

// controllers the case can plug in and out: window.__padList, each with a vibrationActuator that logs
const pads = n => {
  const log = window.__rumbleLog = [];
  const pad = i => ({ index: i, id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    vibrationActuator: { playEffect: (t, fx) => { log.push(['play', i, fx.duration]); return Promise.resolve(); }, reset: () => Promise.resolve() } });
  window.__padList = Array.from({ length: n }, (_, i) => pad(i));
  window.__plug = on => { window.__padList = on ? [pad(0)] : []; const e = new Event(on ? 'gamepadconnected' : 'gamepaddisconnected'); e.gamepad = { index: 0 }; dispatchEvent(e); };
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => window.__padList });
};

/** A fresh browser profile with `local` in this origin's storage, then the game with (or without) an app. */
async function open({ shell = null, local = {}, query = '', phone = false, viewport, fill = false, noMerge = false, init = null, initArg, route = null, quiet = false, passes = false, first = passes ? ['title', 'main'] : ['title'] } = {}) {
  const ctx = await browser.newContext(phone
    ? { viewport: viewport ?? { width: 844, height: 390 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }
    : { viewport: viewport ?? { width: 1280, height: 720 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }));
  if (route) await route(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  // (this test server has no race server, so a page that looks for one, as the copy on a device does, gets 404s)
  // this server has no relay for phone controllers: the pairing screen asks for it if a case stays there long enough
  page.on('console', m => { if (m.type() === 'error' && !quiet && !/\/ws\/pad' failed/.test(m.text()) && !/favicon\.ico$|\/version\.txt$|\/healthz$|\/api\/(session|nearby|shares|app|handoff\/claim|tally)$/.test(m.location()?.url || '')) errors.push('console: ' + m.text() + ' ' + (m.location()?.url || '')); });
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
  if (shell) await ctx.addInitScript(fakeShell, { ...shell, passes });
  if (init) await ctx.addInitScript(init, initArg);
  if (noMerge) await ctx.addInitScript(() => Object.defineProperty(window, 'BKSaveMerge', { configurable: true, get: () => undefined, set: () => {} }));
  await page.goto(base + query, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(names => names.includes(window.BK?.app?.menus?.screen?.spec.name), first, { timeout: 120000 });
  return { ctx, page, errors };
}
/* Give the page `ms` of time and, in it, the frames that 25 a second would draw (12 at most): a machine without a GPU may
   draw three a second, and gets as far here as any other. */
const wait = (page, ms, frames = Math.min(12, Math.ceil(ms / 40))) => Promise.all([page.waitForTimeout(ms),
  page.evaluate(n => Promise.race([new Promise(r => setTimeout(r, 20000)), (async () => { while (n-- > 0) await new Promise(r => requestAnimationFrame(r)); })()]), frames).catch(() => {})]);   // (a page on its way out of a reload has no frames to give)
const posts = page => page.evaluate(() => window.__posts || []);
const sets = (list, key) => list.filter(m => m.cmd === 'store.set' && m.args.key === key);
const stamps = page => page.evaluate(() => JSON.parse(localStorage.getItem('bk-store-at') || '{}'));
const stored = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), key);
const native = (page, key) => page.evaluate(k => { const e = window.__native[k]; return e ? { at: e.at, data: JSON.parse(e.v) } : null; }, key);
const toMain = async page => {
  await wait(page, 600);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.BK.app.menus.screen?.spec.name === 'main', null, { timeout: 20000 });
};
const clean = async (c, label) => { ok(!c.errors.length, `${label}: no page errors${c.errors.length ? ' (' + c.errors.join(' | ') + ')' : ''}`); await c.ctx.close(); };

/* A case that starts a race by itself first sets motionNeedsTap to false: on an iPhone the game asks about flick tricks
   before the first race, and whether a stand-in iPhone needs asking depends on the browser build. */

/** Race on to the finish: one lap, every local kart on the autopilot. */
const finish = page => page.evaluate(async () => { const { AIDriver } = await import('/src/race/ai.js'); const { makeRng } = await import('/src/core/util.js'); const s = BK.session; s.race.laps = 1; s.autopilots = s.race.players.map(k => new AIDriver(k, 'hard', makeRng(5))); });
const racing = page => page.waitForFunction(() => BK.app.session && !BK.app.attract && BK.app.session.phase === 'racing' && !BK.app.menus.visible, null, { timeout: 180000 }).catch(() => {});

/* ---------- W6: achievements, the Time Trial board, and app.state (architecture 7) ---------- */
const SVC = ['store', 'live', 'links', 'services', 'services.achievements', 'services.leaderboards'];
const SIGNED_IN = { 'services.status': { ok: true, value: { kind: 'gamecenter', signedIn: true, alias: 'Tester' } } };
const SIGNED_OUT = { 'services.status': { ok: true, value: { kind: 'gamecenter', signedIn: false } } };
const unlocks = async page => (await posts(page)).filter(m => m.cmd === 'achievement.unlock').map(m => m.args.id);
const achKeys = d => Object.keys(d?.stats || {}).filter(k => k.startsWith('ach:')).map(k => k.slice(4)).sort();
const extraKeys = d => Object.keys(d?.stats || {}).filter(k => /^(ach|racer):/.test(k));
const sameSet = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
const svcPosts = async page => (await posts(page)).filter(m => /^(achievement|leaderboard)\./.test(m.cmd));
/** Race on to the results: one lap, the player's kart(s) on the autopilot (the session itself is not an autopilot run). */
const toResults = async (page, timeout = 240000) => {
  await page.waitForFunction(() => ['results', 'cupResults'].includes(BK.app.menus.screen?.spec.name), null, { timeout }).catch(() => {});
  await wait(page, 400);
};
/* A save that has earned some things already: first_race (recorded long ago), first_win, races_100, takeovers_100, and
   cup_seed (rank 1 at 100cc); not cup_unicorn (second), wins_25, or anything else. three_stars was recorded when a cup at
   any class was enough: its rule asks for 150cc now, and whoever has it keeps it. */
const PREP = { stats: { races: 120, wins: 3, coins: 500, hitsGiven: 100, hitsTaken: 40, 'ach:first_race': 1700000000000, 'ach:three_stars': 1700000000000, 'racer:elon': 2 },
  trophies: { 'seed:100': { rank: 1, points: 60, stars: 3 }, 'unicorn:150': { rank: 2, points: 40, stars: 0 } }, best: { 'davos:tt:150': { race: 95, lap: 30, racer: 'elon' } } };
const PREP_EARNED = ['first_race', 'first_win', 'races_100', 'takeovers_100', 'cup_seed', 'three_stars'];

// the first title: on by itself where nobody has to say which controller is theirs, with the sound already on
async function titleCases() {
  // Hold back the title race to model a cold iPhone shader cache. The player can leave for racer select
  // without waiting, and the old race must not paint over the showroom when it finally completes.
  for (const [platform, hold] of [['ios', 'prepareTitle'], ['android', 'warmScene']]) {
    const c = await open({ shell: { mode: 'bundled', platform, os: platform }, phone: true, passes: true, initArg: hold, init: hold => {
      sessionStorage.setItem('bk-next-track', 'capitol-hill');
      Object.defineProperty(window, 'BK', { configurable: true, set(value) {
        Object.defineProperty(window, 'BK', { configurable: true, writable: true, value });
        const warm = value.gfx[hold].bind(value.gfx);
        value.gfx[hold] = async (...args) => {
          const done = hold === 'prepareTitle' && warm(...args);
          await new Promise(resolve => { window.releaseDemo = resolve; });
          value.gfx[hold] = warm;
          return done || warm(...args);
        };
      } });
    } });
    const { page } = c;
    await page.waitForFunction(() => window.releaseDemo && !document.getElementById('boot'));
    ok(await page.evaluate(() => window.__reveal?.screen === 'main' && !__reveal.wipe && BK.app.staging &&
      BK.gfx.cover?.naturalWidth > 0 && BK.gfx.cover.currentSrc.endsWith('/bridge-wide.webp')),
      platform + ' opens directly onto the menu over the same bridge artwork while shaders are pending');
    if (hold === 'prepareTitle') ok(await page.evaluate(() => !BK.session && window.__posts.some(m => m.cmd === 'app.ready')), 'iPhone is ready before the demo race is constructed');
    await page.setViewportSize({ width: 402, height: 874 });
    await page.waitForFunction(() => BK.gfx.stage.clientHeight === 874 && BK.gfx.cover?.clientHeight === 874 &&
      BK.gfx.cover.currentSrc.endsWith('/bridge-portrait.webp') && BK.gfx.cover.naturalWidth > 0);
    await page.getByRole('button', { name: /Time Trial/ }).tap();
    await page.waitForFunction(() => BK.app.showroom && !BK.gfx.cover);
    await page.evaluate(() => window.releaseDemo());
    await wait(page, 300);
    ok(await page.evaluate(() => !BK.app.session && BK.app.menus.screen.spec.name === 'racers' && !BK.gfx.cover), 'leaving the menu cancels the unfinished demo');
    await clean(c, platform + ' cold title');
  }
  // A phone finishes shaders in the order they were sent, and the first question about a new one waits for all of those.
  // Model it, and count how many of the demo's are ahead of a tap on the menu: they held one up for nine seconds.
  {
    const c = await open({ shell: { mode: 'bundled', platform: 'ios' }, phone: true, passes: true, init: () => {
      sessionStorage.setItem('bk-next-track', 'singularity-speedway');
      const G = WebGL2RenderingContext.prototype, link = G.linkProgram, ask = G.getProgramParameter, due = new Map(), DONE = 0x91B1;   // (COMPLETION_STATUS_KHR)
      let free = 0;
      const S = window.__shaders = { sent: 0, most: 0, ahead: () => [...due.values()].filter(t => t > performance.now()).length };
      G.linkProgram = function (p) { free = Math.max(free, performance.now()) + 40; due.set(p, free); if (S.warming) { S.sent++; S.most = Math.max(S.most, S.ahead()); } return link.call(this, p); };
      G.getProgramParameter = function (p, what) { return what === DONE && performance.now() < due.get(p) ? false : ask.call(this, p, what); };
      Object.defineProperty(window, 'BK', { configurable: true, set(value) {
        Object.defineProperty(window, 'BK', { configurable: true, writable: true, value });
        const warm = value.gfx.warmScene.bind(value.gfx);
        value.gfx.warmScene = async (...args) => { S.warming = true; try { await warm(...args); } finally { S.warming = false; } };
      } });
    } });
    const { page } = c;
    await page.waitForFunction(() => __shaders.sent >= 8 && BK.app.menus.screen?.spec.name === 'main', null, { polling: 5, timeout: 60000 });
    const ahead = await page.evaluate(() => { const n = __shaders.ahead(); [...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Time Trial')).click(); return n; });
    await page.waitForFunction(() => BK.app.showroom);
    const { most, sent } = await page.evaluate(() => __shaders);
    // four, and those of the one mesh that was sent last
    ok(ahead <= 8 && most <= 8, `a tap on the menu waits for a few of the demo's shaders, never all of them: ${ahead} ahead of it, ${most} at most, ${sent} sent`);
    await clean(c, 'menu over a cold demo');
  }
  // Stop a real Bliss Hills build after it has registered the sky restore hook,
  // before it has made any karts. The menu and the native lifecycle stay live.
  {
    const c = await open({ shell: { mode: 'bundled', platform: 'ios' }, phone: true, passes: true, init: () => {
      sessionStorage.setItem('bk-next-track', 'bliss-hills');
      Object.defineProperty(window, 'BK', { configurable: true, set(value) {
        Object.defineProperty(window, 'BK', { configurable: true, writable: true, value });
        const app = value.app, attract = app._attractRace.bind(app);
        app._attractRace = (...args) => {
          app._attractRace = attract;
          const session = attract(...args), view = session.view;
          const build = view.buildDemo.bind(view);
          view.buildDemo = pause => build(() => {
            if (!view.sky.uniforms.uDomeOn.value) return pause();
            window.partial = view;
            return new Promise(resolve => { window.resumeBuild = resolve; });
          });
          return session;
        };
      } });
    } });
    const { page } = c;
    await page.waitForFunction(() => window.partial && BK.app.menus.screen?.spec.name === 'main');
    await page.evaluate(() => {
      for (const ev of ['app.pause', 'app.resume']) window.__deliver({ v: 1, ev, data: { reason: 'background' } });
    });
    await page.getByRole('button', { name: /Time Trial/ }).tap();
    await page.waitForFunction(() => BK.app.showroom && !BK.gfx.cover);
    await page.evaluate(() => { window.resumeBuild(); });
    await wait(page, 300);
    ok(await page.evaluate(() => partial.disposed && !partial.root.parent && !partial.karts.length &&
      !BK.session && !BK.app.staging && !BK.gfx.restoreHooks.size && BK.app.menus.screen.spec.name === 'racers'),
      'Bliss Hills: leaving mid-decoration releases the partial demo without finishing the grid');
    // Reuse the cached course with the same grid. Release the abandoned view
    // before comparing two fully drawn scenes, including the dome textures.
    const builds = await page.evaluate(async () => {
      const { app, gfx } = BK, grid = partial.race.karts.map(k => k.racer.id), samples = [];
      window.partial = null;
      for (let i = 0; i < 3; i++) {
        const session = await app.toTitle(grid, 'bliss-hills');
        await new Promise(requestAnimationFrame);
        samples.push({ ...gfx.renderer.info.memory, hooks: gfx.restoreHooks.size,
          scenes: gfx.scene.children.filter(o => o.name === 'race').length, karts: session.view.karts.length,
          colliders: session.race.track.colliderCount });
      }
      return samples;
    });
    const [, a, b] = builds;
    ok(builds.every(s => s.scenes === 1 && s.hooks === 1 && s.karts === 8 && s.colliders === a.colliders) &&
      b.textures <= a.textures && b.geometries <= a.geometries, 'Bliss Hills: rebuilding the same grid stays flat: ' + JSON.stringify(builds));
    await clean(c, 'iPhone interrupted demo');
  }
  // A Store launch cannot promote Cupertino Circuit, even with an old track hint or saved Time Trial.
  {
    const c = await open({ shell: { mode: 'bundled', form: 'phone' }, phone: true, passes: true,
      route: async ctx => {
        await ctx.route('**/src/core/edition.js', r => r.fulfill({ contentType: 'text/javascript', body: "export default 'store';" }));
        await ctx.route('**/src/ui/install.js', r => r.fulfill({ contentType: 'text/javascript', path: fileURLToPath(new URL('../editions/store/files/src/ui/install.js', import.meta.url)) }));
      },
      init: () => sessionStorage.setItem('bk-next-track', 'apple-park') });
    const { page } = c;
    await page.waitForFunction(() => BK.app.attract && !BK.app.staging && !document.getElementById('boot') && BK.app.menus.screen?.spec.name === 'main', null, { timeout: 60000 });
    const tracks = await page.evaluate(async () => {
      const a = BK.app, first = a.session.config.trackId;
      const { TRACKS, loadTrack } = await import('/src/content/tracks.js');
      await Promise.all(TRACKS.map(t => loadTrack(t.id)));
      // The last track in the full rotation is Cupertino Circuit.
      a.rng = () => 0.999999;
      const next = (await a._attract()).config.trackId;
      a.motionNeedsTap = false;
      a.save.data.last.trialTrack = 'apple-park';
      const shortcut = a.shortcuts().track;
      a.flow = { mode: 'timetrial', players: 1, devices: ['any'], racers: ['elon'], cc: 150 };
      a.menus.open('tracks');
      return { first, next, shortcut };
    });
    ok(tracks.first !== 'apple-park' && tracks.next !== 'apple-park' && !tracks.shortcut, 'the Store keeps Cupertino Circuit out of launch, demo rotation, and suggested trials');
    await page.getByRole('button', { name: /Apple Park|Cupertino Circuit/ }).tap();
    await page.waitForFunction(() => !BK.app.attract && BK.session && !BK.app.staging, null, { timeout: 60000 });
    ok(await page.evaluate(() => BK.session.config.trackId === 'apple-park'), 'Cupertino Circuit remains playable from the track picker');
    await clean(c, 'Store track choices');
  }
  // The installation check can finish before the browser routes a link to its destination.
  {
    const c = await open({ phone: true, query: '?install=ios&go=options', first: ['options'] });
    await c.page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 60000 });
    ok(!await c.page.$('.install-overlay'), 'a browser shortcut opens Options without the title’s installation sheet');
    await c.page.keyboard.press('Escape');
    await c.page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main');
    await clean(c, 'phone browser shortcut');
  }
  const pads = [{ slot: 0, name: 'Xbox Wireless Controller', vendor: null, product: null, rumble: true, family: 'xb' }];
  const connected = { ev: 'pads.changed', data: { pads } };
  for (const [label, shell, phone, on, words] of [
    ['a phone app', { form: 'phone' }, true, true], ['a tablet app', { form: 'tablet', os: 'ipados' }, true, true], ['a desktop app', { form: 'desktop', platform: 'desktop', os: 'macos' }, false, true],
    ['a TV app', { form: 'tv', platform: 'android', os: 'android' }, true, false, 'Press any button'], ['a Steam Deck', { form: 'handheld', platform: 'desktop', os: 'linux' }, false, false, 'Press any button'],
    ['a phone app with a controller already connected', { form: 'phone', caps: ['store', 'padRumble'], early: [connected] }, true, false, 'Tap to start'],
    ['a phone app with a controller connecting at app.ready', { form: 'phone', caps: ['store', 'padRumble'], pads }, true, false, 'Tap to start'],
    ['a desktop app after an early disconnect', { form: 'desktop', platform: 'desktop', os: 'windows', early: [connected, { ev: 'pads.changed', data: { pads: [] } }] }, false, true],
    ['a phone app opened by a challenge', { form: 'phone', mode: 'bundled', caps: ['store', 'links'], launchUrl: '/?c=abcdefghij' }, true, false, 'Tap to race'],
    ['a challenge delivered during boot', { form: 'phone', mode: 'bundled', early: [{ ev: 'link.open', data: { url: '/?c=abcdefghij', source: 'scheme' } }] }, true, false, 'Tap to race'],
    ['a phone browser', null, true, false, 'Tap to start'],
  ]) {
    // A queued link waits for the server through the reveal. A launch link gets its result only after the first tap.
    const queued = shell?.early?.some(e => e.ev === 'link.open');
    let answer;
    const pending = (queued || shell?.launchUrl) && new Promise(resolve => { answer = resolve; });
    const route = shell?.launchUrl || queued ? async ctx => {
      await ctx.route('**/healthz', async r => {
        if (queued) await pending;
        await r.fulfill({ json: { ok: true, protocol: 1, minProtocol: 1 } });
      });
      await ctx.route('**/api/shares/abcdefghij', async r => {
        if (shell.launchUrl) await pending;
        await r.fulfill({ json: { id: 'abcdefghij', mode: 'trial', racer: 'elon', track: 'datacenter-dash', cc: 150, timeMs: 90000 } });
      });
    } : null;
    const c = await open({ shell, phone, route, passes: true });
    if (queued) {
      await c.page.waitForFunction(() => window.__reveal);
      answer();
    }
    await c.page.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 60000 });
    const sound = await c.page.evaluate(() => !!BK.app.audio.ctx);
    if (shell) {
      const reveal = await c.page.evaluate(() => window.__reveal);
      ok(reveal?.screen === (on ? 'main' : 'title') && !reveal.wipe, `${label} reveals the right screen without a checker wipe: ${JSON.stringify(reveal)}`);
      ok(await c.page.evaluate(() => window.__titleSound), `sound in ${label} is ready when the app opens`);
    }
    if (shell?.launchUrl) await c.page.locator('.challenge').waitFor();
    else await wait(c.page, 2800);
    const at = await c.page.evaluate(() => ({ screen: BK.app.menus.screen?.spec.name, press: document.querySelector('.press')?.textContent.trim() }));
    ok(on ? at.screen === 'main' : at.screen === 'title' && at.press === words, `the title in ${label} ${on ? 'goes on to the menu by itself' : 'waits for a press'}: ${JSON.stringify(at)}`);
    ok(sound === !!shell, `sound in ${label} ${shell ? 'starts with the title' : 'waits for a tap'}`);
    if (label === 'a phone app') {   // once only: Back to the title stays there
      await c.page.waitForFunction(() => BK.app.attract && !BK.app.staging && !document.querySelector('.track-preview'), null, { timeout: 60000 });
      ok(await c.page.evaluate(() => BK.app.menus.screen.spec.name === 'main' && !BK.app.wipe.active), 'the first live demo frame leaves the menu in place');
      await c.page.evaluate(() => BK.app.menus.back()); await wait(c.page, 3000);
      ok(await c.page.evaluate(() => BK.app.menus.screen?.spec.name === 'title' && document.querySelector('.press').textContent === 'Tap to start'), 'back on the title, it waits for a tap');
    }
    if (shell?.launchUrl || queued) {
      await c.page.locator('.challenge').tap();
      if (shell.launchUrl) {
        ok(await c.page.evaluate(() => BK.app.menus.screen.spec.name === 'title'), 'an early tap waits for the challenge instead of going to Main');
        answer();
      }
      await c.page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'racers');
      ok(await c.page.evaluate(() => {
        const { challenge, mode, cc } = BK.app.flow;
        return challenge?.id === 'abcdefghij' && challenge.track === 'datacenter-dash' && challenge.time === 90 &&
          mode === 'timetrial' && cc === 150 && !new URLSearchParams(location.search).has('c');
      }), 'one tap takes the player into the offered challenge with its track, time, and class');
    }
    await clean(c, `title, ${label}`);
  }
}

/* ---------- the name in a friends' room: the keyboard, a redraw while typing, and what is remembered ---------- */
/* An iPhone's browser has no full screen. One that has it takes it at the first tap, and then keeps its size. */
const noFullScreen = () => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false });

async function nameCases() {
  const c = await open({ phone: true, init: noFullScreen });
  const { page } = c;
  // Local editing uses the same wheel offline, without requesting a player or publishing a private name.
  await toMain(page);
  await page.evaluate(async () => {
    const { rememberPublic } = await import('/src/game/local-names.js');
    const A = BK.app;
    rememberPublic(A.save, { title:6, number:89 });
    A.flow = { mode:'vs', players:2, devices:['kb1','kb2'], racers:['elon','sam'] };
    A.menus.open('localName', { seat:0 });
  });
  const plate = () => page.locator('.name-picker .piece').first().textContent();
  const click = id => page.locator('[data-id="' + id + '"]').click();
  await click('part-title');
  // Splitting animates from a smaller scale. Check the actual text after it grows back to full size.
  await page.setViewportSize({ width:390, height:844 });
  await wait(page, 300);
  await click('pair');
  const fits = () => page.locator('.plate .chip span').evaluateAll(labels => labels.length === 3 && labels.every(label => {
    const range = document.createRange();
    range.selectNodeContents(label);
    const text = range.getBoundingClientRect(), tile = label.parentElement.getBoundingClientRect();
    return text.left >= tile.left + 4 && text.right <= tile.right - 4 && Math.abs(text.left + text.right - tile.left - tile.right) < 3;
  }));
  await wait(page, 320);
  ok(await fits(), 'both words and the number keep centered side margins after the split animation');
  await click('part-last');
  await page.locator('.strip [role=option]').filter({ hasText: /^Billionaire$/ }).first().evaluate(row => row.click());
  await wait(page, 160);
  ok(await fits(), 'a long second word fits while scrolling');
  await page.setViewportSize({ width:844, height:390 });
  await wait(page, 300);
  ok(await fits(), 'the selected words fit after rotation');
  await click('title');
  await wait(page, 300);
  const point = await page.locator('[aria-selected=true]').evaluate(el => {
    const r = el.nextElementSibling.firstElementChild.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  });
  await page.touchscreen.tap(...point);
  ok(await plate() === 'Board Observer' && await page.locator('.strip').count() === 1, 'a tap selects a neighbor without leaving the wheel');
  const box = await page.locator('.strip').boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y - box.height / 3, { steps: 8 }); await page.mouse.up();
  const picked = await plate();
  ok(picked !== 'Board Observer' && await page.locator('.strip').count() === 1, 'dragging scrolls the wheel and releasing does not dismiss it');
  await click('number');
  const number = await page.locator('.number span').textContent();
  ok(number !== '#89' && await plate() === picked, 'a number roll keeps the chosen words');
  await click('save');
  ok(await page.evaluate(text => {
    const A = BK.app;
    return A.playerName(0) === text && A.playerName(1) !== text && A.save.data.racerNames.online.title === 6;
  }, picked + ' ' + number), 'Save changes only the local player and leaves their public name intact');
  const room = members => page.evaluate(async n => {
    const A = BK.app; if (!A.online) A.online = new (await import('/src/ui/online.js')).Online(A); const O = A.online; await O.css;
    O.me = { id: 'm1', rating: {} }; O.conn = { you: 'm1', ready: true, send() {}, close() {} }; O.leaving = false;
    O.route({ code: 'BCDF', public: false, host: 'm1', phase: 'lobby', rules: { mode: 'single', cc: 150, cpus: true, level: 'normal', pick: 'vote' }, members: Array.from({ length: n }, (_, i) => ({ id: 'm' + (i + 1), handle: { title: 148, number: 7135 + i }, racer: ['elon', 'sam', 'zuck'][i], connected: true, name: null })) });
  }, members);
  const look = () => page.evaluate(() => {
    const at = e => { const r = e?.getBoundingClientRect(); return r && [r.top + scrollY, r.bottom + scrollY].map(Math.round); }, f = document.querySelector('input.ol-name-in');
    return { field: at(f), row: at(document.querySelector('.ol-member.mine')), stage: at(document.getElementById('stage')), top: document.querySelector('.menu-screen').scrollTop, typing: document.activeElement === f && !!f, text: f?.value, caret: f?.selectionStart, shown: document.querySelector('.ol-name')?.textContent };
  });
  // the on-screen keyboard: less of the page can be seen, and an iPhone may have scrolled the page as well
  const keyboard = (seen, scrolled = 0) => page.evaluate(([seen, scrolled]) => {
    for (const [k, v] of [['scale', 1], ['height', seen], ['pageTop', scrolled]]) if (v == null) delete visualViewport[k]; else Object.defineProperty(visualViewport, k, { value: v, configurable: true });
    for (const e of ['resize', 'scroll']) visualViewport.dispatchEvent(new Event(e));
  }, [seen, scrolled]);
  // the screen slides in: on a slow runner it can still be on its way
  const still = async () => { let a = await look(); for (let i = 0; i < 20; i++) { await wait(page, 150); const b = await look(); if (JSON.stringify(a) === JSON.stringify(b)) break; a = b; } return a; };
  for (const [w, h, seen] of [[402, 714, 368], [375, 553, 240], [844, 390, 72], [1112, 834, 420]]) {
    await page.setViewportSize({ width: w, height: h }); await room(1); await wait(page, 300);
    const before = await still();
    await page.locator('.ol-name-btn').tap(); await keyboard(seen, 90); await wait(page, 300);
    await page.keyboard.type('Rog'); await room(3); await wait(page, 200); await page.keyboard.type('er'); await wait(page, 600);
    const on = await look(), whole = on.row[1] - on.row[0] + 16 <= seen ? on.row : on.field;
    ok(before.shown !== 'Roger' && on.typing && on.text === 'Roger' && on.caret === 5 && whole[0] >= 90 && whole[1] <= 90 + seen && on.stage[0] === 90 && on.stage[1] === 90 + h,
      `${w}×${h}, a keyboard that leaves ${seen}: the name is in view, the game keeps its size and stays with what is seen, and two friends coming in leave the text and the caret: ` + JSON.stringify(on));
    await page.keyboard.press('Enter'); await keyboard(null, null); await room(1); await wait(page, 300);
    const after = await look();
    ok(after.shown === 'Roger' && !after.typing && after.top === before.top && String(after.row) === String(before.row) && String(after.stage) === String(before.stage), `${w}×${h}: and everything is back where it was: ` + JSON.stringify([before, after]));
    if (w === 402) {
      // Reload now re-enters the last room. Wait for the join request before simulating its lobby reply.
      await page.reload();
      await page.waitForFunction(() => window.BK?.app?.online?.back && BK.app.online.pendingJoin === 'BCDF' && BK.app.menus.screen?.spec.name === 'online');
      const restored = await page.evaluate(() => BK.app.save.roomName === 'Roger');
      await room(1); await still();
      const screen = await page.evaluate(() => BK.app.menus.screen.spec.name);
      ok(restored && (await look()).shown === 'Roger', `the name is there after a reload (saved: ${restored}, screen: ${screen})`);
    }
    await page.evaluate(() => { BK.app.online.leaveRoom(); BK.app.menus.reset('main'); BK.app.save.roomName = ''; });
  }
  // In the dedicated editor the keyboard can change height without losing focus.
  // Rotate during a long edit, dismiss and reopen it, then tap Done on the shortest layout.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    const A = BK.app;
    A.flow = { mode: 'vs', privatePlay: true, players: 2, devices: ['touch', 'kb2'], racers: ['elon', 'sam'] };
    A.menus.open('privatePlayer', { id: 1 });
  });
  await page.getByRole('button', { name: 'Change name' }).tap();
  const name = 'W'.repeat(16);
  await page.keyboard.type(name); await page.keyboard.press('ArrowLeft');
  for (const [width, height, seen, top] of [[320, 568, 274, 80], [320, 568, 179, 36], [568, 320, 72, 55], [568, 320, 320, 0], [568, 320, 54, 0]]) {
    await page.setViewportSize({ width, height });
    await keyboard(seen, top);
    const state = await still();
    const controls = await page.evaluate(() => {
      const field = document.querySelector('input.ol-name-in'), done = document.querySelector('.ol-name-btn');
      const fits = el => {
        const r = el.getBoundingClientRect(), y = r.top + scrollY - visualViewport.pageTop;
        return y >= 0 && y + r.height <= visualViewport.height && r.left >= 0 && r.right <= visualViewport.width && r.height >= 44;
      };
      return field && done && fits(field) && fits(done) && parseFloat(getComputedStyle(field).fontSize) >= 16;
    });
    ok(controls && state.typing && state.text === name && state.caret === 15 && !state.top,
      `${width}×${height}, ${seen} above keyboard: field, Done, and caret stay in place: ` + JSON.stringify(state));
  }
  const clearName = page.getByRole('button', { name: 'Clear name' });
  await clearName.tap();
  const cleared = await still();
  ok(cleared.typing && cleared.text === '' && cleared.caret === 0 && !await clearName.isVisible() &&
    await page.evaluate(() => !BK.app.save.data.racerNames.private[1]), 'Clear name restores the default and keeps the keyboard and caret ready');
  await page.keyboard.type('Maya');
  await page.locator('.ol-name-btn').tap(); await keyboard(null, null);
  const returned = await still();
  ok(!returned.typing && !returned.top && await page.evaluate(value => {
    const A = BK.app;
    return A.menus.screen.spec.name === 'privatePlayer' && A.save.data.racerNames.private[1] === value && !A.save.roomName;
  }, 'Maya'), 'Done returns to player two and changes only that seat');
  await clean(c, 'the name in a room');
}

/* ---------- what was tapped is what is chosen, and stays so: the track pick and the rules ---------- */
async function pickCases() {
  // Delay the actual course module, including the title's background import.
  const c = await open({ phone: true, init: noFullScreen, route: async ctx => {
    await ctx.addInitScript(() => sessionStorage.setItem('bk-next-track', 'silicon-valley'));
    await ctx.route('**/src/tracks/davos.js', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: 'await new Promise(r => window.releaseTrack = r);\n' + await response.text() });
    });
  } });
  const { page } = c;
  // as in Safari: a tap does not give a button the focus
  await page.evaluate(() => addEventListener('mousedown', e => e.preventDefault(), true));
  const room = (o = {}, track = null, other = null) => page.evaluate(async ([o, track, other]) => {
    const A = BK.app; if (!A.online) A.online = new (await import('/src/ui/online.js')).Online(A); const O = A.online; await O.css;
    if (!window.__said) { window.__said = []; O.me = { id: 'm1', rating: {} }; O.conn = { you: 'm1', ready: true, now: () => 0, send: m => __said.push(JSON.parse(JSON.stringify(m))), close() {} }; }
    O.leaving = false;
    O.route({ code: 'BCDF', public: false, host: 'm1', phase: 'track', until: 15000, rules: { mode: 'single', cup: null, cc: 150, cpus: true, level: 'normal', pick: 'vote' }, members: ['elon', 'sam', 'zuck'].map((racer, i) => ({ id: 'm' + (i + 1), handle: { title: i, number: i }, racer, connected: true, track: [track, other, null][i] })), ...o });
  }, [o, track, other]);
  const look = () => page.evaluate(() => { const name = s => [...document.querySelectorAll(`.card.track${s}`)].map(e => e.querySelector('h2').textContent).join('+'), e = document.querySelector('.card.track.sel'), r = e?.getBoundingClientRect();
    return { sel: name('.sel'), ring: name('.focus'), seen: !r || (r.top >= 0 && r.bottom <= innerHeight + 1), line: document.querySelector('.menu-head p').textContent, sent: __said.filter(m => m.t === 'track').map(m => m.id).join() }; });
  const tap = async i => { await page.locator('.card.track').nth(i).tap(); await wait(page, 60); };
  const later = () => page.evaluate(() => { const t = BK.app.online.chosen.track; if (t) t.at -= 10000; });
  await toMain(page);
  for (const [w, h] of [[402, 714], [375, 553], [844, 330], [834, 1112]]) {
    await page.setViewportSize({ width: w, height: h }); await page.evaluate(() => { window.__said &&= (__said.length = 0, __said); }); await room(); await wait(page, 300);
    await tap(8); const one = await look(); await tap(12); const two = await look();
    ok(one.sel === 'Davos Circuit' && one.ring === one.sel && two.sel === 'Apple Park' && two.ring === two.sel && one.seen && two.seen && two.sent === 'davos,apple-park', `${w}×${h}, track pick: the card that was tapped is marked, has the ring, and is in view, and another tap changes it: ` + JSON.stringify([one, two]));
    await room({}, 'davos', 'bliss-hills'); await wait(page, 60); const stale = await look();
    ok(stale.sel === 'Apple Park' && stale.ring === 'Apple Park', `${w}×${h}, track pick: a room message from before the last tap does not bring the first pick back: ` + JSON.stringify(stale));
    await page.evaluate(() => { BK.app.online.leaveRoom(); BK.app.menus.reset('main'); });
  }
  // the clock runs, and the line under the title changes at the end: no card moves for it
  for (const [w, h] of [[402, 714], [375, 553], [844, 330]]) {
    await page.setViewportSize({ width: w, height: h }); await room({ until: 47000 }); await wait(page, 300);
    const tops = await page.evaluate(async () => { const O = BK.app.online, out = new Set(); for (let s = 47; s >= 0; s--) { O.conn.now = () => (47 - s) * 1000; BK.app.menus.screen.onRoom(O.room); out.add(Math.round(document.querySelector('.card.track').getBoundingClientRect().top)); if (s === 3) { document.querySelectorAll('.card.track')[4].click(); out.add(Math.round(document.querySelector('.card.track').getBoundingClientRect().top)); } } O.conn.now = () => 0; return [...out]; });
    ok(tops.length === 1, `${w}×${h}, track pick: no card moves while the clock runs down, nor at a pick: top ` + tops.join(', '));
    await page.evaluate(() => { BK.app.online.leaveRoom(); BK.app.menus.reset('main'); });
  }
  await page.setViewportSize({ width: 402, height: 714 });
  // The wire sends an explicit false outside private play. Public rooms
  // still need to finish the draw without the private horn and roster.
  await room({ public:true, unified:false, offer:['davos', 'bliss-hills'] }, 'davos');
  const publicWinner = await page.evaluate(() => new Promise(resolve => {
    const O = BK.app.online, screen = BK.app.menus.screen;
    screen.roulette({ ...O.room, race:{ trackId:'davos', randomPick:false } },
      () => resolve(screen.el.querySelector('.ol-won h2')?.textContent));
  }));
  ok(publicWinner === 'Davos Circuit', 'public draw hands off to the chosen race');
  await page.evaluate(() => {
    const O = BK.app.online;
    O.state = 'ready'; O.room.phase = 'race'; O.room.race = { trackId:'davos', n:1 };
    O.startRace();
  });
  await page.waitForFunction(() => window.releaseTrack && BK.app.note);
  await page.locator('.menu-head .back').tap();
  ok(await page.evaluate(() => !BK.app.note && !BK.app.online.room && BK.app.menus.screen.spec.name === 'online'),
    'Back leaves the draw if the winning track is still downloading');
  await page.evaluate(() => { BK.app.online.leaveRoom(); BK.app.menus.reset('main'); });
  // In a private vote only the last 20 seconds appear. The reveal must
  // leave the same track under a finger, including on a narrow phone.
  await room({ unified:true, until:null }, null, 'davos');
  await wait(page, 300);
  const phases = await page.evaluate(() => {
    const O = BK.app.online, screen = BK.app.menus.screen;
    return [null, 45000, 20001, 20000, 1000].map(until => {
      O.room.until = until;
      screen.onRoom(O.room);
      return { clock:screen.el.querySelector('.ol-count').textContent,
        top:screen.el.querySelector('.card.track').offsetTop };
    });
  });
  ok(phases.map(p => p.clock).join('/') === '///0:20/0:01' && new Set(phases.map(p => p.top)).size === 1,
    'private vote reveals the countdown without moving the cards ' + JSON.stringify(phases));
  // A Random ballot may resolve to a course which also has a direct
  // vote. Follow the server's two decisions rather than guessing from dots.
  await page.evaluate(() => {
    const O = BK.app.online;
    O.room.members[0].track = 'random';
    O.room.members[2].track = 'bliss-hills';
    BK.app.menus.screen.roulette({ ...O.room, race:{ trackId:'davos', randomPick:true } }, () => {});
  });
  await page.locator('.ol-mystery').waitFor();
  const dimmed = await page.evaluate(() => [...document.querySelectorAll('.card.track')].every(card =>
    Number(getComputedStyle(card).opacity) === (card.querySelector('.ol-dots i') ? 1 : .6)));
  await page.locator('.ol-won').waitFor();
  ok(dimmed && await page.locator('.ol-won h2').textContent() === 'Davos Circuit',
    'roulette dims only unpicked courses, stops on Random, and reveals the server’s course');
  await page.evaluate(() => { BK.app.online.leaveRoom(); BK.app.menus.reset('main'); });
  // keys and a controller: the ring moves and the pick stays, until it is confirmed
  await room({}, 'davos'); await wait(page, 200);
  const keys = await page.evaluate(() => { const M = BK.app.menus, O = BK.app.online, at = () => [M.focusEl?.querySelector('h2').textContent, document.querySelector('.card.track.sel h2')?.textContent].join(' / '), out = []; M.focus(document.querySelectorAll('.card.track')[8], false); M.handle('left', 'pad0'); out.push(at()); O.route({ ...O.room }); out.push(at()); M.handle('confirm', 'pad0'); out.push(at()); return out; });
  ok(keys[0] === 'Singularity Speedway / Davos Circuit' && keys[1] === keys[0] && keys[2] === 'Singularity Speedway / Singularity Speedway', 'track pick, controller: the ring moves without picking, a room message moves neither, and confirm picks: ' + JSON.stringify(keys));
  await page.evaluate(() => { BK.app.online.leaveRoom(); BK.app.menus.reset('main'); });
  // lost with the connection: sent once more, then the server's word counts
  await page.evaluate(() => { __said.length = 0; }); await room(); await tap(3); await later(); await room({}); const again = await look(); await later(); await room({}); const given = await look();
  ok(again.sel === 'Datacenter Dash' && again.sent === 'datacenter-dash,datacenter-dash' && given.sel === '' && given.sent === again.sent, 'track pick: one that the server never got is sent once more, and after that the server is believed: ' + JSON.stringify([again, given]));
  await room({}, 'davos'); await tap(12); const asked = await look(); await page.evaluate(() => BK.app.online._err('bad')); const no = await look();
  ok(asked.sel === 'Apple Park' && no.sel === 'Davos Circuit', 'track pick: one that the server refuses is not marked any longer: ' + JSON.stringify([asked.sel, no.sel]));
  await room({ until: 5000 }); await wait(page, 300); const late = await look(); await tap(3); const done = await look();
  ok(late.line === 'You haven’t picked yet.' && done.line !== late.line && /roulette/.test(done.line), 'track pick: nearly out of time, the line says that there is no pick, until there is: ' + JSON.stringify([late.line, done.line]));
  // the rules: only the setting touched is sent, and a late message must not undo the previous tap
  await page.evaluate(() => { BK.app.online.leaveRoom(); BK.app.menus.reset('main'); __said.length = 0; }); await room({ phase: 'lobby' }); await page.evaluate(() => BK.app.menus.open('onlineRules')); await wait(page, 200);
  await page.locator('.ol-cc .card.cc').nth(3).tap();
  // While our engine change is on its way, a friend makes the room invite-only.
  await room({ phase: 'lobby', rules: { mode: 'single', cup: null, cc: 150, cpus: true, level: 'normal', nearby: false } });
  await page.locator('.chips.lv .chip').nth(2).tap(); await wait(page, 60);
  ok(await page.evaluate(() => BK.app.online.room.rules.nearby === false), 'rules: a friend’s privacy change survives two local edits');
  const rules = await page.evaluate(() => ({ sent: __said.filter(m => m.t === 'rules').map(m => m.rules), cc: document.querySelector('.ol-cc .sel .cc-n')?.textContent, rings: [...document.querySelectorAll('.screen-onlineRules .focus')].map(e => e.textContent) }));
  ok(JSON.stringify(rules.sent) === '[{"cc":200},{"level":"hard"}]' && /200/.test(rules.cc || '') && rules.rings.length === 1 && rules.rings[0] !== 'Single races', 'rules: two quick changes with a late message between them both count, and the ring is on the last one tapped: ' + JSON.stringify(rules));
  // the racers: somebody else taking one leaves the one being looked at
  await page.evaluate(() => { BK.app.online.leaveRoom(); BK.app.menus.reset('main'); }); await room({ phase: 'lobby' }); await page.evaluate(() => BK.app.online.openRacers()); await wait(page, 200);
  await page.locator('.racer-tile').nth(9).tap(); const seen = () => page.evaluate(() => [document.querySelector('.r-title')?.textContent, document.querySelectorAll('.racer-tile.sel').length, document.querySelectorAll('.racer-tile.taken').length]);
  const before = await seen(); await page.evaluate(() => { const O = BK.app.online, r = structuredClone(O.room); r.members[1].racer = 'bezos'; r.members.push({ id: 'm4', handle: { title: 4, number: 4 }, racer: 'thiel', connected: true, track: null }); O.route(r); }); await wait(page, 200); const after = await seen();
  ok(before[0] && after[0] === before[0] && after[1] === 1 && after[2] === before[2] + 1, 'racers: when a friend takes one, the one being looked at stays: ' + JSON.stringify([before, after]));
  await page.evaluate(() => {
    const A = BK.app;
    A.online.leaveRoom(); A.motionNeedsTap = false;
    A.flow = { mode:'vs', players:1, devices:['any'], racers:['elon'], cc:150, level:'normal' };
    A.menus.reset('main'); A.menus.open('tracks');
  });
  const davos = page.locator('.card.track').filter({ hasText:'Davos' });
  await davos.tap();
  await page.waitForFunction(() => BK.app.note && BK.app.cancelTrackWait);
  const first = await page.evaluate(() => BK.app.note.text);
  await page.waitForFunction(text => BK.app.note?.text !== text && !!BK.app.cancelTrackWait, first, { timeout:8000 });
  await page.waitForFunction(() => !BK.app.cancelTrackWait && BK.app.note, null, { timeout:8000 });
  ok(await page.evaluate(() => BK.app.menus.screen.spec.name === 'tracks' && !BK.app.flow.raced),
    'a stalled course times out on the picker with the controls available');
  await page.evaluate(() => window.releaseTrack());
  await page.waitForFunction(async () => (await import('/src/content/tracks.js')).trackReady('davos'));
  await wait(page, 200);
  ok(await page.evaluate(() => BK.app.menus.screen.spec.name === 'tracks' && !BK.app.flow.raced && !BK.app.online.room),
    'the late download starts neither the canceled online race nor the expired local race');
  await davos.tap();
  ok(await page.evaluate(() => BK.app.flow.raced && !BK.app.note && !BK.app.cancelTrackWait),
    'a second tap starts the now-ready course immediately');
  await clean(c, 'track pick, rules, and racers');
}

async function servicesCases() {
  // W6-0. without an app: a race to the finish leaves the save exactly as before (no ach: or racer: keys)
  {
    const c = await open({});
    const { page } = c;
    await toMain(page);
    await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' }; A.motionNeedsTap = false; A.startSingle('apple-park'); });
    await racing(page);
    await finish(page);
    await toResults(page);
    const d = await stored(page, KEY);
    ok(d?.stats.races === 1 && extraKeys(d).length === 0 && Object.keys(d.stats).sort().join() === 'coins,hitsGiven,hitsTaken,races,wins' && !(await page.evaluate(() => 'BKShell' in window)),
      'W6 no app: a finished race leaves the five stats it always had and no ach: or racer: keys: ' + JSON.stringify(d?.stats));
    await clean(c, 'W6 no app');
  }

  // W6-1. the save at boot: the right rows (and only those), stored as numeric stats keys, each sent once
  const N = { [KEY]: { v: save(PREP), at: 1000 } };
  {
    const c = await open({ shell: { caps: SVC, replies: SIGNED_IN, save: N } });
    const { page } = c;
    await wait(page, 1500);
    let d = await page.evaluate(() => BK.app.save.data);
    const local = await stored(page, KEY), nat = await native(page, KEY);
    ok(sameSet(achKeys(d), PREP_EARNED), 'W6 boot: the prepared save earns exactly ' + PREP_EARNED.join(', ') + ': ' + achKeys(d).join(', '));
    ok(d.stats['ach:first_race'] === 1700000000000 && PREP_EARNED.every(id => Number.isFinite(d.stats['ach:' + id]) && d.stats['ach:' + id] > 1700000000000 || ['first_race', 'three_stars'].includes(id)),
      'W6 boot: an unlock is the time it was earned; one recorded before keeps its time');
    ok(sameSet(achKeys(local), PREP_EARNED) && sameSet(achKeys(nat?.data), PREP_EARNED), 'W6 boot: stored in this origin\'s save and in the app\'s copy');
    let u = await unlocks(page);
    ok(sameSet(u, PREP_EARNED), 'W6 boot: achievement.unlock once for each recorded achievement: ' + u.join(', '));
    const prog = Object.fromEntries((await posts(page)).filter(m => m.cmd === 'achievement.progress').map(m => [m.args.id, m.args.percent]));
    ok(JSON.stringify(prog) === JSON.stringify({ wins_25: 12, coins_1000: 50, lawsuits_100: 40, trial_every_track: 7, diversified: 6 }), 'W6 boot: achievement.progress for the counting rows under way: ' + JSON.stringify(prog));
    ok(!(await posts(page)).some(m => m.cmd === 'leaderboard.submit'), 'W6 boot: no leaderboard.submit from a best already in the save (no backfill)');
    const st = (await posts(page)).filter(m => m.cmd === 'services.status');
    ok(st.length === 1 && Number.isInteger(st[0].id), 'W6 boot: services.status asked once, as a request');
    // a reload: the app's copy is the one it started with (without the unlocks); this origin's copy has them
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'title', null, { timeout: 120000 });   // window.BK: the game has not set it yet when 'load' fires
    await wait(page, 1500);
    d = await page.evaluate(() => BK.app.save.data);
    u = await unlocks(page);
    ok(sameSet(achKeys(d), PREP_EARNED) && d.stats['ach:first_race'] === 1700000000000 && sameSet(u, PREP_EARNED), 'W6 reload: the unlocks survive the merge with the app\'s older copy, and are sent once in the new page load');
    // an older copy of the game (before unknown data was carried through) writes the save; the app hands it back as a conflict
    const { OLD } = await import('./save-fixture.mjs');
    const old = OLD(JSON.parse(JSON.stringify(d))); old.stats.races++; old.settings.music = 0.25;
    ok(!achKeys(old).length, 'W6 older copy: the fixture drops the unknown stats keys from what it writes');
    // (what the app now holds is the older copy's write; it answers the page's next write with it, as a conflict)
    await page.evaluate(([k, v]) => { const at = Date.now() + 5000; window.__native[k] = { v, at }; window.__deliver({ v: 1, ev: 'store.changed', data: { key: k, value: v, at, source: 'conflict' } }); }, [KEY, JSON.stringify(old)]);
    await wait(page, 800);
    d = await page.evaluate(() => BK.app.save.data);
    const back = await native(page, KEY);
    ok(sameSet(achKeys(d), PREP_EARNED) && d.stats.races === 121 && back?.data.stats.races === 121 && sameSet(achKeys(back?.data), PREP_EARNED) && back.data.stats['racer:elon'] === 2,
      'W6 older copy: after the merge the game and the app\'s copy hold every unlock and racer count, and the older copy\'s race: ' + JSON.stringify(back?.data.stats));
    ok(sameSet(await unlocks(page), PREP_EARNED), 'W6 older copy: nothing is sent again');
    // a new device: the app's copy (with the unlocks) and an empty browser storage
    const snap = await page.evaluate(k => window.__native[k], KEY);
    await clean(c, 'W6 boot and reload');
    const c2 = await open({ shell: { caps: SVC, replies: SIGNED_IN, save: { [KEY]: snap } } });
    await wait(c2.page, 1500);
    ok(sameSet(achKeys(await c2.page.evaluate(() => BK.app.save.data)), PREP_EARNED) && sameSet(await unlocks(c2.page), PREP_EARNED), 'W6 another copy on the app\'s save: the unlocks are there and are sent once');
    await clean(c2, 'W6 app copy');
  }

  // W6-2. signed out: recorded, nothing sent; signing in sends what is recorded, once
  {
    const c = await open({ shell: { caps: SVC, replies: SIGNED_OUT, save: N } });
    const { page } = c;
    await wait(page, 1500);
    ok(sameSet(achKeys(await page.evaluate(() => BK.app.save.data)), PREP_EARNED) && !(await svcPosts(page)).length, 'W6 signed out: the unlocks are recorded and nothing is sent');
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'services.changed', data: { signedIn: true, alias: 'Tester' } }));
    await wait(page, 300);
    ok(sameSet(await unlocks(page), PREP_EARNED), 'W6 signed in later (services.changed): each recorded unlock sent once');
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'services.changed', data: { signedIn: false } }));
    await wait(page, 300);
    const n = (await svcPosts(page)).length;
    await page.evaluate(() => BK.app.services.challengeBeaten());
    await wait(page, 300);
    ok((await svcPosts(page)).length === n && (await page.evaluate(() => BK.app.save.data.stats['ach:challenge_beaten'])) > 0, 'W6 signed out again: a new unlock is recorded and not sent');
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'services.changed', data: { signedIn: true, alias: 'Other' } }));
    await wait(page, 300);
    ok(sameSet((await unlocks(page)).slice(PREP_EARNED.length), [...PREP_EARNED, 'challenge_beaten']), 'W6 signed in again (another player, perhaps): every recorded unlock sent again, once');
    await clean(c, 'W6 signed out');
  }

  // W6-3. an app without a game service: recorded all the same (kept for the day the app gains one), nothing sent
  {
    const c = await open({ shell: { save: N } });
    await wait(c.page, 1500);
    const d = await c.page.evaluate(() => BK.app.save.data), nat = await native(c.page, KEY), w = sets(await posts(c.page), KEY);
    ok(sameSet(achKeys(d), PREP_EARNED) && sameSet(achKeys(nat?.data), PREP_EARNED) && w.length === 1 && w[0].args.base === 1000,
      'W6 an app without services: the unlocks are recorded in one save write the app accepts: ' + achKeys(nat?.data).join(', '));
    ok(!(await svcPosts(c.page)).length && !(await posts(c.page)).some(m => m.cmd.startsWith('services.')), 'W6 an app without services: no services.* or achievement.* messages');
    await clean(c, 'W6 no services');
  }

  // W6-4. the attract race and an autopilot: nothing checked, recorded, or sent
  {
    const c = await open({ shell: { caps: SVC, replies: SIGNED_IN } });
    const { page } = c;
    await wait(page, 4000);   // the title's attract race counts down and races meanwhile
    ok(await page.evaluate(() => BK.app.attract && BK.app.session?.ach === null) && !achKeys(await page.evaluate(() => BK.app.save.data)).length && !(await svcPosts(page)).length,
      'W6 attract race: no counters, nothing recorded or sent');
    await toMain(page);
    await page.evaluate(async () => {
      const A = BK.app, m = await import('/src/content/achievements.js');
      m.TRIAL_FLOOR_MS['apple-park'] = 1000;   // not the floor that stops it
      A.flow = { mode: 'timetrial', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' };
      A._race({ trackId: 'apple-park', cc: 150, level: 'normal', players: A._players(), mode: 'timetrial', auto: true });
    });
    await racing(page);
    await page.evaluate(() => { BK.app.session.race.laps = 1; const k = BK.app.session.race.players[0]; k.emit('rocketStart', 1); });
    await toResults(page);
    const d = await page.evaluate(() => BK.app.save.data);
    ok(d.best['apple-park:tt:150']?.race > 0 && extraKeys(d).length === 0 && !(await svcPosts(page)).length, 'W6 autopilot: its Time Trial best and rocket start record and send nothing: ' + extraKeys(d).join(','));
    await clean(c, 'W6 attract and autopilot');
  }

  // W6-5. scripted races through the real event path, signed in
  {
    const c = await open({ shell: { caps: SVC, replies: SIGNED_IN } });
    const { page } = c;
    const states = async () => (await posts(page)).filter(m => m.cmd === 'app.state').map(m => m.args);
    await toMain(page);
    ok((await states()).filter(s => ['title', 'main'].includes(s.screen)).every(s => !s.mode && !s.room), 'W6 app.state: the title and main menu carry no mode');
    // a Time Trial at 150cc: a new best above the floor goes to the board, in milliseconds
    await page.evaluate(async () => { (await import('/src/content/achievements.js')).TRIAL_FLOOR_MS['apple-park'] = 1000; const A = BK.app; A.flow = { mode: 'timetrial', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' }; A.menus.open('racers', { player: 0 }); });
    await wait(page, 200);
    await page.evaluate(() => { BK.app.motionNeedsTap = false; BK.app.startSingle('apple-park'); });
    await page.waitForFunction(() => BK.app.session?.config.mode === 'timetrial', null, { timeout: 180000 });
    await racing(page);
    await finish(page);
    await toResults(page);
    let list = await posts(page);
    const sub = list.filter(m => m.cmd === 'leaderboard.submit'), best = await page.evaluate(() => BK.app.save.data.best['apple-park:tt:150']?.race);
    ok(sub.length === 1 && sub[0].args.board === 'tt150_apple-park' && sub[0].args.value === Math.round(best * 1000) && !('id' in sub[0]),
      'W6 Time Trial 150cc: one leaderboard.submit {board, value in ms}: ' + JSON.stringify(sub.map(m => m.args)) + ' best ' + best);
    let st = await states();
    ok(st.some(s => s.screen === 'racers' && s.mode === 'timetrial') && st.some(s => s.screen === 'race' && s.mode === 'timetrial') && st.some(s => s.screen === 'results' && s.mode === 'timetrial'),
      'W6 app.state: racer select, the race, and the results say timetrial');
    // the same rule refuses: under the floor, another class, no completed time
    // Use a separate racer for the board cases. A finish still counts even when the time is not eligible.
    const refused = await page.evaluate(async () => {
      const S = BK.app.services, m = await import('/src/content/achievements.js'), n0 = window.__posts.length;
      m.TRIAL_FLOOR_MS['apple-park'] = 68000;
      const sess = cc => ({ config: { trackId: 'apple-park', cc, mode: 'timetrial' }, ach: { ended: true, session: { race: { players: [] } } } });
      const line = time => [{ isPlayer: true, racer: { id: 'bezos' }, time }];
      S.raceDone(sess(150), line(40.2));            // under the floor
      S.raceDone(sess(100), line(100));             // another class
      S.raceDone(sess(150), []);                     // no completed time
      S.raceDone({ config: { trackId: '_lab', cc: 150, mode: 'timetrial' }, ach: sess(150).ach }, line(300));   // a track with no floor
      return window.__posts.slice(n0).filter(p => p.cmd === 'leaderboard.submit').length;
    });
    ok(refused === 0, 'W6 Time Trial board: nothing under the floor, at another class, without a completed time, or on a track with no floor');
    // signed out, the app hears of it too: it keeps the time for the player
    const out = await page.evaluate(() => {
      const S = BK.app.services, n0 = window.__posts.length; S.signedIn = false;
      S.raceDone({ config: { trackId: 'apple-park', cc: 150, mode: 'timetrial' }, ach: { ended: true, session: { race: { players: [] } } } }, [{ isPlayer: true, racer: { id: 'bezos' }, time: 100 }]);
      S.signedIn = true; return window.__posts.splice(n0).filter(p => p.cmd === 'leaderboard.submit').map(p => p.args.value).join();
    });
    ok(out === '100000', 'W6 Time Trial board, signed out: the time is handed to the app all the same: ' + out);
    // a ghost beaten on five tracks: each counts once for the achievement, and a slower time does not
    const ghosts = await page.evaluate(() => {
      const S = BK.app.services, st = BK.app.save.data.stats, had = () => !!st['ach:beat_ghost'], out = [];
      const lap = (trackId, time, trialBest) => {
        const kart = { racer: { id: 'bill' }, stats: { hitsTaken: 0, overtakes: 0, airtime: 0 } }, sess = { config: { trackId, cc: 100, mode: 'timetrial' }, net: null, trialBest, race: { players: [kart], karts: [kart] } };
        sess.ach = S.raceStart(sess);
        S.raceDone(sess, [{ kart, isPlayer: true, racer: kart.racer, rank: 1, time }]);
        out.push(had());
      };
      lap('davos', 99, null); lap('davos', 99, 98); for (const id of ['davos', 'davos', 'bliss-hills', 'crypto-cove', 'mars-colony', 'capitol-hill']) lap(id, 97, 98);
      return { out, davos: st['ghost:davos'], stored: JSON.parse(localStorage.getItem('billionaire-kart-v2') || '{}').stats?.['ghost:davos'] ?? null };
    });
    ok(ghosts.out.join() === 'false,false,false,false,false,false,false,true' && ghosts.davos === 2, 'W6 beat_ghost: five tracks, not five times: ' + JSON.stringify(ghosts));
    // a Quick Race with one rival standing still: the events land through the kart's and the race's own emit
    await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' }; A._race({ trackId: 'apple-park', cc: 150, level: 'normal', players: A._players(), mode: 'race', fieldSize: 2 }); });
    await page.waitForFunction(() => BK.app.session?.config.fieldSize === 2, null, { timeout: 180000 });
    await racing(page);
    await page.evaluate(async () => {
      const s = BK.app.session, race = s.race, k = race.players[0], cpu = race.karts.find(x => !x.isPlayer), frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      cpu.ai.think = () => ({ steer: 0, throttle: 0, brake: 0, drift: false, item: false });   // the rival stays on the grid
      k.emit('rocketStart', 1); k.emit('burnout'); k.emit('dodged', 'antitrust'); k.emit('itemUse', 'bailout'); for (let i = 0; i < 3; i++) { k.emit('driftTier', 3); k.emit('rescue'); }
      race.emit('steal', { by: k, from: cpu, id: 'boost' });
      race.emit('shock', { x: k.x, y: k.y, z: k.z, r: 30, by: k });
      for (const item of ['pr', 'bailout']) for (let i = 0; i < 3; i++) race.emit('kartHit', { by: k, victim: cpu, with: item });
      await frame();
    });
    const during = achKeys(await page.evaluate(() => BK.app.save.data));
    ok(!['rocket_start', 'stalled', 'spin_doctor'].some(id => during.includes(id)), 'W6 race: nothing from its events is recorded while the race is on');
    await finish(page);
    await toResults(page);
    let d = await page.evaluate(() => BK.app.save.data);
    const RACE2 = ['rocket_start', 'stalled', 'purple_sparks', 'case_dismissed', 'perfectly_legal', 'spin_doctor', 'too_big_to_fail', 'strategic_review', 'clean_audit', 'monopoly', 'first_win'];
    const rank = await page.evaluate(() => BK.app.menus.screen?.spec.params?.results?.find(r => r.isPlayer)?.rank);
    ok(RACE2.every(id => achKeys(d).includes(id)) && !achKeys(d).includes('long_term_thinking') && !achKeys(d).includes('board_meeting'),
      'W6 Quick Race (won from the back, no hits): ' + RACE2.join(', ') + ' (rank ' + rank + '): ' + achKeys(d).join(', '));
    st = await states();
    ok(st.some(s => s.screen === 'race' && s.mode === 'quick') && st.some(s => s.screen === 'results' && s.mode === 'quick'), 'W6 app.state: a Quick Race and its results say quick');
    // split screen: two players and two rivals; player 2 waits until both rivals are well ahead, then finishes last
    await page.evaluate(async () => {
      const A = BK.app; A.flow = { mode: 'vs', players: 2, devices: ['kb1', 'kb2'], racers: ['zuck', 'sam'], cc: 150, level: 'normal' };
      A._race({ trackId: 'apple-park', cc: 150, level: 'normal', players: A._players(), mode: 'race', fieldSize: 4 });
    });
    await page.waitForFunction(() => BK.app.session?.config.fieldSize === 4, null, { timeout: 180000 });
    await racing(page);
    await page.evaluate(async () => {
      const { AIDriver } = await import('/src/race/ai.js'), { makeRng } = await import('/src/core/util.js');
      const s = BK.session, race = s.race; race.laps = 1;
      const [p1, p2] = race.players, a1 = new AIDriver(p1, 'hard', makeRng(5)), a2 = new AIDriver(p2, 'hard', makeRng(6)), still = { steer: 0, throttle: 0, brake: 0, drift: false, item: false };
      const rivalsAhead = () => race.karts.filter(k => !k.isPlayer).every(k => k.finished || k.raceDistance > race.distance * 0.6);
      s.autopilots = [a1, { think: dt => (rivalsAhead() ? a2.think(dt) : still) }];
    });
    await toResults(page, 300000);
    d = await page.evaluate(() => BK.app.save.data);
    const res = await page.evaluate(() => BK.app.menus.screen?.spec.params?.results?.map(r => `${r.racer.id}:${r.rank}${r.estimated ? '?' : ''}`).join(' '));
    ok(achKeys(d).includes('board_meeting') && achKeys(d).includes('long_term_thinking'), 'W6 split screen (player 2 last of four): board_meeting and long_term_thinking: ' + res);
    ok(d.stats['racer:bezos'] === 4, 'W6 three ineligible times and one signed-out finish count locally, the empty result does not');
    ok(d.stats['racer:elon'] === 2 && d.stats['racer:zuck'] === 1 && d.stats['racer:sam'] === 1, 'W6 racers finished with, per racer, as numeric stats: ' + extraKeys(d).filter(k => k.startsWith('racer:')).map(k => k + '=' + d.stats[k]).join(' '));
    list = await posts(page);
    const u = list.filter(m => m.cmd === 'achievement.unlock').map(m => m.args.id);
    ok(sameSet(u, achKeys(d)) && new Set(u).size === u.length, 'W6 every recorded unlock is sent once, and only those: ' + u.length);
    ok(list.filter(m => m.cmd === 'leaderboard.submit').length === 1, 'W6 nothing but the Time Trial submits to a board');
    ok(list.filter(m => /^(achievement|leaderboard)\./.test(m.cmd)).every(m => !('id' in m) && m.v === 1), 'W6 unlock, progress, and submit are notices');
    // a challenge beaten on the results screen
    await page.evaluate(async () => {
      const A = BK.app, { TRACK_BY_ID } = await import('/src/content/tracks.js'), { RACER_BY_ID } = await import('/src/content/racers.js');
      A.flow = { ...A.flow, challenge: { id: 'x', mode: 'race', track: 'apple-park', trackDef: TRACK_BY_ID['apple-park'], time: 999, cc: 150, racer: RACER_BY_ID.elon } };
      const results = [{ racer: RACER_BY_ID.elon, rank: 1, time: 90, isPlayer: true, playerIndex: 0, stats: {}, kart: { lapTimes: [90] } }];
      A.menus.reset('results', { results, gp: null, track: TRACK_BY_ID['apple-park'], records: null });
    });
    await wait(page, 300);
    ok((await page.evaluate(() => BK.app.save.data.stats['ach:challenge_beaten'])) > 0 && (await unlocks(page)).includes('challenge_beaten') && /Challenge beaten/.test(await page.evaluate(() => document.querySelector('.res-vs')?.textContent || '')),
      'W6 a challenge beaten on the results screen: challenge_beaten');
    // a Grand Prix's screens, and an online room
    await page.evaluate(() => { const A = BK.app; A.quitToMenu(); });
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main', null, { timeout: 20000 });
    await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'gp', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' }; A.menus.open('cups'); });
    await wait(page, 200);
    await page.evaluate(async () => {
      const A = BK.app; if (!A.online) A.online = new (await import('/src/ui/online.js')).Online(A); await A.online.css;
      A.online.me = { id: 'm1' }; A.online.room = { code: 'BCDF', public: false, host: 'm1', phase: 'lobby', members: [{ id: 'm1', handle: { title: 0, n: 1 }, racer: 'elon', connected: true }], rules: { mode: 'single', cc: 150, cpus: true, level: 'normal', pick: 'all' } };
      A.menus.open('onlineRoom');
    });
    await wait(page, 200);
    await page.evaluate(() => { const o = BK.app.online; o.room = { ...o.room, public: true, code: 'PQRS' }; BK.app.services.refreshState(); });
    await wait(page, 200);
    st = await states();
    const last = st.slice(-2);
    ok(st.some(s => s.screen === 'cups' && s.mode === 'grandprix'), 'W6 app.state: choosing a cup says grandprix');
    ok(JSON.stringify(last[0]) === JSON.stringify({ screen: 'onlineRoom', mode: 'online', room: { joinable: true, code: 'BCDF' } }) && JSON.stringify(last[1]) === JSON.stringify({ screen: 'onlineRoom', mode: 'online', room: { joinable: false } }),
      'W6 app.state: a friends\' room is joinable with its code; a public one is not, and has no code: ' + JSON.stringify(last));
    // an online race's results (this test server has no race server: a stand-in session and results)
    const online = await page.evaluate(() => {
      const S = BK.app.services, n0 = window.__posts.length;
      const kart = (id, overtakes = 0) => ({ racer: { id }, stats: { hitsTaken: 2, overtakes, airtime: 0 }, rank: 2 });
      // two players on this device: slots 1 and 2 are this member's, slot 0 a rival's
      const run = (pub, after, [first, second] = [2, 3]) => {
        const me = kart('dario'), me2 = kart('jeff', 20), cpu = kart('bill'), sess = { config: { mode: 'race' }, net: {}, race: { players: [me, me2], karts: [cpu, me, me2] } };
        sess.ach = S.raceStart(sess);
        S.onlineDone(sess, [{ member: 'm1', slot: 1, rank: first, time: 95.5, estimated: false, before: 9e8, after }, { member: 'm1', slot: 2, rank: second, time: 97.1, estimated: false, before: 9e8, after }], { public: pub });
      };
      const earned = () => ({ pub: !!BK.app.save.data.stats['ach:going_public'], uni: !!BK.app.save.data.stats['ach:unicorn_status'], hyper: !!BK.app.save.data.stats['ach:hypergrowth'] });
      run(false, 2e9); const lost = earned();
      run(false, 2e9, [2, 1]); const priv = earned();
      run(true, 1.1e9);
      const st = BK.app.save.data.stats;
      return { lost, priv, uni: !!st['ach:unicorn_status'], dario: st['racer:dario'], jeff: st['racer:jeff'], sent: window.__posts.slice(n0).filter(m => m.cmd === 'achievement.unlock').map(m => m.args.id) };
    });
    ok(!Object.values(online.lost).some(Boolean) && online.priv.pub && online.priv.hyper && !online.priv.uni && online.uni && online.dario === 3 && online.jeff === 3 && sameSet(online.sent, ['going_public', 'unicorn_status', 'hypergrowth']),
      'W6 online results: going_public for a win, in a friends\' room too; unicorn_status only from a public race past a billion; both players on this device count (racers, and the win and hypergrowth of the second): ' + JSON.stringify(online));
    await clean(c, 'W6 races');
  }
}

/* 17. the copy on the device, and Online (docs/native/offline-updates.md). The server is pretended: the page asks the
   app's address for it, and a stand-in WebSocket answers hello as the case says. */
async function deviceCases() {
  const SITE = 'http://localhost:59999';   // nothing listens there; every answer below is made up
  const fakes = ({ up = true, hello = 'welcome', firstSessionMs = 0 } = {}) => async ctx => {
    if (firstSessionMs) await ctx.clock.install();
    await ctx.route(SITE + '/**', async r => {
      if (!up) return r.abort();
      const path = new URL(r.request().url()).pathname, cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
      (ctx.asked ||= []).push({ path, method: r.request().method(), headers: r.request().headers() });
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      if (path === '/api/session' && firstSessionMs) { await ctx.clock.fastForward(firstSessionMs); firstSessionMs = 0; }
      const json = path === '/api/nearby' ? { rooms: [] } : path === '/healthz' ? { ok: true, protocol: 1, minProtocol: 1, race: 'bbbbbbbbbbbbbb' } : path === '/api/session' ? { id: '00000000-0000-0000-0000-000000000001', token: 'tok_new', handle: { title: 1, number: 2 }, rating: { valuation: 1000000, races: 0 } } : null;
      return json ? r.fulfill({ status: 200, headers: cors, json }) : r.fulfill({ status: 204, headers: cors });
    });
    await ctx.addInitScript(([site, reply]) => {
      window.__socks = [];
      window.WebSocket = class { constructor(url, protocols) { this.url = url; this.protocols = protocols; this.readyState = 0; this.sent = []; window.__socks.push(this); setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 20); }
        send(d) { const m = JSON.parse(d); this.sent.push(m); if (m.t === 'hello' && reply !== 'silent') setTimeout(() => this.onmessage?.({ data: JSON.stringify(reply === 'old' ? { t: 'old', race: 'bbbbbbbbbbbbbb' } : reply === 'kept' ? { t: 'old', race: 'aaaaaaaaaaaaaa', at: '/v/aaaaaaaaaaaaaa/' } : { t: 'welcome', you: '00000000-0000-0000-0000-000000000001', now: 0 }) }), 20); }
        close() { this.readyState = 3; } };
    }, [SITE, hello]);
  };
  const device = o => ({ mode: 'bundled', caps: ['store', 'links', 'updates'], site: SITE, ...o });
  const words = page => page.evaluate(() => document.querySelector('.menu-layer').innerText.replace(/\s+/g, ' ').trim());
  const onlineBtn = page => page.evaluate(() => { const b = document.querySelector('.main-nav .btn.c4'); return !!b && !b.hidden; });
  const updates = async page => (await posts(page)).filter(m => m.cmd.startsWith('update.'));
  const state = (page, want) => page.waitForFunction(w => BK.app.online?.state === w, want, { timeout: 15000 }).then(() => true, () => false);
  {
    const c = await open({ shell: device({ player: 'tok_cookie' }), route: fakes() });
    const { page } = c;
    await toMain(page);
    await page.waitForFunction(() => BK.app.onlineState === 'ok', null, { timeout: 8000 }).catch(() => {});
    ok(await onlineBtn(page), 'device copy: the Online button shows when the server at the app\'s address answers');
    await page.evaluate(() => document.querySelector('.main-nav .btn.c4').click());
    ok(await state(page, 'ready'), 'device copy: Online connects without leaving the page');
    const s = await page.evaluate(() => ({ url: __socks[0].url, protocols: __socks[0].protocols, hello: __socks[0].sent[0], kept: localStorage.getItem('bk-player'), href: location.pathname }));
    const first = c.ctx.asked.find(a => a.path === '/api/session' && a.method === 'POST');
    ok(first?.headers['x-bk-player'] === 'tok_cookie' && !first.headers.cookie, 'device copy: the cookie an earlier build had names the player, in a header');
    ok(s.url === SITE.replace('http', 'ws') + '/ws' && s.protocols?.join() === 'bk,bk.tok_new' && s.hello.race === '' && s.kept === 'tok_new', 'device copy: the socket carries the token, and hello the race version: ' + JSON.stringify(s));
    await page.evaluate(() => BK.app.online.route({ code: 'BCDF', public: false, host: 'x', phase: 'lobby', rules: { mode: 'single', cc: 150, level: 'normal', cpus: true, pick: 'vote' }, members: [{ id: '00000000-0000-0000-0000-000000000001', handle: { title: 1, number: 2 }, racer: 'elon', connected: true, name: null }] }));
    await wait(page, 500);
    const links = await page.evaluate(async () => { const { siteOrigin } = await import('/src/core/server.js'); return siteOrigin(); });
    ok(links === SITE && (await updates(page)).length === 0, 'device copy: links name the site; nothing asked of the app');
    const rows = await page.evaluate(() => { BK.app.online.exit(); BK.app.menus.reset('main'); BK.app.menus.open('options'); return document.querySelector('.panel.options').innerText; });
    ok(!/statistics|Privacy|Support/i.test(rows) && await page.evaluate(() => /"billionaire-kart-tally"/.test(JSON.stringify(Object.keys(localStorage)))), 'every copy but the App Store\'s: statistics as before, with no switch');
    await clean(c, 'device copy online');
  }
  {
    // A stalled first import may finish after timeout or after leaving for a local race.
    let release;
    const delayed = new Promise(resolve => { release = resolve; });
    const c = await open({ shell: device(), route: async ctx => {
      await ctx.clock.install();
      await fakes()(ctx);
      await ctx.route('**/src/ui/online.js', async route => { await delayed; await route.continue(); });
    } });
    const { page } = c;
    await toMain(page);
    await page.evaluate(() => { BK.app.goOnline(); });
    await page.clock.fastForward(10100);
    ok(await page.evaluate(() => BK.app.menus.screen.spec.name === 'main' && BK.app.note && !BK.app.online),
      'a stalled Online import ends with a notice on the playable main menu');
    await page.evaluate(() => { BK.app.goOnline(); BK.app.menus.open('options'); });
    release();
    await page.evaluate(() => import('/src/ui/online.js').then(() => {}));
    ok(await page.evaluate(() => !__socks.length && BK.app.menus.screen.spec.name === 'options'),
      'a late module never steals a screen or opens a socket');
    await page.keyboard.press('Escape');
    await page.evaluate(() => BK.app.goOnline());
    ok(await state(page, 'ready'), 'the next tap connects after a delayed import');
    await clean(c, 'stalled Online import');
  }
  {
    // A slow first visit and then a silent socket. The deadline includes screen assets and a second tap.
    const c = await open({ shell: device(), route: async ctx => {
      await fakes({ hello: 'silent', firstSessionMs: 3000 })(ctx);
      await ctx.route('**/styles/online.css', async route => {
        await ctx.clock.fastForward(3000);
        await route.continue();
      });
    } });
    const { page } = c;
    const hello = i => page.waitForFunction(i => __socks[i]?.sent[0]?.t === 'hello', i);
    const welcome = i => page.evaluate(i => __socks[i].onmessage({ data: JSON.stringify({ t: 'welcome', you: '00000000-0000-0000-0000-000000000001', now: 0 }) }), i);
    await toMain(page);
    await page.evaluate(() => { BK.app.goOnline({ go: 'join' }); BK.app.goOnline({ go: 'join' }); });
    await hello(0);
    ok(await page.evaluate(() => __socks.length === 1 && BK.app.online.state === 'connecting'), 'two quick taps share one connection while the session is loading');
    await page.clock.fastForward(4100);
    ok(await page.evaluate(() => __socks[0].readyState === 3 && !BK.app.online.conn && BK.app.online.state === 'failed'), 'one ten-second deadline covers the session and the welcome');
    await page.keyboard.press('Enter');
    await hello(1);
    await welcome(0);
    ok(await page.evaluate(() => BK.app.online.state === 'connecting'), 'a late welcome cannot take over a retry');
    await welcome(1);
    await page.clock.fastForward(11000);
    ok(await page.evaluate(() => BK.app.online.state === 'ready' && BK.app.menus.screen.spec.name === 'onlineJoin'), 'retry keeps the destination and cancels the deadline on welcome');
    await page.keyboard.press('Escape');
    await page.evaluate(() => BK.app.goOnline());
    await hello(2);
    await page.keyboard.press('Escape');
    await welcome(2);
    await page.clock.fastForward(11000);
    ok(await page.evaluate(() => __socks.length === 3 && __socks[2].readyState === 3 && BK.app.online.state === 'idle' && BK.app.menus.screen.spec.name === 'main'), 'Back closes the socket and cancels the deadline, even with a late reply');
    await clean(c, 'connection deadline');
  }
  await privateCode(device, fakes);
  // an app that never says what the device is, and one from a later day with news this page does not know
  {
    const c = await open({ shell: device({ caps: ['store', 'links', 'updates', 'deviceInfo'], hold: ['device.info'] }), route: fakes({ up: false }) });
    const { page } = c;
    await toMain(page);
    for (const data of [{}, { network: 'satellite', thermal: 7, humidity: 0.4 }, { network: 'none' }]) await page.evaluate(d => window.__deliver({ v: 1, ev: 'device.changed', data: d }), data);
    await wait(page, 500);
    await page.evaluate(() => BK.app.menus.open('options'));
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name) === 'options' && (await posts(page)).some(m => m.cmd === 'app.ready'), 'device.info left unanswered, and device.changed with unknown words: the game starts and its menus work');
    await clean(c, 'device.info unanswered');
  }
  // Settings turned off during navigation. Neither an old snapshot nor a queued event is a current answer.
  {
    const server = fakes(), key = 'billionaire-kart-tally', visitor = '00000000-0000-4000-8000-000000000001', visit = '00000000-0000-4000-8000-000000000002';
    const c = await open({ shell: device({ caps: ['store', 'statistics'], more: { statistics: true }, early: [{ ev: 'statistics.changed', data: { on: true } }] }),
      local: { [key]: save({ visitor }), [key + ':' + visit]: save({ v: { visitor, visit, started: Date.now() }, e: [{ s: 1, n: 'boot' }] }) },
      route: async ctx => { await server(ctx); await ctx.route('**/src/core/edition.js', r => r.fulfill({ contentType: 'text/javascript', body: "export default 'store';" })); } });
    const { page } = c;
    await toMain(page);
    await page.evaluate(() => BK.app.menus.open('options'));
    const row = page.locator('.opt-info button[aria-pressed]');
    ok(await row.isDisabled() && await stored(page, key + ':' + visit), 'iOS waits for this page’s Settings reply before replaying a previous visit');
    await page.evaluate(() => window.__deliver({ ev: 'statistics.changed', data: { initial: true, on: false } }));
    await page.waitForFunction(() => BK.app.save.settings.statistics === false);
    ok(!await row.isDisabled() && await row.getAttribute('aria-pressed') === 'false' && !await stored(page, key + ':' + visit) &&
      !(c.ctx.asked || []).some(a => a.path === '/api/tally'), 'iOS opt-out during navigation clears queued reports before sending any');
    await clean(c, 'Settings during navigation');
  }
  // the App Store's edition: statistics with a switch that turns them off, the two pages in the system's browser, and
  // typed names in a friends' room as in every other edition, and none in a public one
  {
    const server = fakes(), you = '00000000-0000-0000-0000-000000000001';
    const c = await open({ shell: device({ caps: ['store', 'links', 'openExternal', 'share'], store: 'appstore', player: 'tok_cookie', replies: { 'app.openExternal': { ok: true, value: {} } } }), local: { [KEY]: save({ online: { name: 'Typed Before' } }) },
      route: async ctx => { await server(ctx); await ctx.route('**/src/core/edition.js', r => r.fulfill({ contentType: 'text/javascript', body: "export default 'store';" })); } });
    const { page } = c, talk = () => (c.ctx.asked || []).map(a => a.path), ids = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('billionaire-kart-tally')).sort().join());
    await toMain(page);
    await page.waitForFunction(() => BK.app.onlineState === 'ok', null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(16000);   // longer than statistics wait to be sent
    ok(!(await posts(page)).some(m => m.cmd === 'device.info'), 'an app without deviceInfo is never asked what the device is, statistics or not');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await wait(page, 200);
    ok(!talk().includes('/api/handoff/claim'), 'the Store app never consumes a browser room on launch or return');
    ok(talk().includes('/api/tally') && !talk().some(p => p === '/api/app' || p === '/api/session'), 'store edition: a launch sends statistics, makes no player, and leaves no note that this device has the game: ' + [...new Set(talk())].join(' '));
    const row = label => page.evaluate(l => { const b = [...document.querySelectorAll('.panel.options .opt')].find(x => x.firstChild.textContent === l); b?.click(); return b?.innerText.replace(/\s+/g, ' '); }, label);
    await page.evaluate(() => BK.app.menus.open('options'));
    await row('Privacy policy'); await row('Support');
    ok((await posts(page)).filter(m => m.cmd === 'app.openExternal').map(m => m.args.url).join(' ') === 'https://billionaire-kart.okgodoit.com/privacy/ https://billionaire-kart.okgodoit.com/support/', 'store edition: Options opens the privacy policy and support outside the game');
    const sharing = page.locator('.opt-info button[aria-pressed]');
    await sharing.click();
    ok(await sharing.getAttribute('aria-pressed') === 'false' && await ids() === 'billionaire-kart-tally-on', 'store edition: one switch turns statistics off, and the id and everything unsent are gone: ' + await ids());
    await page.waitForTimeout(1000);   // a batch that was already on its way
    const sent = talk().filter(p => p === '/api/tally').length;
    await page.evaluate(() => { BK.app.menus.back(); BK.app.goOnline(); });
    ok(await state(page, 'ready'), 'store edition: Online connects from the app\'s own copy');
    const room = await page.evaluate(async you => {
      const members = [{ id: you, handle: { title: 1, number: 2 }, racer: 'elon', connected: true, name: null }, { id: 'm2', handle: { title: 5, number: 77 }, racer: 'sam', connected: true, name: 'Aunt Pat' }];
      const room = { code: 'BCDF', public: false, host: 'm2', phase: 'lobby', rules: { mode: 'single', cc: 150, level: 'normal', cpus: true, pick: 'vote' }, members }, O = BK.app.online;
      O.route(room); await new Promise(r => setTimeout(r, 600));
      const lobby = document.querySelector('.menu-layer'), seen = lobby.innerText; lobby.querySelector('.ol-name-btn')?.click(); const field = lobby.querySelector('input.ol-name-in')?.value;
      O.route({ ...room, phase: 'results', last: { trackId: 'davos', results: members.map((m, i) => ({ member: m.id, racer: m.racer, rank: i + 1, time: 90 + i, points: 10 })) } }); await new Promise(r => setTimeout(r, 1500));
      const results = document.querySelector('.menu-layer').innerText, tag = O.nameOf('m2', room);   // asked here: a public room forgets typed names
      O.leaveRoom(); O.leaving = false; const open = { ...room, code: 'PQRS', public: true };
      O.route(open); await new Promise(r => setTimeout(r, 600));
      const layer = document.querySelector('.menu-layer');
      return { seen, field, results, tag, names: __socks.flatMap(s => s.sent).filter(m => m.t === 'name'), pub: layer.innerText, pubFields: layer.querySelectorAll('input').length, pubTag: O.nameOf('m2', open) };
    }, you);
    ok(room.field === 'Typed Before' && room.names.length === 1 && room.names[0].name === 'Typed Before' && /Aunt Pat/i.test(room.seen) && /Aunt Pat/i.test(room.results) && room.tag === 'Aunt Pat',
      'store edition: a friends\' room has the field with the name typed before, sends it once, and shows what a friend typed: ' + JSON.stringify(room).slice(0, 400));
    ok(room.pubFields === 0 && /Unpaid Intern #77/i.test(room.pub) && room.pubTag === 'Unpaid Intern #77' && !/aunt pat|typed before/i.test(room.pub), 'store edition: a public room has no field and shows preset names only: ' + room.pub.slice(0, 200));
    await page.waitForTimeout(16000);
    ok(talk().filter(p => p === '/api/tally').length === sent && await ids() === 'billionaire-kart-tally-on', 'store edition: nothing more is sent once statistics are off');
    await page.evaluate(() => localStorage.removeItem('billionaire-kart-tally-on'));   // the web view's storage was emptied; the app still has the save
    await page.reload(); await toMain(page); await page.waitForTimeout(16000);
    await page.evaluate(() => BK.app.menus.open('options'));
    ok(talk().filter(p => p === '/api/tally').length === sent && await sharing.getAttribute('aria-pressed') === 'false', 'store edition: the save remembers that they are off');
    await sharing.click();
    await page.evaluate(() => BK.app.menus.back()); await page.waitForTimeout(16000);
    ok(talk().filter(p => p === '/api/tally').length > sent, 'store edition: and on again when the player says so');
    // A room can stay open while the player changes the switch in iOS Settings.
    const codes = await page.evaluate(async () => {
      const A = BK.app;
      if (!A.online) await A.goOnline();
      const O = A.online, urls = [], encode = await O.qr;
      O.qr = Promise.resolve((url, opts) => { urls.push(new URL(url)); return encode(url, opts); });
      const room = { code: 'BCDF', unified: true, members: [{ id: O.you, screenHint: 'Blue TV' }] };
      const { qr, big } = O.invitation(room);
      document.body.append(qr, big);
      await O.qr;
      const first = qr.innerHTML;
      A.shareStatistics(false);
      const off = qr.innerHTML, both = off === big.firstChild.innerHTML;
      const second = O.invitation(room);
      await O.qr;
      A.shareStatistics(true);
      const last = qr.innerHTML;
      qr.remove(); big.remove();
      return { both, off: !!off && off !== first && second.qr.innerHTML === off, fresh: last !== off && last !== first,
        ids: urls.map(u => u.searchParams.get('i')), screens: urls.map(u => u.searchParams.get('screen')) };
    });
    ok(codes.both && codes.off && codes.fresh && codes.ids[0] && !codes.ids[1] && !codes.ids[2] && codes.ids[3] &&
      codes.screens.every(s => s === 'Blue TV'), 'an open QR invitation drops the previous visit on opt-out, keeps the display, and gets a new code on opt-in');
    await clean(c, 'store edition');
  }
  {
    // told it is out of date on the way in from a room link: progress, then the new version with the room to go to
    const c = await open({ shell: device({ launchUrl: '/?room=BCDF', hold: ['update.get'] }), route: fakes({ hello: 'old' }), first: ['title', 'online'] });
    const { page } = c;
    ok(await state(page, 'updating'), 'device copy, out of date: the hub says it is updating');
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'update.progress', data: { done: 1048576, total: 3145728 } }));
    await wait(page, 300);
    const w = await words(page);
    ok(/Updating the game 1\.0 of 3\.0 MB/.test(w) && await page.evaluate(() => (b => b.parentNode.offsetWidth > 100 && Math.round(b.offsetWidth / b.parentNode.offsetWidth * 100))(document.querySelector('.ol-update .ol-bar i'))) === 33, 'device copy, out of date: how far it is: ' + w);
    await page.evaluate(() => window.__answer('update.get', { result: 'ready' }));
    await wait(page, 400);
    const u = await updates(page);
    ok(u.map(m => m.cmd).join() === 'update.get,update.use' && u[1].args.url === SITE + '/?go=online&room=BCDF', 'device copy, out of date: the new version carries on into the room: ' + JSON.stringify(u.at(-1)?.args));
    await clean(c, 'device copy update');
  }
  for (const [what, cfg, want] of [
    ['a failed update', { replies: { 'update.get': { ok: true, value: { result: 'failed' } } } }, /Couldn’t update the game Check your connection and try again\. Try again Back/],
    ['an app that cannot run the new version', { store: 'appstore', replies: { 'update.get': { ok: true, value: { result: 'store' } } } }, /Versions on different laps .*App Store.*Try again Back/],
    ['an app without updates', { caps: ['store', 'links'] }, /Versions on different laps .*update\. Try again Back/],
  ]) {
    const c = await open({ shell: device(cfg), route: fakes({ hello: 'old' }) });
    const { page } = c;
    await toMain(page); await page.waitForFunction(() => BK.app.onlineState === 'ok', null, { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => document.querySelector('.main-nav .btn.c4').click());
    await page.waitForFunction(() => ['stuck', 'store'].includes(BK.app.online?.state), null, { timeout: 15000 }).catch(() => {});
    await wait(page, 300);
    ok(want.test(await words(page)), `device copy, ${what}: ${await words(page)}`);
    await page.keyboard.press('Escape'); await wait(page, 400);
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'main'), `device copy, ${what}: Back leaves it`);
    await clean(c, what);
  }
  {
    // A deploy can land between welcome and Find. The same shell ships on TestFlight and the App Store.
    const c = await open({ shell: device({ store: 'appstore', caps: ['store', 'links'] }), route: fakes() });
    const { page } = c;
    await toMain(page);
    await page.locator('.main-nav .btn.c4').click();
    await page.locator('.ol-modes .c1').click();
    const reject = () => page.evaluate(() => __socks.at(-1).onmessage({ data: JSON.stringify({ t: 'old', race: 'bbbbbbbbbbbbbb' }) }));
    await reject();
    ok(await state(page, 'store') && !/App Store/.test(await words(page)) && !(await updates(page)).length,
      'a fixed Apple build can retry without being sent to the wrong store');
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    ok(await state(page, 'ready') && await page.evaluate(() => __socks.length === 2 && __socks.every(s => s.sent.filter(m => m.t === 'find').length === 1)),
      'after the deploy, Try again resumes matchmaking once');
    await reject();
    await page.locator('.ol-state').getByRole('button', { name: 'Back', exact: true }).click();
    await page.locator('.main-nav .btn.c4').click();
    ok(await state(page, 'ready') && await page.evaluate(() => !__socks.at(-1).sent.some(m => m.t === 'find')),
      'Back cancels the pending search');
    await clean(c, 'TestFlight version mismatch');
  }
  // which other versions an app can load, as it tells the server: none for a store build, the site's own for one whose
  // shell only knows that, any for one that can fetch the kept ones too, and then it is asked for that one
  for (const [caps, move] of [[['store', 'links'], 'none'], [['store', 'links', 'updates'], 'site'], [['store', 'links', 'updates', 'updates.kept'], 'any']]) {
    const c = await open({ shell: device({ caps, launchUrl: '/?room=BCDF', hold: ['update.get'] }), route: fakes({ hello: 'kept' }), first: ['title', 'online'] });
    const { page } = c;
    await page.waitForFunction(() => ['updating', 'store', 'stuck'].includes(BK.app.online?.state), null, { timeout: 15000 }).catch(() => {});
    const hello = await page.evaluate(() => __socks[0].sent[0]), ask = (await updates(page))[0];
    ok(hello.move === move && hello.to === 'BCDF' && (move !== 'any' ? !ask : JSON.stringify(ask.args) === JSON.stringify({ race: 'aaaaaaaaaaaaaa', at: '/v/aaaaaaaaaaaaaa/' })), `device copy: hello says move "${hello.move}" and where it is headed` + (ask ? `, and the app is asked for ${JSON.stringify(ask.args)}` : ''));
    await clean(c, 'device copy, move ' + move);
  }
  // the app runs a kept version, for a race with a store player: Back from Online asks for the usual one, at its main menu.
  // With the usual one, Back asks for nothing
  for (const kept of [true, false]) {
    const c = await open({ shell: device({ caps: ['store', 'links', 'updates', 'updates.kept'], kept, launchUrl: '/?go=online' }), route: fakes(), first: ['title', 'main', 'online'] });
    const { page } = c;
    ok(await state(page, 'ready'), `device copy${kept ? ', a kept version' : ''}: into Online with no tap`);
    await page.keyboard.press('Escape'); await wait(page, 400);
    const u = await updates(page);
    ok(kept ? u.length === 1 && u[0].cmd === 'update.use' && u[0].args.url === SITE + '/?go=menu' : u.length === 0, `device copy${kept ? ', a kept version' : ''}: Back from Online asks the app for ${JSON.stringify(u.map(m => [m.cmd, m.args.url]))}`);
    await clean(c, 'device copy, leaving Online');
  }
  {
    // where that leads: the main menu, not the title, and not into Online
    const c = await open({ shell: device({ launchUrl: '/?go=menu' }), route: fakes(), first: ['main'] });
    ok(await c.page.evaluate(() => BK.app.menus.screen?.spec.name === 'main' && !BK.app.online), 'device copy, back from a kept version: the main menu');
    await clean(c, 'device copy, ?go=menu');
  }
  {
    // no server to be reached: a challenge link says why, and the same link twice is one screen
    const c = await open({ shell: device(), route: fakes({ up: false }), quiet: true });
    const { page } = c;
    await toMain(page); await wait(page, 500);
    for (let n = 0; n < 2; n++) { await page.evaluate(u => window.__deliver({ v: 1, ev: 'link.open', data: { url: u, source: 'scheme' } }), SITE + '/?c=AbCdEf123456'); await wait(page, 700); }
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'linkUnreachable'), 'device copy, offline: a challenge link says the online server cannot be reached');
    await page.keyboard.press('Enter'); await wait(page, 400);
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'main'), 'device copy, offline: Back from that screen to the main menu');
    const held = await page.evaluate(async () => {
      const { routeLink } = await import('/src/platform/links.js');
      const a = BK.app, original = a.checkOnline;
      let reply;
      a.checkOnline = () => new Promise(resolve => { reply = resolve; });
      routeLink(a, { challenge: 'AbCdEf123456' });
      a.checkOnline = original;
      const online = a.online;
      a.online = { room: { code: 'BCDF' } };
      reply('down'); await Promise.resolve();
      a.online = online;
      return a.menus.screen?.spec.name === 'main' && a.pendingLink?.challenge === 'AbCdEf123456';
    });
    ok(held, 'device copy: a slow challenge failure waits while the player is in a room');
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'linkUnreachable');
    await clean(c, 'device copy offline');
  }
}

async function privateCode(device, fakes) {
  // Build 2250 hit a version refusal while asking for a code. Closing Players
  // to show an update used to cancel that update and leave an idle Online hub.
  const c = await open({ phone: true, viewport: { width: 402, height: 874 },
    shell: device({ store: 'appstore', caps: ['store', 'links'] }),
    route: async ctx => { await ctx.clock.install(); await fakes({ hello: 'silent' })(ctx); } });
  const { page } = c;
  await toMain(page);
  for (const sel of ['.main-nav .c1', '.card.cup', '.players-button']) await page.locator(sel).first().tap();
  const reply = (i, m) => page.evaluate(([i, m]) => __socks[i].onmessage({ data: JSON.stringify(m) }), [i, m]);
  const hello = i => page.waitForFunction(i => __socks[i]?.sent[0]?.t === 'hello', i);
  const players = () => page.evaluate(() => {
    const { menus, flow, online } = BK.app;
    return menus.screen.spec.name === 'privateRoom' && flow.cup.id === window.__cup && !online.conn &&
      !online.updating && !online.waitingForGroup && !online.openingGroup && !document.querySelector('.pr-foot .go').disabled;
  });
  await hello(0);
  await page.evaluate(() => { window.__cup = BK.app.flow.cup.id; });
  await reply(0, { t: 'old', race: 'bbbbbbbbbbbbbb' });
  await page.clock.fastForward(11000);
  ok(await players(), 'a version refusal keeps the cup and local controls in Players');
  const again = () => page.getByRole('button', { name: 'Try again', exact: true }).tap({ timeout: 5000 });
  const welcome = { t: 'welcome', you: 'm1', now: 0 };
  await again(); await hello(1);
  await reply(1, welcome);
  await page.clock.fastForward(11000);
  ok(await players(), 'a missing room code after welcome gives local players another try');
  await again(); await hello(2);
  await reply(2, welcome);
  const request = await page.evaluate(() => __socks[2].sent.find(m => m.t === 'create'));
  ok(request?.unified && request.rules.cup === await page.evaluate(() => window.__cup), 'Try again asks for the original cup on the new socket');
  await reply(2, { t: 'err', code: 'full' });
  await again();
  ok(await page.evaluate(() => __socks.length === 3 && __socks[2].sent.filter(m => m.t === 'create').length === 2),
    'a rejected code can be retried on the same live connection');
  await reply(2, { t: 'room', room: { code: 'BCDF', phase: 'lobby', unified: true, host: 'm1', rules: request.rules,
    members: [{ id: 'm1', screen: 'm1', connected: true, handle: { title: 0, number: 1 }, racer: request.racer }] } });
  await page.clock.fastForward(11000);
  ok(await page.evaluate(() => document.querySelector('.pr-code strong')?.textContent === 'BCDF' &&
    BK.app.menus.screen.spec.name === 'privateRoom'), 'the new code stays on the same screen past the deadline');
  await clean(c, 'private code retry');

  // A copy that can update should hand off once, without Players canceling it.
  const moving = await open({ shell: device({ hold: ['update.get'] }), route: fakes({ hello: 'old' }) });
  const p = moving.page;
  await toMain(p);
  await p.locator('.main-nav .c2').click();
  await p.locator('.players-button').click();
  await p.waitForFunction(() => window.__posts.some(m => m.cmd === 'update.get'));
  await p.evaluate(() => window.__answer('update.get', { result: 'ready' }));
  await wait(p, 400);
  ok((await posts(p)).some(m => m.cmd === 'update.use' && m.args.url.endsWith('/?go=create')),
    'closing Players for an update hands the pending invitation to the new copy');
  await clean(moving, 'private code update');
}

/** Online is always on an app's main menu: from the first frame, in the same place, whatever the server does. Pressed while it
    does not answer, the hub says so, and Try again gets in once it does. Playing offline waits for nothing. */
async function onlineAlways() {
  for (const [label, form, size, how] of [['a phone', 'phone', [844, 390], 'tap'], ['a phone upright', 'phone', [390, 844], 'tap'], ['a tablet', 'tablet', [1024, 768], 'pad'], ['a desktop', 'desktop', [1280, 720], 'key']]) {
    const srv = { mode: 'silent' };
    const route = async ctx => {
      const answer = (path, body) => ctx.route(u => u.origin === 'https://race.example' && u.pathname === path, r => srv.mode === 'silent' ? undefined : srv.mode === 'down' ? r.abort() : r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(body) }));
      await answer('/api/nearby', { rooms: [] }); await answer('/healthz', { ok: true, protocol: 1 }); await answer('/api/session', { id: 'm1', handle: { title: 0, number: 1234 }, rating: { valuation: 0 } });
    };
    // Start at the device's size. A resize in the middle of boot measures the previous layout on the first frame.
    const c = await open({ phone: form !== 'desktop', viewport: { width: size[0], height: size[1] },
      shell: { form, platform: form === 'desktop' ? 'desktop' : 'ios', mode: 'bundled', site: 'https://race.example', caps: ['store', 'links'] }, route, quiet: true });
    const { page } = c;
    await page.waitForFunction(() => !document.getElementById('boot') && !BK.app.staging, null, { timeout: 60000 });
    const look = () => page.evaluate(() => { const b = document.querySelector('.main-nav .btn.c4'), boxes = [...document.querySelectorAll('.main-nav .btn')].map(e => [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight].join()); return { shown: !!b.offsetParent, sub: b.querySelector('.btn-sub').textContent, boxes: boxes.join(' '), inside: b.getBoundingClientRect().right <= innerWidth && b.getBoundingClientRect().bottom <= innerHeight }; });
    await page.evaluate(() => { BK.app.onlineState = undefined; BK.app.menus.reset('main'); });
    const first = await look();
    await page.waitForTimeout(700);   // (the menu's own way in has ended)
    await page.evaluate(() => { const b = document.querySelector('.main-nav .btn.c4'); BK.app.onOnlineState?.('down'); return b.isConnected; });
    const down = await look();
    await page.evaluate(() => BK.app.onOnlineState?.('ok'));
    const up = await look();
    ok(first.shown && first.inside && [first, down, up].every(s => s.sub === 'Public races') && down.boxes === up.boxes && first.boxes === up.boxes, `Online in ${label} app: there from the first frame, before any answer, down, and up, with nothing moving: ${JSON.stringify([first, down, up].map(s => [s.shown, s.inside, s.boxes === up.boxes]))}`);
    // offline, every way to play alone opens at once
    const quick = await page.evaluate(() => { const t = performance.now(), seen = []; for (const n of ['Grand Prix', 'Quick Race', 'Time Trial']) { BK.app.menus.reset('main'); [...document.querySelectorAll('.main-nav .btn')].find(b => b.querySelector('.btn-label').textContent === n).click(); seen.push(BK.app.menus.screen.spec.name); } BK.app.menus.reset('main'); return { seen: seen.join(), ms: performance.now() - t }; });
    ok(quick.seen === 'cups,racers,racers' && quick.ms < 2000, `Online in ${label} app: with no answer, the other modes open at once (${Math.round(quick.ms)} ms)`);
    // into Online before the first answer; then the server turns out to be down
    srv.mode = 'down';
    const press = async word => {
      await page.evaluate(w => BK.app.menus.focus([...document.querySelectorAll('.menu-screen .btn')].find(b => b.querySelector('.btn-label').textContent === w), false), word);
      if (how === 'key') await page.keyboard.press('Enter');
      else if (how === 'pad') await page.evaluate(() => BK.app.menus.handle('confirm', 'pad0'));
      else await page.evaluate(() => BK.app.menus.focusEl.click());
    };
    await press('Online');
    const gone = () => page.waitForFunction(() => BK.app.online?.state === 'failed' && BK.app.menus.screen?.spec.name === 'online' && [...document.querySelectorAll('.screen-online .btn')].some(b => b.textContent === 'Try again'), null, { timeout: 30000 }).then(() => true, () => false);
    const said = await gone(), ring = await page.evaluate(() => BK.app.menus.focusEl?.textContent);
    ok(said && ring === 'Try again', `Online in ${label} app, pressed with the server away: it says so, with the focus on Try again (${ring})`);
    await press('Try again');
    ok(await gone(), `Online in ${label} app: Try again while it is still away says so again`);
    await press('Back');
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'main' && !!document.querySelector('.main-nav .btn.c4').offsetParent), `Online in ${label} app: Back leads to the main menu, with Online still there`);
    await press('Online'); await gone();
    srv.mode = 'up';
    await press('Try again');
    const past = await page.waitForFunction(() => BK.app.online?.me?.id === 'm1' && !!BK.app.online.conn, null, { timeout: 20000 }).then(() => true, () => false);
    ok(past, `Online in ${label} app: once the server is back, Try again gets through to it`);
    await clean(c, `Online in ${label} app`);
  }
}

/* 20. the menu bar of a Mac app (src/platform/menubar.js): what can be chosen on each screen, and that an item does what
   the same button does. */
async function menubarCases() {
  const choose = async (page, id, ms = 900) => { await page.evaluate(id => window.__deliver({ v: 1, ev: 'menubar.choose', data: { id } }), id); await wait(page, ms); };
  const told = async page => { await wait(page, 400); return (await posts(page)).filter(m => m.cmd === 'menubar.state').at(-1)?.args; };
  const can = async page => { const t = await told(page); return Object.keys(t.items).filter(id => t.items[id] && !['localName', 'pair', 'phones', 'rescue'].includes(id)).sort().join(' '); };
  const at = page => page.evaluate(() => BK.app.menus.screen?.spec.name + (BK.app.flow?.mode ? ':' + BK.app.flow.mode : ''));
  const set = (...ids) => [...ids, 'support', 'privacy', 'website', 'sound'].sort().join(' ');
  const SVC2 = ['achievements', 'leaderboards'], MENUS = set(...SVC2, 'settings', 'gp', 'quick', 'trial', 'online', 'records', 'howto', 'tv', 'keyboard', 'pad', 'items', 'find', 'create', 'join', 'watchMenu', 'onlineName', 'onlineBoard');
  const c = await open({ shell: { platform: 'macos', os: 'macos', form: 'desktop', caps: ['store', 'links', 'openExternal', 'quit', 'window', 'menubar', 'services', 'services.achievements', 'services.leaderboards'],
    replies: { ...SIGNED_IN, 'app.openExternal': { ok: true, value: {} }, 'services.show': { ok: true, value: {} } } } });
  const { page } = c;
  await page.waitForFunction(() => window.__posts.some(m => m.cmd === 'menubar.state'), null, { timeout: 30000 });
  ok((await can(page)) === MENUS, 'menu bar, title: every way to play, Settings, Records, and Help; and no race items: ' + await can(page));
  await choose(page, 'localName');
  ok((await at(page)).startsWith('localName'), 'Player opens the local name editor without starting a race');
  await page.evaluate(() => BK.app.menus.reset('main')); await wait(page, 700);
  for (const id of ['keyboard', 'pad', 'tv', 'items']) {
    await choose(page, id);
    ok((await at(page)).split(':')[0] === id, 'direct access to ' + id);
  }
  const went = [];
  for (const id of ['gp', 'quick', 'trial', 'settings', 'records', 'howto']) {
    await choose(page, id);
    await page.waitForFunction(() => !BK.app.wipe.active);
    if (id === 'trial') ok(await page.evaluate(() => !BK.app.attract && !BK.app.session && !BK.app.staging),
      'switching directly from Quick Race to Time Trial does not start a demo behind the picker');
    went.push(await at(page));
  }
  ok(went.join() === 'cups:gp,racers:vs,racers:timetrial,options:timetrial,records:timetrial,howto:timetrial', 'menu bar: each item opens what its button opens: ' + went.join());
  await choose(page, 'settings');
  ok((await page.evaluate(() => BK.app.menus.stack.map(s => s.name).join())) === 'main,racers', 'menu bar: Settings again goes back to the Options that are open underneath');
  const picking = [];
  for (const name of ['setup', 'racers', 'cups', 'tracks', 'options', 'howto', 'records']) { await page.evaluate(n => { const A = BK.app; A.flow = { mode: n === 'cups' ? 'gp' : 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' }; A.menus.reset('main'); A.menus.open(n, { player: 0 }); }, name); await page.waitForFunction(() => !BK.app.wipe?.active, null, { timeout: 30000 }); picking.push(await can(page)); }
  ok(picking.every(p => p === MENUS), 'menu bar: while a racer, a cup, or a track is picked, every way to play stays');
  await choose(page, 'create');
  ok((await at(page)) === 'privateRoom:vs', 'Race with Friends opens Players for a new quick race');
  await page.evaluate(() => BK.app.menus.reset('main'));
  await page.waitForFunction(() => !BK.app.wipe?.active);
  await choose(page, 'quick');
  await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'racers' && !BK.app.wipe?.active);
  await page.evaluate(() => { window.__lineup = BK.app.flow; });
  await choose(page, 'create');
  ok((await at(page)) === 'privateRoom:vs' && await page.evaluate(() => BK.app.flow === window.__lineup), 'adding friends from the racer picker keeps the lineup');
  await page.evaluate(() => BK.app.menus.reset('main'));
  await page.waitForFunction(() => !BK.app.wipe?.active);
  // Drive the real Online screens with a local, already connected player. No messages leave this test.
  await page.evaluate(async () => {
    const A = BK.app, O = A.online = new (await import('/src/ui/online.js')).Online(A);
    await O.css;
    O.me = { id: 'm1', handle: { title: 148, number: 7135 }, rating: {} };
    window.__sent = [];
    O.conn = { you: 'm1', ready: true, opts: {}, now: () => performance.now(), send: m => window.__sent.push(m), close() {} };
    O.state = 'ready';
  });
  await choose(page, 'join');
  ok((await at(page)).startsWith('onlineJoin'), 'Game opens code entry on the connected account');
  await choose(page, 'onlineName');
  ok((await at(page)).startsWith('onlineName'), 'Player opens the connected account’s name editor');
  await page.evaluate(() => {
    const O = BK.app.online;
    O.route({ code: 'BCDF', public: false, host: 'm1', phase: 'lobby', capacity: 6, rules: { mode: 'single', cc: 150, cpus: true, level: 'normal' },
      members: [{ id: 'm1', handle: O.me.handle, racer: 'elon', connected: true }] });
  });
  await wait(page, 800);
  const lobby = (await told(page)).items;
  ok(lobby.roomName && lobby.changeRacer && lobby.shareRoom && lobby.rules && !lobby.start && !lobby.gp, 'a room of one offers editing and invitations, and cannot start: ' + JSON.stringify(lobby));
  await choose(page, 'roomName');
  await page.locator('.ol-name-in').fill('Morgan', { timeout: 5000 });
  await page.keyboard.press('Enter');
  await page.evaluate(() => {
    const O = BK.app.online;
    O.route({ ...O.room, members: [...O.room.members, { id: 'm2', handle: { title: 1, number: 2 }, racer: 'bill', connected: true }] });
  });
  ok((await told(page)).items.start, 'a ready second player enables Start Race');
  await choose(page, 'start');
  ok(await page.evaluate(() => __sent.some(m => m.t === 'start') && __sent.some(m => m.t === 'name' && m.name === 'Morgan')), 'start and rename use the room’s own actions');
  await choose(page, 'leaveRoom');
  ok(await page.evaluate(() => !BK.app.online.room && BK.app.menus.screen.spec.name === 'online'), 'Leave Room returns to Online');
  await page.evaluate(() => { BK.app.online.exit(); BK.app.menus.reset('main'); });
  await wait(page, 800);
  await page.evaluate(() => { BK.app.goOnline = opts => { window.__online = opts?.go || true; }; });
  await choose(page, 'onlineName');
  ok(await page.evaluate(() => window.__online === 'onlineName'), 'Player asks for the online name editor');
  await choose(page, 'online');
  ok(await page.evaluate(() => window.__online === true), 'menu bar: Online is the main menu\'s button');
  await choose(page, 'sound'); const off = await told(page); await choose(page, 'sound');
  ok(off.sound === false && (await told(page)).sound === true, 'menu bar: Sound turns all sound off and on');
  for (const id of ['support', 'privacy', 'website', 'achievements', 'leaderboards']) await choose(page, id, 100);
  const out = (await posts(page)).filter(m => m.cmd === 'app.openExternal' || m.cmd === 'services.show').map(m => m.args.url || m.args.view);
  const web = 'https://billionaire-kart.okgodoit.com';
  ok(out.join() === `${web}/support/,${web}/privacy/,${web}/,achievements,leaderboard`, 'menu bar: the website\'s pages and Game Center: ' + out.join());
  // a race
  const RACE = (...more) => set(...SVC2, 'settings', 'howto', 'tv', 'pause', 'restart', 'leave', 'keyboard', 'pad', 'raceSettings', 'raceHelp', 'items', ...more);
  await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' }; A.motionNeedsTap = false; A.startSingle('silicon-valley'); });
  await page.waitForFunction(() => BK.app.session?.phase === 'intro', null, { timeout: 60000 });
  ok((await can(page)) === set(...SVC2), 'menu bar, the flyover: nothing that would cut into it');
  await page.evaluate(() => BK.session.skipIntro()); await racing(page);
  ok((await can(page)) === RACE() && (await told(page)).paused === false, 'menu bar, a race: Pause, Restart Race, Leave Race, and no other way to play: ' + await can(page));
  await page.keyboard.down('w'); await wait(page, 200);
  await page.keyboard.down('Meta'); await page.keyboard.down('1'); await wait(page, 200);
  ok(await page.evaluate(() => BK.app.input.keys.size === 0), 'menu bar: a Command key never drives, and lets go of what was held');
  await page.keyboard.up('1'); await page.keyboard.up('Meta'); await page.keyboard.up('w');
  await choose(page, 'gp');
  ok(await page.evaluate(() => !BK.app.attract && BK.app.session.phase === 'racing' && !BK.app.menus.visible), 'menu bar: an item that is gray does nothing, even when it is sent');
  await choose(page, 'pause'); const paused = [await at(page), (await told(page)).paused];
  await choose(page, 'settings'); paused.push(await at(page), (await told(page)).paused);
  await choose(page, 'pause'); paused.push(await page.evaluate(() => !BK.session.paused && !BK.app.menus.visible));
  ok(paused.join() === 'pause:vs,true,options:vs,true,true', 'menu bar: Pause, Settings over it, and Resume from there: ' + paused.join());
  await choose(page, 'settings');
  ok((await page.evaluate(() => [BK.session.paused, ...BK.app.menus.stack.map(s => s.name), BK.app.menus.screen.spec.name].join())) === 'true,pause,options', 'menu bar: Settings in a race pauses it first');
  await page.evaluate(() => { window.__was = BK.session; }); await choose(page, 'restart', 1500);
  await page.waitForFunction(() => BK.session && BK.session !== window.__was && !BK.app.menus.visible, null, { timeout: 60000 }).catch(() => {});
  ok(await page.evaluate(() => BK.session !== window.__was && BK.session.config.trackId === 'silicon-valley'), 'menu bar: Restart Race');
  await page.evaluate(() => BK.session.skipIntro()); await racing(page);
  await choose(page, 'leave');
  await page.waitForFunction(() => BK.app.attract && BK.app.menus.screen?.spec.name === 'main', null, { timeout: 30000 }).catch(() => {});
  ok((await at(page)) === 'main:vs', 'menu bar: Leave Race');
  await page.waitForFunction(() => !BK.app.wipe?.active);
  const results = await page.evaluate(async () => {
    const { RACERS } = await import('/src/content/racers.js'), { TRACKS } = await import('/src/content/tracks.js');
    const { menuState, choose } = await import('/src/platform/menubar.js'), A = BK.app;
    const run = { racer: RACERS[0], rank: 1, playerIndex: 0, isPlayer: true, time: 42, kart: { lapTimes: [42] } };
    const show = gp => {
      A.menus.reset('results', { track: TRACKS[0], results: [run], gp });
      return menuState(A).items;
    };
    A.attract = false;
    A.session = { config: { mode: 'vs' }, race: { state: 'done' }, frame() {}, dispose() {} };
    const single = show(null), cup = { index: 0, count: 2, totals: {} }, first = show(cup), last = show({ ...cup, index: 1, last: true });
    const stale = choose(A, 'again');
    A.menus.reset('main');
    return single.again && single.main && single.tracks && single.shareResult && !single.gp &&
      first.next && !first.again && !first.main && last.standings && !last.next && !stale;
  });
  ok(results, 'Race follows the results screen through a rematch, a cup, and final standings, rejecting a stale rematch');
  // a cup between two races, and an online room: leaving either is theirs to ask
  ok((await can(page)) === set(...SVC2), 'menu bar, results: no way out but the results\' own');
  await page.evaluate(() => { const A = BK.app; A.session = null; A.online = { room: { public: true } }; });
  ok((await can(page)) === set(...SVC2), 'menu bar, an online room: nothing that would drop it');
  // leaving a public race counts as last place: the menu item only goes as far as the button that says so
  const left = await page.evaluate(async () => {
    const { choose } = await import('/src/platform/menubar.js'), did = [];
    const M = { visible: false, stack: [], screen: null, focus: e => did.push('focus ' + e), reset() {} };
    const app = pub => ({ menus: M, session: { net: {}, phase: 'racing', race: { state: 'racing', players: [{ finished: false }] } }, attract: false, online: { room: { public: pub }, leaveRace: () => did.push('left') },
      pause() { did.push('pause'); M.visible = true; M.screen = { spec: { name: 'onlinePause' }, el: { querySelector: () => 'Leave race' } }; } });
    choose(app(false), 'leave'); choose(app(true), 'leave');
    return did.join();
  });
  ok(left === 'left,pause,focus Leave race', 'menu bar, an online race: Leave Race leaves a friends\' race, and asks in a public one: ' + left);
  await clean(c, 'menu bar');
}

/* 21. leaving the game for another app and coming back. A friends' room: a seat that was given away meanwhile is asked for
   again by the room's code, only "no_room" means closed, and time the page was stopped is not held against the server. */
async function awayCases() {
  const ME = '00000000-0000-0000-0000-000000000001', SITE = 'http://localhost:59999';
  {
    const route = async ctx => {
      await ctx.route(SITE + '/**', r => {
        const path = new URL(r.request().url()).pathname, headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
        const json = path === '/api/nearby' ? { rooms: [] } : path === '/healthz' ? { ok: true, protocol: 1, minProtocol: 1 } : path === '/api/session' ? { id: ME, token: 't', handle: { title: 1, number: 2 }, rating: { valuation: 1000000, races: 0 } } : null;
        return r.request().method() !== 'OPTIONS' && json ? r.fulfill({ status: 200, headers, json }) : r.fulfill({ status: 204, headers });
      });
      await ctx.addInitScript(me => {
        // a server that welcomes everyone, and says nothing more than the case tells it to (__say); __drop cuts the line
        const socks = window.__socks = [];
        window.WebSocket = class { constructor() { this.readyState = 0; this.sent = []; socks.push(this); if (!window.__deaf) setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 10); }
          send(d) { const m = JSON.parse(d); this.sent.push(m); if (m.t === 'hello') setTimeout(() => window.__say({ t: 'welcome', you: me, now: 0 }), 10); }
          close() { this.readyState = 3; } };
        window.__say = m => socks.at(-1).onmessage?.({ data: JSON.stringify(m) });
        window.__drop = () => { const s = socks.at(-1); s.readyState = 3; s.onclose?.(new CloseEvent('close', { code: 1006 })); };
        // the 30 seconds that a lost connection gets: kept here, so that the case can say when they are over
        const later = window.setTimeout; window.setTimeout = (fn, ms, ...a) => { if (ms === 30000) window.__lost = fn; return later(fn, ms, ...a); };
      }, ME);
    };
    const c = await open({ shell: { mode: 'bundled', site: SITE, caps: ['store', 'links', 'updates'] }, route, local: { [KEY]: save({ online: { name: 'Ada' } }) } });
    const { page } = c;
    const said = t => page.evaluate(t => __socks.at(-1).sent.filter(m => m.t === t), t);
    const at = () => page.evaluate(() => ({ screen: BK.app.menus.screen?.spec.name, room: BK.app.online.room?.code, state: BK.app.online.state, words: document.querySelector('.menu-layer').innerText.replace(/\s+/g, ' '), pill: document.querySelector('.ol-pill')?.textContent }));
    const room = () => page.evaluate(me => __say({ t: 'room', room: { code: 'BCDF', public: false, host: me, phase: 'lobby', until: null, rules: { mode: 'single', cup: null, cc: 150, level: 'normal', cpus: true, pick: 'vote' }, members: [{ id: me, handle: { title: 1, number: 2 }, name: null, racer: 'elon', ready: false, connected: true, spectating: false, valuation: null, track: null, away: false }], race: null, offer: null, cupState: null, last: null } }), ME);
    const back = async () => { await page.evaluate(() => __drop()); await page.waitForFunction(() => BK.app.online.conn?.ready, null, { timeout: 10000 }); };
    await toMain(page);
    await page.evaluate(() => BK.app.goOnline({ room: 'BCDF' }));
    await page.waitForFunction(() => __socks.at(-1)?.sent.some(m => m.t === 'preview' && m.code === 'BCDF'), null, { timeout: 15000 });
    ok(!(await said('join')).length, 'the code is checked before asking for a kart');
    await page.evaluate(() => __say({ t: 'preview', room: { code: 'BCDF', public: false } }));
    await page.waitForFunction(() => __socks.at(-1)?.sent.some(m => m.t === 'join'), null, { timeout: 15000 });
    await room(); await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'onlineRoom', null, { timeout: 10000 });
    // back, and the server still has the seat: nothing is asked
    await back(); await room(); await page.waitForTimeout(2800);
    ok((await said('join')).length === 0 && (await at()).screen === 'onlineRoom', 'back in a friends\' room with the seat still held: nothing to ask for');
    // back, and it does not
    await back();
    await page.waitForFunction(() => __socks.at(-1).sent.some(m => m.t === 'join'), null, { timeout: 10000 }).catch(() => {});
    const asked = { join: await said('join'), racer: await said('racer'), screen: (await at()).screen };
    await room(); await page.waitForTimeout(3000);
    const after = { ...await at(), joins: (await said('join')).length, name: await said('name') };
    ok(asked.join.length === 1 && asked.join[0].code === 'BCDF' && asked.racer[0]?.id === 'elon' && asked.screen === 'onlineRoom' && after.joins === 1 && after.room === 'BCDF' && after.name[0]?.name === 'Ada',
      'back in a friends\' room with the seat given away: in again by its code, with racer and name, on the same screen: ' + JSON.stringify([asked, after.joins, after.name]));
    // the page was stopped for five minutes while the line was down: the 30 seconds start again, and only then is it over
    await page.evaluate(() => { __deaf = true; __drop(); });
    const real = await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 300000; const first = __lost; first(); Date.now = now; return { again: __lost !== first }; });
    const waiting = await at();
    ok(real.again && waiting.room === 'BCDF' && waiting.state === 'ready' && waiting.pill === 'Reconnecting…', 'stopped for five minutes with the line down: still in the room, reconnecting: ' + JSON.stringify([real, waiting.state, waiting.pill]));
    const shown = await page.evaluate(() => { const first = __lost; __deliver({ v: 1, ev: 'app.resume', data: { reason: 'background' } }); return new Promise(r => setTimeout(() => r(__lost !== first), 50)); });
    ok(shown, 'app.resume with the line down: the 30 seconds start again');
    // and when it has really closed
    await page.evaluate(() => { __deaf = false; });
    await page.waitForFunction(() => BK.app.online.conn?.ready && __socks.at(-1).sent.some(m => m.t === 'join'), null, { timeout: 40000 }).catch(() => {});
    await page.evaluate(() => { __say({ t: 'err', code: 'no_room' }); __say({ t: 'err', code: 'no_room' }); });   // (to join, and to racer)
    const closed = await at();
    ok(closed.screen === 'online' && !closed.room && /That room has closed\./.test(closed.words), 'the room has closed meanwhile: the hub says so: ' + closed.words.slice(0, 120));
    await clean(c, 'a friends\' room, away and back');
  }
  // the player's own music or podcast, which an iPhone or iPad app knows of: it goes on, and only the game's music makes way
  const session = () => { navigator.audioSession || Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } }); };
  const heard = page => page.waitForTimeout(250).then(() => page.evaluate(() => { const a = BK.app.audio; return { type: navigator.audioSession.type, state: a.ctx?.state, music: Math.round((a.mus?.gain.value || 0) * 100), sfx: Math.round((a.sfx?.gain.value || 0) * 100), set: BK.app.save.settings.music }; }));
  const tell = (page, ev, data) => page.evaluate(m => window.__deliver({ v: 1, ...m }), { ev, data });
  {
    const c = await open({ shell: { mode: 'bundled', caps: ['store', 'links', 'audioMix'], otherAudio: true }, init: session, quiet: true });
    const { page } = c;
    await page.waitForFunction(() => !!BK.app.audio.ctx, null, { timeout: 10000 });
    const podcast = await heard(page);
    ok(podcast.type === 'ambient' && podcast.music === 0 && podcast.sfx > 20 && podcast.set > 0, 'a podcast is on at launch: the game mixes with it, without its music, and the setting stays: ' + JSON.stringify(podcast));
    await tell(page, 'audio.otherPlaying', { on: false });
    const alone = await heard(page);
    ok(alone.type === 'playback' && alone.music > 20, 'the podcast is over: the game has its music, and is heard on silent: ' + JSON.stringify(alone));
    await tell(page, 'app.pause', { reason: 'background' }); await tell(page, 'audio.otherPlaying', { on: true }); await tell(page, 'app.resume', { reason: 'background' });
    const again = await heard(page);
    ok(again.type === 'ambient' && again.music === 0 && again.state === 'running', 'back from starting a song: the game mixes with it: ' + JSON.stringify(again));
    await tell(page, 'audio.otherPlaying', { on: false });
    // headphones pulled out: a race alone pauses
    await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' }; A.motionNeedsTap = false; A.startSingle('silicon-valley'); });
    await racing(page);
    await tell(page, 'app.pause', { reason: 'headphones' });
    const out = await heard(page);
    ok(await page.evaluate(() => BK.app.session.paused && BK.app.menus.screen?.spec.name === 'pause') && out.state === 'suspended', 'headphones pulled out in a race: it pauses, and nothing sounds: ' + out.state);
    // online nobody can stop the race: only the sound goes, new music does not bring it back, and the next press does
    await page.evaluate(() => { const A = BK.app; A.resume(); A.audio.unlock(); A.session.frame = () => {}; A.session.net = {}; });
    await heard(page); await tell(page, 'app.pause', { reason: 'headphones' });
    await page.evaluate(() => new Promise(r => setTimeout(() => { BK.app.audio.music('results'); r(); }, 100)));
    const online = { ...await heard(page), menu: await page.evaluate(() => BK.app.menus.visible) };
    await page.mouse.click(5, 300);
    const pressed = await heard(page);
    ok(online.state === 'suspended' && !online.menu && pressed.state === 'running', 'headphones pulled out online: no menu, no sound until the next press: ' + JSON.stringify([online.state, online.menu, pressed.state]));
    await clean(c, 'own music');
  }
  // a share waits for a message to be written in another app: the page gives it ten minutes
  {
    const init = () => { const later = window.setTimeout; window.__waits = []; window.setTimeout = (fn, ms, ...a) => { window.__waits.push(ms); return later(fn, ms, ...a); }; };
    const c = await open({ shell: { caps: ['store', 'links', 'share'], hold: ['share.open'] }, init });
    const got = await c.page.evaluate(async () => { const P = (await import('/src/platform/platform.js')).default; __waits.length = 0; const r = P.share({ text: 'x' }); const waits = [...__waits]; __answer('share.open', { result: 'shared' }); return [Math.max(...waits), await r]; });
    ok(got.join() === '600000,shared', 'share.open: ten minutes, then its answer: ' + got.join());
    await clean(c, 'a slow share');
  }
  // a computer whose player has gone to another window: no sound until they are back, whatever else happens, and no race without them
  {
    const c = await open({ shell: { platform: 'desktop', form: 'desktop', mode: 'bundled', caps: ['store', 'links', 'window'] }, init: session, quiet: true });
    const { page } = c;
    await page.waitForFunction(() => BK.app.audio.ctx?.state === 'running', null, { timeout: 10000 });
    await tell(page, 'app.pause', { reason: 'blur' });
    const gone = await heard(page);
    await tell(page, 'app.pause', { reason: 'suspend' }); await tell(page, 'app.resume', { reason: 'suspend' });
    const woken = await heard(page);
    await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); BK.app.audio.music('results'); });
    const behind = await heard(page);
    ok([gone, woken, behind].every(h => h.state === 'suspended'), 'another window in front: no sound, also when the computer wakes, the window is uncovered, or the music changes: ' + [gone, woken, behind].map(h => h.state).join());
    await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' }; A.motionNeedsTap = false; A.startSingle('silicon-valley'); });
    await page.waitForFunction(() => BK.app.session && !BK.app.attract && BK.app.session.paused, null, { timeout: 180000 }).catch(() => {});
    const began = await page.evaluate(() => ({ menu: BK.app.menus.screen?.spec.name, t: BK.app.session.race.time, state: BK.app.audio.ctx.state }));
    ok(began.menu === 'pause' && began.state === 'suspended', 'gone during the countdown: the race pauses as it begins: ' + JSON.stringify(began));
    await tell(page, 'app.resume', { reason: 'blur' });
    ok((await heard(page)).state === 'running' && await page.evaluate(() => BK.app.session.paused), 'back at the window: the sound is back, and the race waits for Resume');
    await clean(c, 'another window in front');
  }
  {
    const c = await open({ shell: { mode: 'bundled', caps: ['store', 'links'], otherAudio: true }, init: session, quiet: true });
    const before = await heard(c.page);
    ok(before.type === 'playback' && before.music > 20, 'an app without audioMix: the music plays as before: ' + JSON.stringify(before));
    await clean(c, 'no audioMix');
  }
}

async function ghostCases() {
  // A damaged run still parses and advertises a faster time. Keep a playable
  // run in either direction, including an old save without a sample interval.
  const broken = save({ racer: 'sam', time: 1, step: 0.1, d: [] });
  const legacy = save({ racer: 'elon', time: 64, d: RUN });
  const current = save({ racer: 'sam', time: 68, step: 0.1, d: RUN });
  const main = save({ best: { 'mars-colony:tt:100': { race: 68, racer: 'sam' } } });
  const c = await open({ local: { [KEY]: main, [GHOST]: legacy, [GHOST2]: broken }, shell: { save: {
    [GHOST]: { v: broken, at: 1000 }, [GHOST2]: { v: current, at: 1100 },
  } } });
  const { page } = c;
  await toMain(page);
  const playable = () => page.evaluate(() => [BK.app.save.ghost('davos', 100)?.time, BK.app.save.ghost('mars-colony', 100)?.time]);
  ok((await playable()).join() === '64,68' && (await native(page, GHOST))?.data.time === 64 && (await native(page, GHOST2))?.data.time === 68,
    'ghost sync: valid app and legacy browser runs each replace a damaged faster one');

  await page.evaluate(([key, value]) => {
    const at = Date.now() + 5000;
    window.__native[key] = { v: value, at };
    window.__deliver({ v: 1, ev: 'store.changed', data: { key, value, at, source: 'cloud' } });
  }, [GHOST2, broken]);
  await page.waitForFunction(key => JSON.parse(window.__native[key].v).time === 68, GHOST2, { timeout: 5000 }).catch(() => {});
  ok((await playable()).join() === '64,68' && (await native(page, GHOST2))?.data.time === 68,
    'ghost sync: a later broken cloud copy cannot displace the playable run');

  // The best time already matches. Only the bad ghost makes this a new import.
  await page.evaluate(([key, value, packed]) => {
    localStorage.setItem(key, value);
    window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/#moved=' + packed, source: 'scheme' } });
  }, [GHOST2, broken, pack({ [KEY]: main, [GHOST2]: current })]);
  const ask = page.locator('.screen-bringProgress .btn').filter({ hasText: 'Bring it in' });
  await ask.waitFor({ timeout: 5000 }).catch(() => {});
  if (await ask.isVisible()) await ask.click();
  ok((await playable()).join() === '64,68', 'ghost import: an already recorded time can still restore a broken replay');
  await clean(c, 'ghost recovery');
}

const SKIP = Symbol('skip');
/* cases in files of their own (tools/platform-cases/), handed the tools above */
const TOOLS = { open, ok, posts, sets, wait, toMain, clean, stored, native, save, racing, KEY };
const rooms = async () => (await import('./platform-cases/rooms.mjs')).roomsCases(TOOLS, ONLY === 'nearby');
const cloud = async () => (await import('./platform-cases/apple-system.mjs')).appleSystemCases(TOOLS);
const couch = async () => (await import('./platform-cases/couch.mjs')).couchCases(TOOLS);
const android = async () => (await import('./platform-cases/android.mjs')).androidCases(TOOLS);
/* no app: the motors of the browser's controllers, one player's at a time, and the end of each */
const motorCases = async () => {
  const WANT = [["play",1,"dual-rumble",380,1,0.8],["|"],["|"],["reset",1],["|"],["play",1,"dual-rumble",110,0.65,0.3],["|"],["play",0,"dual-rumble",210,0.65,0.5],["|"],["reset",1],["reset",0],["|"],["vibrate","320"],["|"],["|"],["vibrate","0"],["|"],["|"]];
  const pads = () => {
    const log = window.__rumbleLog = [];
    const act = i => ({ playEffect: (t, fx) => { log.push(['play', i, t, fx.duration, +fx.strongMagnitude.toFixed(4), +fx.weakMagnitude.toFixed(4)]); return Promise.resolve(); }, reset: () => { log.push(['reset', i]); return Promise.resolve(); } });
    const list = [0, 1].map(i => ({ index: i, id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), vibrationActuator: act(i) }));
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => list });
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: ms => { log.push(['vibrate', String(ms)]); return true; } });
  };
  const c = await open({ phone: true, init: pads });
  const log = await c.page.evaluate(async () => {
    const { Input } = await import('/src/core/input.js'), { Haptics } = await import('/src/platform/haptics.js'), input = new Input(), log = window.__rumbleLog;
    const haptics = new Haptics({ input, session: { config: {} }, save: { settings: {} } });
    log.length = 0;
    const seq = [
      () => { input.assign = ['any']; input.lastDevice = 'pad1'; haptics.feel(0, ['hit', 0.7]); }, () => haptics.feel(0, ['boost', 0.6]), () => input.stopRumble(0),   // a boost does not end the hit
      () => { input.assign = ['pad0', 'pad1']; haptics.feel(1, ['bump', 1]); }, () => haptics.feel(0, ['turbo', 1]), () => input.stopRumble(),
      () => { input.assign = ['any']; input.lastDevice = 'touch'; input.touch.active = true; haptics.feel(0, ['hit', 1]); }, () => haptics.feel(0, ['bump', 0.5]),
      () => dispatchEvent(new Event('blur')), () => { input.lastDevice = 'kb'; input.touch.active = false; haptics.feel(0, ['hit', 1]); },   // a keyboard: neither controller
    ];
    // only this Input's calls: the game's own Input rumbles nothing on the title, but stops on blur/pagehide only what it started (nothing)
    for (const s of seq) { s(); log.push(['|']); }
    return log;
  });
  ok(JSON.stringify(log) === JSON.stringify(WANT), 'no app: only the controller or the phone in use is felt, and a boost does not cut a hit short' + (JSON.stringify(log) === JSON.stringify(WANT) ? '' : ': ' + JSON.stringify(log)));
  await clean(c, 'no app, actuator');
};
try {
  if (ONLY === 'remote') { await remoteCases(); throw SKIP; }
  if (ONLY === 'motion') { await motionCases(); throw SKIP; }
  if (ONLY === 'motors') { await motorCases(); throw SKIP; }
  if (ONLY === 'w6') { await servicesCases(); throw SKIP; }
  if (ONLY === 'device') { await deviceCases(); await onlineAlways(); throw SKIP; }
  if (!ONLY || ONLY === 'ghosts') { await ghostCases(); if (ONLY) throw SKIP; }
  if (!ONLY || ONLY === 'tv') { await (await import('./platform-cases/tv.mjs')).tvCases({ ...TOOLS, pads }); if (ONLY) throw SKIP; }
  if (!ONLY || ONLY === 'controllers') { await (await import('./platform-cases/controllers.mjs')).controllers(TOOLS); if (ONLY) throw SKIP; }
  if (!ONLY || ONLY === 'mac') { await (await import('./platform-cases/mac.mjs')).macCases({ open, wait, clean, ok, toMain, racing }); if (ONLY) throw SKIP; }
  if (!ONLY || ONLY === 'windows') { await (await import('./platform-cases/windows.mjs')).windowsCases(TOOLS); if (ONLY) throw SKIP; }
  if (!ONLY || ONLY === 'linux') { await (await import('./platform-cases/linux.mjs')).linuxCases(TOOLS); if (ONLY) throw SKIP; }
  if (!ONLY || ONLY === 'apple') { await (await import('./platform-cases/apple.mjs')).appleCases(TOOLS); if (ONLY) throw SKIP; }
  if (ONLY === 'menubar') { await menubarCases(); throw SKIP; }
  if (ONLY === 'navigation') { await navigationCases(); throw SKIP; }
  if (ONLY === 'words') { await wordsCases(); throw SKIP; }
  if (ONLY === 'w4b') { await systemControlCases(); throw SKIP; }
  if (ONLY === 'title') { await titleCases(); throw SKIP; }
  if (ONLY === 'name') { await nameCases(); throw SKIP; }
  if (ONLY === 'pick') { await pickCases(); throw SKIP; }
  if (ONLY === 'rooms' || ONLY === 'nearby') { await rooms(); throw SKIP; }
  if (ONLY === 'cloud') { await cloud(); throw SKIP; }
  if (ONLY === 'android') { await android(); throw SKIP; }
  if (ONLY === 'away') { await awayCases(); throw SKIP; }
  if (ONLY === 'couch') { await couch(); throw SKIP; }
  if (ONLY === 'gamecenter') { await gamecenterCases(TOOLS); throw SKIP; }
  // 1. no app: exactly the browser game
  {
    const c = await open({ phone: true, query: '?install=ios' });
    const { page } = c;
    await wait(page, 1500);
    const s = await page.evaluate(async () => {
      const P = (await import('/src/platform/platform.js')).default, store = await import('/src/platform/store.js');
      return { shell: 'BKShell' in window, native: P.native, mode: P.mode, has: P.has('store'), ctx: P.context(), sheet: !!document.querySelector('.install-overlay'),
        style: document.documentElement.getAttribute('style'), state: P.state({ screen: 'x' }), moved: store.importMoved(null, '').ok };
    });
    ok(!s.shell && !s.native && s.mode === 'web' && !s.has, 'no app: no BKShell, P.native false, mode web, no capabilities');
    ok(s.sheet, 'no app: a phone browser is still offered the get-the-app sheet (?install=ios)');
    ok(s.style === null && Object.keys(s.ctx).length === 0 && s.state === false, 'no app: no inset styles, no analytics extras, P.state sends nothing');
    await page.click('.install-play'); await wait(page, 300);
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
    await wait(page, 1500);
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
    await wait(page, 100);
    ok(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--safe-b').trim()) === '7px', 'app: a screen.insets event updates them');
    await toMain(page);
    const main = await page.evaluate(() => document.querySelector('.menu-layer').innerText);
    ok(!/get the app|install app/i.test(main), 'app: no "Get the app" or "Install app" button on the main menu');
    await page.evaluate(() => BK.app.menus.open('options'));
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'options');
    ok(!/install app/i.test(await page.evaluate(() => document.querySelector('.menu-layer').innerText)), 'app: no Install app row in Options');
    // a race on screen: the attract race made the player's (the menus' close is what a race start does)
    await page.evaluate(() => { BK.app.menus.close(); BK.app.attract = false; });
    await page.waitForFunction(() => window.__posts.some(m => m.cmd === 'app.state' && m.args.screen === 'race'), null, { timeout: 30000 }).catch(() => {});
    await wait(page, 300);
    await page.evaluate(() => BK.app.toTitle());
    await wait(page, 300);
    list = await posts(page);
    const states = list.filter(m => m.cmd === 'app.state').map(m => m.args.screen);
    const backs = list.filter(m => m.cmd === 'app.setBackHandling').map(m => m.args.on);
    ok(states.join() === 'title,main,options,race,title', 'app: app.state on every screen change, once each: ' + states.join(' → '));
    ok(backs.join() === 'false,true,true,true,false', 'app: app.setBackHandling with each, on except on the title: ' + backs.join(' '));
    ok(list.findIndex(m => m.cmd === 'app.state') === list.findIndex(m => m.cmd === 'app.setBackHandling') - 1, 'app: app.setBackHandling follows its app.state');
    const ctxOut = await page.evaluate(async () => (await import('/src/platform/platform.js')).default.context());
    ok(ctxOut.standalone === true && ctxOut.browser === 'app' && ctxOut.app === 'ios' && ctxOut.app_form === 'phone' && ctxOut.app_store === 'dev' && ctxOut.app_version === '1.0.0' && ctxOut.app_build === '7' && ctxOut.bundled === false,
      'app: the analytics context names the app: ' + JSON.stringify(ctxOut));
    ok(await page.evaluate(async () => { const i = await import('/src/ui/install.js'); const c = i.installContext(); return c.standalone === true && c.app === 'ios' && i.installOffer() === null && i.installButton() === null && i.installButton({ results: true }) === null && i.installPanel() === null; }),
      'app: install.js says installed (standalone, app: os) and offers nothing');
    await clean(c, 'app');
  }

  /* The saves in these reconcile cases have already recorded what they earned (an app records it at boot, W6), so
     the only writes are the ones the save mirroring itself makes. */
  const EARNED = { 'ach:first_race': 1700000000000, 'ach:first_win': 1700000000000, 'ach:cup_seed': 1700000000000, 'ach:three_stars': 1700000000000 };
  // 3. reconcile: only the app has the save (a fresh origin, a ghost too)
  {
    const N = { [KEY]: { v: save({ stats: { races: 7, wins: 2, ...EARNED }, best: { 'davos:100': { race: 80, racer: 'sam' } } }), at: 1000 }, [GHOST]: { v: save({ racer: 'sam', time: 61, step: 0.1, d: RUN }), at: 1100 },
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
    await page.evaluate(d => BK.app.save.setGhost('davos', 100, { racer: 'elon', time: 59, step: 0.1, d }), RUN);
    const gw = sets(await posts(page), GHOST);
    ok(gw.length === 1 && gw[0].args.base === 1100 && (await native(page, GHOST))?.data.time === 59, 'store.set: a new ghost goes to the app on its stamp');
    await clean(c, 'only in the app');
  }

  // 4. reconcile: only this origin has the save, but the app does too (its snapshot missed it): refused, merged, written again
  {
    const L = save({ stats: { races: 3, ...EARNED }, best: { 'davos:100': { race: 70, racer: 'elon' } }, settings: { music: 0.25 } });
    const appCopy = { [KEY]: { v: save({ stats: { races: 9, wins: 4, ...EARNED }, trophies: { 'seed:100': { rank: 1, points: 40, stars: 3 } }, best: { 'davos:100': { race: 75, racer: 'zuck' } } }), at: 5000 } };
    const c = await open({ local: { [KEY]: L }, shell: { save: {}, native: appCopy } });
    const { page } = c;
    await page.waitForFunction(k => window.__posts.filter(m => m.cmd === 'store.set' && m.args.key === k).length >= 2, KEY, { timeout: 30000 }).catch(() => {});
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
    const L = save({ stats: { races: 3, coins: 900, ...EARNED }, best: { 'davos:100': { race: 50 }, 'capitol-hill:100': { race: 55 } }, settings: { music: 0.2 } });
    const N = { [KEY]: { v: save({ stats: { races: 5, coins: 100, ...EARNED }, best: { 'davos:100': { race: 40 }, 'mars-colony:100': { race: 60 } }, settings: { music: 0.9 } }), at: 2000 },
      [GHOST]: { v: save({ racer: 'sam', time: 60, step: 0.1, d: RUN }), at: 2100 } };
    const c = await open({ local: { [KEY]: L, [GHOST]: save({ racer: 'elon', time: 50, step: 0.1, d: RUN }), 'bk-store-at': save({ [KEY]: 1000, [GHOST]: 1000 }) }, shell: { save: N } });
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
    const L = save({ stats: { races: 2, ...EARNED }, settings: { music: 0.1 } });
    const N = { [KEY]: { v: save({ stats: { races: 6, ...EARNED }, settings: { music: 0.8 } }), at: 2000 } };
    const c = await open({ local: { [KEY]: L, 'bk-store-at': save({ [KEY]: 3000 }) }, shell: { save: N } });
    const { page } = c;
    const d = await page.evaluate(() => BK.app.save.data), w = sets(await posts(page), KEY);
    ok(d.settings.music === 0.1 && d.stats.races === 6 && w.length === 1 && w[0].args.base === 2000, 'reconcile, this side newer: its settings, the higher race count, written on the app\'s stamp');
    await clean(c, 'this side newer');
  }
  {
    const same = save({ stats: { races: 4, ...EARNED } });
    const c = await open({ local: { [KEY]: same }, shell: { save: { [KEY]: { v: same, at: 4000 } } } });
    ok(!sets(await posts(c.page), KEY).length && (await stamps(c.page))[KEY] === 4000, 'reconcile, the same save: nothing sent, the app\'s stamp adopted');
    await clean(c, 'same save');
  }

  // 7. a full storage: the app's save is the one the game runs on, and the first write merges instead of replacing it
  {
    const N = { [KEY]: { v: save({ stats: { races: 12, wins: 5 }, best: { 'davos:100': { race: 44, racer: 'sam' } }, trophies: { 'seed:100': { rank: 1, points: 40, stars: 3 } }, settings: { music: 0.9 } }), at: 1000 },
      [GHOST]: { v: save({ racer: 'sam', time: 61, step: 0.1, d: RUN }), at: 1100 } };
    const c = await open({ fill: true, shell: { save: N } });
    const { page } = c;
    const d = await page.evaluate(() => BK.app.save.data);
    const full = await stored(page, KEY) === null && await stored(page, GHOST) === null;
    ok(full, 'full storage: the app\'s copies did not fit in this origin\'s storage (the case is real)');
    ok(d.stats.races === 12 && d.best['davos:100']?.race === 44 && d.trophies['seed:100']?.rank === 1, 'full storage: the game still runs on the app\'s save' + (d.stats.races === 12 ? '' : ' ' + JSON.stringify(d.stats)));
    await page.evaluate(() => BK.app.save.set('music', 0.33));
    await page.waitForFunction(k => { const e = window.__native[k]; return e && JSON.parse(e.v).settings?.music === 0.33; }, KEY, { timeout: 30000 }).catch(() => {});
    const w = sets(await posts(page), KEY), n = await native(page, KEY);
    ok(w[0]?.args.base !== 1000, 'full storage: the app\'s stamp was not taken without its copy (first write on base ' + w[0]?.args.base + ')');
    ok(n?.data.stats.races === 12 && n.data.best['davos:100']?.race === 44 && n.data.trophies['seed:100']?.rank === 1 && n.data.settings.music === 0.33,
      'full storage: after the first write the app keeps its records and has the new setting: ' + JSON.stringify(n?.data.stats) + ' music ' + n?.data.settings?.music);
    await page.evaluate(d => BK.app.save.setGhost('davos', 100, { racer: 'elon', time: 65, step: 0.1, d }), RUN);
    await wait(page, 300);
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
    await page.waitForFunction(k => { const e = window.__native[k]; return e && JSON.parse(e.v).settings?.music === 0.33; }, KEY, { timeout: 30000 }).catch(() => {});
    const n = await native(page, KEY);
    ok(n?.data.stats.races === 12 && n.data.best['mars-colony:100']?.race === 60 && n.data.best['capitol-hill:100']?.race === 58 && n.data.best['davos:150']?.race === 30 && n.data.trophies['seed:100']?.rank === 1 && n.data.settings.music === 0.33,
      'full storage, older copy here: after the first write the app keeps its records and has the new setting: ' + JSON.stringify(n?.data.stats) + ' ' + Object.keys(n?.data.best || {}).join(','));
    await clean(c, 'full storage, older copy');
  }

  // 7b. the page holds a stamp for a key the app has lost: its next write lands whatever its base, and the stamps agree
  {
    const c = await open({ shell: { save: { [KEY]: { v: save({ stats: { races: 3 } }), at: 1000 } }, native: {} } });
    const { page } = c;
    await page.evaluate(() => { BK.app.save.data.stats.races = 9; BK.app.save.write(); });
    await wait(page, 300);
    const w = sets(await posts(page), KEY).pop(), n = await native(page, KEY), st = await stamps(page);
    ok(w?.args.base > 0 && n?.data.stats.races === 9 && n.at === w.args.at && st[KEY] === n.at, 'the app lost a key this page has a stamp for: the next write lands and the stamps agree: base ' + w?.args.base);
    await clean(c, 'lost key');
  }
  // 8. no shared merge loaded: nothing mirrored, rather than a merge that drops records
  {
    const N = { [KEY]: { v: save({ stats: { races: 7 } }), at: 1000 } };
    const c = await open({ noMerge: true, local: { [KEY]: save({ stats: { races: 2 } }) }, shell: { save: N } });
    const { page } = c;
    await page.evaluate(() => BK.app.save.set('music', 0.5));
    await wait(page, 300);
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

  // 10. haptics: a touch player in a race, with an app that plays named effects
  {
    const c = await open({ phone: true, shell: { caps: ['store', 'live', 'haptics'] } });
    const { page } = c;
    const fx = async () => (await posts(page)).filter(m => m.cmd === 'haptic.play');
    await wait(page, 4000);   // the title's attract race counts down and races meanwhile
    ok(!(await fx()).length, 'haptics: nothing in the title\'s attract race');
    await toMain(page);
    await page.evaluate(() => { const A = BK.app; A.save.data.settings.motionAsked = true; A.flow = { mode: 'vs', players: 1, racers: ['elon'], devices: ['any'], cc: 100, level: 'normal' }; A.motionNeedsTap = false; A.startSingle('silicon-valley'); });
    await page.waitForFunction(() => window.__posts.some(m => m.cmd === 'haptic.play' && m.args.fx === 'go'), null, { timeout: 180000 }).catch(() => {});
    const touch = await page.evaluate(() => !!BK.app.session?.touch && BK.app.input.touch.active);
    ok(touch, 'haptics: the race is on touch controls');
    const race = await page.evaluate(async () => {
      const k = BK.app.session.race.players[0], frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      k.hurt('spin'); await frame(); k.boost('pad'); await frame(); k.emit('wall', { v: 14, side: 0, hard: true }); await frame();
      k.emit('finish', 1); await frame();
      return true;
    });
    let list = await fx();
    const names = list.map(m => m.args.fx);
    const want = ['count', 'count', 'count', 'go', 'hit', 'boost', 'wall', 'finish'];
    const seen = want.every((n, i) => names.indexOf(n, i ? names.indexOf(want[i - 1]) : 0) >= 0);
    ok(race && seen && names.filter(n => n === 'count').length === 3, 'haptics: count ×3, go, hit, boost, wall, finish in order: ' + names.join(' '));
    const at = n => list.find(m => m.args.fx === n)?.args;
    ok(at('go')?.k === 1 && at('count')?.k === 0.4 && at('hit')?.k === 0.7 && at('boost')?.k === 0.6 && at('wall')?.k === 1 && at('wall')?.hard === true && at('finish')?.k === 1,
      'haptics: the k of each effect (6.2): ' + JSON.stringify(list.map(m => m.args)));
    ok(list.every(m => m.v === 1 && !('id' in m)), 'haptics: haptic.play is a notice');
    // a burst: 100 bumps in one frame
    await wait(page, 1100);
    await page.evaluate(async () => { const k = BK.app.session.race.players[0]; for (let i = 0; i < 100; i++) k.emit('bump', { v: 10 }); }); await wait(page, 300);
    list = await fx();
    let most = 0; for (let i = 0; i < list.length; i++) { let n = 0; for (let j = i; j < list.length && list[j].t - list[i].t < 1000; j++) n++; most = Math.max(most, n); }
    ok(list.some(m => m.args.fx === 'bump') && most <= 30, `haptics: never more than 30 a second (most in any second: ${most})`);
    // Vibration off
    await wait(page, 1100);
    const before = await page.evaluate(() => { const n = window.__posts.filter(m => m.cmd === 'haptic.play').length; BK.app.save.set('rumble', false); const k = BK.app.session.race.players[0]; k.emit('hit', { kind: 'tumble' }); k.emit('bump', { v: 9 }); return n; });   // (counted as it goes off: a rival may have bumped us until then) await wait(page, 300);
    ok((await fx()).length === before, 'haptics: none with Vibration off (settings.rumble false)');
    ok(await page.evaluate(() => JSON.parse(localStorage.getItem('billionaire-kart-v2')).settings.rumble === false), 'haptics: the Vibration setting is saved');
    // pausing stops a device effect that may still be playing (haptic.stop, once)
    const n0 = (await posts(page)).length;
    await page.evaluate(async () => { BK.app.pause(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); });
    const stops = (await posts(page)).slice(n0).filter(m => m.cmd === 'haptic.stop');
    ok(stops.length === 1 && JSON.stringify(stops[0].args) === '{}', 'haptics: pausing sends haptic.stop once: ' + JSON.stringify(stops));
    await clean(c, 'haptics');
  }

  // 11. controllers through the app: pads.changed maps them, pad.rumble carries the slot and the numbers
  {
    const pads = () => {
      const pad = (index, id) => ({ index, id, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) });
      const list = [pad(0, 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'), pad(1, 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)')];
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => list });
    };
    const c = await open({ shell: { caps: ['store', 'live', 'padRumble'] }, init: pads });
    const { page } = c;
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'pads.changed', data: { pads: [
      { slot: 0, name: 'DualSense Wireless Controller', vendor: '054c', product: '0ce6', rumble: true, family: 'ps' },
      { slot: 1, name: 'Xbox Wireless Controller', vendor: '045e', product: '0b13', rumble: true, family: 'xb' }] } }));
    await toMain(page);
    await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 2, racers: ['elon', 'sam'], devices: ['pad0', 'pad1'], cc: 100, level: 'normal' }; A.motionNeedsTap = false; A.startSingle('silicon-valley'); });
    await page.waitForFunction(() => BK.app.session && !BK.app.attract && BK.app.session.phase === 'racing', null, { timeout: 180000 }).catch(() => {});
    // paused in the very frame that sent both rumbles (this callback runs after the game's in the same frame), so neither
    // has run out, however long a frame takes: a mini-turbo's is over in 210 ms
    await page.evaluate(async () => {
      const [a, b] = BK.app.session.race.players, frame = () => new Promise(r => requestAnimationFrame(r));
      const sent = (slot, ms) => window.__posts.some(m => m.cmd === 'pad.rumble' && m.args.slot === slot && m.args.ms === ms);
      a.hurt('tumble'); b.emit('miniTurbo', 3);
      for (let i = 0; i < 100 && !(sent(0, 520) && sent(1, 210)); i++) await frame();
      window.__mark = window.__posts.length; BK.app.pause(); await frame(); await frame();
    });
    const list = await posts(page), rumbles = list.filter(m => m.cmd === 'pad.rumble').map(m => m.args);
    const hit = rumbles.find(r => r.slot === 0 && r.ms === 520), turbo = rumbles.find(r => r.slot === 1 && r.ms === 210);
    ok(hit && hit.strong === 1 && hit.weak === 1 && turbo && Math.abs(turbo.strong - 0.65) < 1e-9 && turbo.weak === 0.5,
      'pads: player 1\'s tumble on slot 0 (1/1/520), player 2\'s tier 3 mini-turbo on slot 1 (.65/.5/210): ' + JSON.stringify(rumbles));
    ok(!rumbles.some(r => r.slot === 1 && r.ms === 520) && !rumbles.some(r => r.slot === 0 && r.ms === 210), 'pads: each player\'s rumble goes to their own pad only');
    const stops = list.slice(await page.evaluate(() => window.__mark)).filter(m => m.cmd === 'pad.stop').map(m => m.args.slot);
    ok(stops.includes(0) && stops.includes(1), 'pads: pausing stops the pads the app was rumbling: ' + JSON.stringify(stops));
    ok(!list.some(m => m.cmd === 'haptic.play'), 'pads: no haptic.play without the haptics capability');
    await clean(c, 'pads');
  }

  await motorCases();

  // 13. a TV remote (Android TV WebView: D-pad and Center arrive with key set and code empty)
  await remoteCases();
  async function remoteCases() {
    const c = await open({ shell: { form: 'tv', platform: 'android', os: 'android', caps: ['store', 'live', 'insets'] } });
    const { page } = c;
    const cdp = await c.ctx.newCDPSession(page);
    const KC = { Enter: 13, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, MediaPlayPause: 179 };
    const trace = [];
    const where = () => page.evaluate(() => ({ screen: BK.app.menus.visible ? BK.app.menus.screen?.spec.name : (BK.app.session && !BK.app.attract ? 'race' : BK.app.menus.screen?.spec.name), language: BK.app.menus.focusEl?.classList.contains('language-shortcut'), focus: (BK.app.menus.focusEl?.innerText || BK.app.menus.focusEl?.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 30) }));
    const remote = async (key, label) => {
      const ev = { key, code: '', windowsVirtualKeyCode: KC[key], nativeVirtualKeyCode: KC[key] };
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...ev });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...ev });
      await wait(page, 350);
      const w = await where(); trace.push(`${label || key} → ${w.screen}${w.focus ? ' [' + w.focus + ']' : ''}`); return w;
    };
    await page.evaluate(() => addEventListener('keydown', e => { (window.__keys ||= []).push({ key: e.key, code: e.code, keyCode: e.keyCode, trusted: e.isTrusted }); }, true));
    await wait(page, 800);
    let w = await remote('Enter', 'Center');
    ok(w.screen === 'main', 'TV: Center on the title starts the game (main menu)');
    w = await remote('MediaPlayPause', 'Play/Pause');
    ok(w.screen === 'main', 'TV: Play/Pause on the main menu does nothing (it never backs out of a menu)');
    const k0 = (await page.evaluate(() => window.__keys))[0];
    ok(k0?.key === 'Enter' && k0.code === '' && k0.keyCode === 13 && k0.trusted, 'TV: the page saw a trusted key Enter, code "", keyCode 13: ' + JSON.stringify(k0));
    const focusSeen = new Set();
    for (let i = 0; i < 6; i++) { w = await remote(i < 3 ? 'ArrowDown' : 'ArrowRight'); focusSeen.add(w.focus); }
    ok(focusSeen.size >= 3, 'TV: the D-pad moves focus through the main menu: ' + [...focusSeen].join(' | '));
    // to Options: move until it has focus
    for (let i = 0; i < 12 && w.focus !== 'Options'; i++) w = await remote(i < 6 ? 'ArrowDown' : 'ArrowRight');
    if (w.focus !== 'Options') for (let i = 0; i < 6 && w.focus !== 'Options'; i++) w = await remote('ArrowLeft');
    w = await remote('Enter', 'Center');
    ok(w.screen === 'options', 'TV: Center on Options opens Options');
    ok(await page.evaluate(() => [...document.querySelectorAll('.opt.address')].map(e => e.innerText.replace(/\s+/g, ' ')).join('|') === 'Privacy policy billionaire-kart.okgodoit.com/privacy|Support billionaire-kart.okgodoit.com/support'), 'TV: with no browser to open them in, Options gives the addresses of the privacy policy and the support page');
    for (let i = 0; i < 20 && w.focus !== 'Back'; i++) w = await remote('ArrowUp');
    w = await remote('Enter', 'Center');
    ok(w.screen === 'main', 'TV: the Back button (Up to it, Center) leaves Options');
    // The language shortcut sits above the modes. Exercise it with the
    // same D-pad, then explicitly return to a race mode before pressing Center.
    for (let i = 0; i < 8 && !w.language; i++) w = await remote('ArrowUp');
    if (!w.language) throw Error('TV: cannot reach the language shortcut\n' + trace.join('\n'));
    w = await remote('Enter', 'Center');
    ok(w.screen === 'language', 'TV: the corner shortcut opens language selection');
    for (let i = 0; i < 12 && w.focus !== 'Back'; i++) w = await remote('ArrowUp');
    w = await remote('Enter', 'Center');
    ok(w.screen === 'main', 'TV: the language picker returns to the main menu');
    if (w.language) w = await remote('ArrowDown');
    if (/^Time Trial/.test(w.focus)) w = await remote('ArrowLeft');
    if (!/^(Grand Prix|Quick Race)/.test(w.focus)) throw Error('TV: cannot return to a race mode\n' + trace.join('\n'));
    for (let i = 0; i < 12 && w.screen !== 'race'; i++) w = await remote('Enter', 'Center');
    ok(w.screen === 'race', 'TV: Center through the menus starts a race');
    if (w.screen !== 'race') {
      console.error(trace.join('\n'));
      await clean(c, 'TV remote');
      return;
    }
    ok(await page.evaluate(() => !BK.app.session?.touch), 'TV: no touch controls in the race');
    await page.waitForFunction(() => BK.app.session?.phase === 'racing', null, { timeout: 180000 }).catch(() => {});
    // the remote alone drives: the gas is on from the start signal unless Down brakes, and Left steers without letting go
    const drive = (key, ms = 900) => page.evaluate(async ([key, ms]) => {
      const send = type => key && window.dispatchEvent(new KeyboardEvent(type, { key, code: '', bubbles: true }));
      send('keydown'); await Promise.all([new Promise(r => setTimeout(r, ms)), (async () => { for (let n = 0; n < 4; n++) await new Promise(r => requestAnimationFrame(r)); })()]);   // and until the game has read it
      const s = BK.app.inputs[0], got = { throttle: s.throttle, brake: s.brake, steer: Math.round(s.steer * 10) / 10 };
      send('keyup'); return got;
    }, [key, ms]);
    const remoteDrive = { free: await drive(''), left: await drive('ArrowLeft'), down: await drive('ArrowDown'), after: await drive('') };
    ok(JSON.stringify(remoteDrive) === JSON.stringify({ free: { throttle: 1, brake: 0, steer: 0 }, left: { throttle: 1, brake: 0, steer: -1 }, down: { throttle: 0, brake: 1, steer: 0 }, after: { throttle: 1, brake: 0, steer: 0 } }),
      'TV: with the remote alone the kart accelerates by itself, Left steers, and Down brakes: ' + JSON.stringify(remoteDrive));
    w = await (async () => { await page.evaluate(() => BK.app.onMenu('back', 'kb')); await wait(page, 300); return where(); })();
    ok(w.screen === 'pause', 'TV: Back pauses the race');
    w = await remote('MediaPlayPause', 'Play/Pause');
    // the race hint: the remote's buttons with the remote alone; with a controller, a held item names its button
    const hint = pad => page.evaluate(async pad => {
      const list = pad ? [{ id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 02ea)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), timestamp: 1 }] : [];
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => list });
      const k = BK.app.session.race.players[0], seen = new Set();
      const want = pad ? 'LB Use item' : 'Select Use item';   // (a card already up takes the controller's button a moment later)
      for (let i = 0; i < 600; i++) {   // a hint rests 6 s of race time after the one before it: up to 60 s to see one
        k.item = 'boost'; k.itemUses = 1; k.rouletteT = 0;
        const card = document.querySelector('.hint-card');
        if (card && !card.hidden) { const says = card.innerText.replace(/\s+/g, ' ').trim(); seen.add(says); if (says === want) break; }
        await new Promise(r => setTimeout(r, 100));
      }
      k.item = null;
      return [...seen];
    }, pad);
    const alone = await hint(false), padded = await hint(true);
    ok(alone.includes('Select Use item') && alone.every(t => ['Select Use item', 'Left or Right Steer'].includes(t)), 'TV: with the remote alone, a held item says its button, and nothing names one it lacks: ' + JSON.stringify(alone));
    const padDrive = await drive('');
    ok(padDrive.throttle === 0, 'TV: with a controller connected the gas is the player\'s: ' + JSON.stringify(padDrive));
    ok(padded.includes('LB Use item') && !padded.some(t => /Space|Enter|Shift|[↑↓←→]/.test(t)), 'TV: with a controller, a held item says its button: ' + JSON.stringify(padded));
    await page.evaluate(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }));
    w = await remote('MediaPlayPause', 'Play/Pause');
    ok(w.screen === 'pause', 'TV: Play/Pause pauses the race');
    w = await remote('MediaPlayPause', 'Play/Pause');
    ok(w.screen === 'race', 'TV: Play/Pause on the pause screen resumes the race');
    // the remote joins no one: two players, the join screen waits for controllers
    await page.evaluate(() => { BK.app.quitToMenu(); });
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main', null, { timeout: 20000 });
    await page.evaluate(() => { BK.app.flow = { mode: 'vs', players: 2 }; BK.app.menus.open('join', { n: 2 }); });
    w = await remote('Enter', 'Center'); w = await remote('ArrowUp');
    ok(w.screen === 'join' && await page.evaluate(() => !document.querySelector('.join-slot.in')), 'TV: Center and Up on the join screen join no one');
    console.log('     TV trace:\n       ' + trace.join('\n       '));
    await clean(c, 'TV remote');
  }

  // 14. links: a room link through link.open, from a menu and from the title; a track link; ?go=online
  {
    const c = await open({ shell: {} });
    const { page } = c;
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/?room=bcdf', source: 'scheme' } }));
    // The app keeps a link received while the title is loading and opens it as soon as it can.
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'online', null, { timeout: 20000 }).catch(() => {});
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'online' && BK.app.online?.pendingJoin === 'BCDF'), 'room link on the title: straight into the online hub, joining BCDF');
    await page.evaluate(() => { BK.app.online.exit(); BK.app.menus.reset('main'); });
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/?room=QRST', source: 'universal' } }));
    await page.waitForFunction(() => BK.app.online?.pendingJoin === 'QRST', null, { timeout: 30000 }).catch(() => {});
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'online' && BK.app.online?.pendingJoin === 'QRST'), 'room link on the main menu: straight into the online hub, joining QRST');
    await page.evaluate(() => { BK.app.online.exit(); BK.app.menus.reset('main'); });
    // the website's links, at the game's own address
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/play?room=BCDF', source: 'universal' } }));
    await page.waitForFunction(() => BK.app.online?.pendingJoin === 'BCDF', null, { timeout: 30000 }).catch(() => {});
    ok(await page.evaluate(() => BK.app.online?.pendingJoin === 'BCDF'), 'room link at /play: joining BCDF');
    await page.evaluate(() => { BK.app.online.exit(); BK.app.menus.reset('main'); });
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/play/?race=mars-colony&racer=dario', source: 'universal' } }));
    await wait(page, 400);
    const race = await page.evaluate(() => [BK.app.menus.screen?.spec.name, BK.app.menus.stack.map(s => s.name).join(), BK.app.flow.track, document.querySelector('.racer-tile.sel')?.getAttribute('aria-label')].join('|'));
    ok(race.toLowerCase() === 'racers|main|mars-colony|dario', 'the website\'s race link: the racers, on Dario, for a race on Mars Colony: ' + race);
    await page.evaluate(() => BK.app.menus.reset('main'));
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/t/davos/', source: 'applink' } }));
    await wait(page, 400);
    const t = await page.evaluate(() => ({ screen: BK.app.menus.screen?.spec.name, under: BK.app.menus.stack.map(s => s.name).join(), mode: BK.app.flow.mode, players: BK.app.flow.players, last: BK.app.save.data.last.track, dev: !!new URLSearchParams(location.search).get('track') }));
    ok(t.screen === 'racers' && t.under === 'main' && t.mode === 'vs' && t.players === 1 && t.last === 'davos' && !t.dev, 'track link: Quick Race racer select for one player, Davos chosen, Back to the main menu: ' + JSON.stringify(t));
    await page.keyboard.press('Enter');   // choose the racer
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'setup', null, { timeout: 30000 }).catch(() => {});
    await page.evaluate(() => BK.app.menus.screen.el.querySelector('.foot .btn').click());
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'tracks', null, { timeout: 30000 }).catch(() => {});
    ok(await page.evaluate(() => BK.app.menus.focusEl?.textContent.includes('Davos')), 'track link: Choose a track opens on Davos');
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'link.open', data: { url: 'https://example.com/?room=BCDF', source: 'scheme' } }));
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/t/_lab/', source: 'scheme' } }));
    await wait(page, 300);
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'tracks'), 'a link to another site, or to the lab track, does nothing');
    await clean(c, 'links');
  }
  {
    const c = await open({ shell: {}, query: '?go=online', first: ['title', 'main', 'online'] });
    await c.page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'online', null, { timeout: 20000 }).catch(() => {});
    const g = await c.page.evaluate(() => ({ screen: BK.app.menus.screen?.spec.name, under: BK.app.menus.stack.map(s => s.name).join(), search: location.search }));
    ok(g.screen === 'online' && g.under === 'main' && g.search === '', '?go=online (the live copy an app loaded for Online): the online hub over the main menu, address tidied: ' + JSON.stringify(g));
    await clean(c, 'go online');
  }
  {
    // no app: ?go=online carries on into online play there too (a page that reloaded to update)
    const c = await open({ query: '?go=online', first: ['title', 'main', 'online'] });
    await c.page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'online', null, { timeout: 20000 }).catch(() => {});
    ok(await c.page.evaluate(() => BK.app.menus.screen?.spec.name === 'online' && location.search === ''), 'no app: ?go=online opens the online hub, with no tap');
    await clean(c, 'no app go');
  }

  // 15. progress from a browser: "Bring in your progress?"
  const theirs = { [KEY]: save({ stats: { races: 12, wins: 3 }, best: { 'davos:100': { race: 70, racer: 'sam' }, 'mars-colony:100': { race: 80, racer: 'sam' }, 'capitol-hill:100': { lap: 20 }, 'davos:tt:100': { race: 99, racer: 'sam' }, 'mars-colony:tt:100': { race: 81, racer: 'sam' } }, trophies: { 'seed:100': { rank: 1, points: 40, stars: 3 } }, settings: { music: 0.05 } }),
    [GHOST]: save({ racer: 'sam', time: 99, step: 0.1, d: RUN }), [GHOST2]: save({ racer: 'sam', time: 81, step: 0.1, d: RUN }), 'other-key': 'ignored' };
  const mine = { [KEY]: { v: save({ stats: { races: 3 }, best: { 'davos:100': { race: 60, racer: 'elon' } }, settings: { music: 0.7 } }), at: 1000 }, [GHOST]: { v: save({ racer: 'elon', time: 61, step: 0.1, d: RUN }), at: 1100 } };
  {
    const c = await open({ shell: { save: mine, native: mine }, phone: true });
    const { page } = c;
    await toMain(page);
    await page.evaluate(p => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/#moved=' + p, source: 'scheme' } }), pack(theirs));
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'bringProgress', null, { timeout: 30000 }).catch(() => {});
    const text = await page.evaluate(() => document.querySelector('.screen-bringProgress')?.innerText.replace(/\s+/g, ' ').trim());
    ok(/Bring in your progress\?/.test(text || '') && /4 records, 1 trophy, and 12 races from your browser\./.test(text) && /Bring it in/.test(text) && /Not now/.test(text), 'moved link: the confirm screen with real counts: ' + text);
    ok(await page.evaluate(() => BK.app.save.data.stats.races === 3 && BK.app.menus.focusEl?.textContent === 'Bring it in'), 'moved link: nothing merged before the player chooses; Bring it in has focus');
    const before = sets(await posts(page), KEY).length;
    await page.evaluate(() => { const a = BK.app.audio; window.__sounds = []; if (a?.ui) { const real = a.ui.bind(a); a.ui = n => { window.__sounds.push(n); return real(n); }; } });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main', null, { timeout: 30000 }).catch(() => {});
    ok(await page.evaluate(() => !BK.app.audio?.ui || window.__sounds.filter(n => n !== 'move').join() === 'select'), 'Bring it in (Enter): one sound, the menus\' select, and no Back sound: ' + await page.evaluate(() => (window.__sounds || []).join()));
    const d = await page.evaluate(() => BK.app.save.data), l = await stored(page, KEY), n = await native(page, KEY);
    ok(d.stats.races === 12 && d.stats.wins === 3 && d.best['davos:100'].race === 60 && d.best['mars-colony:100'].race === 80 && d.best['capitol-hill:100'].lap === 20 && d.trophies['seed:100']?.rank === 1 && d.settings.music === 0.7,
      'Bring it in: the better of every record (races 12, Davos stays 60, Mars 80, the trophy), this app\'s settings kept');
    ok(l?.stats.races === 12 && l.best['mars-colony:100'].race === 80, 'Bring it in: the stored save has it');
    // (one store.set for the merge, then one carrying what the brought-in progress earned: an app records it, W6)
    const nw = sets(await posts(page), KEY).slice(before), earned = nw[1] && Object.keys(JSON.parse(nw[1].args.value).stats).filter(k => k.startsWith('ach:'));
    ok(nw.length === 2 && earned.length > 0 && nw[1].args.base === nw[0].args.at && n?.at === nw[1].args.at && n.data.stats.races === 12 && n.data.trophies['seed:100']?.rank === 1,
      'Bring it in: the app got the merged save, then what it earned (' + (earned || []).join(', ') + ')');
    ok((await stored(page, GHOST))?.time === 61 && (await stored(page, GHOST2))?.time === 81 && (await native(page, GHOST2))?.data.time === 81 && (await native(page, GHOST))?.data.time === 61,
      'Bring it in: a ghost already kept stays (61 s), a new one comes in (Mars, 81 s) and goes to the app');
    ok(await page.evaluate(() => localStorage.getItem('other-key') === null), 'Bring it in: keys that are not the game\'s are ignored');
    // the same link again: everything in it is here already, so nothing is asked
    await page.evaluate(p => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/#moved=' + p, source: 'scheme' } }), pack(theirs));
    await wait(page, 600);
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'main'), 'the same moved link again: its progress is in this save already, so nothing is asked');
    await clean(c, 'bring it in');
  }
  {
    // a crafted link: made-up keys, a ghost faster than its own record, number-like counters, and unlocks
    const junk = { [KEY]: save({ stats: { races: 5, 'ach:wins_25': 1, 'racer:elon': 3, 'racer:nobody': 9, ...Object.fromEntries(Array.from({ length: 512 }, (_, i) => [String(i), 1])) }, best: { 'davos:tt:150': { race: 90 }, 'davos:tt:200': { race: 90 } }, trophies: { 'seed:100': { rank: 1, points: 40, stars: 3, fake: 'x' } } }),
      [KEY + ':ghost:davos:150']: save({ racer: 'sam', time: 1, step: 0.1, d: RUN }), [KEY + ':ghost:davos:200']: save({ racer: 'sam', time: 90, step: 0.1, d: RUN }),
      [KEY + ':ghost:mars-colony:150']: save({ racer: 'sam', time: 95, step: 0.1, d: 'x' }) };
    for (let i = 0; i < 63; i++) junk[KEY + ':junk' + i] = save({ time: 1 });
    const c = await open({ shell: { save: mine, native: mine } });
    const { page } = c;
    await toMain(page);
    await page.evaluate(p => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/#moved=' + p, source: 'scheme' } }), pack(junk));
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'bringProgress', null, { timeout: 30000 }).catch(() => {});
    const before = (await posts(page)).length;
    await page.evaluate(() => [...document.querySelectorAll('.screen-bringProgress .btn')].find(b => b.textContent === 'Bring it in').click());
    await wait(page, 600);
    const r = await page.evaluate(k => ({ keys: Object.keys(localStorage).filter(x => x.startsWith(k + ':')).sort(), stats: BK.app.save.data.stats, trophy: BK.app.save.data.trophies['seed:100'] }), KEY);
    const sent = [...new Set((await posts(page)).slice(before).filter(m => m.cmd === 'store.set').map(m => m.args.key))].sort();
    ok(r.keys.join() === [GHOST, KEY + ':ghost:davos:200'].sort().join() && sent.join() === [KEY, KEY + ':ghost:davos:200'].join(),
      'a crafted moved link: no made-up keys, no ghost faster than its record, no damaged ghost; only a real ghost is stored and sent: ' + r.keys.join() + ' / ' + sent.join());
    ok(r.stats.races === 5 && r.stats['racer:elon'] === 3 && !('racer:nobody' in r.stats) && !('0' in r.stats) && !('ach:wins_25' in r.stats) && JSON.stringify(Object.keys(r.trophy).sort()) === '["points","rank","stars"]',
      'a crafted moved link: counters and racer counts for real racers come in; no unlocks, number-like counters, or unknown trophy fields: ' + JSON.stringify(r.stats).slice(0, 200));
    await clean(c, 'crafted moved link');
  }
  {
    const c = await open({ shell: { save: mine, native: mine, launchUrl: '/#moved=' + pack(theirs) }, first: ['title', 'bringProgress'] });
    const { page } = c;
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'bringProgress', null, { timeout: 30000 }).catch(() => {});
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'bringProgress' && BK.app.menus.stack.map(s => s.name).join() === 'title'), 'launch link (moved): the confirm screen over the title');
    const before = (await posts(page)).length, saved = await page.evaluate(() => JSON.stringify(BK.app.save.data)), stored0 = await page.evaluate(() => JSON.stringify(localStorage));
    await page.evaluate(() => [...document.querySelectorAll('.screen-bringProgress .btn')].find(b => b.textContent === 'Not now').click());
    await wait(page, 300);
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'title'), 'Not now: back to the title');
    ok(await page.evaluate(() => JSON.stringify(BK.app.save.data)) === saved && await page.evaluate(() => JSON.stringify(localStorage)) === stored0 && !(await posts(page)).slice(before).some(m => m.cmd === 'store.set'),
      'Not now: nothing changes (the save, the storage, nothing sent to the app)');
    await page.evaluate(async () => (await import('/src/platform/links.js')).startLinks(BK.app));
    await wait(page, 300);
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'title'), 'the launch link is taken once');
    // damaged: cut off, not a save, an entry that is not a save
    for (const [label, p] of [['cut off', pack(theirs).slice(0, 60)], ['not base64', '%%%'], ['a damaged entry', pack({ [KEY]: '{"stats":' })], ['nothing of the game\'s', pack({ other: '{}' })]]) {
      await page.evaluate(p => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/#moved=' + p, source: 'scheme' } }), p);
      await wait(page, 250);
      ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'title'), `a damaged moved link (${label}) shows nothing`);
    }
    ok(await page.evaluate(() => JSON.stringify(BK.app.save.data)) === saved, 'damaged links: the save is untouched');
    await clean(c, 'not now');
  }
  {
    // a link sent while the game boots; then a link with nothing to bring (no records, trophies, races, or ghosts)
    const c = await open({ shell: { early: [{ ev: 'link.open', data: { url: '/#moved=' + pack(theirs), source: 'scheme' } }] }, first: ['title', 'bringProgress'] });
    const { page } = c;
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'bringProgress', null, { timeout: 30000 }).catch(() => {});
    const text = await page.evaluate(() => document.querySelector('.screen-bringProgress')?.innerText.replace(/\s+/g, ' ').trim());
    ok(/4 records, 1 trophy, and 12 races from your browser\./.test(text || ''), 'a link sent during boot is kept and opens the confirm screen: ' + text);
    await page.evaluate(() => [...document.querySelectorAll('.screen-bringProgress .btn')].find(b => b.textContent === 'Not now').click());
    await wait(page, 300);
    const saved = await page.evaluate(() => JSON.stringify(BK.app.save.data));
    await page.evaluate(p => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/#moved=' + p, source: 'scheme' } }), pack({ [KEY]: save({ settings: { music: 0.1 } }) }));
    await wait(page, 400);
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'title') && await page.evaluate(() => JSON.stringify(BK.app.save.data)) === saved, 'a moved link with nothing to bring asks nothing and changes nothing');
    await clean(c, 'early link');
  }
  {
    const c = await open({ shell: {}, query: '#moved=' + pack(theirs), first: ['title', 'bringProgress'] });
    const { page } = c;
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'bringProgress', null, { timeout: 30000 }).catch(() => {});
    ok(await page.evaluate(() => BK.app.save.data.stats.races === 0 && BK.app.menus.screen?.spec.name === 'bringProgress' && location.hash === ''), 'in an app, a page opened with #moved= asks first (src/moved.js takes nothing in silently)');
    await clean(c, 'own hash');
  }

  // 16. a link during a race waits; Back and the app's pause event; orientation, chrome, and keepAwake notices
  {
    const c = await open({ shell: { caps: ['store', 'live', 'links', 'orientation', 'orientation.lock', 'chrome', 'keepAwake'] } });
    const { page } = c;
    await toMain(page);
    await page.evaluate(() => BK.app.menus.open('options'));
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'app.back', data: {} }));
    await wait(page, 250);
    const a = await page.evaluate(() => BK.app.menus.screen?.spec.name);
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'app.back', data: {} }));
    await wait(page, 250);
    ok(a === 'main' && await page.evaluate(() => BK.app.menus.screen?.spec.name) === 'title', 'Back: Options → main menu → title, as Escape does');
    await toMain(page);
    const n0 = (await posts(page)).length;
    await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal' }; A.motionNeedsTap = false; A.startSingle('silicon-valley'); });
    await page.waitForFunction(() => BK.app.session && !BK.app.attract && BK.app.session.phase === 'racing', null, { timeout: 180000 }).catch(() => {});
    let p = (await posts(page)).slice(n0);
    const has = (list, cmd, args) => list.some(m => m.cmd === cmd && JSON.stringify(m.args) === JSON.stringify(args));
    ok(has(p, 'screen.orientation', { lock: 'any' }) && !has(p, 'screen.orientation', { lock: 'landscape' }) && has(p, 'screen.chrome', { racing: true }) && has(p, 'screen.keepAwake', { on: true }), 'race start: the screen free to turn, screen.chrome racing, screen.keepAwake on');
    await page.evaluate(() => { BK.app.save.settings.tilt = true; BK.app.applySettings(); });
    const held = (await posts(page)).filter(m => m.cmd === 'screen.orientation').at(-1).args.lock;
    await page.evaluate(() => { BK.app.save.settings.tilt = false; BK.app.applySettings(); });
    ok(held === 'landscape' && (await posts(page)).filter(m => m.cmd === 'screen.orientation').at(-1).args.lock === 'any', 'tilt to steer holds the screen sideways, and off it turns again');
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/t/davos/', source: 'scheme' } }));
    await wait(page, 1000);
    ok(await page.evaluate(() => !BK.app.menus.visible && !BK.app.session.paused && BK.app.pendingLink?.track === 'davos'), 'a link during the race waits: the race goes on, nothing opens');
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'app.pause', data: { reason: 'inactive' } }));
    await wait(page, 300);
    ok(await page.evaluate(() => BK.app.session.paused && BK.app.menus.screen?.spec.name === 'pause'), 'the app\'s pause event pauses the race');
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'app.resume', data: { reason: 'inactive' } }));
    await wait(page, 300);
    ok(await page.evaluate(() => BK.app.session.paused && BK.app.menus.screen?.spec.name === 'pause' && BK.app.pendingLink?.track === 'davos'), 'resume: the race stays paused for the player; the link still waits under the pause screen');
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'app.back', data: {} }));
    await wait(page, 300);
    ok(await page.evaluate(() => !BK.app.session.paused && !BK.app.menus.visible), 'Back on the pause screen resumes, as Escape does');
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'app.back', data: {} }));
    await wait(page, 300);
    ok(await page.evaluate(() => BK.app.session.paused && BK.app.menus.screen?.spec.name === 'pause'), 'Back during the race pauses it');
    const n1 = (await posts(page)).length;
    await page.evaluate(() => BK.app.quitToMenu());
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'racers', null, { timeout: 30000 }).catch(() => {});
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'racers' && BK.app.save.data.last.track === 'davos' && !BK.app.pendingLink), 'the race over (Quit to menu): the held track link opens racer select');
    p = (await posts(page)).slice(n1);
    ok(has(p, 'screen.orientation', { lock: 'any' }) && has(p, 'screen.chrome', { racing: false }) && has(p, 'screen.keepAwake', { on: false }), 'race end: screen.orientation any, screen.chrome off, screen.keepAwake off');
    // the state fast path: the same object twice costs no JSON
    const fast = await page.evaluate(async () => {
      const P = (await import('/src/platform/platform.js')).default, o = { screen: 'probe-state' }, real = JSON.stringify;
      let n = 0; JSON.stringify = (...a) => { n++; return real(...a); };
      try { const first = P.state(o), k = n, again = P.state(o); return { first, again, extra: n - k }; } finally { JSON.stringify = real; }
    });
    ok(fast.first === true && fast.again === false && fast.extra === 0, 'P.state: the same object again returns at once, with no JSON.stringify: ' + JSON.stringify(fast));
    await clean(c, 'race and lifecycle');
  }
  {
    // without those capabilities (an app that holds no lock, and a browser): no notices, the browser's own calls
    const c = await open({ shell: {} });
    const { page } = c;
    await toMain(page);
    await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal' }; A.motionNeedsTap = false; A.startSingle('silicon-valley'); });
    await page.waitForFunction(() => BK.app.session && !BK.app.attract && BK.app.session.phase === 'racing', null, { timeout: 180000 }).catch(() => {});
    ok(!(await posts(page)).some(m => /^screen\./.test(m.cmd)), 'an app without orientation, chrome, or keepAwake: no screen.* notices at race start');
    // Check the gap between races, before rendering a new scene can hide a retained track.
    const draws = await page.evaluate(() => {
      const { app, gfx } = BK;
      const count = () => {
        const list = gfx.renderer.renderLists.get(gfx.scene, 0);
        return list.opaque.length + list.transmissive.length + list.transparent.length;
      };
      const before = count();
      app._clearScene();
      return [before, count()];
    });
    ok(draws[0] > 0 && draws[1] === 0, 'the renderer releases the last race before building another: ' + draws.join(' → '));
    await clean(c, 'no screen caps');
  }

  // 16b. links held through results, a cup, a room taken mid-race, and an online room
  const link = (page, url) => page.evaluate(u => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + u, source: 'scheme' } }), url);
  {
    // a Quick Race: the link waits on the results the player just earned, and goes once they leave them
    const c = await open({ shell: {} });
    const { page } = c;
    await toMain(page);
    await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal' }; A.motionNeedsTap = false; A.startSingle('silicon-valley'); });
    await racing(page);
    await link(page, '/t/davos/');
    await finish(page);
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'results', null, { timeout: 240000 }).catch(() => {});
    await wait(page, 2000);
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'results' && BK.app.pendingLink?.track === 'davos'), 'Quick Race: a link held through the race leaves the results on screen (2 s after they appear) and waits');
    await page.evaluate(() => [...document.querySelectorAll('.screen-results .btn')].find(b => b.textContent.includes('Main menu')).click());
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'racers', null, { timeout: 30000 }).catch(() => {});
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'racers' && BK.app.save.data.last.track === 'davos' && !BK.app.pendingLink), 'Quick Race: the player leaves the results (Main menu), then the held track link opens racer select');
    await clean(c, 'held over results');
  }
  {
    // a cup: a track link, then a room taken mid-race (the installed game's claim calls openRoomLink), then progress
    const c = await open({ shell: { save: mine, native: mine } });
    const { page } = c;
    await toMain(page);
    await page.evaluate(async () => { const A = BK.app, { CUPS } = await import('/src/content/cups.js'); A.flow = { mode: 'gp', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal' }; A.motionNeedsTap = false; A.startCup(CUPS[0]); });
    await racing(page);
    await link(page, '/t/davos/');
    await page.evaluate(() => BK.app.openRoomLink('WXZB'));
    await page.evaluate(p => window.__deliver({ v: 1, ev: 'link.open', data: { url: location.origin + '/#moved=' + p, source: 'scheme' } }), pack(theirs));
    await wait(page, 1000);
    ok(await page.evaluate(() => !BK.app.menus.visible && BK.app.pendingLink?.room === 'WXZB' && !!BK.app.pendingMoved?.moved && BK.app.gp?.index === 0), 'cup race: a room taken mid-race is kept (the latest link), progress apart from it; the race goes on');
    await finish(page);
    await page.waitForFunction(() => ['results', 'bringProgress'].includes(BK.app.menus.screen?.spec.name), null, { timeout: 240000 }).catch(() => {});
    await wait(page, 1500);
    const r = await page.evaluate(() => ({ screen: BK.app.menus.screen?.spec.name, under: BK.app.menus.stack.map(s => s.name).join(), gp: BK.app.gp?.index, room: BK.app.pendingLink?.room, online: !!BK.app.online }));
    ok(r.screen === 'bringProgress' && r.under === 'results' && r.gp === 0 && r.room === 'WXZB' && !r.online, 'cup race over: progress is asked over the results; the cup goes on; the room still waits: ' + JSON.stringify(r));
    await page.evaluate(() => [...document.querySelectorAll('.screen-bringProgress .btn')].find(b => b.textContent === 'Not now').click());
    await wait(page, 1500);
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'results' && BK.app.gp?.index === 0 && BK.app.pendingLink?.room === 'WXZB' && !BK.app.online), 'Not now: back on the cup race\'s results; the room waits (the cup is not ended)');
    await page.evaluate(() => BK.app.gpNext());
    await racing(page);
    await wait(page, 800);
    ok(await page.evaluate(() => BK.app.gp?.index === 1 && !BK.app.menus.visible && BK.app.pendingLink?.room === 'WXZB'), 'Next race: race 2 of the cup starts; the room still waits');
    await page.evaluate(() => { BK.app.pause(); BK.app.quitToMenu(); });
    await page.waitForFunction(() => BK.app.online?.pendingJoin === 'WXZB', null, { timeout: 20000 }).catch(() => {});
    ok(await page.evaluate(() => /^online/.test(BK.app.menus.screen?.spec.name) && BK.app.online?.pendingJoin === 'WXZB' && !BK.app.pendingLink), 'the player quits the cup: the held room opens the online hub, joining WXZB');
    await clean(c, 'held through a cup');
  }
  {
    // an online room: links wait until the player leaves it (this test server has no race server: a stand-in room)
    const c = await open({ shell: {} });
    const { page } = c;
    await toMain(page);
    await page.evaluate(() => BK.app.goOnline());
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'online' && BK.app.online?.state === 'failed', null, { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => { BK.app.online.room = { code: 'WXZB', public: false, members: [], phase: 'lobby' }; });
    await link(page, '/t/davos/');
    await link(page, '/?room=WXZB');
    await wait(page, 1000);
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'online' && BK.app.online.room?.code === 'WXZB' && BK.app.pendingLink?.track === 'davos'), 'in an online room: a track link waits (the room stays), and a link to that same room does nothing');
    await page.evaluate(() => BK.app.online.leaveRoom());
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'racers', null, { timeout: 20000 }).catch(() => {});
    ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'racers' && !BK.app.pendingLink), 'the player leaves the room: the held track link opens racer select');
    await clean(c, 'held in a room');
  }

  await deviceCases();
  await onlineAlways();

  // 18. words for the device in hand (4.4): the title prompt, How to play's controls, Add players, and the
  //     join header, for each kind of app and for a browser with and without a touch screen. A TV is given a coarse
  //     pointer, as an Android TV's web view reports one. Nothing is pressed first: a key press would count as a keyboard.
  await wordsCases();
  async function wordsCases() {
    const words = page => page.evaluate(async () => {
      const M = BK.app.menus, text = s => document.querySelector(s)?.textContent.trim();
      const title = text('.press');
      M.reset('main'); M.open('howto');
      const chips = [...document.querySelectorAll('.howto-head .chip')].map(b => b.textContent.trim()), tips = text('.tips li:nth-child(2) b');
      const controls = document.querySelector('.howto .panel').innerText.replace(/\s+/g, ' ');
      M.reset('main'); M.beginEvent('vs');
      const solo = M.screen.spec.name === 'racers' && !BK.app.online?.room && !document.querySelector('.pr-invite');
      document.querySelector('.players-button').click();
      const local = M.screen.spec.name === 'privateRoom' && document.querySelector('.pr-invite').hidden;
      const bindings = BK.app.flow.devices.join();
      // Resuming an interrupted local cup still reclaims the saved number of controllers.
      M.open('join', { n: 2 });
      const join = text('.menu-head p');
      M.reset('main');
      return { title, chips: chips.join(', '), controls, tips, bindings, join, solo: solo && local };
    });
    const KEYS = 'Each player presses a driving key or their controller’s confirm button. Shared keyboard: W for Player 1, ↑ for Player 2.';
    const PADS = 'Each player presses their controller’s confirm button.';
    const cases = [
      ['app tv', { form: 'tv', platform: 'android', os: 'android' }, true, { title: 'Press any button', chips: '', controls: 'Steer Left or Right', tips: 'Follow closely', bindings: '', join: PADS }],
      ['app handheld', { form: 'handheld', platform: 'desktop', os: 'linux' }, false, { title: 'Press any button', chips: '', controls: 'Steer Left stick or D-pad', bindings: '', join: PADS }],
      ['app desktop', { form: 'desktop', platform: 'desktop', os: 'windows' }, false, { title: 'Press any button', chips: '', controls: 'Accelerate ↑W', bindings: 'kb1', join: KEYS }],
      ['app phone', { form: 'phone' }, true, { title: 'Tap to start', chips: '', controls: 'Left thumb', tips: 'Collect coins', bindings: 'touch', join: PADS }],
      ['app tablet', { form: 'tablet', os: 'ipados' }, true, { title: 'Tap to start', chips: '', controls: 'Left thumb', bindings: 'touch', join: PADS }],
      // a browser: the same rule
      ['browser with touch', null, true, { title: 'Tap to start', chips: '', controls: 'Left thumb', bindings: 'touch', join: PADS }],
      ['browser without touch', null, false, { title: 'Press any button', chips: '', controls: 'Accelerate ↑W', tips: 'Trick off ramps', bindings: 'kb1', join: KEYS }],
    ];
    for (const [label, shell, phone, want] of cases) {
      const c = await open({ shell, phone });
      if (await c.page.$('.install-overlay')) await c.page.evaluate(() => document.querySelector('.install-overlay').remove());
      const got = await words(c.page);
      want.solo = true;
      const bad = Object.keys(want).filter(k => k === 'controls' ? !got[k].includes(want[k]) : got[k] !== want[k]);
      ok(!bad.length, `words, ${label}: ${bad.length ? bad.map(k => `${k} "${got[k]}" (want "${want[k]}")`).join('; ') : `"${got.title}"; How to play: ${got.chips}; bindings ${got.bindings}`}`);
      await clean(c, `words, ${label}`);
    }
    // a tablet in the app once a keyboard is used: its keys are named, and a second player can join on them
    {
      const c = await open({ shell: { form: 'tablet', os: 'ipados' }, phone: true });
      await c.page.keyboard.press('Shift');
      const got = await words(c.page);
      ok(got.chips === 'Touch, Keyboard' && got.solo && got.bindings === 'kb1' && got.join === KEYS, `words, app tablet after a key press: How to play ${got.chips}; bindings ${got.bindings}`);
      await clean(c, 'words, tablet with a keyboard');
    }
    // A tablet can add both keyboard layouts without giving up its touch player.
    {
      const c = await open({ shell: { form: 'tablet', os: 'ipados' }, phone: true });
      await toMain(c.page);
      await c.page.locator('.main-nav .c2').tap();
      await c.page.locator('.players-button').tap();
      const bindings = () => c.page.evaluate(() => BK.app.flow.devices.join());
      const before = await bindings();
      await c.page.keyboard.press('w');
      await c.page.keyboard.press('ArrowUp');
      await c.page.keyboard.press('w');
      const after = await bindings();
      ok(before === 'touch' && after === 'touch,kb1,kb2', `a tablet keeps its touch player and adds each keyboard layout once (${before} → ${after})`);
      await c.page.locator('.pr-foot .go').tap();
      ok(await c.page.evaluate(() => BK.app.menus.screen.spec.name === 'racers' && document.querySelector('.players-button .btn-label').textContent === 'Players'), 'the racer screen remembers everyone');
      await c.page.locator('.r-go').tap();
      await c.page.locator('[data-lv=off]').tap();
      ok(await c.page.evaluate(() => !BK.app.flow.cpus && BK.app.flow.players === 3), 'three drivers can turn off AI racers');
      await clean(c, 'tablet with touch and keyboard');
      const d = await open({ shell: { form: 'tablet', os: 'ipados' }, phone: true });
      const join = () => d.page.evaluate(() => document.querySelector('.menu-head p')?.textContent.trim());
      await d.page.evaluate(() => { BK.app.flow = { mode: 'vs', players: 2 }; BK.app.menus.reset('main'); BK.app.menus.open('join', { n: 2 }); });
      const j1 = await join();
      await d.page.keyboard.press('Shift');
      const j2 = await join();
      ok(j1 === PADS && j2 === KEYS, `words, app tablet, key pressed on the join screen: "${j1}" → "${j2}"`);
      await clean(d, 'words, key on the join screen');
    }
  }
  // 19. app-only rows and buttons (W4b): Quit, Full screen, Vibration, Play on TV, Share, Save picture, a TV, the cursor
  await systemControlCases();
  async function systemControlCases() {
    // what an iPhone app offers (no quit, no window), and an Android TV app (no share, no haptics)
    const PHONE = ['store', 'live', 'links', 'openExternal', 'share', 'saveImage', 'haptics', 'externalDisplay', 'orientation', 'orientation.lock', 'padRumble'];
    const TV = ['store', 'live', 'links', 'insets', 'padRumble'];
    const text = page => page.evaluate(() => document.querySelector('.menu-layer').innerText);
    const rowsOf = page => page.evaluate(() => [...document.querySelectorAll('.panel.options .opt')].filter(e => e.offsetParent).map(e => e.querySelector('span').textContent));
    const mainRow = page => page.evaluate(() => [...document.querySelectorAll('.main-nav .row .btn')].map(b => b.textContent));
    const optRow = (page, name) => page.evaluate(n => { const r = [...document.querySelectorAll('.panel.options .opt')].find(e => e.offsetParent && e.querySelector('span').textContent === n); return r ? r.innerText.replace(/\s+/g, ' ').trim() : null; }, name);
    const clickRow = (page, name) => page.evaluate(n => [...document.querySelectorAll('.panel.options .opt')].find(e => e.offsetParent && e.querySelector('span').textContent === n).click(), name);
    const options = async page => { await page.evaluate(() => { BK.app.menus.reset('main'); BK.app.menus.open('options'); }); await wait(page, 200); };
    const results = async page => {
      await page.evaluate(async () => {
        const [{ RACERS }, { TRACKS }] = await Promise.all(['racers', 'tracks'].map(n => import(`/src/content/${n}.js`)));
        const A = BK.app, results = RACERS.slice(0, 8).map((racer, i) => ({ racer, rank: i + 1, time: 95 + i, bestLap: 31, points: 0, isPlayer: i === 0, playerIndex: i ? -1 : 0, estimated: false, kart: { lapTimes: [31, 32, 32] }, stats: { drifts: 3, boosts: 2, topSpeed: 30, coins: 4 } }));
        A.flow = { mode: 'vs', privatePlay: true, players: 1, racers: [results[0].racer.id], devices: ['any'], cc: 150 }; A.menus.reset('main'); A.menus.open('results', { results, gp: null, track: TRACKS[0], records: null, best: 1 });
      });
      await page.waitForFunction(() => document.querySelector('.panel.results .foot .btn'), null, { timeout: 30000 }); await wait(page, 300);
    };
    const cupRace = async page => {
      await results(page);
      await page.evaluate(() => { const A = BK.app, { results, track } = A.menus.screen.spec.params; A.gp = { cc: 150 }; A.menus.reset('results', { results, gp: { totals: {}, index: 0, count: 4, last: false }, track, records: null, best: null }); });
      await wait(page, 900);
    };
    const systemBack = page => page.evaluate(() => window.__deliver({ v: 1, ev: 'app.back', data: {} }));
    const at = page => page.evaluate(() => BK.app.menus.screen?.spec.name + ': ' + BK.app.menus.focusEl?.querySelector('.btn-label')?.textContent);
    const footBtn = (page, word) => page.evaluate(w => [...document.querySelectorAll('.panel.results .foot .btn')].findIndex(b => b.querySelector('.btn-label').dataset.w === w || b.querySelector('.btn-label').textContent === w), word);
    /* press a results button and read what it then says; a card still being drawn ("One moment…") is pressed again, as a player would */
    const tap = async (page, word) => {
      const i = await footBtn(page, word);
      if (i < 0) throw new Error('Missing results action ' + word);
      for (let n = 0; ; n++) {
        const sent = await page.evaluate(i => { const b = document.querySelectorAll('.panel.results .foot .btn')[i], l = b.querySelector('.btn-label'), sent = window.__posts.length; l.dataset.w = l.textContent; b.click(); return sent; }, i);
        await page.waitForFunction(([i, sent]) => { const l = document.querySelectorAll('.panel.results .foot .btn')[i].querySelector('.btn-label'); return l.textContent !== l.dataset.w || window.__posts.slice(sent).some(m => /^(share\.open|media\.saveImage)$/.test(m.cmd)); }, [i, sent], { timeout: 30000 }).catch(() => {});
        await wait(page, 300, 2);
        const says = await page.evaluate(i => document.querySelectorAll('.panel.results .foot .btn')[i].querySelector('.btn-label').textContent, i);
        if (says !== 'One moment…' || n === 10) return says;
        await wait(page, 1500);
      }
    };

    // Both the native family and the browser’s USB identity give a Switch controller its printed labels.
    for (const app of [true, false]) {
      const c = await open(app ? { shell: { form: 'phone', caps: ['store', 'live', 'links', 'padRumble'] } } : {});
      const id = 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)';
      if (app) { await c.page.evaluate(() => window.__deliver({ v: 1, ev: 'pads.changed', data: { pads: [{ slot: 0, name: 'Pro Controller', vendor: '057e', product: '2009', rumble: true, family: 'nin' }] } })); await wait(c.page, 100); }
      const names = await c.page.evaluate(async id => { const { padFamily, buttonName } = await import('/src/core/input.js'); const f = padFamily(id, 0); return [0, 1, 2, 3].map(n => buttonName(n, f)).join(''); }, id);
      ok(names === 'BAYX', `${app ? 'an app' : 'a browser'}: a Switch pad's face buttons read ${names}`);
      if (!app) {
        const fallback = await c.page.evaluate(async () => {
          const { padFamily, buttonName } = await import('/src/core/input.js');
          return [0, 1, 2, 3].map(n => buttonName(n, padFamily('Unknown Controller', 0))).join('');
        });
        ok(fallback === 'ABXY', 'a browser keeps Xbox-style labels for an unknown controller');
      }
      await clean(c, 'Switch pad names');
    }
    // a browser: no Quit, Full screen as before, no Vibration without a controller that rumbles, one Share and no Save picture
    {
      const c = await open({ init: pads, initArg: 0 });
      const { page } = c;
      await toMain(page);
      ok((await mainRow(page)).join() === 'How to play,Options,Records', 'W4b browser: the main menu row is How to play, Options, Records (no Quit)');
      await options(page);
      const rows = await rowsOf(page);
      const mac = await page.evaluate(() => /Mac/.test(navigator.platform));
      ok(!rows.includes('Vibration') && rows.includes('Play on TV') === mac && rows.includes('Full screen') && rows.includes('Keyboard'),
        'W4b desktop browser: TV setup on Mac, keyboard and full screen on every desktop: ' + rows.join(', '));
      await page.evaluate(() => window.__plug(true)); await wait(page, 150);
      const plugged = await rowsOf(page);
      ok(!rows.includes('Controller') && plugged.includes('Vibration') && plugged.includes('Controller'), 'W4b browser: a controller that can rumble, plugged in while Options is open, brings the Controller and Vibration rows');
      await page.evaluate(() => window.__plug(false)); await wait(page, 150);
      ok(!(await rowsOf(page)).some(r => r === 'Vibration' || r === 'Controller'), 'W4b browser: unplugged, both rows go');
      const how = () => page.evaluate(() => ({ chips: [...document.querySelectorAll('.howto-head .chip')].map(b => b.textContent).join(), buttons: [...document.querySelectorAll('.screen-howto .foot .btn')].filter(b => b.offsetParent).map(b => b.textContent).join() }));
      await page.evaluate(() => { BK.app.menus.reset('main'); BK.app.menus.open('howto'); });
      const h0 = await how(); await page.evaluate(() => window.__plug(true)); await wait(page, 150);
      const h1 = await how(); await page.evaluate(() => [...document.querySelectorAll('.howto-head .chip')].at(-1).click()); await page.evaluate(() => window.__plug(false)); await wait(page, 150);
      const h2 = await how(), keys = await page.evaluate(() => /Accelerate\s*↑\s*W/.test(document.querySelector('.howto .panel').innerText));
      const help = ',See the items,Play together' + (mac ? ',Play on TV' : '');
      ok(h0.chips === '' && h0.buttons === 'Done' + help && h1.chips === 'Keyboard,Controller' && h1.buttons === 'Done,Controller buttons' + help && h2.chips === '' && h2.buttons === h0.buttons && keys,
        'How to play: the controller\'s tab and button come with it and go with it, back to the keys: ' + JSON.stringify([h0, h1, h2]));
      // Browsers without image clipboard support still share. The couch cases also copy a real PNG where supported.
      await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }));
      await results(page);
      ok(await page.evaluate(() => [...document.querySelectorAll('.panel.results .foot .btn')].map(b => b.textContent).join()) === 'Next race,Add players,Replay track,Change racer,Race rules,Share,Main menu', 'W4b browser: one Share button without clipboard or photo access');
      await clean(c, 'W4b browser');
    }
    // a browser phone: the phone's own vibration does not bring the row (a browser player sees it only for a controller)
    {
      const c = await open({ phone: true });
      await c.page.evaluate(() => { BK.app.menus.reset('main'); BK.app.menus.open('options'); });
      const rows = await rowsOf(c.page);
      ok(rows.includes('Vibration') && rows.includes('Tilt to steer') && rows.includes('Automatic accelerate'), 'W4b browser, phone: touch rows, and Vibration, because this browser has it: ' + rows.join(', '));
      await c.page.keyboard.press('Shift');
      const typed = await rowsOf(c.page);
      ok(!rows.includes('Keyboard') && !rows.includes('Controller') && typed.includes('Keyboard'), 'a browser phone: no Keyboard or Controller row, until a key is pressed on a real keyboard: ' + typed.join(', '));
      const buzz = await c.page.evaluate(() => {
        const log = []; Object.defineProperty(navigator, 'vibrate', { configurable: true, value: ms => { log.push(String(ms)); return true; } });
        return [true, false].map(on => { log.length = 0; BK.app.save.settings.rumble = on; for (const kind of ['gas', 'brake']) BK.app.haptics.control(kind); BK.app.save.settings.rumble = true; return log.join(' '); });
      });
      const menuBuzz = await c.page.evaluate(() => { const log = []; Object.defineProperty(navigator, 'vibrate', { configurable: true, value: ms => { log.push(ms); return true; } }); document.querySelector('.opt[data-adjust]').click(); document.querySelector('.back').click(); return log.length; });
      ok(menuBuzz === 0, 'a browser phone: menu choices and Back do not buzz, as before');
ok(buzz[0] === '8 28' && buzz[1] === '', 'W4b browser, phone: the gas and the brake are felt, and Vibration off means off: ' + JSON.stringify(buzz));
      await clean(c, 'W4b browser phone');
    }
    // a desktop app with quit and window: Quit last in the row and app.quit; Full screen follows window.changed and sends window.setMode
    {
      const c = await open({ shell: { form: 'desktop', platform: 'desktop', os: 'macos', caps: ['store', 'live', 'links', 'quit', 'window'], replies: { 'window.get': { ok: true, value: { mode: 'windowed' } } } }, init: pads, initArg: 0 });
      const { page } = c;
      await toMain(page);
      ok((await mainRow(page)).join() === 'How to play,Options,Records,Quit', 'W4b desktop app: Quit is last in the main menu row: ' + (await mainRow(page)).join(', '));
      await options(page);
      ok(await optRow(page, 'Full screen') === 'Full screen Off', 'W4b desktop app: Full screen Off in a window');
      await page.evaluate(() => window.__deliver({ v: 1, ev: 'window.changed', data: { mode: 'fullscreen' } })); await wait(page, 100);
      ok(await optRow(page, 'Full screen') === 'Full screen On', 'W4b desktop app: window.changed fullscreen (F11, the green button) turns the row On while Options is open');
      const n0 = (await posts(page)).length;
      await clickRow(page, 'Full screen'); await wait(page, 100);
      const set = (await posts(page)).slice(n0).filter(m => m.cmd === 'window.setMode');
      ok(set.length === 1 && set[0].args.mode === 'windowed' && await optRow(page, 'Full screen') === 'Full screen Off', 'W4b desktop app: the row sends window.setMode windowed and reads Off: ' + JSON.stringify(set.map(m => m.args)));
      ok(!(await rowsOf(page)).includes('Vibration'), 'W4b desktop app: no Vibration row without a controller');
      // the cursor: hidden 2.5 s into a race, back when the mouse moves or a menu opens. The page notes when each change
      // happened and the check waits for the change, so it reads the same however long a frame takes
      await page.evaluate(() => {
        const e = document.documentElement, log = window.__cursor = []; let was = false;
        new MutationObserver(() => { const on = e.classList.contains('cursor-idle'); if (on !== was) { was = on; log.push({ on, t: performance.now() }); } }).observe(e, { attributes: true, attributeFilter: ['class'] });
        addEventListener('pointermove', () => { window.__moved = performance.now(); }, true);
      });
      await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, racers: ['elon'], devices: ['any'], cc: 100, level: 'normal' }; A.motionNeedsTap = false; A.startSingle('silicon-valley'); });
      await page.waitForFunction(() => window.__posts.some(m => m.cmd === 'app.state' && m.args.screen === 'race'), null, { timeout: 180000 }).catch(() => {});
      const changes = async n => { await page.waitForFunction(n => window.__cursor.length >= n, n, { timeout: 30000 }).catch(() => {}); return page.evaluate(() => window.__cursor.slice()); };
      const raceAt = (await posts(page)).find(m => m.cmd === 'app.state' && m.args.screen === 'race')?.t;
      const hid = (await changes(1))[0];
      await page.mouse.move(200, 200); await page.mouse.move(220, 210);
      const [, back, hidAgain] = await changes(3), movedAt = await page.evaluate(() => window.__moved);
      // a hide still waiting when the race is paused would come within 2.5 s, before this later timer of the page's own
      const paused = await page.evaluate(async () => { BK.app.pause(); await new Promise(r => setTimeout(r, 2800)); return { menu: BK.app.menus.screen?.spec.name, idle: document.documentElement.classList.contains('cursor-idle') }; });
      const after = { hid: Math.round(hid?.t - raceAt), hidAgain: Math.round(hidAgain?.t - movedAt) };   // ms from the race or the move to the hide
      ok(hid?.on && after.hid >= 2490 && back?.on === false && hidAgain?.on && after.hidAgain >= 2490 && paused.menu === 'pause' && !paused.idle,
        `W4b desktop app: the pointer hides 2.5 s into a race, comes back on a move, hides again, and stays while paused: ${JSON.stringify({ ...after, back: back?.on, paused })}`);
      // Cmd+W: macOS's own in the menus (the window closes); while a race is on, the game's question first
      const cmdW = async () => { const e = await page.evaluate(() => { const e = new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', metaKey: true, bubbles: true, cancelable: true }); dispatchEvent(e); return e.defaultPrevented; }); return `${e ? 'asked' : 'left to macOS'}, ${await at(page)}`; };
      const inRace = [await cmdW()]; await page.evaluate(() => BK.app.menus.handle('confirm', 'kb')); inRace.push(await at(page));
      await page.evaluate(() => BK.app.quitToMenu()); await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main', null, { timeout: 20000 });
      await page.evaluate(() => { const M = BK.app.menus; M.focus([...document.querySelectorAll('.main-nav .btn')].find(b => /^Quick/.test(b.textContent)), false); }); const inMenus = await cmdW();
      ok(inRace.join() === 'asked, quit: Cancel,pause: Resume' && inMenus === 'left to macOS, main: Quick Race', `desktop app: Cmd+W asks during a race, and moves nothing in the menus: ${inRace.join('; ')}; ${inMenus}`);
      // a pad's Right from Time Trial stays among the modes (never onto Quit, at the end of the small row)
      await page.evaluate(() => { const M = BK.app.menus; M.focus([...document.querySelectorAll('.main-nav .btn.big')].find(b => b.querySelector('.btn-label').textContent === 'Time Trial'), false); M.handle('right'); });
      ok(await page.evaluate(() => BK.app.menus.focusEl?.querySelector('.btn-label')?.textContent === 'Time Trial'), 'W4b desktop app: Right from Time Trial goes nowhere (not onto Quit)');
      const n1 = (await posts(page)).length;
      await page.evaluate(() => { const M = BK.app.menus; M.focus([...document.querySelectorAll('.main-nav .row .btn')].find(b => b.textContent === 'Quit'), false); M.handle('confirm'); });
      const asked = await page.evaluate(() => ({ screen: BK.app.menus.screen?.spec.name, text: document.querySelector('.screen-quit')?.innerText.replace(/\s+/g, ' ').trim(), focus: BK.app.menus.focusEl?.textContent }));
      ok(asked.screen === 'quit' && /Quit the game\?/.test(asked.text || '') && asked.focus === 'Cancel' && !(await posts(page)).slice(n1).some(m => m.cmd === 'app.quit'), 'W4b desktop app: Quit asks first, with Cancel focused, and sends nothing yet: ' + JSON.stringify(asked));
      await page.keyboard.press('Enter'); await wait(page, 200);
      ok(await page.evaluate(() => BK.app.menus.screen?.spec.name === 'main' && BK.app.menus.focusEl?.textContent === 'Quit') && !(await posts(page)).slice(n1).some(m => m.cmd === 'app.quit'), 'W4b desktop app: Cancel goes back to the main menu, focus on Quit, nothing sent');
      await page.evaluate(() => [...document.querySelectorAll('.main-nav .row .btn')].find(b => b.textContent === 'Quit').click());
      await page.evaluate(() => [...document.querySelectorAll('.screen-quit .btn')].find(b => b.textContent === 'Quit').click());
      const quit = (await posts(page)).slice(n1).filter(m => m.cmd === 'app.quit');
      ok(quit.length === 1 && !('id' in quit[0]) && JSON.stringify(quit[0].args) === '{}', 'W4b desktop app: Quit, then Quit on the question, sends app.quit {} (a notice)');
      await clean(c, 'W4b desktop app');
    }
    // a phone app with no Quit, Full screen or Keyboard; Vibration (the app's
    // haptics) silences both the device and the controllers; Play on TV before connection; Share and Save picture
    {
      const c = await open({ phone: true, shell: { form: 'phone', mode: 'bundled', caps: PHONE }, init: pads, initArg: 0 });
      const { page } = c;
      await page.evaluate(() => BK.app.menus.reset('main'));
      ok((await mainRow(page)).join() === 'How to play,Options,Records', 'W4b phone app: no Quit: ' + (await mainRow(page)).join(', '));
      await options(page);
      let rows = await rowsOf(page);
      ok(rows.includes('Vibration') && !rows.includes('Full screen') && !rows.includes('Keyboard') && rows.includes('Play on TV') && rows.includes('Tilt to steer'),
        'W4b phone app: Vibration and TV setup before connection, no Full screen or Keyboard: ' + rows.join(', '));
      const p0 = (await posts(page)).length;
      for (const row of ['Privacy policy', 'Support']) { await clickRow(page, row); await wait(page, 100); }
      const pages = (await posts(page)).slice(p0).filter(m => m.cmd === 'app.openExternal').map(m => m.args.url).join();
      ok(pages === 'https://billionaire-kart.okgodoit.com/privacy/,https://billionaire-kart.okgodoit.com/support/', 'W4b phone app: Privacy policy and Support open the website\'s pages in the browser: ' + pages);
      ok(await optRow(page, 'Vibration') === 'Vibration On', 'W4b phone app: Vibration On by default');
      await page.evaluate(() => window.__plug(true)); await wait(page, 150);
      await clickRow(page, 'Vibration'); await wait(page, 100);
      const n0 = (await posts(page)).length;
      const silent = await page.evaluate(() => { const A = BK.app; A.input.assign = ['any']; A.input.rumblePad(0, 0, 1, 1, 200); return { setting: A.save.settings.rumble, sent: A.haptics.play('go', 1), log: window.__rumbleLog.length, saved: JSON.parse(localStorage.getItem('billionaire-kart-v2')).settings.rumble }; });
      const after = (await posts(page)).slice(n0).filter(m => /haptic|pad\./.test(m.cmd));
      ok(await optRow(page, 'Vibration') === 'Vibration Off' && silent.setting === false && silent.saved === false && silent.sent === false && silent.log === 0 && !after.length,
        'W4b phone app: Vibration Off is saved and silences the device and the controllers: ' + JSON.stringify(silent) + ' ' + JSON.stringify(after));
      await clickRow(page, 'Vibration'); await wait(page, 100);
      const loud = await page.evaluate(() => { BK.app.input.rumblePad(0, 0, 1, 1, 200); return { setting: BK.app.save.settings.rumble, log: window.__rumbleLog.length }; });
      ok(loud.setting === true && loud.log > 0, 'W4b phone app: Vibration On again rumbles the controller: ' + JSON.stringify(loud));
      // Options can explain how to get connected before any external display exists.
      await clickRow(page, 'Play on TV');
      ok(!!(await page.$('.screen-tv')) && !(await posts(page)).some(m => m.cmd === 'display.use'),
        'W4b phone app: Play on TV opens the guide without moving the game');
      await systemBack(page);
      await page.locator('.screen-options').waitFor();
      // The picture and headline belong to the link preview, never to separate items in the share sheet.
      const uploads = [];
      await page.route('**/healthz', r => r.fulfill({ json: { ok: true, protocol: 1 } }));
      await page.route('**/api/session', r => r.fulfill({ json: { id: 'me' } }));
      await page.route('**/api/shares', r => {
        uploads.push(r.request().postDataBuffer());
        return r.fulfill({ status: 201, json: {} });
      });
      await page.evaluate(() => BK.app.checkOnline());
      await results(page);
      ok(await page.evaluate(() => [...document.querySelectorAll('.panel.results .foot .btn')].map(b => b.textContent).join()) === 'Next race,Add players,Replay track,Change racer,Race rules,Share,Save picture,Main menu', 'W4b phone app: results have Share and Save picture');
      const say = {};
      for (const [reply, key] of [[{ ok: true, value: { result: 'shared' } }, 'shared'], [{ ok: true, value: { result: 'cancelled' } }, 'cancelled'], [{ ok: false, error: { code: 'cancelled', message: '' } }, 'cancelled2'], [{ ok: false, error: { code: 'failed', message: '' } }, 'failed']]) {
        await page.evaluate(r => { window.__replies = { 'share.open': r }; }, reply);
        await wait(page, 2700);
        say[key] = await tap(page, 'Share');
      }
      const shares = (await posts(page)).filter(m => m.cmd === 'share.open');
      const a = shares[0]?.args;
      // The poster belongs to one challenge. Each tap carries its own analytics code in the query.
      const challenge = a?.url && new URL(a.url).pathname;
      const links = shares.map(({ args }) => args.url && new URL(args.url));
      ok(shares.length === 4 && /^\/s\/[A-Za-z0-9]{12}$/.test(challenge) && links.every(u => u?.pathname === challenge && /^\?hl=en&i=[A-Za-z0-9]{10}$/.test(u.search)) &&
        new Set(links.map(u => u.search)).size === 4 && shares.every(({ args }) => args.title && !args.image && !args.text && args.anchor?.w > 0),
        `W4b phone app: each tap shares one challenge link, including after cancellation: ${a?.url}, "${a?.title}"`);
      ok(uploads.length === 1 && challenge && uploads[0].includes(challenge.split('/').pop()) && uploads[0].includes(a.title) && uploads[0].includes('name="description"') && uploads[0].includes('image/jpeg') && uploads[0].length > 10000,
        'W4b phone app: the same link keeps its uploaded poster, headline, and challenge title');
      ok(say.shared === 'Share' && say.cancelled === 'Share' && say.cancelled2 === 'Share' && say.failed === 'Try again', 'W4b phone app: shared and cancelled leave the label, a failure says Try again: ' + JSON.stringify(say));
      // Save picture: media.saveImage; saved, denied
      await page.evaluate(() => { window.__replies = { 'media.saveImage': { ok: true, value: { result: 'saved' } } }; }); await wait(page, 2700);
      const saved = await tap(page, 'Save picture');
      await page.evaluate(() => { window.__replies = { 'media.saveImage': { ok: false, error: { code: 'denied', message: '' } } }; }); await wait(page, 2700);
      const denied = await tap(page, 'Save picture');
      const saves = (await posts(page)).filter(m => m.cmd === 'media.saveImage');
      ok(saved === 'Saved to Photos' && denied === 'Allow Photos in Settings' && saves.length === 2 && saves[0].args.mime === 'image/jpeg' && saves[0].args.base64.length > 10000 && /\.jpg$/.test(saves[0].args.name),
        `W4b phone app: Save picture sends media.saveImage and says "${saved}", then "${denied}" when Photos is refused`);
      await wait(page, 600); await systemBack(page); await page.keyboard.press('Escape'); await wait(page, 900);
      ok(await at(page) === 'results: Next race', 'iPhone app: Back on the results does nothing: ' + await at(page));
      // The network can disappear after the results open. Retry on the same result once it comes back.
      await page.route('**/api/shares', r => r.fulfill({ status: 503 }), { times: 1 });
      await page.evaluate(() => { window.__replies = { 'share.open': { ok: true, value: { result: 'shared' } } }; });
      await results(page);
      await tap(page, 'Share'); await tap(page, 'Share');
      const [fallback, retry] = (await posts(page)).filter(m => m.cmd === 'share.open').slice(-2).map(m => m.args);
      ok(fallback.image?.mime === 'image/jpeg' && !fallback.url && !fallback.text && retry.url && !retry.image && !retry.text,
        `W4b phone app: a failed upload shares just the poster, then a retry shares just the link: ${Object.keys(fallback)} then ${Object.keys(retry)}`);
      await clean(c, 'W4b phone app');
    }
    // an Android tablet app with no vibrator (no 'haptics'): navigator.vibrate is there, but no Vibration row without a
    // controller; Save picture says Picture saved (the picture goes to the gallery, not Photos)
    {
      const c = await open({ phone: true, shell: { form: 'tablet', platform: 'android', os: 'android', caps: ['store', 'live', 'links', 'share', 'saveImage', 'padRumble'], replies: { 'media.saveImage': { ok: true, value: { result: 'saved' } } } }, init: pads, initArg: 0 });
      const { page } = c;
      await options(page);
      const vib = await page.evaluate(() => typeof navigator.vibrate === 'function');
      ok(vib && !(await rowsOf(page)).includes('Vibration'), 'W4b Android tablet app without haptics: no Vibration row though navigator.vibrate exists: ' + (await rowsOf(page)).join(', '));
      await page.evaluate(() => window.__plug(true)); await wait(page, 150);
      ok((await rowsOf(page)).includes('Vibration'), 'W4b Android tablet app: a controller that can rumble brings the Vibration row');
      await results(page); await wait(page, 1500);
      const saved = await tap(page, 'Save picture');
      ok(saved === 'Picture saved', `W4b Android tablet app: Save picture says "${saved}"`);
      // Back is the device's own button here: between a cup's races it only moves to Main menu, after a single race it leaves
      await cupRace(page); const cup = [await at(page)];
      await systemBack(page); await wait(page, 900); cup.push(await at(page));
      ok(cup.join() === 'results: Next race,results: Main menu', 'Android app: Back between a cup\'s races moves to Main menu and leaves nothing: ' + cup.join(', '));
      await results(page); await wait(page, 900);
      await page.evaluate(() => BK.app.menus.handle('pause', 'pad0')); const still = await at(page);
      await systemBack(page); await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main', null, { timeout: 20000 }).catch(() => {});
      ok(still === 'results: Next race' && /^main/.test(await at(page)), `Android app: Back after a single race does what Main menu does (${still}, then ${await at(page)}); the pause button does nothing`);
      await clean(c, 'W4b Android tablet');
    }
    // a handheld app that offers its own keyboard (Steam Deck, prepared): the D-pad passing over Change name opens nothing;
    // the controller's confirm on it asks for the keyboard
    {
      const c = await open({ shell: { form: 'handheld', platform: 'desktop', os: 'linux', caps: ['store', 'live', 'links', 'quit', 'textInput'], replies: { 'ui.textInput': { ok: true, value: {} } } } });
      const { page } = c;
      await toMain(page);
      await page.evaluate(async () => {
        const A = BK.app; if (!A.online) A.online = new (await import('/src/ui/online.js')).Online(A); await A.online.css;
        A.online.me = { id: 'm1' }; A.online.room = { code: 'BCDF', public: false, host: 'm1', members: [{ id: 'm1', handle: { title: 0, n: 1234 }, racer: 'elon', connected: true }], rules: { mode: 'single', cc: 150, cpus: true, level: 'normal', pick: 'all' } };
        A.menus.open('onlineRoom');
      });
      await wait(page, 200);
      const asked = async () => (await posts(page)).filter(m => m.cmd === 'ui.textInput');
      const passed = await page.evaluate(() => { const b = document.querySelector('.ol-name-btn'); BK.app.menus.focus(b, false); return document.activeElement === b && !document.querySelector('input.ol-name-in'); });
      await wait(page, 100);
      const onFocus = (await asked()).length;
      // the controller's confirm, as a real press arrives: the pad is the last input (input.js notePad), then the menu's confirm
      await page.evaluate(async () => { (await import('/src/platform/device.js')).notePad(); BK.app.menus.handle('confirm', 'pad0'); });
      await wait(page, 100);
      const ti = await asked();
      ok(passed && onFocus === 0 && ti.length === 1 && ti[0].args.title === 'Your name' && ti[0].args.maxLength === 16 && ti[0].args.rect?.w > 0,
        'W4b handheld app: focus on Change name asks for no keyboard; the controller\'s confirm sends ui.textInput: ' + JSON.stringify({ passed, onFocus, args: ti[0]?.args }));
      await clean(c, 'W4b handheld');
    }
    // an app with share but no race server (the bundled copy, offline): Share hands over the picture alone
    {
      const c = await open({ phone: true, shell: { form: 'phone', caps: ['store', 'live', 'share'], replies: { 'share.open': { ok: true, value: { result: 'shared' } } } } });
      await results(c.page);
      await wait(c.page, 1500);
      const label = await tap(c.page, 'Share');
      const s = (await posts(c.page)).filter(m => m.cmd === 'share.open');
      ok(s.length === 1 && !s[0].args.url && !s[0].args.text && s[0].args.image?.mime === 'image/jpeg' && s[0].args.image.base64.length > 10000 && label === 'Share', 'W4b app without the race server: Share sends the picture alone');
      await clean(c, 'W4b app, no server');
    }
    // a TV (coarse pointer, touch events, as an Android TV WebView reports): no touch controls, no assist, no touch rows, no Share
    {
      const c = await open({ phone: true, shell: { form: 'tv', platform: 'android', os: 'android', caps: TV } });
      const { page } = c;
      await options(page);
      const rows = await rowsOf(page);
      ok(!['Keyboard', 'Tilt to steer', 'Automatic accelerate', 'Full screen', 'Vibration'].some(r => rows.includes(r)) && rows.includes('Automatic tricks'), 'W4b TV: Options has no keyboard, touch, full screen, or Vibration rows: ' + rows.join(', '));
      await results(page);
      ok(!(await page.$('.panel.results .foot .btn.share')), 'W4b TV: no Share or Save picture on the results');
      await page.evaluate(() => { BK.app.flow = { mode: 'vs', players: 1, cc: 150 }; BK.app.menus.open('tracks'); });
      ok(!/Share track/.test(await text(page)), 'W4b TV: no Share track on the track list');
      await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, racers: ['elon'], devices: ['any'], cc: 100, level: 'normal' }; A.motionNeedsTap = false; A.startSingle('silicon-valley'); });
      await page.waitForFunction(() => BK.app.session && !BK.app.attract && BK.app.session.phase === 'racing', null, { timeout: 180000 }).catch(() => {});
      const race = await page.evaluate(() => ({ touch: !!BK.app.session?.touch, overlay: !!document.querySelector('.tc-zone'), hudTouch: !!document.querySelector('.hud-touch'), assist: BK.app.session?.race.players[0].assist?.steer || 0 }));
      ok(!race.touch && !race.overlay && !race.hudTouch && race.assist === 0, 'W4b TV: a race has no touch overlay and no steering assist: ' + JSON.stringify(race));
      ok(await page.evaluate(async () => {
        const A = BK.app; if (!A.online) A.online = new (await import('/src/ui/online.js')).Online(A); await A.online.css;
        A.online.state = 'ready'; A.online.me = { id: 'm1', handle: { title: 0, n: 1234 }, rating: { valuation: 0 } };
        const t = A.online.s_online().el.textContent;
        return t.includes('Find a Race') && t.includes('Join with a code') && !/private room|link/i.test(t);
      }), 'W4b TV: Online offers public play and a code shortcut');
      // the friends room: the D-pad passes over Change name; only confirming it opens the field; no Share link
      await page.evaluate(() => BK.app.quitToMenu());
      await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main', null, { timeout: 20000 });
      await page.evaluate(async () => {
        const A = BK.app; if (!A.online) A.online = new (await import('/src/ui/online.js')).Online(A); await A.online.css;
        A.online.me = { id: 'm1' }; A.online.room = { code: 'BCDF', public: false, host: 'm1', members: [{ id: 'm1', handle: { title: 0, n: 1234 }, racer: 'elon', connected: true }, { id: 'm2', handle: { title: 1, n: 77 }, racer: 'sam', connected: true }], rules: { mode: 'single', cc: 150, cpus: true, level: 'normal', pick: 'all' } };
        A.menus.open('onlineRoom');
      });
      const room = await page.evaluate(() => {
        const card = document.querySelector('.ol-code-card');
        // Watch only is also a button on the code card, including on TVs.
        return { share: /Share link/i.test(card.textContent), tv: card.classList.contains('tv'), btn: !!document.querySelector('.ol-name-btn[data-f]'), field: !!document.querySelector('input.ol-name-in') };
      });
      ok(!room.share && room.tv && room.btn && !room.field, 'W4b TV room: no Share link, the code card in its TV form, and Change name in place of a field: ' + JSON.stringify(room));
      const focusName = await page.evaluate(() => { const M = BK.app.menus, b = document.querySelector('.ol-name-btn'); M.focus(b, false); return document.activeElement === b; });
      const opened = await page.evaluate(() => { document.querySelector('.ol-name-btn').click(); return document.activeElement?.tagName === 'INPUT'; });
      await page.keyboard.press('Enter'); await wait(page, 100);
      const back = await page.evaluate(() => ({ btn: !!document.querySelector('.ol-name-btn'), active: document.activeElement?.className }));
      ok(focusName && opened && back.btn && /ol-name-btn/.test(back.active || ''), 'W4b TV room: focus on the name does not open the field; confirming does; Enter hands it back to the button: ' + JSON.stringify(back));
      // typing a name while the room updates (the name's own echo does that): the field keeps the keyboard
      await page.evaluate(() => document.querySelector('.ol-name-btn').click());
      await page.keyboard.press('KeyQ'); await wait(page, 600);
      await page.evaluate(() => BK.app.menus.screen.onRoom({ ...BK.app.online.room }));
      await page.keyboard.press('KeyZ'); await wait(page, 100);
      const typing = await page.evaluate(() => ({ tag: document.activeElement?.tagName, value: document.querySelector('input.ol-name-in')?.value }));
      ok(typing.tag === 'INPUT' && /qz$/i.test(typing.value || ''), 'TV room: a room update while typing a name leaves the field focused, and later letters go in: ' + JSON.stringify(typing));
      ok(await page.evaluate(async () => (await BK.app.online.hasCamera) === false), 'TV room: no camera, so no Scan buttons');
      // the D-pad around the room, with a friend there and alone, at a TV's size: your card is one row (data-row)
      await page.setViewportSize({ width: 960, height: 540 });
      for (const alone of [false, true]) {
        const walk = await page.evaluate(alone => {
          document.activeElement?.blur(); const A = BK.app, M = A.menus;
          if (alone) A.online.room = { ...A.online.room, members: A.online.room.members.slice(0, 1) };
          M.reset('main'); M.open('onlineRoom');
          const name = e => e?.classList.contains('back') ? 'Back' : e?.classList.contains('ol-name-btn') ? 'name' : e?.classList.contains('ol-qr') ? 'QR code' : e?.textContent;
          const el = n => [...M.screen.el.querySelectorAll('[data-f]')].find(e => e.offsetParent !== null && name(e) === n);
          const go = (from, dir) => { M.focus(el(from), false); M.handle(dir); return `${from} ${dir}: ${name(M.focusEl)}`; };
          return [go('Change racer', 'left'), go('name', 'right'), go('Change rules', 'up'), ...(alone ? [] : [go('Start', 'up')]), go('Change racer', 'down'), go('name', 'down'), ...(alone ? [go('Back', 'down'), go('name', 'up'), go('QR code', 'down'), go('Type their code', 'down'), go('Change racer', 'up')] : [])];
        }, alone);
        const want = ['Change racer left: name', 'name right: Change racer', 'Change rules up: (name|Change racer)', ...(alone ? ['Change racer down: Change rules', 'name down: Change rules'] : ['Start up: Change racer', 'Change racer down: Start', 'name down: (Change rules|Start)']), ...(alone ? ['Back down: QR code', 'name up: Type their code', 'QR code down: name', 'Type their code down: (name|Change racer)', 'Change racer up: Type their code'] : [])];
        const start = await page.evaluate(() => { const b = document.querySelector('.ol-foot .btn.go'); return b ? [b.textContent, b.disabled] : [document.querySelector('.ol-foot').textContent]; });
        ok(JSON.stringify(start) === JSON.stringify(alone ? ['Waiting for friends to join.'] : ['Start', false]), `TV room${alone ? ', alone' : ''}: anyone can start once a friend is there, and not before: ${start}`);
        ok(walk.every((w, i) => new RegExp(`^${want[i]}$`).test(w)), `TV room${alone ? ', alone' : ''}: the D-pad goes from Change racer to your name and back, and never past your card: ` + walk.join(', '));
      }
      await clean(c, 'W4b TV');
    }
    // a TV app with its own keyboard (Apple TV): confirming the name asks the app for text and never opens the field;
    // the answer becomes the name, cut to the field's length, saved, and sent to the room; no answer changes nothing
    {
      const c = await open({ shell: { form: 'tv', platform: 'tvos', os: 'tvos', caps: [...TV, 'textInput'], replies: { 'ui.textInput': { ok: true, value: { value: 'Maximilian the\nThird of Geneva' } } } } });
      const { page } = c;
      await toMain(page);
      await page.evaluate(async () => {
        const A = BK.app; if (!A.online) A.online = new (await import('/src/ui/online.js')).Online(A); await A.online.css;
        window.__sent = []; A.online.conn = { send: m => window.__sent.push(m), close() {} };
        A.online.me = { id: 'm1' }; A.online.room = { code: 'BCDF', public: false, host: 'm1', members: [{ id: 'm1', handle: { title: 0, n: 1234 }, racer: 'elon', connected: true }], rules: { mode: 'single', cc: 150, cpus: true, level: 'normal', pick: 'all' } };
        A.menus.open('onlineRoom');
      });
      const confirm = async () => {
        await page.evaluate(() => { const M = BK.app.menus; M.focus(document.querySelector('.ol-name-btn'), false); M.handle('confirm', 'kb'); });
        await page.waitForTimeout(200);
        return page.evaluate(() => ({ shown: document.querySelector('.ol-name')?.textContent, field: !!document.querySelector('input.ol-name-in'), saved: BK.app.save.data.online?.name, sent: window.__sent.filter(m => m.t === 'name').map(m => m.name) }));
      };
      const named = await confirm();
      const asked = (await posts(page)).filter(m => m.cmd === 'ui.textInput');
      ok(asked.length === 1 && asked[0].args.title === 'Your name' && asked[0].args.value === '' && asked[0].args.maxLength === 16, 'TV app with a keyboard: confirming the name asks for text: ' + JSON.stringify(asked[0]?.args));
      const want = 'Maximilian theTh';   // one line, 16 characters
      ok(!named.field && named.shown === want && named.saved === want && named.sent.join() === want, 'TV app with a keyboard: the answer is the name, cut to 16, saved, and sent: ' + JSON.stringify(named));
      await page.evaluate(() => { window.__replies = { 'ui.textInput': { ok: false, error: { code: 'cancelled', message: '' } } }; });
      const kept = await confirm();
      ok(!kept.field && kept.shown === want && kept.saved === want && kept.sent.length === 1, 'TV app with a keyboard: leaving the keyboard changes nothing: ' + JSON.stringify(kept));
      await page.evaluate(() => { window.__replies = { 'ui.textInput': { ok: true, value: { value: '' } } }; });
      const bare = await confirm();
      ok(bare.saved === '' && /\S/.test(bare.shown) && bare.shown !== want && bare.sent.at(-1) === '', 'TV app with a keyboard: an empty answer goes back to the given name: ' + JSON.stringify(bare));
      await clean(c, 'TV app with a keyboard');
    }
  }
  // motion, as iOS gives it: only while the page is handling a tap, or a message from the app (__gesture here)
  async function motionCases() {
    const ios = () => {
      const live = { devicemotion: new Set(), deviceorientation: new Set() };
      window.__sensors = () => [live.devicemotion.size, live.deviceorientation.size].join();
      for (const [method, change] of [['addEventListener', 'add'], ['removeEventListener', 'delete']]) {
        const original = window[method];
        window[method] = function (name, fn, ...rest) {
          if (Object.hasOwn(live, name)) live[name][change](fn);
          return original.call(window, name, fn, ...rest);
        };
      }
      const ask = () => window.__gesture ? Promise.resolve('granted') : Promise.reject(new DOMException('no gesture', 'NotAllowedError'));
      for (const n of ['DeviceMotionEvent', 'DeviceOrientationEvent']) { window[n] ||= class extends Event {}; Object.defineProperty(window[n], 'requestPermission', { configurable: true, writable: true, value: ask }); }
      for (const ev of ['touchend', 'click']) { addEventListener(ev, () => { window.__gesture = true; setTimeout(() => { window.__gesture = false; }); }, true); }
    };
    const state = page => page.evaluate(() => { const A = BK.app, S = A.save.settings; return { motion: A.input.motion.enabled, tilt: A.input.tilt.enabled, asked: S.motionAsked, flick: S.flickTrick, screen: A.menus.screen?.spec.name }; });
    const race = async page => { await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal' }; A.menus.reset('main'); A.startSingle('silicon-valley'); }); await wait(page, 300); return page.evaluate(() => BK.app.menus.screen?.spec.name ?? 'race'); };
    const APP = { form: 'phone', caps: ['store', 'motionGranted', 'orientation', 'orientation.lock'] };
    const told = await open({ phone: true, init: ios, shell: APP, local: { [KEY]: save({ settings: { tilt: true } }) } });
    const before = await state(told.page);
    await told.page.evaluate(() => { window.__gesture = true; window.__deliver({ v: 1, ev: 'motion.ask', data: {} }); }); await wait(told.page, 200);
    const after = await state(told.page);
    ok(!before.motion && before.asked && after.motion && after.tilt, 'motion: the app says the page may ask, and flicks and tilt work without a tap: ' + JSON.stringify(after));
    ok(await told.page.evaluate(() => BK.app.flickChosen() && __sensors() === '0,0'), 'motion: a grant in the menus preserves the flick choice with both sensors idle');
    ok(await race(told.page) !== 'flick', 'motion: no flick card in an app that grants it');
    await told.page.waitForFunction(() => !BK.app.attract && !BK.app.staging && !!BK.app.session, null, { timeout: 90000 });
    const cycle = await told.page.evaluate(() => {
      const A = BK.app, { motion, tilt } = A.input;
      window.__gesture = false;
      const drive = () => {
        const before = motion.seq;
        dispatchEvent(Object.assign(new Event('deviceorientation'), { beta: 14, gamma: 14 }));
        dispatchEvent(Object.assign(new Event('devicemotion'), { acceleration: { x: 20 } }));
        return __sensors() === '1,1' && A.flickReady() && motion.seq === before + 1 && Math.abs(tilt.value) === 0.5;
      };
      const race = drive();
      A.pause();
      const paused = __sensors() === '0,0' && tilt.value === 0;
      A.resume();
      A.session.touch.sync(1 / 60);
      const resumed = !A.input.touch.trick && drive();
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      const hidden = __sensors() === '0,0';
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      if (A.session.paused) A.resume();
      const visible = drive();
      A.quitToMenu();
      return { race, paused, resumed, hidden, visible, left: __sensors() === '0,0' };
    });
    ok(Object.values(cycle).every(Boolean), 'motion: race and resume read fresh flicks and tilt, pause and quit release both: ' + JSON.stringify(cycle));
    await clean(told, 'motion, told by the app');
    const tap = await open({ phone: true, init: ios, shell: APP });
    await tap.page.touchscreen.tap(400, 200); await wait(tap.page, 300);
    const t = await state(tap.page), kept = await native(tap.page, KEY);
    ok(t.motion && !t.tilt && kept?.data.settings.motionAsked === true, 'motion: an app that says nothing gives it at the first tap, and has the save that an earlier build of it goes by');
    ok(await tap.page.evaluate(async () => {
      const { PadPhone } = await import('/src/pad/phone.js');
      const phone = new PadPhone({ input: BK.app.input });
      const counts = [__sensors()];
      phone.drive(document.createElement('div')); counts.push(__sensors());
      phone._game({ phase: 'race', paused: true }); counts.push(__sensors());
      phone._game({ phase: 'race' }); counts.push(__sensors());
      phone.dispose(); counts.push(__sensors());
      return counts.join(' ') === '0,0 1,0 0,0 1,0 0,0';
    }), 'motion: a phone controller listens while driving and releases the sensor on pause and exit');
    await clean(tap, 'motion at the first tap');
    const auto = await open({ phone: true, init: ios, shell: APP, local: { [KEY]: save({ settings: { flickTrick: false, motionAsked: true } }) } });
    await auto.page.touchscreen.tap(400, 200); await wait(auto.page, 300);
    const a = await state(auto.page);
    ok(!a.motion && a.flick === false, 'motion: a player who chose Automatic keeps it');
    await race(auto.page);
    ok(await auto.page.evaluate(async () => {
      const sample = () => dispatchEvent(Object.assign(new Event('devicemotion'), { acceleration: { x: 20 }, accelerationIncludingGravity: { x: 9, y: 1 } }));
      sample(); await new Promise(resolve => setTimeout(resolve, 450)); sample();
      return __sensors() === '1,0' && __posts.filter(m => m.cmd === 'screen.orientation').at(-1).args.lock === 'landscape' && !BK.app.input.motion.seq;
    }), 'motion: Automatic still detects a sideways phone under rotation lock without firing a trick');
    await clean(auto, 'motion, Automatic');
    const web = await open({ phone: true, init: ios });
    await web.page.evaluate(() => document.querySelector('.install-overlay')?.remove());
    ok(await race(web.page) === 'flick' && !(await state(web.page)).asked, 'motion: a browser that asks keeps its card before the first race');
    await web.page.locator('.flick .go').tap();
    await web.page.waitForFunction(() => BK.app._racing);
    ok(await web.page.evaluate(() => __sensors() === '1,0' && BK.app.input.motion.enabled), 'motion: a tap on the card grants access for the race');
    await clean(web, 'motion in a browser');
  }
  // 20. the review's fixes: the TV race hint, typing is not a keyboard, the app's own
  //     landscape, and the pause card's device word
  {
    const XPAD = { index: 0, id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    const hint = page => page.evaluate(() => { const c = document.querySelector('.hud .hint-card'); return c && !c.hidden ? c.textContent : ''; });
    const startRace = async page => {
      await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal' }; A.motionNeedsTap = false; A.startSingle('silicon-valley'); });
      await page.waitForFunction(() => BK.app.session && !BK.app.attract && ['countdown', 'racing'].includes(BK.app.session.phase), null, { timeout: 180000 }).catch(() => {});
      await wait(page, 1200);
    };
    // a TV with only its remote (arrow keys, as an Android TV delivers them): the remote's buttons, no key names
    {
      const c = await open({ shell: { form: 'tv', platform: 'android', os: 'android', caps: ['store', 'live', 'links'] } });
      const { page } = c;
      await toMain(page);
      await page.keyboard.press('ArrowUp');
      await startRace(page);
      const alone = await hint(page);
      await page.evaluate(() => BK.app.quitToMenu());
      await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main', null, { timeout: 20000 }).catch(() => {});
      await page.evaluate(p => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [p] }), XPAD);
      await startRace(page);
      const pad = await hint(page);
      ok(alone === 'Left or Right Steer' && /^A Go/.test(pad) && !/[↑←→]/.test(pad), 'TV: the race hint never names keys: the remote\'s buttons with the remote alone, the controller\'s with one connected: ' + JSON.stringify([alone, pad]));
      await clean(c, 'TV hint');
    }
    // menu haptics for a touch player, and the share sheet's anchor
    {
      const c = await open({ phone: true, shell: { form: 'phone', caps: ['store', 'live', 'links', 'haptics', 'share'], replies: { 'share.open': { ok: true, value: { result: 'shared' } } } } });
      const { page } = c;
      await wait(page, 600); await page.touchscreen.tap(400, 200);
      await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main', null, { timeout: 20000 }).catch(() => {});
      // what one tap on the first visible match of a selector (with this text, if given) is felt as
      await page.evaluate(() => { window.__clicks = 0; document.addEventListener('click', () => { window.__clicks++; }, true); BK.app.startCup = BK.app.startSingle = () => {}; });
      const felt = async (selector, text = '') => {
        const at = await page.evaluate(([s, t]) => {
          const b = [...BK.app.menus.screen.el.querySelectorAll(s)].find(e => e.offsetParent !== null && !e.disabled && e.textContent.includes(t)); if (!b) return null;
          b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, posts: window.__posts.length, clicks: window.__clicks };
        }, [selector, text]);
        if (!at) return 'not on the screen';
        await page.touchscreen.tap(at.x, at.y);
        await page.waitForFunction(n => window.__clicks > n, at.clicks, { timeout: 20000 }).catch(() => {});
        await wait(page, 150);
        return (await posts(page)).slice(at.posts).filter(m => m.cmd === 'haptic.play').map(m => m.args.fx).join();
      };
      const on = (screen, params) => page.evaluate(([s, p]) => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], cc: 100, level: 'normal' }; A.menus.reset('main'); if (s !== 'main') A.menus.open(s, p); }, [screen, params || {}]);
      const choices = {}, backs = {};
      await on('main'); choices.button = await felt('.btn', 'Options');
      choices.option = await felt('.opt[data-adjust]', 'Camera shake'); choices.volume = await felt('.volume button');
      backs.header = await felt('.back');
      await on('main'); choices.quick = await felt('.main-nav .btn', 'Quick Race');
      choices.racer = await felt('.racer-tile:not(.sel)'); choices.choose = await felt('.r-go');
      choices.engine = await felt('.card.cc:not(.sel)'); choices.rivals = await felt('.chip:not(.sel)');
      await on('cups'); choices.cup = await felt('.card.cup');
      await on('tracks'); choices.track = await felt('.card.track');
      await on('quit'); backs.cancel = await felt('.btn', 'Cancel');
      await on('howto'); backs.done = await felt('.btn', 'Done');
      ok(Object.values(choices).every(v => v === 'uiConfirm'), 'a touch player feels every choice in the menus once: ' + JSON.stringify(choices));
      ok(Object.values(backs).every(v => v === 'uiBack'), 'Back, Cancel, and Done are felt as Back and nothing else: ' + JSON.stringify(backs));
      await on('options');
      const n0 = (await posts(page)).length;
      await page.evaluate(() => window.__deliver({ v: 1, ev: 'app.back', data: {} }));
      await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main', null, { timeout: 20000 }).catch(() => {});
      const gesture = (await posts(page)).slice(n0).filter(m => m.cmd === 'haptic.play').map(m => m.args.fx).join();
      ok(gesture === 'uiBack', 'the phone\'s own Back is felt as Back: ' + gesture);
      await on('main');
      const box = await page.evaluate(async () => { const P = (await import('/src/platform/platform.js')).default, b = document.querySelector('.main-nav .btn'), r = b.getBoundingClientRect(); await P.share({ title: 'x', anchor: b }); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; });
      const sent = (await posts(page)).filter(m => m.cmd === 'share.open').pop();
      ok(JSON.stringify(sent?.args.anchor) === JSON.stringify(box), 'share.open carries the pressed button as its anchor: ' + JSON.stringify(sent?.args.anchor));
      await clean(c, 'menu haptics and anchor');
    }
    // keys typed into a text field (a phone's on-screen keyboard) are not a keyboard; a key outside one is
    {
      const c = await open({ phone: true, shell: { form: 'phone' } });
      const { page } = c;
      await page.evaluate(() => { const i = document.createElement('input'); i.id = 'typing'; document.body.appendChild(i); i.focus(); });
      await page.keyboard.press('KeyA');
      const typed = await page.evaluate(async () => (await import('/src/platform/device.js')).hasKeyboard());
      await page.evaluate(() => { document.getElementById('typing').remove(); document.body.focus(); });
      await page.keyboard.press('KeyA');
      const pressed = await page.evaluate(async () => (await import('/src/platform/device.js')).hasKeyboard());
      ok(!typed && pressed, `a phone app: typing into a field does not count as a keyboard (${typed}); a key outside one does (${pressed})`);
      await clean(c, 'typing is not a keyboard');
    }
    await titleCases();
    await motionCases();
    // a race goes on either way up: a small screen held upright gets a reminder at the bottom that goes away, a larger one
    // nothing; and a phone held sideways under the system's rotation lock is turned by the app (gravity says how it is held)
    for (const [label, shell, screen, want] of [
      ['a phone app', { form: 'phone', caps: ['store', 'motionGranted', 'orientation', 'orientation.lock'] }, [390, 844], 'Turn your phone sideways to see more of the road'],
      ['a phone browser', null, [390, 844], 'Turn your phone sideways to see more of the road'],
      ['a closed folding phone', { form: 'phone' }, [466, 678], 'Turn your phone sideways to see more of the road'],
      ['an open folding phone', { form: 'phone' }, [669, 951], ''], ['an iPad mini', { form: 'tablet', os: 'ipados' }, [744, 1133], ''], ['a tablet browser', null, [744, 1133], ''],
    ]) {
      const c = await open({ phone: true, shell, init: ([w, h]) => { for (const [k, v] of [['width', w], ['height', h]]) Object.defineProperty(screen, k, { configurable: true, get: () => v }); }, initArg: screen });
      const { page } = c;
      await page.setViewportSize({ width: screen[0], height: screen[1] });
      await page.evaluate(() => document.querySelector('.install-overlay')?.remove());
      await page.evaluate(() => { window.__hints = []; setInterval(() => { const t = document.querySelector('.hint-card:not([hidden])')?.textContent; if (t && !__hints.includes(t)) __hints.push(t); }, 40); BK.app.menus.reset('main'); });
      await startRace(page);
      await page.evaluate(() => { const g = BK.app.session.guides[0]; g.launched = true; g.restUntil = 0; });
      const turn = () => page.evaluate(() => BK.app.session.guides[0].active === 'turn');
      const seen = await page.waitForFunction(() => BK.app.session.guides[0].active === 'turn', null, { timeout: want ? 20000 : 4000 }).then(() => true, () => false);
      const gone = seen && await page.waitForFunction(() => BK.app.session.guides[0].active !== 'turn', null, { timeout: 60000 }).then(() => true, () => false);
      const s = await page.evaluate(() => ({ paused: BK.app.session.paused, menu: BK.app.menus.visible, hints: __hints.filter(t => /Turn/.test(t)) }));
      ok(!s.paused && !s.menu && (want ? seen && gone && s.hints.join() === want : !seen && !s.hints.length) && !(await turn()), `${label} held upright: the race goes on, ${want ? 'with a reminder that goes away' : 'and nothing is said'}: ${JSON.stringify(s)}`);
      if (label === 'a phone app') {
        const hold = (x, y) => page.evaluate(async ([x, y]) => { for (let i = 0; i < 12; i++) { BK.app.input._onMotion({ rotationRate: { alpha: 0, beta: 0, gamma: 0 }, acceleration: { x: 0, y: 0, z: 0 }, accelerationIncludingGravity: { x, y, z: 1 } }); await new Promise(r => setTimeout(r, 60)); } return __posts.filter(m => m.cmd === 'screen.orientation').at(-1).args.lock; }, [x, y]);
        const way = [await hold(9.5, 0.5), await hold(0.5, -9.5), await hold(-9.5, 1)];
        ok(way.join() === 'landscape,any,landscape', 'a phone held sideways, upright, and sideways again: the app turns the screen to match: ' + way.join());
      }
      await clean(c, label + ', upright');
    }
  }
  await navigationCases();
  async function navigationCases() {
    // Back from a screen puts the focus on the button that opened it (a browser with the keyboard, as every input)
    {
      const c = await open({});
      const { page } = c;
      await toMain(page);
      const back = [];
      for (const label of ['Options', 'Records', 'How to play']) {
        await page.evaluate(l => { const M = BK.app.menus; M.focus([...document.querySelectorAll('.main-nav .btn')].find(b => b.textContent === l), false); }, label);
        await page.keyboard.press('Enter'); await wait(page, 300);
        await page.keyboard.press('Escape'); await wait(page, 300);
        back.push(await page.evaluate(() => BK.app.menus.screen?.spec.name + ':' + BK.app.menus.focusEl?.textContent));
      }
      ok(back.join() === 'main:Options,main:Records,main:How to play', 'Back from Options, Records, and How to play puts the focus back on the button that opened them: ' + back.join());
      await clean(c, 'focus after Back');
    }
    // Apps have a full-width Join a race button between the race modes and the small buttons.
    for (const [label, opts, online] of [['a browser', {}], ['a TV app', { shell: { form: 'tv', platform: 'android', os: 'android', mode: 'bundled', insets: { t: 27, r: 48, b: 27, l: 48 } } }, true], ['a desktop app', { shell: { form: 'desktop', platform: 'desktop', os: 'macos', mode: 'bundled', caps: ['store', 'live', 'links', 'quit'] } }, true]]) {
      const c = await open(opts);
      await toMain(c.page);
      const walk = await c.page.evaluate(online => {
        const M = BK.app.menus, name = e => e?.querySelector('.btn-label')?.textContent, at = l => [...document.querySelectorAll('.main-nav .btn')].find(b => name(b) === l);
        const go = (from, dir) => { M.focus(at(from), false); M.handle(dir); return name(M.focusEl); };
        return [go('Grand Prix', 'down'), go('Time Trial', 'down'), ...[...document.querySelectorAll('.main-nav .row .btn')].map(name).map(l => go(l, 'up')), ...(online ? [go('Join a race', 'up')] : []), go('Quick Race', 'up'), go('Quick Race', 'down')];
      }, online);
      if (online) ok(walk[0] === 'Quick Race' && walk[1] === 'Online' && walk.slice(2, -3).every(n => n === 'Join a race') && ['Quick Race', 'Online'].includes(walk.at(-3)) && walk.at(-2) === 'Grand Prix' && walk.at(-1) === 'Join a race', `${label}: Up through Join a race reaches the racing modes: ` + walk.join(', '));
      else ok(walk.slice(0, -2).every(n => n === 'Quick Race') && ['Grand Prix', 'Time Trial'].includes(walk.at(-2)) && ['Options', 'Records'].includes(walk.at(-1)), `${label}, no Online: Down from each mode above and Up from each small button reach Quick Race: ` + walk.join(', '));
      await clean(c, 'menu walk');
    }
  }
  await nameCases();
  await pickCases();
  await rooms();
  await cloud();
  await couch();
  await android();
  await servicesCases();
  await menubarCases();
  await awayCases();
  await gamecenterCases(TOOLS);
} catch (e) { if (e !== SKIP) { fails++; console.error('platform-check: FAIL', e.message); } }
await browser.close(); server.close();
if (fails) { console.error(`platform-check: ${fails} failed`); process.exit(1); }
console.log('platform-check: ok');
