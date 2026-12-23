#!/usr/bin/env node
/* A phone scans the code on a shared screen and drives there: what each of the two shows, plays, and builds. The phone is
   Chrome on an iPhone with a notch, held sideways, where the page starts beside the notch and the browser still names it.
   Usage: node tools/screen-check.mjs [--port 5231] [--out dir] [--cpu 4] [--webkit] [--measure]
     --cpu 4     how much slower the phone's processor is than this computer's
     --webkit    the phone runs in WebKit, the engine of every browser on an iPhone; the notch cannot be imitated there
     --measure   only time how long the scan takes to reach the room, and check nothing (also works on older versions) */
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';
import { takeSlot } from './slot.mjs';

const measure = process.argv.includes('--measure');
const { insidePage } = measure ? {} : await import('../src/platform/edges.js');
const arg = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
// Where a browser on a sideways iPhone puts the page: [page width, long side, left, right] in points
if (insidePage) for (const [page, long, l, r, keep, what] of [
  [844, 844, 47, 47, true, 'Safari: the whole width'], [729, 844, 47, 0, false, 'Chrome: beside the notch, its bar on the other side'],
  [776, 844, 47, 0, true, 'a page under the notch with a bar opposite'], [750, 844, 47, 47, false, 'a page between both margins'],
  [667, 667, 0, 0, true, 'no notch'], [932, 932, 59, 59, true, 'a bigger one in Safari'], [805, 932, 59, 0, false, 'and in Chrome'],
]) assert.equal(insidePage(page, long, l, r), keep, what);

await takeSlot('screen-check');
const site = fileURLToPath(new URL('../', import.meta.url)), project = join(site, 'server/src/BillionaireKart.Server');
const out = resolve(arg('--out', join(tmpdir(), 'bk-screen-check'))), port = Number(arg('--port', 5231)), cpu = Number(arg('--cpu', 4));
const url = 'http://localhost:' + port, db = 'billionaire_kart_screen_check_' + process.pid;
const CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.8154.57 Mobile/15E148 Safari/604.1';
const errors = [];
let browser, safari, server;
const webkit = process.argv.includes('--webkit');
mkdirSync(out, { recursive: true });

async function start() {
  const up = () => fetch(url + '/healthz').then(r => r.ok, () => false);
  assert(!await up(), 'another server is using port ' + port);
  execFileSync('dotnet', ['build', project, '-v', 'q', '-nologo'], { stdio: 'inherit' });
  execFileSync('createdb', [db]);
  process.on('exit', () => { server?.kill('SIGKILL'); execFileSync('dropdb', ['--if-exists', '--force', db]); });
  const log = openSync(join(out, 'server.log'), 'w');
  server = spawn('dotnet', [join(project, 'bin/Debug/net10.0/BillionaireKart.Server.dll'), '--urls', url], {
    cwd: project, stdio: ['ignore', log, log], env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development',
      ConnectionStrings__Kart: 'Host=localhost;Database=' + db, Kart__StaticRoot: site, Kart__KeyDirectory: join(out, 'keys') } });
  server.unref();
  for (let n = 0; !await up(); n++) { assert(n < 180 && server.exitCode == null, 'the server did not start'); await new Promise(r => setTimeout(r, 250)); }
  browser = await launchBrowser();
  if (webkit) safari = await (await import('playwright')).webkit.launch();
}
const watch = (p, name) => {
  p.setDefaultTimeout(30000);
  p.on('pageerror', e => errors.push(name + ' ' + e.stack));
  p.on('console', m => { if (m.type() === 'error') errors.push(name + ' ' + m.text()); });
  return p;
};
const shot = (p, name) => p.screenshot({ path: join(out, name + '.png') });

try {
  await start();
  const tv = watch(await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, serviceWorkers: 'block' })).newPage(), 'screen');
  await tv.goto(url + '/play');
  await tv.waitForFunction(() => !document.getElementById('boot') && window.BK?.app?.menus?.screen?.spec.name === 'title', null, { timeout: 60000 });
  await tv.keyboard.press('Enter');
  await tv.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main' && BK.app.onlineState === 'ok');
  await tv.evaluate(() => { BK.app.menus.beginEvent('vs'); BK.app.menus.open('privateRoom'); });
  await tv.waitForFunction(() => BK.app.online?.room?.code);
  const link = await tv.evaluate(() => { const r = BK.app.online.room, me = r.members[0]; return `/r/${r.code}?screen=${encodeURIComponent(me.screenHint || me.label)}`; });

  const ctx = await (safari || browser).newContext({ viewport: { width: 390, height: 675 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, userAgent: CHROME, serviceWorkers: 'block' });
  const phone = watch(await ctx.newPage(), 'phone'), cdp = safari ? { send: async () => {} } : await ctx.newCDPSession(phone);
  await phone.addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'iPhone' }));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const began = Date.now();
  await phone.goto(url + link, { waitUntil: 'commit' });
  const inRoom = () => !!window.BK?.app && !document.getElementById('boot') && BK.app.menus.screen?.spec.name === 'privateRoom' && BK.app.online?.room?.members.length === 2;
  if (measure) {
    // the older start waits for a tap, on the offer of the app or on the title
    const tap = setInterval(() => phone.evaluate(() => { const s = window.BK?.app?.menus?.screen; if (s?.spec.name === 'title') s.el.click(); }).catch(() => {}), 200);
    await phone.waitForFunction(inRoom, null, { timeout: 90000, polling: 50 }); clearInterval(tap);
  } else await phone.waitForFunction(inRoom, null, { timeout: 60000, polling: 50 });
  const took = Date.now() - began;
  console.log(`scan to room: ${(took / 1000).toFixed(1)} s${webkit ? ' in WebKit' : ` with the processor slowed ${cpu}x`}`);
  await shot(phone, 'phone-room');
  if (!measure) {
    assert.equal(await phone.evaluate(() => !!BK.app.session), false, 'no race is built behind the room');
    assert.equal(await phone.evaluate(() => BK.app.audio.hushed), true, 'the phone is silent in the room');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    // sideways: 47 points of notch beside the page, and the browser's bar on the far side
    await phone.setViewportSize({ width: 729, height: 331 });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 729, height: 331, deviceScaleFactor: 3, mobile: true, screenWidth: 844, screenHeight: 390, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 47, right: 0, top: 0, bottom: 21 } });
    await phone.evaluate(() => { dispatchEvent(new Event('resize')); });
    if (!webkit) await phone.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--safe-l').trim() === '0px');

    await tv.evaluate(() => BK.app.menus.open('setup'));
    await tv.evaluate(() => { const O = BK.app.online; O.startPrivate({ t: 'start' }); });
    await tv.waitForFunction(() => BK.app.online.room.phase === 'track' && BK.app.menus.screen?.spec.name === 'onlineTrack');
    const pictures = await tv.evaluate(async () => { const list = [...document.querySelectorAll('.track-thumb > img')]; await Promise.all(list.map(i => i.decode())); return list.map(i => i.naturalWidth); });
    assert(pictures.length >= 13 && pictures.every(w => w === 640), 'every track has its picture');
    await shot(tv, 'screen-tracks');
    await tv.evaluate(() => BK.app.online.startPrivate({ t: 'track', pick: 'shared', id: 'davos' }));
    await phone.waitForFunction(() => BK.app.session?.net && !BK.app.staging, null, { timeout: 60000 });
    assert.equal(await phone.evaluate(() => !!BK.app.session.view.blank), true, 'the phone builds no scene');
    await tv.waitForFunction(() => BK.app.session?.net && BK.app.session.race.time > 1, null, { timeout: 60000 });
    await phone.waitForFunction(() => BK.app.session.controlsOnly && BK.app.session.race.time > 1);
    assert.deepEqual(await tv.evaluate(() => { const s = BK.app.session; return [s.panes.length, s.race.players.length, s.net.shared.size]; }), [2, 1, 1]);
    assert.equal(await phone.evaluate(() => BK.app.online.room.members.find(m => m.id === BK.app.session.sharedScreen).hints), true, 'the screen says that it shows hints');

    // Where things are on the phone: the backdrop everywhere, the readouts clear of the bottom edge and not 47 points in
    const box = await phone.evaluate(() => { const r = q => { const b = document.querySelector(q).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }; return { page: [innerWidth, innerHeight], back: r('.ol-remote'), hud: r('.hud'), stage: r('#stage') }; });
    assert.deepEqual(box.back, [0, 0, 729, 331], 'the backdrop covers the page'); assert.deepEqual(box.hud, [0, 0, 729, webkit ? 331 : 310], 'the readouts keep only the margin that is there');

    // A driver who is stuck gets the way out, on the screen they watch, and the phone stays quiet about it
    await phone.evaluate(() => { const g = BK.app.session.guides[0]; g.update = () => g.draw('reverse', g.controls()); });
    await tv.waitForFunction(() => [...BK.app.session.sharedHints.values()].some(h => !h.card.root.hidden && /Pull GO down/.test(h.card.root.textContent)));
    assert.equal(await phone.evaluate(() => BK.app.session.guides[0].card.hidden), true, 'no hint on the phone');
    const pane = await tv.evaluate(() => { const s = BK.app.session, [k, h] = [...s.sharedHints][0]; return h.card.root.parentElement === s.hudOf.get(k).root && !k.isPlayer; });
    assert(pane, 'the hint is in the pane of the driver it is for');
    await shot(phone, 'phone-race'); await shot(tv, 'screen-race');
    await phone.evaluate(() => { const g = BK.app.session.guides[0]; g.update = () => g.elsewhere(''); });
    await tv.waitForFunction(() => [...BK.app.session.sharedHints.values()].every(h => h.card.root.hidden));

    // Sound: everybody on the shared screen is heard there, and nobody on the phone
    await tv.evaluate(() => { const a = BK.app.audio; window.heard = []; const play = a.play.bind(a); a.play = (n, o) => { heard.push(n); return play(n, o); }; const s = BK.app.session, k = [...s.net.shared][0]; s._onEvent('kart', { type: 'hop' }, k); });
    assert.deepEqual(await tv.evaluate(() => [heard.includes('hop'), BK.app.audio.loops.length]), [true, 2], 'the screen plays both drivers');
    await phone.touchscreen.tap(600, 200);
    assert.deepEqual(await phone.evaluate(() => { const a = BK.app.audio; return [a.hushed, a.ctx?.state === 'running', a.loops.length]; }), [true, false, 0], 'the phone plays nothing, even after a touch');

    // The driver can have the race on the phone, and give it back
    await phone.getByRole('button', { name: /show race here/i }).tap();
    await phone.waitForFunction(() => !BK.app.session.view.blank && !BK.app.session.controlsOnly, null, { timeout: 60000 });
    assert.equal(await phone.evaluate(() => BK.app.audio.hushed), false, 'with the picture comes the sound');
    await phone.waitForTimeout(400); await shot(phone, 'phone-own-view');
    await phone.getByRole('button', { name: /controls only/i }).tap();
    await phone.waitForFunction(() => BK.app.session.controlsOnly && BK.app.audio.hushed);
    // and when the screen goes away, the race comes to the phone by itself
    await tv.close();
    await phone.waitForFunction(() => !BK.app.session.controlsOnly && !BK.app.audio.hushed);
    assert.deepEqual(errors, []);
    console.log('screen-check: ok, pictures in ' + out);
  }
} catch (e) { console.error(e, errors, out); process.exitCode = 1; } finally { await browser?.close(); await safari?.close(); process.exit(); }
