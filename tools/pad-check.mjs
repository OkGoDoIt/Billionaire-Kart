#!/usr/bin/env node
/* Phones as controllers (docs/native/phone-controller.md), end to end: the real server on Postgres, the game on one page,
   and phones on others, two in Chromium with real touches and two in WebKit, each on a network of its own that the
   check can slow, hold, and cut.
     - the wire alone: frames lost, repeated, late, and out of order, and every press still counts exactly once
     - without phones nothing of them is loaded, and the phone's page loads nothing of the 3D game (its size is printed)
     - four phones join at the same moment and race in split screen, each driving its own kart; a fifth, and wrong codes
     - an item and a pause, once each; rumble and the item in hand arrive at the right phone
     - a phone locks: its kart coasts, then the stand-in drives, then the phone has it back
     - a phone leaves: the race pauses as for a controller, another phone takes the place, and Resume works from a phone
     - the screen reloads, and the server restarts in the middle of a race: everyone is back with no tap
     - two phones and a controller; tilt and two-button steering
     - the delay from thumb to kart: here, with 13 ms each way, and with 2% loss and up to 10 ms of jitter as well
   Builds and starts the server itself, on port 5235 and a database of its own, and removes both.
   Usage: node tools/pad-check.mjs [--out dir] [--quick] [--samples 150]     --quick: no delay measurements */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, openSync, rmSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';
import { launchBrowser } from './browser.mjs';
import { takeSlot } from './slot.mjs';
import { Sender, Receiver } from '../src/pad/wire.js';

await takeSlot('phone controller check');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args[i + 1]; };
const out = resolve(arg('out', join(tmpdir(), 'bk-pad-check'))), QUICK = args.includes('--quick'), SAMPLES = +arg('samples', 150);
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const PORT = 5235, DB = `billionaire_kart_pad_check_${process.pid}`, PROJECT = join(ROOT, 'server/src/BillionaireKart.Server');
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
  const old = new Sender(); old.press('item', 0);
  ok(!new Receiver().take(old.frame({}, 1500).bytes).presses.length, 'wire: a press that could not be sent for over a second never goes off');
}

/* ---------- a network for each device: a proxy that can delay, jitter, lose, hold, and cut ---------- */
const nets = [];
async function network() {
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
  await new Promise(r => server.listen(0, '127.0.0.1', r));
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
    env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', ConnectionStrings__Kart: `Host=localhost;Database=${DB}`, Kart__StaticRoot: ROOT, Kart__SiteRoot: '', Kart__KeyDirectory: join(out, 'keys') } });
  for (let n = 0; !(await fetch(`http://127.0.0.1:${PORT}/healthz`).then(r => r.ok, () => false)); n++) { if (n > 240 || server.exitCode != null) throw new Error(`the server did not start; see ${join(out, 'server.log')}`); await sleep(250); }
}

try {
  if (await fetch(`http://127.0.0.1:${PORT}/healthz`).then(() => true, () => false)) throw new Error(`something else is using port ${PORT}`);
  execFileSync('dotnet', ['build', PROJECT, '-v', 'q', '-nologo'], { stdio: ['ignore', 'ignore', 'inherit'] });
  execFileSync('createdb', [DB]);
  await startServer();
  browser = await launchBrowser();
  safari = await webkit.launch().catch(() => null);
  if (!safari) console.log('note: no WebKit here, so every phone runs in Chromium');

  const until = (page, fn, arg, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
  const watch = (page, name) => { page.on('pageerror', e => ok(false, `${name}: page error ${e.message}`)); return page; };

  /* ---------- the screen ---------- */
  const tvNet = await network(), tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  await tvCtx.addInitScript(() => { window.__pads = []; Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => window.__pads }); });
  const tv = watch(await tvCtx.newPage(), 'screen');
  const title = async (q = '') => { await tv.goto(tvNet.url + q); await until(tv, () => window.BK?.app?.menus?.screen?.spec.name === 'title', null, 120000); };
  await title();
  ok(await tv.evaluate(() => !BK.app.input.phones && !performance.getEntriesByType('resource').some(e => /\/src\/pad\//.test(e.name))), 'a game nobody pairs a phone with loads nothing for phones');
  await title('?phones=1');
  ok(await until(tv, () => /^[A-Z]{4}$/.test(BK.app.input.phones?.code || '') && document.querySelector('#phones-panel svg')), 'a screen shows a code and its QR code');
  const code = await tv.evaluate(() => BK.app.input.phones.code), shown = () => tv.evaluate(() => BK.app.input.phones.list().map(s => `${s.device} ${s.player} ${s.state}`));
  ok(await tv.evaluate(() => BK.app.input.phones.url === `${location.origin}/pad/#${BK.app.input.phones.code}`), 'the address in it is the phone page beside this game');

  /* ---------- phones ---------- */
  /** An app around the page, as far as a phone needs one: it plays haptics, keeps the screen on, and names the site. */
  const app = site => { window.__posts = []; window.BKShell = { v: 1, platform: 'ios', os: 'ios', form: 'phone', caps: ['haptics', 'keepAwake'], mode: 'bundled', liveOrigin: site, save: {}, post: m => window.__posts.push(JSON.parse(m)), listen() {} }; };
  const phone = async (name, kind = browser, inApp = false) => {
    const net = await network(), ctx = await (kind || browser).newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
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
      go: c => page.goto(`${net.url}pad/#${c}`), state: () => page.evaluate(() => BKPad.state), link: (v, ms) => until(page, w => window.BKPad?.state.link === w, v, ms), ended: w => until(page, v => window.BKPad?.state.link === 'ended' && BKPad.state.why === v, w) });
  };
  const A = await phone('A'), B = await phone('B'), C = await phone('C', safari), D = await phone('D', safari), E = await phone('E', browser, true);

  /* what the phone's page weighs */
  const files = []; A.on('response', async r => { if (r.url().startsWith(A.net.url)) files.push([new URL(r.url()).pathname, await r.body().catch(() => Buffer.alloc(0))]); });

  /* ---------- pairing ---------- */
  const wrong = code === 'BBBB' ? 'CCCC' : 'BBBB';
  await E.go(wrong);
  ok(await E.ended('no_code'), 'a wrong code is refused');
  await tv.evaluate(() => { const A = BK.app; A.flow = { mode: 'race', cc: 100, level: 'easy', players: 4 }; A.menus.reset('main'); A.menus.open('join', { n: 4 }); });
  await Promise.all([A, B, C, D].map(p => p.go(code)));
  ok((await Promise.all([A, B, C, D].map(p => p.link('on')))).every(Boolean), 'four phones join at the same moment');
  ok(new Set(await Promise.all([A, B, C, D].map(async p => (await p.state()).seat))).size === 4, 'and have a place each');
  ok(await until(tv, () => BK.app.menus.screen?.spec.name === 'racers' && BK.app.flow.devices?.length === 4), 'scanning the code is joining: the split screen is full and moves on');
  await E.evaluate(c => BKPad.join(c), code);
  ok(await E.ended('full'), 'a fifth phone is told the screen is full');
  const weight = files.reduce((n, [, b]) => n + b.length, 0), zipped = files.reduce((n, [p, b]) => n + (/\.(js|css|html)$|\/$/.test(p) ? gzipSync(b).length : b.length), 0);
  ok(!files.some(([p]) => /three|\/src\/(race|render|track|tracks|models|audio|game)\//.test(p)) && zipped < 150 * 1024, `the phone's page is ${files.length} files, ${Math.round(weight / 1024)} KB, ${Math.round(zipped / 1024)} KB compressed, and none of the 3D game`);

  ok(await A.evaluate(() => window.__awake > 0) && await E.evaluate(() => window.__posts.some(m => m.cmd === 'screen.keepAwake' && m.args.on)), 'a phone keeps its screen on, in a browser and in the app');
  if (safari) ok(await C.evaluate(() => !BKPad.canFeel) && await A.evaluate(() => BKPad.canFeel), 'Safari cannot vibrate, and the phone says so');

  /* ---------- the menus, then a race of four ---------- */
  const players = await Promise.all([A, B, C, D].map(async p => { await until(p, () => BKPad.state.game.p > 0); return (await p.state()).game.p; }));
  const byPlayer = [A, B, C, D].sort((x, y) => players[[A, B, C, D].indexOf(x)] - players[[A, B, C, D].indexOf(y)]);
  ok([...players].sort().join() === '1,2,3,4' && (await byPlayer[0].state()).game.lead && !(await byPlayer[1].state()).game.lead, 'every phone knows its player number, and Player 1 leads');
  for (let i = 0; i < 4; i++) { await byPlayer[i].evaluate(() => BKPad.press('confirm')); await sleep(700); }
  ok(await tv.evaluate(() => BK.app.menus.screen?.spec.name !== 'racers' && new Set(BK.app.flow.racers).size === 4), 'each phone picks a racer with its OK button');
  const race = (n, laps = 30) => tv.evaluate(async ([n, laps]) => {
    const A = BK.app; A.gp = null; A.flow.racers = ['dario', 'bezos', 'jensen', 'holmes'].slice(0, n);
    await A._race({ trackId: 'silicon-valley', cc: 100, level: 'easy', players: A._players(), mode: 'race', laps, intro: false });
    const s = A.session, step = s.race.step.bind(s.race); window.__in = [];
    s.race.step = (dt, inp) => { window.__in = inp.map(i => i && { steer: i.steer, throttle: i.throttle, brake: i.brake, away: !!i.away }); window.__step?.(inp); return step(dt, inp); };
  }, [n, laps]);
  const racing = () => until(tv, () => BK.app.session?.phase === 'racing' && !BK.app.session.paused, null, 60000);
  const input = p => tv.evaluate(i => window.__in[i], p);
  const inputIs = (p, test, ms = 4000) => until(tv, ([i, src]) => { const v = window.__in?.[i]; return v && new Function('v', 'return ' + src)(v); }, [p, test], ms);
  await race(4); ok(await racing(), 'a race of four phones starts');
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
  ok(await until(me, () => BKPad.state.game.img === 'boost' && document.querySelector('.tc.has-item')), 'the item in hand shows on its phone');
  await me.evaluate(() => { window.__felt.length = 0; }); me.net.ms = 20; me.net.loss = 0.3;
  await me.tap(); await sleep(900);
  const after1 = await uses(); await me.tap(); await sleep(900); const after2 = await uses();
  me.net.ms = 0; me.net.loss = 0;
  ok(after1 === 2 && after2 === 1, `two taps on a bad network use two of three boosts (${after1}, ${after2} left)`);
  ok(await until(me, () => window.__felt.some(ms => ms > 20)) , `the boost is felt on that phone (${(await me.evaluate(() => window.__felt)).join(', ')} ms)`);
  await tv.screenshot({ path: join(out, 'four-phones.png') }); await A.screenshot({ path: join(out, 'phone-chromium.png') }); await C.screenshot({ path: join(out, 'phone-webkit.png') });
  await tv.evaluate(() => { const A = BK.app, was = A.onMenu.bind(A); window.__paused = 0; A.input.onMenu = (a, d) => { if (a === 'pause') window.__paused++; return was(a, d); }; });
  await B.evaluate(() => document.querySelector('.tc-pause').click());
  ok(await until(tv, () => BK.app.session.paused) && await until(B, () => BKPad.state.game.paused), 'pausing on a phone pauses the race, and the phones know');
  await sleep(600);
  ok(await tv.evaluate(() => window.__paused === 1), 'once');
  await C.evaluate(() => BKPad.press('confirm'));
  ok(await until(tv, () => !BK.app.session.paused), 'OK on a phone presses Resume');

  /* ---------- a phone locks and comes back ---------- */
  const lockTime = Date.now();
  await me.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
  me.net.held = true;   // a locked phone does not say goodbye
  ok(await inputIs(mine, 'v.throttle === 0 && v.steer === 0 && !v.away', 1500), `a phone that locks: its kart coasts after ${Date.now() - lockTime} ms`);
  ok((await shown()).some(s => s.endsWith(` ${mine + 1} quiet`)), 'and the screen marks its player');
  ok(await inputIs(mine, 'v.throttle > 0', 6000) && (await shown()).some(s => s.endsWith('away')), `the stand-in drives after ${((Date.now() - lockTime) / 1000).toFixed(1)} s`);
  ok(await tv.evaluate(() => !BK.app.session.paused), 'and the race goes on for the others');
  await sleep(1500);
  me.net.cut(); me.net.held = false;
  const backTime = Date.now();
  await me.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  await me.gas(false); await me.gas(true); await me.steer(0.5);
  ok(await inputIs(mine, 'v.throttle === 1 && v.steer > 0.2 && !v.away'), `unlocked, it drives the same kart again after ${Date.now() - backTime} ms`);
  await me.steer(null);

  /* ---------- a phone leaves, another takes its place ---------- */
  await B.evaluate(() => BKPad.leave());
  const left = byPlayer.indexOf(B);
  ok(await until(tv, () => BK.app.session.paused) && await tv.evaluate(n => BK.app.padNotice()?.[0] === `Player ${n}’s controller disconnected`, left + 1), 'a phone that leaves pauses the race, as a controller that disconnects does');
  await E.evaluate(c => BKPad.join(c), code);
  ok(await E.link('on') && await until(tv, () => !BK.app.padNotice()), 'the fifth phone joins and takes over the place');
  await E.evaluate(() => BKPad.press('confirm')); await racing(); await E.gas(true);
  ok(await inputIs(left, 'v.throttle === 1'), 'resumes the race, and drives');
  await tv.evaluate(i => BK.app.input.rumble(i, 1, 1, 400), left);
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

  /* ---------- the screen reloads ---------- */
  await tv.reload(); await until(A, () => !BKPad.state.screen, null, 10000);
  ok(await until(tv, c => window.BK?.app?.input?.phones?.code === c && BK.app.input.phones.list().length === 4 && BK.app.menus.screen?.spec.name === 'title', code, 120000), 'the screen reloads: same code, same four phones');
  ok(await until(A, () => BKPad.state.link === 'on' && BKPad.state.screen && BKPad.state.game.menu === 'title'), 'and the phones know where it is');
  await tv.waitForTimeout(800);
  for (let i = 0; i < 3 && await tv.evaluate(() => BK.app.menus.screen?.spec.name === 'title'); i++) { await A.evaluate(() => BKPad.press('confirm')); await sleep(700); }
  ok(await tv.evaluate(() => BK.app.menus.screen?.spec.name !== 'title'), 'and still work its menus');

  /* ---------- two phones and a controller ---------- */
  for (const p of [C, D, E]) await p.evaluate(() => BKPad.leave());
  await until(tv, () => BK.app.input.phones.list().length === 1);
  await B.evaluate(c => BKPad.join(c), code); await B.link('on');
  await tv.evaluate(() => {
    window.__rumbled = 0;
    const b = () => ({ pressed: false, value: 0 });
    window.__pad = { index: 0, id: 'Xbox Wireless Controller', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, b), vibrationActuator: { playEffect: async () => { window.__rumbled++; }, reset: async () => {} } };
    window.__pads = [window.__pad];
    BK.app.flow = { mode: 'race', cc: 100, level: 'easy', players: 3 }; BK.app.menus.reset('main'); BK.app.menus.open('join', { n: 3 });
  });
  const padPress = async i => { await tv.evaluate(i => { __pad.buttons[i] = { pressed: true, value: 1 }; }, i); await sleep(120); await tv.evaluate(i => { __pad.buttons[i] = { pressed: false, value: 0 }; }, i); await sleep(120); };
  await A.evaluate(() => BKPad.press('confirm')); await sleep(200); await padPress(0); await B.evaluate(() => BKPad.press('confirm'));
  ok(await until(tv, () => BK.app.flow.devices?.length === 3) && await tv.evaluate(() => BK.app.flow.devices[1] === 'pad0' && BK.app.flow.devices.filter(d => d.startsWith('phone')).length === 2), 'two phones and a controller join in the order they press');
  await race(3); await racing();
  await A.gas(false); await A.gas(true); await B.steer(0.6); await tv.evaluate(() => { __pad.buttons[0] = { pressed: true, value: 1 }; __pad.axes[0] = -0.8; });
  ok(await inputIs(0, 'v.throttle === 1 && Math.abs(v.steer) < 0.05') && await inputIs(1, 'v.throttle === 1 && v.steer < -0.4') && await inputIs(2, 'v.throttle === 0 && v.steer > 0.3'), 'each drives its own kart');
  await tv.evaluate(() => { window.__rumbled = 0; BK.app.input.rumble(1, 1, 1, 100); });
  ok(await tv.evaluate(() => window.__rumbled === 1), 'the controller rumbles for its own player');
  await B.steer(null); await tv.screenshot({ path: join(out, 'two-phones-and-a-controller.png') });

  /* ---------- the other two ways to hold it ---------- */
  await A.gas(false);
  await A.evaluate(async () => { const s = document.getElementById('layout'); s.value = 'wheel'; s.onchange(); await BKPad.tilt(); });
  await A.evaluate(() => { Object.defineProperty(screen, 'orientation', { configurable: true, value: { angle: 90 } }); dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 14, gamma: 0 })); });
  ok(await inputIs(0, 'v.steer > 0.4 && v.steer < 0.6'), 'wheel: tilting the phone half way steers half way');
  const key = (id, type, y = 200) => A.evaluate(([id, type, y]) => document.getElementById(id).dispatchEvent(new PointerEvent(type, { pointerId: 5, clientX: 10, clientY: y, bubbles: true })), [id, type, y]);
  await key('go', 'pointerdown'); const went = await inputIs(0, 'v.throttle === 1 && v.brake === 0'); await key('go', 'pointermove', 260);
  ok(went && await inputIs(0, 'v.throttle === 0 && v.brake === 1'), 'wheel: GO goes, and pulled down it brakes'); await key('go', 'pointerup');
  await A.evaluate(() => { const s = document.getElementById('layout'); s.value = 'buttons'; s.onchange(); });
  ok(await inputIs(0, 'v.throttle === 1 && v.steer === 0'), 'buttons: the kart goes by itself'); await key('left', 'pointerdown');
  ok(await inputIs(0, 'v.steer < -0.9 || v.steer === -0.6'), 'buttons: left steers left'); await key('left', 'pointerup');
  await tv.evaluate(() => { const k = BK.race.players[0]; k.rouletteT = 0; k.item = 'boost3'; k.itemUses = 3; });
  await key('right', 'pointerdown', 300); await key('right', 'pointermove', 280); await key('right', 'pointermove', 240); await key('right', 'pointerup', 240);
  ok(await until(tv, () => BK.race.players[0].itemUses === 2, null, 2000), 'buttons: a flick up uses the item, once');
  await A.evaluate(() => { const s = document.getElementById('layout'); s.value = 'thumbs'; s.onchange(); });

  /* ---------- thumb to kart ---------- */
  const measure = async (name, cond) => {
    for (const n of nets) Object.assign(n, { ms: 0, jitter: 0, loss: 0 }, n === A.net || n === tvNet ? cond : {});
    await A.evaluate(() => { window.__t = []; window.__sent = []; let was = 0; BKPad.onSent = (b, now) => { const s = Math.sign(b[6] << 24 >> 24); if (s !== was) { was = s; window.__sent.push([performance.timeOrigin + now, s]); } }; window.__note ||= addEventListener('pointermove', e => window.__t.push([performance.timeOrigin + e.timeStamp, Math.sign(e.clientX - 200)]), true) || true; });
    await tv.evaluate(() => {
      const relay = BK.app.input.phones.relay, take = relay.__take ||= relay.onBytes; let had = 0; window.__came = [];
      relay.onBytes = b => { const s = Math.sign(b[6] << 24 >> 24); if (b[1] === +BK.app.input.assign[0].slice(5) && s !== had) { had = s; window.__came.push([performance.timeOrigin + performance.now(), s]); } take(b); };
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
    await race(3); await racing();
    const here = await measure('this machine', {}), far = await measure('13 ms added each way', { ms: 13 }), bad = await measure('13 ms each way, 2% loss, 10 ms jitter', { ms: 13, jitter: 10, loss: 0.02 });
    ok(here.n > SAMPLES * 0.9 && far.n > SAMPLES * 0.9 && bad.n > SAMPLES * 0.9, 'every turn of the thumb reached the kart');
    ok(here.median < 40 && far.median < 80, 'the delay is under the 80 ms limit on a good network');
    for (const n of nets) Object.assign(n, { ms: 0, jitter: 0, loss: 0 });
  }

  /* ---------- the end ---------- */
  await tv.evaluate(() => BK.app.input.phones.close());
  ok(await A.ended('ended') && await tv.evaluate(() => !BK.app.input.phones), 'closed on the screen, the phones are told, and the game is as it was before any');
  await E.evaluate(c => BKPad.join(c), code);
  ok(await E.ended('no_code'), 'and the code no longer works');
} catch (e) { ok(false, e.stack || String(e)); }
finally { await browser?.close().catch(() => {}); await safari?.close().catch(() => {}); for (const n of nets) n.close(); }
console.log(fails ? `\npad-check: ${fails} failed (see ${out})` : `\npad-check: all good (pictures in ${out})`);
process.exit(fails ? 1 : 0);
