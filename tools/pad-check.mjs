#!/usr/bin/env node
/* Phones as controllers (docs/native/phone-controller.md), end to end: the real server on Postgres, the game on one page,
   and phones on others, two in Chromium with real touches and two in WebKit, each on a network of its own that the
   check can slow, hold, and cut.
     - the wire alone: frames lost, repeated, late, and out of order, and every press still counts exactly once
     - initial pairing times out even if the relay answers but the screen never sends the roster or the first game state
     - every screen of it, at every size, with the longest names (tools/pad-looks.mjs)
     - without phones nothing of them is loaded, and the phone's page loads nothing of the 3D game (its size is printed);
       without the server the phone choice is not there
     - four phones join at the same moment, pick their racers, and race in split screen, each driving its own kart; Player
       1's phone starts it and works the menus; a fifth, and wrong codes
     - an item and a pause, once each; rumble and the item in hand arrive at the right phone
     - a phone locks: its kart coasts, then the stand-in drives and the pane says so, then the phone has it back
     - a phone leaves: the race goes on, and the next phone to join has that kart
     - the screen reloads, and the server restarts in the middle of a race: everyone is back with no tap
     - the race ends: places, Race again and Change track for Player 1, another racer for the others
     - two phones and a controller; one player alone with a phone
     - a phone that comes during one player's race, with a name: in the next one, and a cup's newcomer and leaver
     - the delay from thumb to kart: here, with 13 ms each way, and with 2% loss and up to 10 ms of jitter as well
   Builds and starts the server itself, with a free port from 5235 for the screen and a database of its own, and removes both.
   Usage: node tools/pad-check.mjs [--out dir] [--quick] [--samples 150] [--only looks] [--shots]
          node tools/pad-check.mjs --only languages [--site _site]  (build HEAD, or use a specific site)
     --quick: no delay measurements; --no-looks: not every screen either; --shots: pictures of every screen, in --out */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, openSync, rmSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import { join, resolve, dirname, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';
import { launchBrowser } from './browser.mjs';
import { takeSlot } from './slot.mjs';
import { Sender, Receiver } from '../src/pad/wire.js';
import { swiping } from './pad-swipe.mjs';
import { looks } from './pad-looks.mjs';

await takeSlot('phone controller check');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args[i + 1]; };
// Another run must not erase this server's pairing keys between shutdown and restart.
const out = resolve(arg('out', join(tmpdir(), 'bk-pad-check-' + process.pid))), QUICK = args.includes('--quick'), SAMPLES = +arg('samples', 150), LOOKS = arg('only') === 'looks';
const LANGUAGES = arg('only') === 'languages', buildSite = LANGUAGES && !arg('site');
const site = buildSite ? join(out, 'site') : resolve(arg('site', ROOT));
if (!buildSite && (site === out || site.startsWith(out + sep))) throw Error('Choose a separate folder for the screenshots.');
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
/* The game asks for a server only at the addresses it knows (src/core/server.js), and the screen reaches it through a proxy:
   so the proxy has the known port, and the server any free one. */
const SCREEN_PORT = 5235, PORT = await new Promise(r => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); }), DB = `billionaire_kart_pad_check_${process.pid}`, PROJECT = join(ROOT, 'server/src/BillionaireKart.Server');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); };

/* ---------- the wire alone ---------- */
{
  const tx = new Sender(), rx = new Receiver(), made = [], got = [], late = [];
  let rnd = 7; const random = () => (rnd = rnd * 16807 % 2147483647) / 2147483647;
  for (let t = 0; t < 60000; t += 50) {
    if (random() < 0.15) { const p = ['item', 'pause', 'confirm'][Math.floor(random() * 3)]; made.push(p); tx.press(p, t); }
    const f = tx.frame({ steer: random() * 2 - 1 }, t); f.did();
    if (random() < 0.3) continue;                                             // lost
    if (random() < 0.2) { late.push(f.bytes); continue; }                     // overtaken by the next one
    for (const b of [f.bytes, ...(random() < 0.2 ? [f.bytes] : []), ...late.splice(0)]) got.push(...(rx.take(b)?.presses || []));
  }
  ok(made.length > 100 && got.join() === made.join(), `wire: ${made.length} presses over a network that loses, repeats, and reorders frames arrive once each, in order`);
  for (const handling of [undefined, 'classic', 'linear', 'smooth', 'fixed', 'instant', 'grip']) {
    const msg = new Receiver().take(tx.frame({ handling, center: true }, 60100).bytes);
    ok(msg.handling === handling && msg.center, 'wire: release and steering mode ' + (handling || 'unreported'));
  }
  const old = new Sender(); old.press('item', 0);
  ok(!new Receiver().take(old.frame({}, 1500).bytes).presses.length, 'wire: a press that could not be sent for over a second never goes off');
}

/** The phone's first connection, with a relay that can stop at any step. */
async function pairing(browser, base) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    await ctx.clock.install();
    await ctx.addInitScript(() => {
      window.sockets = [];
      window.WebSocket = class {
        constructor() { sockets.push(this); this.readyState = 1; this.sent = []; setTimeout(() => this.onopen(), 1); }
        send(data) { if (typeof data === 'string') this.sent.push(JSON.parse(data)); }
        close() { this.readyState = 3; }
      };
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => ok(false, 'pairing: ' + e.message));
    const reply = (...messages) => page.evaluate(ms => { for (const m of ms) sockets.at(-1).onmessage({ data: JSON.stringify(m) }); }, messages);
    const waitForScreen = async () => {
      // A responsive relay can keep the socket open even when the screen sends nothing.
      for (let i = 0; i < 3; i++) { await reply({ t: 'pong' }); await page.clock.fastForward(3400); }
    };
    const timeout = async () => {
      await waitForScreen();
      return page.evaluate(() => BKPad.state.why === 'timeout' && BKPad.link.closed && sockets.at(-1).readyState === 3);
    };
    const retry = () => page.getByRole('button', { name: 'Try again' }).tap({ timeout: 3000 });
    const seat = { t: 'seat', code: 'BCDF', key: 'key', screen: true };
    const roster = { t: 'fx', m: { roster: [['dario', 'Dario', '#123456']] } };
    const game = { t: 'game', m: { phase: 'menu', chosen: true, lead: true, nav: true, racer: 'dario', p: 1 } };
    await page.goto(base + 'pad/#BCDF');
    await page.waitForFunction(() => window.BKPad?.state.link === 'joining');
    ok(await timeout(), 'a silent pairing closes the link and stops retrying after ten seconds');
    await retry();
    await reply(seat, roster);
    ok(await timeout() && await page.evaluate(() => sockets.at(-1).sent.some(m => m.t === 'leave')), 'a roster without a first picture gives up its seat');
    await retry();
    await reply(seat, game);
    ok(await timeout(), 'a first picture cannot use a roster from the previous attempt');
    await page.getByRole('button', { name: 'Enter a new code' }).tap();
    await page.getByRole('textbox').fill('KMRT');
    await page.getByRole('button', { name: 'Pair' }).tap();
    await page.waitForFunction(() => sockets.at(-1).sent.some(m => m.t === 'phone' && m.code === 'KMRT'));
    await reply({ ...seat, code: 'KMRT' }, game, roster);
    await waitForScreen();
    ok(await page.evaluate(() => BKPad.state.code === 'KMRT' && !BKPad.link.closed && document.querySelectorAll('.pad-keys button').length === 4), 'a fresh code pairs in either message order and keeps all four directions past the deadline');
    await page.evaluate(() => { BKPad.leave(); BKPad.join('BCDF'); BKPad.leave(); });
    await page.clock.fastForward(11000);
    ok(await page.evaluate(() => BKPad.state.why === 'left' && BKPad.link.closed), 'leaving during pairing cancels the deadline');
  } finally { await ctx.close(); }
}

/* ---------- a network for each device: a proxy that can delay, jitter, lose, hold, and cut ---------- */
const nets = [];
async function network(port = 0) {
  const net = { ms: 0, jitter: 0, loss: 0, held: false, socks: new Set(), lost: 0 };
  const pipe = (from, to) => {
    let free = 0, waiting = [], busy = false;
    const pump = async () => {
      if (busy) return; busy = true;
      while (waiting.length) {
        const c = waiting[0];
        for (let wait; net.held || (wait = Math.max(c.at, free) - performance.now()) > 0.3;) await sleep(Math.min(wait || 5, 5));
        free = c.at; waiting.shift(); to.write(c.data);
      }
      busy = false;
    };
    from.on('data', data => {
      const now = performance.now(), c = { data, at: now + net.ms + Math.random() * net.jitter };
      // TCP: a lost packet, and everything behind it, waits until it has been sent again: one round trip after three
      // later packets say it is missing, or after the sender's timer, which is never under 200 ms
      for (const w of waiting) if (w.lost && ++w.later === 3) w.at = Math.min(w.at, now + net.ms * 3);
      if (net.loss && Math.random() < net.loss) { net.lost++; Object.assign(c, { lost: true, later: 0, at: now + net.ms * 3 + 200 }); }
      waiting.push(c); pump();
    });
    const end = () => { from.destroy(); to.destroy(); net.socks.delete(from); };
    from.on('close', end); from.on('error', end);
  };
  const server = createServer(a => { a.setNoDelay(); const b = connect(PORT, '127.0.0.1'); b.setNoDelay(); net.socks.add(a); pipe(a, b); pipe(b, a); });
  try { await new Promise((r, no) => { server.once('error', no); server.listen(port, '127.0.0.1', r); }); }
  catch (e) {
    // The screen needs a development origin recognized by src/core/server.js. Phones take any free port.
    if (e.code === 'EADDRINUSE' && port >= SCREEN_PORT && port < 5399) return network(port + 1);
    throw e;
  }
  net.url = `http://127.0.0.1:${server.address().port}/`;
  net.cut = () => { for (const s of net.socks) s.destroy(); };
  net.close = () => { net.cut(); server.close(); };
  nets.push(net);
  return net;
}

/* ---------- the server ---------- */
let server = null, browser = null, safari = null;
process.on('exit', () => { try { server?.kill('SIGKILL'); } catch { /* gone */ } try { execFileSync('dropdb', ['--if-exists', '--force', DB], { stdio: 'ignore' }); } catch { /* best effort */ } });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));
async function startServer() {
  const log = openSync(join(out, 'server.log'), 'a');
  server = spawn('dotnet', [join(PROJECT, 'bin/Debug/net10.0/BillionaireKart.Server.dll'), '--urls', `http://127.0.0.1:${PORT}`], { cwd: PROJECT, stdio: ['ignore', log, log],
    env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', ConnectionStrings__Kart: `Host=localhost;Database=${DB}`, Kart__StaticRoot: site, Kart__SiteRoot: '', Kart__KeyDirectory: join(out, 'keys') } });
  for (let n = 0; !(await fetch(`http://127.0.0.1:${PORT}/healthz`).then(r => r.ok, () => false)); n++) { if (n > 240 || server.exitCode != null) throw new Error(`the server did not start; see ${join(out, 'server.log')}`); await sleep(250); }
}

async function run() {
  if (buildSite) execFileSync(process.execPath, [join(ROOT, 'tools/build-site.mjs'), site, '--stamp'], { stdio:'inherit' });
  execFileSync('dotnet', ['build', PROJECT, '-v', 'q', '-nologo'], { stdio: ['ignore', 'ignore', 'inherit'] });
  execFileSync('createdb', [DB]);
  await startServer();
  // The quick checks read controller layouts and input. On software GL, drawing the TV's 3D
  // scene can take longer than a button press. Keep drawing for pictures and latency measurements.
  browser = await launchBrowser({ draw: !QUICK || args.includes('--shots') });
  if (!LANGUAGES) {
    if (!LOOKS) await Promise.all([pairing(browser, `http://localhost:${PORT}/`), swiping(browser, `http://localhost:${PORT}/`, ok)]);
    if (!args.includes('--no-looks')) await looks(browser, `http://localhost:${PORT}/`, { out: join(out, 'looks'), ok, shots: args.includes('--shots') });
    safari = await webkit.launch().catch(() => null);
    if (safari && !args.includes('--no-looks')) await looks(safari, `http://localhost:${PORT}/`, { out: join(out, 'looks-safari'), ok, only: 'phone', shots: args.includes('--shots'), engine: 'Safari’s engine, ' });
    if (LOOKS) return;
    if (!safari) console.log('note: no WebKit here, so every phone runs in Chromium');
  }

  const until = (page, fn, arg, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
  const watch = (page, name) => {
    page.on('pageerror', e => ok(false, `${name}: page error ${e.message}`));
    if (LANGUAGES) page.on('console', m => { if (m.type() === 'error') ok(false, `${name}: ${m.text()}`); });
    return page;
  };

  /* ---------- the screen ---------- */
  const tvNet = await network(SCREEN_PORT), tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  await tvCtx.addInitScript(() => { window.__pads = []; Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => window.__pads }); });
  const tv = watch(await tvCtx.newPage(), 'screen');
  const title = async (q = '') => { await tv.goto(tvNet.url + 'play' + q); await until(tv, () => window.BK?.app?.menus?.screen?.spec.name === 'title', null, 120000); };
  await title(LANGUAGES ? '?lang=es-MX' : '');
  ok(await tv.evaluate(() => !BK.app.input.phones && !performance.getEntriesByType('resource').some(e => /\/src\/pad\//.test(e.name))), 'a game nobody pairs a phone with loads nothing for phones');
  const screen = () => tv.evaluate(() => BK.app.menus.screen?.spec.name || null), on = (name, ms) => until(tv, n => BK.app.menus.screen?.spec.name === n, name, ms);
  // The legacy controller link is also used to reclaim local seats when resuming a cup.
  // Exercise its protocol here. The private room entry is covered by private-check.mjs.
  const join4 = async n => {
    await tv.evaluate(n => {
      const A = BK.app;
      A.flow = { mode:'vs', players:n, cc:100, level:'easy' };
      A.menus.reset('main'); A.menus.open('join',{n});
    }, n);
    return on('join');
  };
  await until(tv, () => BK.app.onlineState === 'ok');
  ok(await tv.evaluate(() => {
    const A = BK.app, look = state => { A.onlineState = state; A.flow = { mode: 'vs', players: 1 }; A.menus.reset('main'); A.onlineState = state; A.menus.open('options'); return [!!document.querySelector('.pj-pair'), state === 'down' && (A.menus.open('join', { n: 2 }), !!document.querySelector('.join-list'))]; };
    const down = look('down'), up = look('ok'); A.onlineState = 'ok'; return !down[0] && down[1] && up[0] && !up[1];
  }), 'with no connection to the server there is no phone choice, and controllers join as before');
  await join4(2);
  ok(await until(tv, () => /^[A-Z]{4}$/.test(BK.app.input.phones?.code || '') && document.querySelector('.pj-qr svg')), 'the Join screen shows a code and its QR code');
  const code = await tv.evaluate(() => BK.app.input.phones.code);
  ok(await tv.evaluate(() => BK.app.input.phones.url === `${location.origin}/pad/#${BK.app.input.phones.code}`), 'the address in it is the phone page beside this game');

  /* ---------- phones ---------- */
  /** An app around the page, as far as a phone needs one: it plays haptics, keeps the screen on, and names the site. */
  const app = site => { window.__posts = []; window.BKShell = { v: 1, platform: 'ios', os: 'ios', form: 'phone', caps: ['haptics', 'keepAwake'], mode: 'bundled', liveOrigin: site, save: {}, post: m => window.__posts.push(JSON.parse(m)), listen() {} }; };
  const phone = async (name, kind = browser, inApp = false, locale) => {
    const net = await network(), ctx = await (kind || browser).newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale });
    await ctx.addInitScript(() => {
      window.__felt = []; window.__awake = 0;
      if (navigator.vibrate) Object.defineProperty(navigator, 'vibrate', { configurable: true, value: ms => { window.__felt.push(ms); return true; } });
      const lock = navigator.wakeLock?.request; if (lock) navigator.wakeLock.request = (...a) => { window.__awake++; return lock.apply(navigator.wakeLock, a); };
    });
    if (inApp) await ctx.addInitScript(app, net.url.slice(0, -1));
    const page = watch(await ctx.newPage(), name), chrome = kind !== safari || !safari, cdp = chrome ? await ctx.newCDPSession(page) : null;
    const at = { l: null, r: null }, send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    const points = () => ['l', 'r'].flatMap((k, id) => (at[k] ? [{ x: at[k][0], y: at[k][1], id }] : []));
    // WebKit has no way to send touches from outside: the same pointer events, made in the page
    const pointer = (type, k) => page.evaluate(([type, sel, id, x, y]) => document.querySelector(sel).dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true })), [type, k === 'l' ? '.tc-left' : '.tc-right', k === 'l' ? 11 : 12, ...(at[k] || [0, 0])]);
    const put = async (k, x, y) => { const had = at[k]; at[k] = [x, y]; if (chrome) await send(had ? 'touchMove' : 'touchStart', points()); else await pointer(had ? 'pointermove' : 'pointerdown', k); };
    const lift = async k => { if (!at[k]) return; if (chrome) await send('touchEnd', points().filter(p => p.id === (k === 'l' ? 0 : 1))); else await pointer('pointerup', k); at[k] = null; };   // touchEnd lists the fingers that lift
    return Object.assign(page, { net, cdp, who: name, chrome,
      gas: on => on ? put('r', 640, 250) : lift('r'), steer: async v => { if (v == null) return lift('l'); if (!at.l) await put('l', 200, 250); await put('l', 200 + v * 58, 250); },
      tap: async () => { await put('l', 200, 250); await sleep(40); await lift('l'); },
      up: y => put('r', 640, y), go: c => page.goto(`${net.url}pad/#${c}`), view: () => page.evaluate(() => document.querySelector('.pad').className + ' ' + document.querySelector('.pad').innerText.replace(/\s+/g, ' ')), sees: (re, ms) => until(page, r => new RegExp(r).test(document.querySelector('.pad').innerText.replace(/\s+/g, ' ')), re.source, ms),
      press: label => page.evaluate(l => { const b = [...document.querySelectorAll('.pad button')].find(b => b.innerText.trim() === l || b.getAttribute('aria-label') === l); b?.click(); return !!b; }, label), state: () => page.evaluate(() => BKPad.state), link: (v, ms) => until(page, w => window.BKPad?.state.link === w, v, ms), ended: w => until(page, v => window.BKPad?.state.link === 'ended' && BKPad.state.why === v, w) });
  };
  const race = (n, laps = 30) => tv.evaluate(async ([n, laps]) => {
    const A = BK.app; A.gp = null;
    await A._race({ trackId: 'silicon-valley', cc: 100, level: 'easy', players: A._players(), mode: 'race', laps, intro: false });
    const s = A.session, step = s.race.step.bind(s.race); window.__in = [];
    s.race.step = (dt, inp) => { window.__in = inp.map(i => i && { steer: i.steer, throttle: i.throttle, brake: i.brake, away: !!i.away }); window.__step?.(inp); return step(dt, inp); };
  }, [n, laps]);
  const racing = () => until(tv, () => BK.app.session?.phase === 'racing' && !BK.app.session.paused, null, 60000);
  const input = p => tv.evaluate(i => window.__in[i], p);
  const inputIs = (p, test, ms = 4000) => until(tv, ([i, src]) => { const v = window.__in?.[i]; return v && new Function('v', 'return ' + src)(v); }, [p, test], ms);
  const finish = () => tv.evaluate(async () => {
    const { AIDriver } = await import('/src/race/ai.js'), { makeRng } = await import('/src/core/util.js'), r = BK.race, ai = r.players.map((k, i) => new AIDriver(k, 'hard', makeRng(i + 1)));
    for (let i = 0; i < 60 * 600 && r.state !== 'done'; i++) { r.step(1 / 60, ai.map(a => (a.kart.finished ? undefined : a.think(1 / 60)))); for (const k of r.karts) k.events.length = 0; r.events.length = 0; }
    return r.state;
  });
  if (LANGUAGES) {
    const { mixedLanguages } = await import('./pad-languages.mjs');
    return mixedLanguages({ tv, site, out, code, phone, race, racing, inputIs, finish, on, ok });
  }

  const A = await phone('A'), B = await phone('B'), C = await phone('C', safari), D = await phone('D', safari), E = await phone('E', browser, true);

  /* what the phone's page weighs */
  const files = []; A.on('response', async r => { if (r.url().startsWith(A.net.url)) files.push([new URL(r.url()).pathname, await r.body().catch(() => Buffer.alloc(0))]); });

  /* ---------- pairing ---------- */
  const wrong = code === 'BBBB' ? 'CCCC' : 'BBBB';
  await E.go(wrong);
  ok(await E.ended('no_code') && await E.sees(/Code not found/i), 'a wrong code is refused');
  await Promise.all([A, B, C, D].map(p => p.go(code)));
  ok((await Promise.all([A, B, C, D].map(p => p.link('on')))).every(Boolean), 'four phones join at the same moment');
  ok(await until(tv, () => BK.app.flow.devices.length === 4 && new Set(BK.app.flow.racers).size === 4 && document.querySelector('.pj.full')), 'and have a seat each, with a racer each');
  await E.evaluate(c => BKPad.join(c), code);
  ok(await E.ended('full') && await E.sees(/No open spots/i), 'a fifth phone is told the seats are taken');
  const weigh = files.filter(([p]) => !/portraits/.test(p)), weight = weigh.reduce((n, [, b]) => n + b.length, 0), zipped = weigh.reduce((n, [p, b]) => n + (/\.(js|css|html)$|\/$/.test(p) ? gzipSync(b).length : b.length), 0);
  ok(!files.some(([p]) => /three|\/src\/(race|render|track|tracks|models|audio|game)\//.test(p)) && zipped < 175 * 1024, `the phone's page is ${weigh.length} files, ${Math.round(weight / 1024)} KB, ${Math.round(zipped / 1024)} KB compressed, and none of the 3D game`);
  ok(await A.evaluate(() => window.__awake > 0) && await E.evaluate(() => window.__posts.some(m => m.cmd === 'screen.keepAwake' && m.args.on)), 'a phone keeps its screen on, in a browser and in the app');

  /* ---------- racers, and Player 1's start ---------- */
  await Promise.all([A, B, C, D].map(p => until(p, () => document.querySelectorAll('.pad-grid .racer-tile').length === 16)));
  const players = await Promise.all([A, B, C, D].map(async p => (await p.state()).game.p)), byPlayer = [1, 2, 3, 4].map(n => [A, B, C, D][players.indexOf(n)]);
  ok(byPlayer.every(Boolean) && (await byPlayer[0].state()).game.lead && !(await byPlayer[1].state()).game.lead, 'every phone knows its player number, and Player 1 leads');
  for (const [i, id] of ['dario', 'bezos', 'jensen', 'larrysergey'].entries()) {
    await byPlayer[i].evaluate(id => { const t = document.querySelector(`.racer-tile[data-id="${id}"]`); if (t.disabled) throw new Error(id + ' is taken'); t.click(); document.querySelector('.pad .btn.go').click(); }, id).catch(e => ok(false, e.message));
    await until(tv, ([i, id]) => BK.app.flow.racers[i] === id, [i, id]);
  }
  ok(await tv.evaluate(() => BK.app.flow.racers.join() === 'dario,bezos,jensen,larrysergey' && BK.app.input.phones.seats.every(s => s.racer === BK.app.flow.racers[BK.app.flow.devices.indexOf(s.device)]) && [...document.querySelectorAll('.pj-name')].every(e => / #\d+$/.test(e.textContent)) && new Set([...document.querySelectorAll('.pj-name')].map(e => e.textContent)).size === 4), 'each phone keeps its chosen racer and has a distinct preset name on the shared screen');
  ok(await byPlayer[1].sees(/Waiting for Player 1 to start/i) && await byPlayer[1].evaluate(() => document.querySelector('.pad .btn').textContent === 'Change racer'), 'the others wait, and can change their racer');
  const seatName = await tv.evaluate(() => document.querySelectorAll('.pj-name')[1].textContent);
  ok(await until(byPlayer[1], text => document.querySelector('.pad-name')?.textContent === text, seatName), 'the waiting phone shows the same full preset name as its seat');
  await byPlayer[1].press('Change racer');
  ok(await until(byPlayer[1], () => document.querySelector('.racer-tile[data-id="dario"]')?.disabled && document.querySelector('.racer-tile[data-id="dario"] em').textContent === 'P1', null, 4000), 'a racer somebody has is marked with their number');
  await byPlayer[1].press('Choose Bezos');
  ok(await byPlayer[0].press('Start') && await on('setup'), 'Start on Player 1\'s phone starts');
  ok(await byPlayer[0].evaluate(() => new Promise(r => { const t = setInterval(() => { if (document.querySelector('.pad-keys')) { clearInterval(t); r(true); } }, 50); setTimeout(() => r(false), 4000); })) && await byPlayer[2].sees(/Player 1 is choosing the next race/i), 'then it has arrows and OK for the screen, and the others are told who chooses');
  await byPlayer[0].press('OK'); await sleep(300); await byPlayer[0].press('OK');
  ok(await on('tracks'), 'OK works the menus');
  const focused = () => tv.evaluate(() => BK.app.menus.focusEl?.textContent);
  const was = await focused(); await byPlayer[0].evaluate(() => { window.__felt.length = 0; document.querySelector('[data-k="right"]').click(); }); await sleep(300);
  ok(await focused() !== was, 'and a step moves the choice');
  for (let i = 0; i < 12; i++) { await byPlayer[0].evaluate(() => document.querySelector('[data-k="up"]').click()); await sleep(60); }
  if (byPlayer[0].chrome) ok(await until(byPlayer[0], () => window.__felt.filter(ms => String(ms) === '36').length === 1 && String(window.__felt.at(-1)) === '36', null, 3000), `the top of a list is felt on the phone, once (${(await byPlayer[0].evaluate(() => window.__felt)).join(' ')})`);
  await tv.evaluate(() => BK.app.menus.focus(document.querySelector('.menu-screen [data-f][data-default]') || document.querySelector('.menu-screen [data-f]:not(.back)'), false));
  await byPlayer[0].press('OK');
  ok(await until(tv, () => BK.app.session && !BK.app.attract && BK.app.session.race.players.length === 4) && await byPlayer[3].evaluate(() => new Promise(r => { const t = setInterval(() => { if (document.querySelector('.pad.road .tc-foot')) { clearInterval(t); r(true); } }, 50); setTimeout(() => r(false), 8000); })), 'the race is on, and the controls are on the phones');

  await race(4); await racing();
  for (let i = 0; i < 4; i++) {
    const others = await tv.evaluate(() => window.__in.map(v => v.throttle));
    await byPlayer[i].gas(true);
    ok(await inputIs(i, 'v.throttle === 1') && others.slice(i).every(t => t === 0), `${byPlayer[i].who}'s thumb drives Player ${i + 1} and nobody else`);
  }
  await byPlayer[0].steer(-0.6); await byPlayer[2].steer(0.6);
  ok(await inputIs(0, 'v.steer < -0.3') && await inputIs(2, 'v.steer > 0.3') && Math.abs((await input(1)).steer) < 0.05, 'and steers it');
  await byPlayer[0].steer(0); await byPlayer[2].steer(0);

  /* ---------- once each: an item, rumble, a pause ---------- */
  const me = A, mine = byPlayer.indexOf(A), uses = () => tv.evaluate(i => { const k = BK.race.players[i]; return k.item ? k.itemUses : 0; }, mine);
  await me.steer(null);
  await tv.evaluate(i => { const k = BK.race.players[i]; k.rouletteT = 0; k.item = 'boost3'; k.itemUses = 3; }, mine);
  ok(await until(me, () => BKPad.state.game.img === 'boost' && document.querySelector('.tc.has-item') && document.querySelector('.pad-said').textContent === 'Triple Round' && document.querySelector('.pad-effect')?.textContent === BKPad.state.game.desc && !!BKPad.state.game.desc && document.querySelector('.pad-uses').textContent === '×3'), 'the item in hand shows on its phone, with its name, effect, and how many');
  await me.evaluate(() => { window.__felt.length = 0; }); me.net.ms = 20; me.net.loss = 0.3;
  await me.tap(); await sleep(900);
  const after1 = await uses(); await me.tap(); await sleep(900); const after2 = await uses();
  me.net.ms = 0; me.net.loss = 0;
  ok(after1 === 2 && after2 === 1, `two taps on a bad network use two of three boosts (${after1}, ${after2} left)`);
  for (const y of [240, 222, 204, 186, 100, 250, 270]) { await me.up(y); await sleep(16); }
  ok(await until(me, () => BKPad.input.touch.throttle === 1 && !BKPad.input.touch.brake), 'returning a little below the original gas position after a long flick keeps driving');
  ok(await until(tv, i => !BK.race.players[i].item, mine, 2000), 'and a flick up of the other thumb the last');
  await tv.evaluate(i => { const k = BK.race.players[i]; k.emit('incoming', { type: 'red', x: k.x, z: k.z }); }, mine);
  ok(await until(me, () => window.__felt.some(p => String(p) === '20,60,20'), null, 4000), 'what is coming at this kart is felt on its phone');
  ok(await until(me, () => window.__felt.some(ms => ms > 20)) , `the boost is felt on that phone (${(await me.evaluate(() => window.__felt)).join(', ')} ms)`);
  await tv.screenshot({ path: join(out, 'four-phones.png') }); await A.screenshot({ path: join(out, 'phone-chromium.png') }); await C.screenshot({ path: join(out, 'phone-webkit.png') });
  await tv.evaluate(() => { const A = BK.app, was = A.onMenu.bind(A); window.__paused = 0; A.input.onMenu = (a, d) => { if (a === 'pause') window.__paused++; return was(a, d); }; });
  await B.evaluate(() => document.querySelector('.pad-pause').click());
  ok(await until(tv, () => BK.app.session.paused) && await until(B, () => BKPad.state.game.paused), 'pausing on a phone pauses the race, and the phones know');
  await sleep(600);
  ok(await tv.evaluate(() => window.__paused === 1), 'once');
  ok(await C.sees(/Paused Resume Leave race/i) && await C.press('Resume') && await until(tv, () => !BK.app.session.paused), 'and Resume on another goes on');
  ok(await inputIs(0, 'v.throttle === 1'), 'with the thumbs that never let go of GO');

  /* ---------- a phone locks and comes back ---------- */
  const lockTime = Date.now();
  await me.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
  me.net.held = true;   // a locked phone does not say goodbye
  ok(await inputIs(mine, 'v.throttle === 0 && v.steer === 0 && !v.away', 1500), `a phone that locks: its kart coasts after ${Date.now() - lockTime} ms`);
  ok(await until(tv, i => {
    const s = BK.app.session, pill = s.huds[i].root.querySelector('.pj-pill');
    const name = s.config.players[i].name;
    return name && pill?.textContent === `Reconnecting to ${name}’s phone` && parseFloat(getComputedStyle(pill).fontSize) >= 13;
  }, mine), 'the right pane identifies the disconnected phone by its racer name');
  ok(await inputIs(mine, 'v.throttle === 0 || v.away', 6000) && await until(tv, i => BK.app.input.states[i].away && BK.app.session.stoodIn?.has(i), mine, 6000), `the stand-in drives after ${((Date.now() - lockTime) / 1000).toFixed(1)} s`);
  await tv.screenshot({ path: join(out, 'dropped-out.png') });
  ok(await tv.evaluate(() => !BK.app.session.paused), 'and the race goes on for everybody');
  await sleep(1500);
  me.net.cut(); me.net.held = false;
  const backTime = Date.now();
  await me.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  // it may have locked just before it heard that the race was on again: until it hears, a thumb would land on the pause
  await me.gas(false); await until(me, () => BKPad.state.link === 'on' && !BKPad.state.game.paused && document.querySelector('.pad').matches('.road')); await me.gas(true); await me.steer(0.5);
  ok(await inputIs(mine, 'v.throttle === 1 && v.steer > 0.2 && !v.away'), `unlocked, it drives the same kart again after ${Date.now() - backTime} ms`);
  ok(await until(tv, () => !document.querySelector('.pj-pill')), 'and the note is gone');
  await me.steer(null);

  /* ---------- a phone leaves, another takes its place ---------- */
  await B.evaluate(() => document.querySelector('.pad-pause').click()); await B.sees(/Paused/i); await B.press('Leave race'); await B.sees(/Leave the race\?/i); await B.press('Leave');
  const left = byPlayer.indexOf(B);
  ok(await B.sees(/You left the race/i) && await until(tv, i => !BK.app.session.paused && BK.app.input.states[i].away, left), 'a phone that leaves: the race goes on, and the stand-in has its kart');
  await E.evaluate(c => BKPad.join(c), code);
  ok(await E.link('on') && await until(E, () => document.querySelector('.pad.road')), 'the fifth phone joins and takes that kart over');
  await tv.evaluate(i => { const k = BK.race.players[i]; k.rouletteT = 0; k.item = 'boost3'; k.itemUses = 3; }, left);
  ok(await until(E, () => BKPad.state.game.img === 'boost' && document.querySelector('.tc.has-item') && document.querySelector('.pad-item img')?.src.endsWith('/assets/items/boost.webp')), 'the new phone receives the held item');
  ok(await E.evaluate(() => location.pathname === '/pad/' && document.baseURI === location.origin + '/' && window.__posts.some(m => m.cmd === 'app.ready') && [...document.images].every(img => !img.src || img.src.startsWith(location.origin + '/assets/'))), 'the dedicated app controller loads the page, portraits and item art from its own edition');
  await E.gas(true);
  ok(await inputIs(left, 'v.throttle === 1 && !v.away'), 'and drives it');
  // A wall strike on the handoff frame can already be rumbling at full strength. Give the next hit its own pulse.
  await E.evaluate(() => { window.__posts.length = 0; });
  await tv.waitForFunction(i => {
    const input = BK.app.input, phones = input.phones, seat = phones.seat(input.assign[i]);
    if (!seat || phones.clock - seat.felt < 0.05) return false;
    phones.feel(seat.device, ['hit', 1]);
    return true;
  }, left);
  ok(await until(E, () => window.__posts.some(m => m.cmd === 'haptic.play' && m.args.fx === 'hit')), 'in the app, a hit plays the app\'s own effect');
  byPlayer[left] = E;

  /* ---------- the server restarts mid-race ---------- */
  const t0 = Date.now(), exited = new Promise(r => server.once('exit', r));
  server.kill('SIGINT'); await exited; const down = Date.now() - t0;
  ok(await inputIs(0, 'v.throttle === 0', 3000), 'the server goes: karts coast');
  await startServer(); const up = Date.now() - t0;
  for (const p of byPlayer) await p.link('on');
  ok((await Promise.all(byPlayer.map((p, i) => inputIs(i, 'v.throttle === 1 && !v.away', 10000)))).every(Boolean), `and is back: every phone drives its own kart again, with no tap (server gone in ${down} ms, back at ${up} ms, all driving at ${Date.now() - t0} ms)`);
  ok(await tv.evaluate(c => BK.app.input.phones.code === c && !BK.app.session.paused, code), 'under the same code');

  /* ---------- the race ends ---------- */
  ok(await tv.evaluate(() => {
    const A = BK.app, control = A.input.phones, seat = control.seat(A.input.assign[0]);
    const phone = Object.create(control), player = { ...A.session.race.players[0], rank: 1, finished: true };
    const race = { players: [player], state: 'racing' };
    phone.app = { ...A, menus: { screen: null, stack: [] }, session: { net: {}, race } };
    const testSeat = { ...seat, place: 1 };
    const atLine = phone._picture(testSeat);
    race.state = 'done';
    phone.app.menus.screen = { spec: { name: 'onlineResults' } };
    const results = phone._picture(testSeat);
    return [atLine, results].every(g => g.phase === 'menu' && !g.rank && g.nav && g.fixed);
  }), 'an online photo finish leaves the phone in control without announcing an unconfirmed winner');
  await race(4, 1); await racing(); await finish();
  ok(await on('results', 15000) && await byPlayer[0].sees(/Race again Change track/i) && await byPlayer[1].sees(/(1ST|2ND|3RD|\dTH).*Player 1 is choosing the next race.*Change racer/i), 'the race ends: every phone shows its place, Player 1 has Race again and Change track, and the others can change racer');
  // The server can send the places to the phones while the TV is still under the checkered wipe.
  await tv.waitForFunction(() => !BK.app.wipe.active && document.querySelector('.finish .res-row.me'));
  await tv.screenshot({ path: join(out, 'results.png') });
  await byPlayer[0].screenshot({ path: join(out, 'results-lead.png') });
  await byPlayer[1].screenshot({ path: join(out, 'results-guest.png') });
  await tv.locator('.finish-stats').click();
  ok(await tv.evaluate(() => {
    const phone = BK.app.input.phones, picture = phone._picture(phone.seat(BK.app.input.assign[0]));
    return BK.app.menus.cover && picture.nav && picture.phase === 'menu' && !picture.acts && !phone._acts().length;
  }), 'while Race stats is open, a paired phone can navigate but cannot start a rematch behind it');
  await tv.locator('.finish-detail .btn').click();
  ok(await byPlayer[0].sees(/Race again Change track/i), 'closing Race stats restores the rematch choices');
  await byPlayer[1].press('Change racer'); await byPlayer[1].evaluate(() => { document.querySelector('.racer-tile[data-id="satya"]').click(); document.querySelector('.pad .btn.go').click(); });
  ok(await until(tv, () => BK.app.flow.racers[1] === 'satya') && await sleep(300) === undefined && await byPlayer[1].sees(/(1ST|2ND|3RD|\dTH)/i) && await byPlayer[1].evaluate(() => /satya/.test(document.querySelector('.pad-face').src)), 'one that does is back at its place, with the new racer on its card');
  await byPlayer[0].press('Race again');
  ok(await until(tv, () => BK.app.session && !BK.app.attract && BK.app.session.race.time < 5 && BK.app.session.race.players.length === 4 && BK.race.players[1].racer.id === 'satya'), 'Race again on the phone starts another, with that racer');
  await race(4, 1); await racing(); await finish(); await on('results', 15000); await byPlayer[0].sees(/Change track/i); await byPlayer[0].press('Change track');
  ok(await on('tracks') && await byPlayer[1].sees(/Player 1 is choosing the next race.*Change racer/i), 'Change track goes to the tracks, and meanwhile the others can change racer');
  await byPlayer[1].press('Change racer'); await byPlayer[1].evaluate(() => { document.querySelector('.racer-tile[data-id="holmes"]').click(); document.querySelector('.pad .btn.go').click(); });
  await until(tv, () => BK.app.flow.racers[1] === 'holmes'); await sleep(300); await byPlayer[0].press('OK');
  ok(await until(tv, () => BK.app.session && !BK.app.attract && BK.race.players[1]?.racer.id === 'holmes'), 'and races as the new one');

  /* ---------- the screen reloads ---------- */
  const words = until(A, () => !BKPad.state.screen && /Reconnecting/i.test(document.querySelector('.pad-ask')?.innerText) && !/autopilot/i.test(document.querySelector('.pad-ask').innerText), null, 10000);
  // The phone deliberately hides outages shorter than half a second. Hold the screen's new
  // connection until it has actually displayed the message, even on a warm local reload.
  await tv.route('**/src/main.js', async route => { await words; await route.continue(); }, { times: 1 });
  await tv.reload(); ok(await words, 'the screen goes: the phone says it is reconnecting, and not that anything drives');
  ok(await until(tv, c => window.BK?.app?.input?.phones?.code === c && BK.app.input.phones.ids().length === 4 && BK.app.menus.screen?.spec.name === 'title', code, 120000), 'the screen reloads: same code, same four phones');
  const first = (await Promise.all(byPlayer.map(async p => ((await p.state()).game.lead ? p : null)))).find(Boolean) || byPlayer[0];
  ok(await until(first, () => BKPad.state.link === 'on' && BKPad.state.screen && BKPad.state.game.nav), 'and one of them has the menus');
  ok(await until(first, () => document.querySelector('.pad.nav .pad-card.nobody') && !document.querySelector('.pad-face')), 'with no racer on it: nobody has picked one since');
  await tv.waitForTimeout(800);
  for (let i = 0; i < 3 && await screen() === 'title'; i++) { await first.evaluate(() => BKPad.press('confirm')); await sleep(700); }
  ok(await screen() !== 'title', 'and can work them');
  await tv.evaluate(() => { BK.app.menus.reset('main'); BK.app.menus.beginEvent('vs'); }); await on('racers');
  ok(await until(first, () => document.querySelector('.pad.nav .pad-card.nobody'), null, 5000), 'the racer is picked on the screen, and the phone works that picker');
  const seen = () => tv.evaluate(() => document.querySelector('.racer-tile.sel')?.dataset.id || document.querySelector('.racer-tile.sel')?.getAttribute('aria-label')), before = await seen();
  await first.evaluate(() => document.querySelector('[data-k="right"]').click());
  ok(await until(tv, w => { const t = document.querySelector('.racer-tile.sel'); return (t?.dataset.id || t?.getAttribute('aria-label')) !== w; }, before, 5000), 'a step moves it');
  await first.press('OK');
  ok(await until(tv, () => BK.app.menus.screen?.spec.name !== 'racers', null, 8000) && await until(first, () => document.querySelector('.pad.nav .pad-face'), null, 5000), 'and OK picks it, on the phone as well');

  /* ---------- two phones and a controller ---------- */
  for (const p of byPlayer) await p.evaluate(() => BKPad.leave());
  await until(tv, () => BK.app.input.phones.ids().length === 0);
  await tv.evaluate(() => {
    window.__rumbled = 0;
    const b = () => ({ pressed: false, value: 0 });
    window.__pad = { index: 0, id: 'Xbox Wireless Controller', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, b), vibrationActuator: { playEffect: async () => { window.__rumbled++; }, reset: async () => {} } };
    window.__pads = [window.__pad];
  });
  const padPress = async i => { await tv.evaluate(i => { __pad.buttons[i] = { pressed: true, value: 1 }; }, i); await sleep(120); await tv.evaluate(i => { __pad.buttons[i] = { pressed: false, value: 0 }; }, i); await sleep(120); };
  await join4(3);
  await A.evaluate(c => BKPad.join(c), code); await until(tv, () => BK.app.flow.devices.length === 1); await padPress(0); await until(tv, () => BK.app.flow.devices.length === 2);
  await B.evaluate(c => BKPad.join(c), code); await until(tv, () => BK.app.flow.devices.length === 3);
  ok(await tv.evaluate(() => BK.app.flow.devices[1] === 'pad0' && BK.app.flow.devices.filter(d => d.startsWith('phone')).length === 2), `two phones and a controller join in the order they come (${await tv.evaluate(() => BK.app.flow.devices.join())}; ${await A.evaluate(() => BKPad.state.link + ' ' + BKPad.state.why)}; ${await B.evaluate(() => BKPad.state.link + ' ' + BKPad.state.why)})`);
  await tv.screenshot({ path: join(out, 'join-three.png') });
  await A.sees(/Pick your racer/i); await A.evaluate(() => document.querySelector('.pad .btn.go').click()); await A.sees(/Start/i); await A.press('Start');
  ok(await on('racers') && await tv.evaluate(() => /Player 2/.test(document.querySelector('.menu-head h1').textContent)), 'Start: the player with the controller picks a racer on the screen');
  await padPress(0); ok(await on('setup'), 'and then it goes on');
  await race(3); await racing();
  await A.gas(false); await A.gas(true); await B.steer(null); await B.steer(0.6); await tv.evaluate(() => { __pad.buttons[0] = { pressed: true, value: 1 }; __pad.axes[0] = -0.8; });
  ok(await inputIs(0, 'v.throttle === 1 && Math.abs(v.steer) < 0.05') && await inputIs(1, 'v.throttle === 1 && v.steer < -0.4') && await inputIs(2, 'v.throttle === 0 && v.steer > 0.3'), 'each drives its own kart');
  await tv.evaluate(() => { window.__rumbled = 0; BK.app.input.rumblePad(0, 1, 1, 1, 100); });
  ok(await tv.evaluate(() => window.__rumbled === 1), 'the controller rumbles for its own player');
  await tv.evaluate(() => { window.__pads = []; });
  ok(await until(tv, () => BK.app.session.paused && BK.app.padNotice()?.[0] === 'Player 2’s controller disconnected'), 'a controller that disconnects still pauses the race');
  await tv.evaluate(() => { window.__pads = [window.__pad]; }); await until(tv, () => !BK.app.padNotice()); await A.press('Resume');
  await B.steer(null); await tv.screenshot({ path: join(out, 'two-phones-and-a-controller.png') });

  /* ---------- one player alone ---------- */
  await B.evaluate(() => BKPad.leave()); await tv.evaluate(() => { window.__pads = []; BK.app.quitToMenu(); }); await on('main');
  await join4(2); await until(tv, () => BK.app.flow.devices.length === 1); await A.sees(/Start/i); await A.press('Start'); await on('setup');
  await race(1); await racing(); await A.gas(false); await A.gas(true);
  ok(await inputIs(0, 'v.throttle === 1') && await tv.evaluate(() => BK.race.players.length === 1), 'one player alone races with a phone');
  A.net.held = true;
  ok(await tv.evaluate(() => BK.app.input.phones.anyHere) && await until(tv, () => !BK.app.input.phones.anyHere, null, 6000) && await A.sees(/Reconnecting.*Your kart is on autopilot/i, 8000), 'when that phone drops out nobody is at one any more (a TV remote then gets its gas), and the phone says what drives');
  A.net.held = false;
  ok(await until(tv, () => BK.app.input.phones.anyHere) && await A.link('on'), 'until it is back');

  /* ---------- somebody comes in during a game, with a name ---------- */
  await A.evaluate(() => BKPad.leave()); await tv.evaluate(() => { window.__pads = [window.__pad]; BK.app.quitToMenu(); }); await on('main'); await padPress(12);
  await tv.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, racers: ['elon'], devices: ['any'], cc: 100, level: 'easy' }; A.input.phones?.close(); A.startSingle('silicon-valley'); });
  await until(tv, () => BK.app.session && !BK.app.attract); await tv.evaluate(() => BK.app.session.skipIntro()); await racing();
  await tv.evaluate(() => BK.app.pause());
  await tv.getByRole('button', {name:/^Add players$/i}).click();
  await until(tv, () => BK.app.online?.room?.solo);
  await tv.locator('.pr-open').click();
  await tv.getByRole('button', {name:/Pair phone controller/i}).click();
  await until(tv, () => document.querySelector('.pj-qr svg')); const late = await tv.evaluate(() => BK.app.input.phones.code);
  await B.evaluate(c => { BKPad.rename('  Ann \u0007 Marie  with more '); BKPad.join(c); }, late); await B.link('on');
  ok(await until(tv, () => document.querySelector('.menu-head p').textContent === 'Ann Marie with m will be in the next race.' && document.querySelectorAll('.pj-seat.in').length === 2), 'Pair phone controller from Players: ' + await tv.evaluate(() => document.querySelector('.menu-head p').textContent));
  await until(B, () => document.querySelector('.pad .btn.go')); await B.evaluate(() => document.querySelector('.pad .btn.go').click()); await B.sees(/You’re in the next race/i);
  await tv.evaluate(() => BK.app.menus.back());
  await tv.getByRole('button', {name:/^Continue$/i}).click();
  await tv.getByRole('button', {name:/Join next race/i}).click();
  await B.evaluate(() => { BKPad.press('pause'); BKPad.press('item'); }); await sleep(500);
  ok(await tv.evaluate(() => !BK.app.session.paused && BK.app.input.lastDevice === 'pad0' && BK.race.players.length === 1), 'until then it drives nothing, and pauses nothing');
  await tv.evaluate(() => BK.app.restartRace()); await until(tv, () => BK.race?.players.length === 2, null, 15000);
  ok(await tv.evaluate(() => BK.app.input.assign.join() === 'pad0,' + BK.app.input.phones.ids()[0] && BK.app.playerName(1) === 'Ann Marie with m'), 'the next race has two players: the controller’s, and the phone’s, by name');
  ok(await tv.evaluate(() => {
    const A = BK.app, p = A.input.phones, guest = p.seats.find(Boolean);
    const before = { active: A.input.touch.active, device: A.input.lastDevice };
    A.input.touch.active = true; A.input.lastDevice = 'touch';
    A.flow = { mode: 'vs', players: 1, racers: ['elon'], devices: ['any'], cc: 100, level: 'easy', raced: true };
    guest.guest = true; guest.racer = 'sam';
    const held = !p._active(guest) && p._driverHere();
    p.lineup();
    A.input.touch.active = before.active; A.input.lastDevice = before.device;
    return held && A.flow.devices.join() === 'touch,' + guest.device && A.flow.racers.join() === 'elon,sam';
  }), 'a touch driver keeps their own pane when somebody joins from a phone');
  ok(await tv.evaluate(async () => { const { CUP_BY_ID } = await import('/src/content/cups.js'), A = BK.app; A.flow = { mode: 'gp', players: 1, racers: ['elon'], devices: ['any'], cc: 100, level: 'easy' }; A.input.phones.seats.find(Boolean).guest = true; A.gp = { cup: CUP_BY_ID.seed, tracks: ['davos', 'davos'], index: 0, grid: ['sam', 'zuck', 'bezos', 'jensen', 'satya', 'dario', 'demis'], totals: {}, places: {}, cc: 100, level: 'easy' }; A.input.phones.seats.find(Boolean).racer = 'satya'; A.input.lastDevice = 'pad0'; A.input.phones.lineup(); const two = [A.flow.racers.join(), A.flow.devices.length, A.gp.grid.join()]; A.input.phones.seats.fill(null); A.input.phones.lineup(); const one = [A.flow.racers.join(), A.gp.grid.at(-1)]; A.gp = null; return JSON.stringify([two, one]) === JSON.stringify([['elon,satya', 2, 'sam,zuck,bezos,jensen,dario,demis'], ['elon', 'satya']]); }), 'within a cup, a newcomer takes over a rival, and a rival takes over from whoever left');
  await tv.evaluate(() => BK.app.input.phones.close()); await B.ended('ended'); await tv.evaluate(() => { window.__pads = []; BK.app.quitToMenu(); }); await on('main');

  /* ---------- the racer on the phone is the one that was picked, or nobody ---------- */
  await tv.evaluate(() => BK.app.menus.open('pair')); await until(tv, () => /^[A-Z]{4}$/.test(BK.app.input.phones?.code || ''));
  await A.evaluate(c => BKPad.join(c), await tv.evaluate(() => BK.app.input.phones.code)); await on('main');
  const nobody = () => until(A, () => document.querySelector('.pad.nav .pad-card.nobody') && !document.querySelector('.pad-face')), face = id => until(A, id => document.querySelector('.pad.nav .pad-face')?.src.endsWith(`/${id}.webp`), id);
  ok(await nobody(), 'a phone paired in the main menu shows its player number and no racer');
  await tv.evaluate(() => BK.app.menus.beginEvent('gp')); await on('cups'); await sleep(200);
  ok(await nobody(), 'nor while the cup is chosen, which comes before the racer');
  await tv.evaluate(() => { BK.app.menus.reset('main'); BK.app.menus.beginEvent('vs'); }); await on('racers'); await A.press('Right'); await sleep(200);
  ok(await nobody(), 'nor while the picker on the screen is open');
  await A.press('OK'); await on('setup'); const picked = await tv.evaluate(() => BK.app.flow.racers[0]);
  ok(await face(picked), `the racer picked on the screen comes up on the phone (${picked})`);
  await tv.evaluate(() => BK.app.menus.open('options')); await on('options'); await sleep(200);
  ok(await face(picked), 'and stays there while Options is open');
  await tv.evaluate(() => { BK.app.menus.back(); BK.app.menus.back(); }); await on('racers');
  ok(await nobody(), 'and goes when the player is back at the picker');
  await tv.evaluate(() => { BK.app.quitToMenu(); BK.app.input.phones.close(); }); await A.ended('ended'); await on('main');

  await join4(2); const again = await tv.evaluate(() => new Promise(r => { const t = setInterval(() => { const c = BK.app.input.phones?.code; if (c) { clearInterval(t); r(c); } }, 50); })); await A.evaluate(c => BKPad.join(c), again); await until(tv, () => BK.app.flow.devices.length === 1); await A.sees(/Choose|Start/i); await A.evaluate(() => document.querySelector('.pad .btn.go').click()); await A.sees(/Start/i); await A.press('Start'); await on('setup');

  /* ---------- thumb to kart ---------- */
  const measure = async (name, cond) => {
    for (const n of nets) Object.assign(n, { ms: 0, jitter: 0, loss: 0 }, n === A.net || n === tvNet ? cond : {});
    await A.evaluate(() => { window.__t = []; window.__sent = []; let was = 0; BKPad.onSent = (b, now) => { const s = Math.sign(b[6] << 24 >> 24); if (s !== was) { was = s; window.__sent.push([performance.timeOrigin + now, s]); } }; window.__note ||= addEventListener('pointermove', e => window.__t.push([performance.timeOrigin + e.timeStamp, Math.sign(e.clientX - 200)]), true) || true; });
    await tv.evaluate(() => {
      const relay = BK.app.input.phones.relay, take = relay.__take ||= relay.onBytes; let had = 0; window.__came = [];
      relay.onBytes = b => { const s = Math.sign(b[6] << 24 >> 24); if (b[1] === BK.app.input.phones.seats.findIndex(s => s?.device === BK.app.input.lastDevice) && s !== had) { had = s; window.__came.push([performance.timeOrigin + performance.now(), s]); } take(b); };
    });
    await tv.evaluate(() => { let was = 0; window.__t = []; window.__step = inp => { const s = Math.sign(inp[0].steer); if (s !== was) { was = s; window.__t.push([performance.timeOrigin + performance.now(), s]); } }; });
    await A.steer(0.4);
    for (let i = 0; i < SAMPLES; i++) { await A.steer(i % 2 ? 0.4 : -0.4); await sleep(180 + Math.random() * 120); }
    await sleep(600);
    const turns = await A.evaluate(() => window.__t), seen = await tv.evaluate(() => { window.__step = null; return window.__t; });
    const sent = await A.evaluate(() => window.__sent), came = await tv.evaluate(() => window.__came), after = (list, t, s, end) => list.find(([u, v]) => v === s && u >= t - 1 && u < end)?.[0];
    const ds = [], parts = [[], [], []], q = (p, list = ds) => list[Math.min(list.length - 1, Math.floor(list.length * p))]?.toFixed(1);
    let missed = 0;
    turns.forEach(([t, s], i) => {
      if (turns[i - 1]?.[1] === s) return;
      const end = (turns[i + 1]?.[0] ?? Infinity) + 400, a = after(sent, t, s, end), b = after(came, t, s, end), c = after(seen, t, s, end);
      if (!c) { missed++; return; }
      ds.push(c - t);
      if (a && b) { parts[0].push(a - t); parts[1].push(b - a); parts[2].push(c - b); }
    });
    for (const list of [ds, ...parts]) list.sort((a, b) => a - b);
    console.log(`time thumb to kart, ${name}: median ${q(0.5)} ms, 95th percentile ${q(0.95)} ms, worst ${q(1)} ms (${ds.length} turns, ${missed} not seen${cond.loss ? `, ${A.net.lost + tvNet.lost} packets lost` : ''}); medians: ${q(0.5, parts[0])} ms in the phone, ${q(0.5, parts[1])} ms on the way, ${q(0.5, parts[2])} ms until the screen's next step`);
    return { median: +q(0.5), p95: +q(0.95), n: ds.length };
  };
  if (!QUICK) {
    await A.steer(null);
    await race(1); await racing();
    const here = await measure('this machine', {}), far = await measure('13 ms added each way', { ms: 13 }), bad = await measure('13 ms each way, 2% loss, 10 ms jitter', { ms: 13, jitter: 10, loss: 0.02 });
    ok(here.n > SAMPLES * 0.9 && far.n > SAMPLES * 0.9 && bad.n > SAMPLES * 0.9, 'every turn of the thumb reached the kart');
    ok(far.median < 80, 'the delay is under the 80 ms limit on a good network');   // the first figure is printed only: a busy machine moves it
    for (const n of nets) Object.assign(n, { ms: 0, jitter: 0, loss: 0 });
  }

  /* ---------- the end ---------- */
  await tv.evaluate(() => BK.app.input.phones.close());
  ok(await A.ended('ended') && await A.sees(/That race has ended/i) && await tv.evaluate(() => !BK.app.input.phones), 'closed on the screen, the phones are told, and the game is as it was before any');
  await E.evaluate(c => BKPad.join(c), again);
  ok(await E.ended('no_code'), 'and the code no longer works');

  // Pairing from Options gives the phone control of the existing player before a mode is chosen.
  await tv.evaluate(() => BK.app.quitToMenu()); await on('main');
  await tv.locator('.main-nav .row .btn').filter({ hasText:'Options' }).click();
  await tv.locator('.pj-pair').click();
  await tv.waitForSelector('.pj-qr svg');
  await tv.locator('.screen-pair .back').click();
  ok(await on('options'), 'Pair opens the QR code directly and Back returns to Options');
  await tv.locator('.opt.pj-pair').click();
  await tv.waitForSelector('.pj-qr svg');
  const single = await tv.evaluate(() => BK.app.input.phones.code);
  await E.route('**/version.txt', route => route.fulfill({ body: 'development' })); // packaged by build-site
  await E.goto(E.net.url + 'play?q=low');
  await until(E, () => window.BK?.app?.onlineState === 'ok' && ['main', 'title'].includes(BK.app.menus.screen?.spec.name), null, 120000);
  await E.evaluate(() => BK.app.menus.reset('main'));
  await E.locator('.main-nav .row .btn').filter({ hasText:'Options' }).click();
  await E.locator('.pj-pair').click();
  await E.locator('.pj-options .btn').first().click();
  for (const key of single) await E.locator('.ol-key').filter({ hasText: key }).first().click();
  await E.waitForSelector('.pad.nav');
  ok(await on('main') && await tv.evaluate(() => BK.app.flow.players === 1 && BK.app.input.phones.ids().length === 1), 'the phone in the app operates the main menu without adding a player');
  await E.locator('.pad-ok').click();
  ok(await on('cups'), 'the paired phone can pick Grand Prix directly');
  await tv.locator('.screen-cups .back').click();
  await tv.locator('.main-nav .row .btn').filter({ hasText:'Options' }).click();
  await tv.locator('.opt.pj-pair').click();
  await tv.locator('.pj-options .danger').click();
  ok(await on('options') && await E.ended('ended'), 'Options still lets the player disconnect a paired phone');
  // The web host can change its roster and item boxes while an installed app stays on its own edition.
  ok(await E.evaluate(async () => {
    const pad = BKPad, future = ['future', 'Website only', '#123456'];
    const game = { p: 1, racer: 'future', phase: 'menu', chosen: false };
    pad._set({ link: 'on', screen: true, game, roster: [['elon', 'Website only', '#555'], future], rolls: ['missing'] });
    const tile = document.querySelector('.racer-tile[data-id="future"]');
    if (!tile || document.querySelector('.pad').innerText.includes('Website only')) return false;
    await tile.querySelector('img').decode();
    let choice;
    pad.say = m => { choice = m.racer; };
    tile.click(); document.querySelector('.pad .btn.go').click();
    if (choice !== 'future') return false;
    const race = { ...game, phase: 'race', rank: 2, ready: true };
    pad._game({ ...race, roll: true });
    if (document.querySelector('.pad-item img').src.includes('missing')) return false;
    pad._game({ ...race, item: 'future', img: 'missing', say: 'Website only', desc: 'Website only' });
    if (document.querySelector('.pad').innerText.includes('Website only') || !document.querySelector('.pad-item .pad-count')) return false;
    pad._game({ ...race, item: 'boost3', img: 'renamed', say: 'Website only', uses: 3 });
    const img = document.querySelector('.pad-item img');
    await img.decode();
    return img.src.endsWith('/assets/items/boost.webp') && !document.querySelector('.pad').innerText.includes('Website only');
  }), 'a newer website can still be driven with the app’s own names and art, including a new racer and item');
}
try { await run(); } catch (e) { ok(false, e.stack || String(e)); }
finally { await browser?.close().catch(() => {}); await safari?.close().catch(() => {}); for (const n of nets) n.close(); }
console.log(fails ? `\npad-check: ${fails} failed (see ${out})` : `\npad-check: all good (pictures in ${out})`);
process.exit(fails ? 1 : 0);
