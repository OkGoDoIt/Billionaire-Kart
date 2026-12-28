#!/usr/bin/env node
/* End-to-end check in a real (headless) browser: walks the menus with the
   keyboard, starts a race, pauses, lets an autopilot finish a one-lap race, and
   reads the results screen. Fails on any page error. Saves screenshots.
   Usage: node tools/bot.mjs [--out dir] [--mobile] [--gp [cup name]] [--keep-going] */
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

await takeSlot('bot');   // a few heavy jobs at a time on this machine: see slot.mjs

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) { const k = args[i].slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
const out = opt.out || '/tmp/bk-bot'; await mkdir(out, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const server = http.createServer(async (req, res) => {
  try { let p = normalize(join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname))); if (p.endsWith('/') || p === ROOT) p = join(p, 'index.html'); const d = await readFile(p); res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(d); }
  catch { res.writeHead(404); res.end('nf'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
let browser;
/* On a Linux CI runner there is no GPU and no Chrome channel: go straight to bundled Chromium with software GL. */
const swiftshader = { headless: true, args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] };
if (process.env.CI || process.platform === 'linux') browser = await chromium.launch(swiftshader);
else try { browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] }); }
catch { browser = await chromium.launch(swiftshader); }
const mobile = !!opt.mobile, CI = !!process.env.CI;
const ctx = await browser.newContext({ viewport: mobile ? { width: 844, height: 390 } : { width: 1280, height: 720 }, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: mobile ? 2 : 1, serviceWorkers: 'block', acceptDownloads: true });
// This test drives a keyboard or a touch screen. A connected controller on the
// host can otherwise move the menu or disable touch while the bot is playing.
await ctx.addInitScript(() => {
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] });
  const ignoreHostPad = event => event.stopImmediatePropagation();
  addEventListener('gamepadconnected', ignoreHostPad, true);
  addEventListener('gamepaddisconnected', ignoreHostPad, true);
});
const page = await ctx.newPage();
/* The title tap enters full screen on touch devices, and headless Chromium on Linux refuses to resize a
   full-screen window, so leave full screen before turning the phone. */
const resize = async size => { await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()).catch(() => {}); await page.setViewportSize(size); };
const errors = [], fails = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message + ' @ ' + String(e.stack || '').split('\n').slice(1, 4).map(l => l.trim()).join(' <- ')));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const shot = async name => { await page.screenshot({ path: join(out, name + '.jpg'), type: 'jpeg', quality: 85 }); };
const key = async (k, wait = 260) => { await page.keyboard.press(k); await page.waitForTimeout(wait); };
const screen = () => page.evaluate('BK.app.menus.screen?.spec.name || null');
/* Words split across two lines on the current menu screen. A name that wraps as "Subpo / ena" is a layout bug that
   no overflow check sees, because the text still fits its box. Hyphenated words may break at the hyphen. */
const brokenWords = () => page.evaluate(() => {
  const root = document.querySelector('.menu-screen'); if (!root) return [];
  const out = new Set(), walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    if (!n.parentElement?.offsetParent) continue;
    const re = /[^\s-]+-?/g;
    for (let m; (m = re.exec(n.textContent));) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); if (new Set([...r.getClientRects()].filter(q => q.width > 0.5).map(q => Math.round(q.top))).size > 1) out.add(m[0]); }
  }
  return [...out];
});
const expect = async (name, what) => {
  const s = await screen(); if (s !== name) { fails.push(`${what}: expected screen "${name}", got "${s}"`); if (!opt['keep-going']) throw new Error(fails.at(-1)); }
  // every screen: nothing unrendered in the text, and nothing pushed off the top or bottom
  const bad = await page.evaluate(() => { const e = document.querySelector('.menu-screen'); if (!e) return null; const over = e.scrollHeight - e.clientHeight; return (/\[object |undefined|NaN/.test(e.textContent) ? 'unrendered value in the text; ' : '') + (over > 6 ? `content is ${over}px taller than the screen` : ''); });
  if (bad && !(mobile && s === 'options' && !bad.includes('unrendered'))) fails.push(`${what}: screen "${s}": ${bad}`);   // on a phone the options list scrolls by touch, with rows big enough to tap
  const split = await brokenWords(); if (split.length) fails.push(`${what}: screen "${s}": words broken across lines: ${split.join(', ')}`);
  // the turntable karts belong only to screens that place them; anywhere else they end up half hidden behind the cards
  const stray = await page.evaluate(() => { const A = BK.app; return !!A.showroom && !A.menus.screen?.stage && A.showroom.slots.some(x => x.group.visible); });
  if (stray) fails.push(`${what}: screen "${s}": a turntable kart is showing behind a screen that has no place for it`);
};
/* Average brightness of the game canvas (0 to 1), read in the same frame it was drawn. A NaN anywhere in the
   scene turns the whole picture black after the bloom pass without raising an error, so this is the only way to see it. */
const luma = () => page.evaluate(() => new Promise(res => requestAnimationFrame(() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(BK.gfx.renderer.domElement, 0, 0, 64, 36); const d = g.getImageData(0, 0, 64, 36).data;
  let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; res(s / (d.length * 0.75 * 255));
})));
const tapOrKey = async (selector, k) => { if (mobile) { await page.locator(selector).first().tap(); await page.waitForTimeout(350); } else await key(k); };

try {
  await page.goto(base + (CI ? '?q=low' : ''), { waitUntil: 'load' });   // a CI runner renders in software: the lowest tier keeps the race near real time
  await page.waitForFunction('window.BK && BK.app && BK.app.menus.screen', null, { timeout: 30000 });
  await page.waitForTimeout(1800); await expect('title', 'boot'); await shot('01-title');
  if (mobile) await page.locator('.screen-title').tap(); else await key('Enter');
  await page.waitForTimeout(500); await expect('main', 'after title'); await shot('02-main');
  // the screens off the main menu that are not on the way to a race
  for (const name of ['howto', 'items', 'options', 'records']) {
    await page.evaluate(`BK.app.menus.open('${name}')`); await page.waitForTimeout(500); await expect(name, name); await shot('02-' + name);
    await page.evaluate('BK.app.menus.back()'); await page.waitForTimeout(350); await expect('main', 'back from ' + name);
  }
  // Quick Race
  // A slow background demo must not permanently demote Auto for real
  // races. Use the normal menu path, including the showroom in between.
  const demo = await page.evaluate(() => {
    const { app, gfx } = BK, before = gfx.qualityName;
    if (!app.attract || before === 'low') return null;
    gfx.onStruggle();
    return { before, after: gfx.qualityName };
  });
  if (demo && demo.after === demo.before) fails.push('Auto did not shed work in the menu demo');
  if (mobile) await page.locator('.main-nav .btn.c2').tap(); else { await key('ArrowDown'); await key('Enter'); }
  // A race starts as solo. Opening the invitation is always a deliberate choice.
  await page.waitForTimeout(900); await expect('racers', 'one player'); await shot('04-racers');
  // The card, stats, and hit targets stay in place even when a new bio, quote,
  // special, or button label wraps. Exercise all of them before choosing.
  const stable = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll('.racer-tile')], initial = document.querySelector('.racer-tile.sel');
    const targets = [...tiles, ...document.querySelectorAll('.racer-card, .r-stats, .r-go, .players-button')];
    const layouts = new Set();
    for (const tile of tiles) {
      tile.dispatchEvent(new Event('menufocus'));
      layouts.add(targets.map(t => [t.offsetLeft, t.offsetTop, t.offsetWidth, t.offsetHeight]).join(','));
    }
    initial.dispatchEvent(new Event('menufocus'));
    return layouts.size === 1;
  });
  if (!stable) fails.push('Changing racers moved or resized the picker');
  if (!mobile) { await key('ArrowRight'); await key('ArrowDown'); await page.waitForTimeout(700); await shot('05-racers-moved'); }
  if (mobile) {
    // looking and choosing are separate: a tap on a tile shows that racer and stays put; the button under the card picks them
    await page.locator('.racer-tile').nth(6).tap(); await page.waitForTimeout(500); await expect('racers', 'tapped a racer tile');
    const card = await page.evaluate(() => ({ name: document.querySelector('.racer-card h2')?.textContent, quote: document.querySelector('.r-quote')?.textContent, bio: document.querySelector('.r-bio')?.textContent, go: document.querySelector('.r-go')?.innerText.trim(), quoteShown: !!document.querySelector('.r-quote')?.offsetHeight }));
    if (card.name !== 'Dario' || !card.quoteShown || !(card.bio || '').length || card.go !== 'Choose Dario') fails.push('racer card does not show the tapped racer with quote, description, and a Choose button: ' + JSON.stringify(card));
    await shot('05-racers-moved'); await page.locator('.r-go').tap(); await page.waitForTimeout(350);
  } else await key('Enter');
  await page.waitForTimeout(500); await expect('setup', 'racer chosen'); await shot('06-setup');
  if (mobile) await page.locator('.foot .btn.go').tap(); else { await key('Enter'); await key('Enter'); }
  await page.waitForTimeout(500); await expect('tracks', 'setup done'); await shot('07-tracks');
  await tapOrKey('.card.track', 'Enter');
  if (mobile) {
    // Fresh touch installs can offer motion controls before the first race.
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'flick' || (BK.race && !BK.app.attract), null, { timeout: 20000 });
    if (await screen() === 'flick') {
      await shot('07b-motion');
      await page.getByRole('button', { name: 'Not now', exact: true }).tap();
      if (!(await page.evaluate(() => BK.app.save.settings.motionAsked && !BK.app.save.settings.flickTrick))) fails.push('touch: declining motion was not remembered');
    }
  }
  await page.waitForFunction('BK.race && !BK.app.attract', null, { timeout: 20000 });
  if (demo && !await page.evaluate(q => BK.gfx.qualityName === q && BK.gfx.built === BK.gfx.q, demo.before))
    fails.push('the menu demo lowered the quality of a playable race');
  await page.waitForTimeout(1500); await shot('08-intro');
  // skip the flyover, hand the kart to the autopilot, shorten to one lap
  if (mobile) {
    await page.waitForFunction(() => !BK.app.wipe.active);
    await page.touchscreen.tap(300, 150);
    if (await page.evaluate(() => BK.session.view.intro.done)) throw new Error('one tap skipped the flyover');
    await page.touchscreen.tap(305, 150);
    if (!await page.evaluate(() => BK.session.view.intro.done)) throw new Error('double-tap did not skip the flyover');
  } else await page.evaluate('BK.session.skipIntro()');
  await page.waitForFunction('BK.session.phase !== "intro"', null, { timeout: 10000 });
  // From here to the flag, nothing may be compiled: a shader made mid-race freezes that frame (issue #434).
  await page.evaluate(`(() => { const info = BK.gfx.renderer.info, r = BK.race, n0 = info.programs.length; const t = setInterval(() => { if (r.players[0].finished || BK.race !== r) { clearInterval(t); window.__midRace = info.programs.slice(n0).map(p => p.name || p.cacheKey.split(',')[0]); } }, 100); })()`);
  // Check the first actionable frame, before a slow screenshot can consume the countdown.
  const guide = page.locator('.hud .hint-card:visible');
  try {
    await guide.waitFor({ state: 'visible', timeout: 4000 });
    const hint = await guide.evaluate(h => {
      const a = h.getBoundingClientRect(), hud = h.closest('.hud');
      const corners = ['.hud-rank', '.hud-bl', '.hud-item', '.hud-map', '.hud-time'];
      const overlaps = corners.filter(sel => {
        const b = hud.querySelector(sel)?.getBoundingClientRect();
        return b?.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      });
      return { text: h.textContent, overlaps };
    });
    const opener = mobile ? 'Hold right' : '↑';
    if (!hint.text.includes(opener) || !/steer/i.test(hint.text)) fails.push('unexpected starting controls: ' + hint.text);
    if (hint.overlaps.length) fails.push('first-race hint overlaps ' + hint.overlaps.join(', '));
  } catch (err) { fails.push('starting controls did not appear: ' + err.message.split('\n')[0]); }
  await page.waitForTimeout(1200); await shot('09-countdown');
  await page.waitForFunction('!BK.race.frozen', null, { timeout: 15000 });
  if (!mobile) {
    await page.keyboard.down('KeyW');
    // Check acceleration before we steer into the barrier. The speed after a
    // blind right drift depends on exactly when the kart hits it.
    await page.waitForFunction('BK.race.players[0].speed > 3', null, { timeout: 8000 }).catch(() => fails.push('keyboard: holding W does not produce speed'));
    await page.waitForTimeout(2500); await shot('10-driving');
    await page.keyboard.down('KeyD'); await page.keyboard.down('ShiftLeft');
    await page.waitForTimeout(1300); await shot('11-drifting');
    await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyD'); await page.keyboard.up('KeyW');
  } else {
    // touch: the right half is the pedal and the left half steers; nothing moves until the pedal is held
    const touch = (sel, type, id, x, y) => page.dispatchEvent(sel, type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, bubbles: true, cancelable: true });
    const vw = page.viewportSize(), T = 'BK.app.input.touch';
    await page.waitForTimeout(700);
    if (await page.evaluate('BK.race.players[0].speed') > 1) fails.push('touch: the kart drove off without the pedal being held');
    // An idle thumb still needs to see how to reverse. Exercise the same guide
    // with a blocked kart without moving the live race or spending its lessons.
    fails.push(...await page.evaluate(() => {
      const errors = [], { touch, guides: [guide] } = BK.session;
      const caption = touch.root.querySelector('.tc-down'), box = caption.getBoundingClientRect();
      if (!caption.checkVisibility({ opacityProperty: true }) || box.bottom > innerHeight || box.right > innerWidth)
        errors.push('touch: reverse control is hidden before touching the pedal');
      const test = Object.create(guide);
      test.card = guide.card.cloneNode(); test.hint = Object.assign(Object.create(guide.hint), { root: test.card, text: '' }); test.shown = new Set(); test.practice = {};
      test.kart = Object.create(guide.kart);
      Object.assign(test.kart, { speed: 0, grounded: true, race: { frozen: true, obstacles: [], track: guide.kart.race.track } });
      const wait = (drive, ticks = 12) => { for (let n = 0; n < ticks; n++) test.update(0.16, drive); };
      const helping = () => test.active === 'reverse' && !test.card.hidden;
      wait({ throttle: 1 });
      if (helping()) errors.push('reverse hint during countdown');
      test.kart.race.frozen = false;
      wait({});
      if (helping()) errors.push('reverse hint at idle on the grid');
      wait({ throttle: 1 });
      wait({}, 2);
      if (!helping()) errors.push('no reverse hint after lifting off a stalled pedal');
      wait({ brake: 1 }, 1);
      if (helping()) errors.push('reverse hint stayed up while backing out');
      test.launched = true;
      const { x, y, z } = test.kart;
      test.kart.race.obstacles.push({ active: true, effect: 'bump', x, y, z: z + 2, radius: 1.4 });
      wait({});
      if (!helping()) errors.push('no reverse hint when stopped at a crate');
      test.kart.speed = 8;
      wait({ throttle: 1 }, 1);
      if (helping()) errors.push('reverse hint stayed up after driving away');
      // Two pickups can arrive during another lesson's cooldown. Multiple
      // uses of a single item must not spend the second reminder.
      const pickup = () => { test.kart.item = 'boost'; test.itemReady(); wait({}, 1); };
      const itemTip = () => test.active === 'item' && !test.card.hidden;
      pickup();
      if (!itemTip()) errors.push('first pickup did not teach item use');
      test.learned('item'); wait({}, 36);
      if (itemTip()) errors.push('a second charge repeated the item hint');
      pickup();
      if (!itemTip()) errors.push('second pickup in the same race did not teach item use');
      test.kart.item = null; wait({}, 1);
      if (itemTip()) errors.push('lost item left its hint on screen');
      pickup(); wait({}, 45);
      if (itemTip() || test.practice.touch.item.shows !== 2) errors.push('item hint did not retire after two pickups');
      return errors;
    }));
    await touch('.tc-right', 'pointerdown', 1, vw.width * 0.8, vw.height * 0.6); await page.waitForTimeout(2600); await shot('10-driving');
    if (await page.evaluate(`${T}.throttle`) !== 1) fails.push('touch: holding the right side does not accelerate');
    // hold produces speed, not just a throttle flag; poll, because a loaded machine advances the race slowly
    await page.waitForFunction('BK.race.players[0].speed > 3', null, { timeout: 8000 }).catch(() => fails.push('touch: holding the right side does not produce speed'));
    await touch('.tc-left', 'pointerdown', 2, vw.width * 0.2, vw.height * 0.7); await touch('.tc-left', 'pointermove', 2, vw.width * 0.2 + 40, vw.height * 0.7); await page.waitForTimeout(150);
    if (!(await page.evaluate(`${T}.steer`) > 0.3)) fails.push('touch: sliding the left thumb does not steer');
    await touch('.tc-left', 'pointerup', 2, vw.width * 0.2 + 40, vw.height * 0.7);
    await page.evaluate("BK.race.items.give(BK.race.players[0], 'boost')"); await page.waitForTimeout(200);
    await touch('.tc-left', 'pointerdown', 2, vw.width * 0.25, vw.height * 0.5); await page.waitForTimeout(60); await touch('.tc-left', 'pointerup', 2, vw.width * 0.25, vw.height * 0.5); await page.waitForTimeout(400);
    if (await page.evaluate('BK.race.players[0].item')) fails.push('touch: a tap on the left side did not use the item');
    // real fingers (hit-tested browser touch events). A finger that might still be a tap does not steer yet; and a quick tap
    // whose lift waits behind a busy frame, the way a slow phone delays the page's handlers, is still a tap (#374).
    {
      const cdp = await ctx.newCDPSession(page), tx = Math.round(vw.width * 0.3), ty = Math.round(vw.height * 0.45);
      const finger = (type, x = tx) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: ty, id: 3 }] });
      await finger('touchStart'); await finger('touchMove', tx + 6); await page.waitForTimeout(30);
      const tapSteer = await page.evaluate(`${T}.steer`);
      await finger('touchMove', tx + 60); await page.waitForTimeout(150); await finger('touchEnd'); await page.waitForTimeout(150);   // then a slide: steering, no item
      if (tapSteer !== 0) fails.push(`touch: a still finger on the left steered (${tapSteer}) before it could tell a tap from a slide`);
      await page.evaluate("BK.race.items.give(BK.race.players[0], 'leak')"); await page.waitForTimeout(200);
      // the touch is handled, then the page is busy for 400 ms; the lift arrives 40 ms in, stamped by the browser as it arrives
      await finger('touchStart'); const busy = page.evaluate(() => { const t = performance.now(); while (performance.now() - t < 400); });
      await page.waitForTimeout(40); await finger('touchEnd'); await busy; await page.waitForTimeout(400);
      if (await page.evaluate('BK.race.players[0].item')) fails.push('touch: a quick real tap on the left half, lifted during a busy frame, did not use the item');
      await cdp.detach();
    }
    // A rival can empty the slot while the pedal is held. Check the driver's actual uses, as for the flicks below.
    const beforeBrake = await page.evaluate(() => {
      const k = BK.race.players[0];
      BK.race.items.give(k, 'leak');
      return k.stats.items;
    });
    await page.waitForTimeout(200);
    await touch('.tc-right', 'pointermove', 1, vw.width * 0.8, vw.height * 0.6 + 60); await page.waitForTimeout(150);
    if (await page.evaluate(`${T}.brake`) !== 1) fails.push('touch: pulling the right thumb down does not brake');
    await touch('.tc-right', 'pointermove', 1, vw.width * 0.8, vw.height * 0.6); await page.waitForTimeout(900);
    if (await page.evaluate(`${T}.brake`) !== 0) fails.push('touch: sliding the right thumb back up does not release the brake');
    if (await page.evaluate(`${T}.throttle`) !== 1) fails.push('touch: the pedal does not take over again after braking');
    if (await page.evaluate('BK.race.players[0].stats.items') !== beforeBrake) fails.push('touch: letting off the brake used the item');
    // flick up on the pedal: a hit or rescue can interrupt the unattended drive. The kart must be free
    // to use the item. Count actual uses, since a pickup can refill the slot and a rival can empty it.
    const flick = async (item, up, what) => {
      await page.waitForFunction(() => {
        const k = BK.race.players[0];
        return !k.prevItem && k.hitT <= 0 && k.rescueT <= 0 && k.bulletT <= 0;
      }, null, { timeout: 8000 });
      const before = await page.evaluate(id => {
        const k = BK.race.players[0];
        BK.race.items.give(k, id);
        return k.stats.items;
      }, item);
      await touch('.tc-right', 'pointermove', 1, vw.width * 0.8, vw.height * 0.6 - up + 60);
      await page.waitForTimeout(60);
      await touch('.tc-right', 'pointermove', 1, vw.width * 0.8, vw.height * 0.6 - up);
      await page.waitForFunction(n => BK.race.players[0].stats.items === n + 1, before, { timeout: 2000 })
        .catch(() => fails.push(`touch: ${what} did not use the item`));
    };
    await flick('boost', 70, 'a flick up on the right side');
    await page.waitForTimeout(500);   // the pedal accepts another flick after 400 ms, without lifting the thumb
    await flick('leak', 140, 'a second flick up on the same touch');
    // Even a long flick cannot move the brake up under the returning thumb.
    for (const drop of [0, 20, 50, 0]) {
      await touch('.tc-right', 'pointermove', 1, vw.width * 0.8, vw.height * 0.6 + drop);
      await page.waitForTimeout(100);
      const { throttle, brake } = await page.evaluate(T);
      if (brake !== +(drop === 50) || throttle !== +(drop !== 50)) fails.push(`touch: wrong pedal after returning from a flick at +${drop}px`);
    }
    // the grace latch: a quick lift of the pedal thumb must not cut the throttle, and re-gripping keeps it
    await touch('.tc-right', 'pointermove', 1, vw.width * 0.8, vw.height * 0.6 - 130); await page.waitForTimeout(100);
    await touch('.tc-right', 'pointerup', 1, vw.width * 0.8, vw.height * 0.6 - 130); await page.waitForTimeout(120);
    if (await page.evaluate(`${T}.throttle`) !== 1) fails.push('touch: a quick lift of the right thumb cuts the throttle (no grace latch)');
    await touch('.tc-right', 'pointerdown', 1, vw.width * 0.8, vw.height * 0.6); await page.waitForTimeout(150);
    if (await page.evaluate(`${T}.throttle`) !== 1) fails.push('touch: re-gripping the pedal does not keep the throttle');
    // an upright phone races on, with a reminder at the bottom that goes away by itself
    await resize({ width: vw.height, height: vw.width }); 
    const reminder = () => page.evaluate("BK.session.guides[0].active === 'turn' && !document.querySelector('.hint-card').hidden");
    const said = await page.waitForFunction("BK.session.guides[0].active === 'turn'", null, { timeout: 15000 }).then(() => true, () => false);
    if (!said || !(await reminder())) fails.push('upright phone: no reminder to turn it');
    if (await screen() || await page.evaluate('BK.session.paused')) fails.push('upright phone: the race stopped');
    const homes = await page.evaluate(() => ['.tc-knob', '.tc-foot'].map(sel => {
      const r = document.querySelector(sel).getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top > innerHeight / 2 && r.bottom <= innerHeight;
    }));
    if (!homes.every(Boolean)) fails.push('upright phone: a control stayed at its landscape thumb position');
    await shot('10c-upright');
    if (!(await page.waitForFunction("BK.session.guides[0].active !== 'turn'", null, { timeout: 15000 }).then(() => true, () => false))) fails.push('upright phone: the reminder does not go away');
    await resize(vw); await page.evaluate('BK.app.rescue(0)'); await page.waitForTimeout(2500);   // nobody steered meanwhile: off whatever it ran into
    await touch('.tc-right', 'pointerup', 1, vw.width * 0.8, vw.height * 0.6);
    await touch('.tc-right', 'pointerdown', 1, vw.width * 0.8, vw.height * 0.6);
    await page.waitForFunction('BK.race.players[0].speed > 3', null, { timeout: 8000 }).catch(() => fails.push('touch: the kart did not accelerate after rotating'));
  }
  // every kart boosts at once: flames, speed lines, and bloom all on screen, and the picture must still be there
  await page.evaluate("for (const k of BK.race.karts) k.boost('pad', 1.2, 1.3)"); await page.waitForTimeout(450);
  const bright = await luma(); await shot('10b-boost');
  if (!(bright > 0.05)) fails.push(`the picture went dark during a boost (brightness ${bright.toFixed(3)})`);
  // pause and resume
  if (mobile) await page.locator('.tc-pause').tap(); else await key('Escape');
  await page.waitForTimeout(400); await expect('pause', 'pause'); await shot('12-pause');
  if (mobile) {
    // Changing sides during a pause must release the old fingers. The preview must not drive the race.
    await page.getByRole('button', { name: 'Options', exact: true }).tap();
    // Compare on a paused race without restarting. Holding the stick against
    // the stop should produce three different drift behaviours.
    await page.getByRole('button', { name: /Advanced steering/ }).tap();
    const handling = page.locator('.screen-steering .chip');
    for (const mode of ['smooth', 'linear', 'fixed', 'instant', 'grip', 'classic']) {
      await handling.nth(['classic', 'smooth', 'linear', 'fixed', 'instant', 'grip'].indexOf(mode)).tap();
      if (!await page.evaluate(name => BK.session.touch.handling === name && BK.app.save.settings.touchHandling === name, mode))
        fails.push('touch: steering change did not reach the paused race: ' + mode);
    }
    await page.locator('.screen-steering').getByRole('button', { name: 'Done' }).tap();
    const response = await page.evaluate(async () => {
      const { TouchControls, thumbTravel } = await import('/src/ui/touch.js');
      const k = { grounded: true, hitT: 0, speed: 28, baseTop: 30, race: {}, item: 'boost' };
      const trial = (handling, travel) => {
        const t = new TouchControls(document.body, { touch: {}, motion: {}, tilt: {} }, k, { handling, autoGo: true });
        const send = (type, dx) => t.$.steerZone.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: 140 + dx, clientY: 220 }));
        send('pointerdown', 0); send('pointermove', 6); t.sync(1 / 60);
        const early = t.t.steer;
        send('pointermove', travel * thumbTravel());
        for (let i = 0; i < 20; i++) t.sync(1 / 60);
        const drift = t.t.drift;
        send('pointerup', travel * thumbTravel());
        const centered = t.t.center && !t.t.steer && !t.t.drift;
        t.dispose();
        return { early, drift, centered };
      };
      const held = BK.session._withCarry.call({ carry: [{ drift: true, item: true }] }, [{ center: true }])[0];
      return !held.drift && held.item && trial('classic', 1).early === 0 && trial('instant', 1).early > 0 && trial('instant', 1).centered &&
        trial('classic', .8).drift && !trial('smooth', .8).drift && trial('smooth', 1).drift &&
        !trial('linear', 1).drift && trial('linear', 1.3).drift && !trial('grip', 1.3).drift;
    });
    if (!response) fails.push('touch: drift thresholds or immediate release changed');
    const pedal = page.getByRole('button', { name: /Gas pedal/ });
    // Selection saves immediately. Both ways out must keep it.
    for (const [side, exit] of [['Left', 'Back'], ['Right', 'Done']]) {
      await pedal.tap();
      await page.getByRole('button', { name: side, exact: true }).tap();
      await page.locator('.screen-gasPedal').getByRole('button', { name: exit, exact: true }).tap();
      await pedal.waitFor();
      if (!(await pedal.innerText()).includes(side) || await page.evaluate(() => BK.app.save.settings.gasLeft) !== (side === 'Left'))
        fails.push(`touch: ${exit} did not keep the ${side} gas pedal`);
    }
    await pedal.tap();
    await page.getByRole('button', { name: 'Left', exact: true }).tap();
    await page.locator('.pedal-demo .tc-right .tc-knob').tap();
    if (await page.evaluate('BK.session.touch.itemT || BK.session.touch.pedal')) fails.push('touch: practice affected the paused race');
    await page.getByRole('button', { name: 'Done', exact: true }).tap();
    await page.locator('.screen-options .back').tap();
    await page.locator('.screen-pause').waitFor();
  }
  await tapOrKey('.panel.narrow .btn', 'Enter'); await page.waitForTimeout(300);
  if (mobile) {
    const cdp = await ctx.newCDPSession(page);
    for (const dx of [0, 40]) await cdp.send('Input.dispatchTouchEvent', { type: dx ? 'touchMove' : 'touchStart',
      touchPoints: [{ id: 1, x: 150, y: 250 }, { id: 2, x: 640 + dx, y: 250 }] });
    await page.waitForFunction('BK.app.input.touch.throttle && BK.app.input.touch.steer > 0.3', null, { timeout: 2000 })
      .catch(() => fails.push('touch: left gas and right steering did not work together after resume'));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await cdp.detach();
  }
  if (await screen()) fails.push('pause menu did not close on Resume');
  // let an AI driver finish a shortened race for us
  await page.evaluate(`(async () => { const { AIDriver } = await import('./src/race/ai.js'); const { makeRng } = await import('./src/core/util.js'); const s = BK.session; s.race.laps = 1; s.autopilots = s.race.players.map(k => new AIDriver(k, 'hard', makeRng(5))); })()`);
  // A Quick Race ends on one screen (#243). The podium, standings and actions fit together.
  await page.waitForFunction('BK.app.menus.screen?.spec.name === "results"', null, { timeout: CI ? 300000 : 120000 });
  await page.waitForTimeout(1500); await shot('13-results');
  const midRace = await page.evaluate('window.__midRace');
  if (!midRace) fails.push('the race ended without the mid-race shader watch reporting');
  else if (midRace.length) fails.push(`${midRace.length} shader(s) compiled mid-race (${midRace.join(', ')}): each one stalls the frame that first draws it. See "Staying smooth" in docs/track-authoring.md`);
  const finish = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.screen-results .res-row')];
    const karts = [...document.querySelectorAll('.finish-karts img')];
    const actions = [...document.querySelectorAll('.screen-results .foot .btn:not([hidden])')];
    const inView = element => {
      const r = element.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
    };
    const mine = rows.findIndex(r => r.classList.contains('me'));
    const podium = mine < 3 && !rows[mine]?.classList.contains('dnf');
    return rows.length && actions.length && mine >= 0 && [...rows, ...actions, ...karts].every(inView) &&
      karts.length === (podium ? rows.slice(0, 3).filter(r => !r.classList.contains('dnf')).length : 1) &&
      karts.every(img => img.naturalWidth);
  });
  if (!finish) fails.push('quick race finish: missing podium art, standings, or an action outside the screen');
  await page.click('.finish-stats');
  await page.click('.finish-detail .btn');
  if (await page.$('.finish-detail')) fails.push('race stats did not return to results');
  const res = await page.evaluate('[...document.querySelectorAll(".screen-results .res-row")].map(r => r.textContent.trim().replace(/\\s+/g, " ")).join(" | ")');
  console.log('results:', res);
  // An uneventful finish may have only a photograph. When there is a reel,
  // it must play from the finished scene and give control back on dismissal.
  if (await page.evaluate(() => BK.app.menus.screen.spec.params.reel?.playable)) {
    // The room can change its lineup before anybody watches the last race.
    const picker = page.locator('.screen-results [data-command="racers"]');
    if (await picker.count()) {
      await picker.click();
      await page.locator('.r-go').click();
      await page.waitForSelector('.screen-results');
    }
    const reel = page.locator('.screen-results .highlights');
    if (mobile) await reel.tap(); else await reel.click();
    await page.waitForSelector('.finish-reel canvas');
    await page.waitForFunction(() => document.querySelector('.finish-reel canvas')?.getContext('2d').getImageData(50, 50, 1, 1).data[3]);
    if (mobile) await page.tap('.finish-reel .btn:first-child'); else await page.keyboard.press('Escape');
    if (await page.$('.finish-reel, .screen-results[inert]')) fails.push('closing highlights did not return to the result');
  }
  // Share without the race server (this bot serves plain files): the phone way, a stand-in share sheet takes the
  // picture alone. Then the computer way: with no share sheet, the picture is saved and the button says so.
  // (Headless Chrome's real share sheet never answers.) The link way needs the race server: server/tests ShareTests covers its side.
  {
    const share = await page.$('.screen-results .foot .btn.share');
    if (!share) fails.push('results: no Share button');
    else {
      await page.waitForTimeout(1500);                                   // the card is drawn while the screen opens
      await page.evaluate(() => { navigator.canShare = d => !!d?.files?.length; navigator.share = async d => { window.__shared = { name: d.files[0].name, size: d.files[0].size, type: d.files[0].type, text: d.text, url: d.url }; }; });
      await share.click(); await page.waitForTimeout(600);
      const shared = await page.evaluate(() => window.__shared || null);
      if (!shared || shared.type !== 'image/jpeg' || shared.size < 20000 || shared.text || shared.url) fails.push(`results: the share sheet got ${JSON.stringify(shared)}`);
      else console.log(`share sheet: ${shared.name}, ${Math.round(shared.size / 1024)} KB, the picture alone`);
      await page.evaluate(() => { navigator.canShare = undefined; navigator.share = undefined; });
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), share.click()]);
      if (!download) fails.push('results: Share did not produce a picture');
      else if (!/^billionaire-kart-.+\.jpg$/.test(download.suggestedFilename())) fails.push(`results: share picture named ${download.suggestedFilename()}`);
      else await download.saveAs(join(out, '14-share-card.jpg'));
      await page.waitForTimeout(300);
      const label = await page.evaluate(() => document.querySelector('.screen-results .foot .btn.share .btn-label')?.textContent);
      if (!['Link copied', 'Picture saved'].includes(label)) fails.push(`results: Share button reads "${label}" after sharing`);
    }
  }

  if (opt.gp) {
    // a whole Grand Prix on autopilot with one-lap races, through to the podium
    const autopilot = `(async () => { const { AIDriver } = await import('./src/race/ai.js'); const { makeRng } = await import('./src/core/util.js'); const s = BK.session; s.skipIntro(); s.race.laps = 1; s.autopilots = s.race.players.map(k => new AIDriver(k, 'hard', makeRng(5))); })()`;
    await page.evaluate(`BK.app.quitToMenu()`); await page.waitForFunction('BK.app.menus.screen?.spec.name === "main"', null, { timeout: 15000 }); await page.waitForTimeout(600);
    await page.locator('.main-nav .c1').click();
    await page.waitForTimeout(700); await expect('cups', 'grand prix cups'); await shot('20-cups');
    const enabledCups = page.locator('.card.cup:enabled');
    const card = typeof opt.gp === 'string'
      ? enabledCups.filter({ has: page.getByRole('heading', { name: opt.gp, exact: true }) })
      : enabledCups.first();
    const listed = await card.locator('li').allTextContents();
    if (listed.length !== 4) throw new Error('Expected four races on the selected cup card');
    if (mobile) await card.tap(); else await card.click();
    await page.locator('.r-go').click();
    await page.locator('.engine-picker [data-cc="150"]').click();
    await page.locator('.engine-picker [data-lv="easy"]').click();
    await page.locator('.engine-actions .go').click();
    for (let r = 0; r < listed.length; r++) {
      await page.waitForFunction(`BK.race && !BK.app.attract && BK.app.gp && BK.app.gp.index === ${r} && BK.session.phase`, null, { timeout: 30000 });
      await page.waitForFunction(name => BK.session?.def.name === name && BK.app.audio.musicId === (BK.session.def.music || BK.session.def.id), listed[r], { timeout: 15000 });
      console.log('cup race', r + 1, listed[r]);
      await page.waitForTimeout(500); await page.evaluate(autopilot);
      await page.waitForFunction('BK.app.menus.screen?.spec.name === "results"', null, { timeout: 150000 });
      await page.waitForTimeout(900); await shot(`21-gp-results-${r + 1}`);
      await key('Enter', 600);
    }
    await page.waitForFunction('BK.app.menus.screen?.spec.name === "cupResults"', null, { timeout: 30000 }).catch(() => fails.push('no cup results screen after the last race'));
    await page.waitForTimeout(2500); await expect('cupResults', 'final cup standings'); await shot('22-podium');
    console.log('cup totals:', await page.evaluate('JSON.stringify(BK.app.gp.totals)'));
    // the podium screen offers a way back in, not just a way out (#146): the default button runs the same cup again from race 1
    const exits = await page.evaluate(`[...document.querySelectorAll('.screen-cupResults .foot .btn .btn-label')].map(e => e.textContent)`);
    if (JSON.stringify(exits.filter(label => label !== 'Copy picture')) !== JSON.stringify(['Replay cup', 'Share', 'Change racer', 'Main menu'])) fails.push(`cup results exits: ${exits.join(' / ')}`);
    await key('Enter', 1200);
    await page.waitForFunction('BK.app.gp && BK.app.gp.index === 0 && BK.session && !BK.app.menus.screen', null, { timeout: 30000 }).catch(() => fails.push('Race this cup again did not start a fresh cup'));
    const fresh = await page.evaluate('JSON.stringify(BK.app.gp.totals)');
    if (Object.values(JSON.parse(fresh)).some(v => v !== 0)) fails.push(`cup restart kept the old standings: ${fresh}`);
    console.log('cup restarted, totals:', fresh);
  }
  if (mobile && !opt.gp) {
    // every menu screen with the phone upright: nothing may spill off the sides, and nothing may be left unrendered
    await page.evaluate('BK.app.quitToMenu()'); await page.waitForFunction('BK.app.menus.screen?.spec.name === "main"', null, { timeout: 15000 });
    await resize({ width: 390, height: 844 }); await page.waitForTimeout(800);
    const flow = "BK.app.flow = { mode: 'vs', privatePlay: true, players: 1, devices: ['any'], racers: ['zuck'], cc: 100, level: 'normal' };";
    for (const [name, open] of [['main', "BK.app.menus.reset('main')"], ['privateRoom', "BK.app.menus.open('privateRoom')"], ['racers', "BK.app.menus.open('racers', { player: 0 })"], ['setup', "BK.app.menus.open('setup')"], ['cups', "BK.app.menus.open('cups')"], ['tracks', "BK.app.menus.open('tracks')"], ['options', "BK.app.menus.open('options')"], ['howto', "BK.app.menus.open('howto')"], ['items', "BK.app.menus.open('items')"], ['records', "BK.app.menus.open('records')"]]) {
      await page.evaluate(`${flow} BK.app.menus.reset('main'); ${open}`);
      // Remounting the current menu skips the wipe, but its fade and staggered logo still play.
      await page.waitForFunction(expected => {
        const menu = BK.app.menus.screen;
        return menu?.spec.name === expected && !BK.app.wipe.active &&
          !menu.el.getAnimations({ subtree: true }).some(a => a.playState === 'running' && Number.isFinite(a.effect.getComputedTiming().endTime));
      }, name);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const bad = await page.evaluate(() => { const e = document.querySelector('.menu-screen'), w = innerWidth; if (!e) return 'no screen'; const wide = [...e.querySelectorAll('*')].filter(n => n.offsetParent && (n.getBoundingClientRect().right > w + 2 || n.getBoundingClientRect().left < -2)).length; return (/\[object |undefined|NaN/.test(e.textContent) ? 'unrendered value in the text; ' : '') + (wide ? `${wide} elements reach past the sides; ` : '') + (e.scrollWidth > e.clientWidth + 2 ? 'scrolls sideways' : ''); });
      if (bad) fails.push(`upright phone, screen "${name}": ${bad}`);
      const split = await brokenWords(); if (split.length) fails.push(`upright phone, screen "${name}": words broken across lines: ${split.join(', ')}`);
      await shot('30-upright-' + name);
    }
  }
  // Controller discovery must keep the second player's labels after the button is released.
  await page.evaluate(() => {
    const { input, menus } = BK.app;
    const pads = ['DualSense Wireless Controller', 'Xbox Wireless Controller'].map((id, index) => ({
      id, index, connected: true, axes: [0, 0],
      buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })),
    }));
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
    menus.reset('pad');
    const sample = (i, n, down) => {
      pads[i].buttons[n] = { pressed: down, value: Number(down) };
      input.poll(1 / 60);
    };
    const expectPad = (triggerName, text, row) => {
      const caption = document.querySelector('.pad-readout').textContent;
      const trigger = document.querySelector('[data-txt="7"]').textContent;
      const highlighted = [...document.querySelectorAll('.pad-row.hit .pad-label')].map(el => el.textContent);
      if (caption !== text || trigger !== triggerName || !highlighted.includes(row)) {
        throw new Error('Controller discovery: ' + JSON.stringify({ caption, trigger, highlighted }));
      }
    };
    sample(1, 7, true);
    sample(1, 7, false);
    expectPad('RT', 'RT — Accelerate', 'Accelerate');
    sample(0, 6, true);
    sample(0, 6, false);
    expectPad('R2', 'L2 — Brake / reverse', 'Brake / reverse');
    pads[0].connected = false;
    input.poll(1 / 60);
    if (document.querySelector('[data-txt="7"]').textContent !== 'RT') throw new Error('Disconnected pad still owns the diagram');
    document.querySelectorAll('.pad-row')[2].click();
    sample(1, 7, true);
    sample(1, 7, false);
    sample(1, 7, true);
    expectPad('RT', 'RT — Drift & hop', 'Drift & hop');
    if (document.querySelector('.pad-row.hit .pad-label').textContent === 'Accelerate') throw new Error('Reassigned pedal still shows gas');
  });
  await page.waitForFunction(() => !BK.app.wipe.active);
  await shot('40-controller-trigger');
} catch (e) { fails.push('aborted: ' + e.message); await shot('99-failure').catch(() => {}); }
await browser.close(); server.close();
const realErrors = [...new Set(errors)].filter(e => !/favicon/.test(e));
console.log(`screenshots in ${out}`);
if (realErrors.length) console.log('PAGE ERRORS:\n' + realErrors.slice(0, 12).join('\n'));
if (fails.length) console.log('FAILED:\n' + fails.join('\n'));
if (!realErrors.length && !fails.length) console.log('bot: ok');
process.exit(realErrors.length || fails.length ? 1 : 0);
