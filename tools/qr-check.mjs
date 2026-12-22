#!/usr/bin/env node
/* Real join menu, video, canvas, worker and decoder. Only the camera, host app and
   destination are stand-ins. Run with --shots <dir> for the three screen sizes. */
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { launchBrowser } from './browser.mjs';
import { takeSlot } from './slot.mjs';

await takeSlot('QR scanner');
const option = name => process.argv.includes(name) && process.argv[process.argv.indexOf(name) + 1];
const root = resolve(option('--root') || '.'), shots = option('--shots');
if (shots) await mkdir(shots, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/healthz' || path.startsWith('/api/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, protocol: 1, minProtocol: 1 }));
    }
    if (path === '/favicon.ico') { res.writeHead(204); return res.end(); }
    const file = join(root, path === '/' ? 'index.html' : path);
    if (!file.startsWith(root + '/')) throw Error();
    const bytes = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' });
    res.end(bytes);
  } catch { console.error('missing:', req.url); res.writeHead(404); res.end(); }
});
let browser;
try {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  // Software rendering of the background race can starve the mock camera.
  // Keep the actual video, 2D QR canvas and decoder running in every case.
  browser = await launchBrowser({ draw: !!shots });
  const problems = [];
  for (const [form, width, height] of [['phone', 402, 874], ['tablet', 1024, 768], ['desktop', 1366, 768], ['browser', 1366, 768]]) {
    const touch = form === 'phone' || form === 'tablet';
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, serviceWorkers: 'block' });
    page.on('pageerror', e => problems.push(e.message));
    page.on('console', e => { if (e.type() === 'error') problems.push(e.text()); });
    await page.addInitScript(form => {
      if (form === 'browser') {
        window.statusCamera = Object.assign(new EventTarget(), { state: 'denied' });
        navigator.permissions.query = async ({ name }) => {
          if (name !== 'camera') throw new TypeError();
          return statusCamera;
        };
        return;
      }
      window.access = 'denied'; window.opens = 0;
      window.BKShell = {
        v: 1, mode: 'bundled', liveOrigin: location.origin, form, platform: form === 'desktop' ? 'desktop' : form === 'tablet' ? 'android' : 'ios',
        os: form === 'desktop' ? 'windows' : form === 'tablet' ? 'android' : 'ios',
        caps: ['cameraAccess', ...(form === 'desktop' ? [] : ['qrPhoto']), ...(form === 'tablet' ? ['qrSystem'] : [])],
        listen(fn) { window.reply = fn; window.deliver = (ev, reason) => fn({ ev, data: { reason } }); },
        post(text) {
          const m = JSON.parse(text);
          if (m.cmd === 'app.state') window.state = m.args;
          if (m.cmd.startsWith('qr.')) {
            if (state.screen !== 'onlineJoin' || state.scanning || Object.keys(m.args).length || window.picker) console.error('bad QR request');
            window.picker = { cmd: m.cmd, finish(value) { window.picker = null; reply({ re: m.id, ok: true, value }); } };
            return;
          }
          if (!m.cmd.startsWith('camera.')) return;
          if (state.screen !== 'onlineJoin' || state.scanning || Object.keys(m.args).length) console.error('bad camera request');
          if (m.cmd === 'camera.status') {
            const send = () => reply({ re: m.id, ok: true, value: { state: access, scanner: !!window.google } });
            if (window.defer) window.late = send; else send();
          } else if (m.cmd === 'camera.openSettings') {
            opens++; reply({ re: m.id, ok: !window.refuseOpen });
          }
        },
      };
    }, form);
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    if (form === 'browser') {
      await page.waitForFunction(() => !!window.BK?.app?.menus?.screen, null, { timeout: 60000 });
      await page.waitForTimeout(600);
      await page.keyboard.press('Enter');
    }
    await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'main', null, { timeout: 60000 });
    await page.locator('#boot').waitFor({ state: 'detached', timeout: 30000 });
    await page.evaluate(install);
    if (!option('--before') && form !== 'browser') await checkInvitation(page, touch);
    await page.evaluate(() => mount({}));
    await page.waitForFunction(() => !BK.app.wipe?.active);
    const button = page.locator('.ol-scan-btn');
    const press = () => touch ? button.tap() : button.click();
    if (form === 'browser' && option('--before')) { await page.close(); continue; }
    if (!option('--before')) {
      await page.keyboard.type('bc');
      await press();
      await page.evaluate(() => pending.shift().reject(new DOMException('blocked', 'NotAllowedError')));
      const settings = page.locator('.ol-camera-settings');
      if (process.argv.includes('--old-help')) {
        await page.waitForTimeout(300);
        if (shots) await page.screenshot({ path: join(shots, form + '-denied.png') });
        await page.close(); continue;
      }
      const keypadFits = () => page.evaluate(() => {
        const keys = document.querySelector('.ol-keys').getBoundingClientRect();
        return keys.top >= 0 && keys.bottom <= innerHeight && keys.left >= 0 && keys.right <= innerWidth;
      });
      if (form === 'browser') {
        await page.waitForFunction(() => !scanning() && document.querySelector('.ol-err').textContent.includes('address bar'));
        if (shots) await page.screenshot({ path: join(shots, 'browser-denied.png') });
        assert.equal(await settings.count(), 0);
        await checkFiles(page);
        assert.ok(await keypadFits(), form);
        await page.evaluate(() => {
          statusCamera.state = 'granted';
          statusCamera.dispatchEvent(new Event('change'));
        });
        await page.waitForSelector('.ol-err.ok');
        assert.equal(await page.evaluate(() => !pending.length && !scanning()), true);
        await press();
        await page.evaluate(() => feed());
        await page.waitForFunction(() => video().videoWidth);
        await page.evaluate(() => {
          statusCamera.state = 'denied';
          statusCamera.dispatchEvent(new Event('change'));
        });
        await page.waitForFunction(() => released() && !scanning());
        assert.equal(await page.evaluate(() => !pending.length), true);
        await page.keyboard.type('df');
        assert.equal(await page.evaluate(() => taken.shift()), 'join BCDF');
        console.log('ok browser denial, restored access, mid-scan revocation, and typing');
        await page.close(); continue;
      }
      await settings.waitFor({ timeout: 5000 });
      assert.ok(!(await page.locator('.ol-err').textContent()).includes('\n'), 'English permission help needs no second path');
      assert.equal(await page.getByRole('button', { name: 'Scan a QR code' }).count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Open Settings' }).count(), 1);
      assert.equal(await page.evaluate(() => !scanning() && released() && !opens && !pending.length), true);
      if (shots) await page.screenshot({ path: join(shots, form + '-denied.png') });
      assert.ok(await keypadFits(), form);
      await checkActions(page);
      if (shots && form === 'phone') {
        for (const [w, h] of [[320, 568], [768, 1024], [874, 402], [402, 874]]) {
          await page.setViewportSize({ width: w, height: h });
          await page.waitForTimeout(300);
          await page.screenshot({ path: join(shots, 'denied-' + w + '.png') });
          await checkActions(page);
        }
      }
      if (touch) {
        await page.locator('.ol-photo-btn').tap();
        await page.evaluate(() => {
          if (picker.cmd !== 'qr.photo') throw Error('not the photo picker');
          picker.finish({ cancelled: true });
        });
        assert.equal(await page.locator('.ol-boxes').textContent(), 'BC');
        assert.equal(await settings.count(), 1);
      }
      if (touch) await settings.tap(); else await settings.click();
      await page.evaluate(() => { deliver('app.pause', 'background'); deliver('app.resume', 'background'); });
      assert.equal(await settings.count(), 1);
      assert.equal(await page.evaluate(() => opens === 1 && !pending.length && !scanning()), true);
      if (shots && form === 'phone') await page.screenshot({ path: join(shots, 'still-denied.png') });
      await page.evaluate(() => {
        deliver('app.pause', 'background'); window.access = 'granted'; deliver('app.resume', 'background');
      });
      await settings.waitFor({ state: 'detached', timeout: 5000 });
      assert.equal(await page.getByRole('button', { name: 'Scan a QR code' }).count(), 1);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      assert.equal(await page.evaluate(() => opens === 1 && !pending.length && !scanning() && document.querySelector('.ol-boxes').textContent === 'BC'), true);
      if (shots) await page.screenshot({ path: join(shots, form + '-returned.png') });
      await press();
      await page.evaluate(() => feed(location.origin + '/r/BCDF'));
      await page.waitForFunction(() => taken.length > 0);
      assert.equal(await page.evaluate(() => released() && taken.shift()), 'join BCDF');
      await page.evaluate(() => mount({}));
    }
    if (process.argv.includes('--help-only')) { await page.close(); continue; }
    await press();
    await page.evaluate(() => window.feed('', true));
    if (option('--before')) {
      await page.waitForTimeout(7000);
      if (shots) await page.screenshot({ path: join(shots, form + '-before.png') });
    } else {
      await page.waitForFunction(() => pending.length === 1, null, { timeout: 8000 });
      await page.evaluate(() => feed('', true));
      await page.waitForFunction(() => !scanning(), null, { timeout: 8000 });
      assert.equal(await page.evaluate(() => released() && state.scanning === false), true);
      if (shots) await page.screenshot({ path: join(shots, form + '-after.png') });
      await press();
      await page.evaluate(() => feed(location.origin + '/r/BCDF?screen=04AC13BD02&hl=zh-Hant&i=abcdefghij'));
      await page.waitForFunction(() => taken.length > 0);
      assert.equal(await page.evaluate(() => released() && taken.shift()), 'join BCDF 04AC13BD02');
      if (form === 'phone') {
        await page.evaluate(photoCases);
        await page.evaluate(edgeCases);
      } else if (form === 'tablet') {
        if (shots) {
          await page.setViewportSize({ width: 360, height: 760 });
          await page.evaluate(async () => {
            window.google = true; window.access = 'prompt';
            await mount({ code: 'BC' }); press();
            pending.shift().reject(new DOMException('blocked', 'NotAllowedError'));
          });
          await page.waitForTimeout(350);
          await page.screenshot({ path: join(shots, 'google.png') });
          await page.setViewportSize({ width, height });
        }
        await page.evaluate(systemScanner);
        await checkArabicRecovery(page);
      }
      else {
        await press();
        await page.keyboard.type('ghjk');
        assert.equal(await page.evaluate(() => !scanning() && taken.shift()), 'join GHJK');
      }
      console.log('ok', form, 'recovery, retry, routing, and invitation dismissal');
    }
    await page.close();
  }
  assert.deepEqual(problems, []);
} finally { await browser?.close(); server.close(); }

async function checkArabicRecovery(page) {
  // The app can be in Arabic while the device's Settings app is in English.
  await page.route('**/i18n/packs/ar.json', r => r.fulfill({ path: resolve('i18n/locales/ar/rooms.json') }));
  await page.evaluate(() => localStorage.setItem('bk-language', 'ar'));
  await page.reload();
  await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'main' && !document.getElementById('boot'));
  await page.evaluate(install);
  await page.evaluate(async () => {
    await mount({}); press();
    pending.shift().reject(new DOMException('blocked', 'NotAllowedError'));
  });
  await page.locator('.ol-camera-settings').waitFor();
  const [local, path] = (await page.locator('.ol-err').textContent()).split('\n');
  assert.match(local, /\p{Script=Arabic}/u);
  assert.match(path, /^\u2066Permissions\s*→\s*Camera\u2069$/);
  for (const [width, height] of [[320, 568], [568, 320]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => !BK.app.wipe.active);
    await page.waitForTimeout(300);
    assert.ok(await page.locator('.ol-err, .ol-key, .ol-qr-actions .btn').evaluateAll(nodes =>
      nodes.every(el => {
        const b = el.getBoundingClientRect();
        return b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1;
      })), 'manual recovery fits at ' + width);
    for (const letter of width === 320 ? 'BC' : 'DF') await page.getByRole('button', { name: letter, exact: true }).tap();
    if (width === 320) {
      const shown = await page.locator('.ol-box').evaluateAll(boxes => boxes.sort((a, b) => a.offsetLeft - b.offsetLeft).map(b => b.textContent));
      assert.deepEqual(shown, ['B', 'C', '', '']);
    }
  }
  assert.equal(await page.evaluate(() => released() && !pending.length && taken.shift()), 'join BCDF');
  await page.evaluate(async () => {
    window.access = 'prompt';
    await mount({}); press();
    pending.shift().reject(new DOMException('blocked', 'NotAllowedError'));
  });
  await page.waitForFunction(() => !scanning() && !document.querySelector('.ol-scan-btn').disabled);
  assert.ok(!(await page.locator('.ol-err').textContent()).includes('\n'), 'retry instruction has no Settings controls');
}

async function checkInvitation(page, touch) {
  await page.evaluate(() => {
    const o = BK.app.online;
    o.me = { id: 'host' };
    o.room = { public: true, code: 'FJNR', phase: 'lobby', rules: { cc: 150 }, members: [{ id: o.you, connected: true }] };
    o.show('onlinePublic');
  });
  await checkZoom(page, touch, '.ol-qr');
  await page.evaluate(async () => {
    const a = BK.app, { Phones } = await import('/src/pad/screen.js');
    a.online.room = null; a.online.me = null;
    const phones = new Phones(a);
    phones.code = 'FJNR'; phones.link = 'on';
    const open = a.openPhones;
    a.openPhones = async () => a.input.phones = phones;
    a.menus.reset('pair');
    a.openPhones = open;
  });
  await checkZoom(page, touch, '.pj-qr');
}

async function checkZoom(page, touch, selector) {
  await page.waitForFunction(s => !BK.app.wipe.active && document.querySelector(s + ' svg'), selector);
  const qr = page.locator(selector), big = page.locator('.qr-big');
  const { width, height } = page.viewportSize();
  const title = page.locator('.menu-head h1');
  const heading = await title.boundingBox();
  // The heading stays visible, but even a tap there should only dismiss the code.
  for (const [x, y] of [[heading.x + 5, heading.y + 5], [5, 5], [width - 5, height - 5], [width / 2, height / 2]]) {
    if (touch) await qr.tap(); else await qr.click();
    assert.deepEqual(await big.boundingBox(), { x: 0, y: 0, width, height });
    const frame = await big.locator('.qr-big-img').boundingBox();
    assert.ok(Math.abs(frame.width - frame.height) < 1, 'square invitation frame');
    assert.ok(await title.isVisible() && heading.y + heading.height < frame.y, 'room title above the code');
    if (touch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
    await big.waitFor({ state: 'hidden' });
    assert.ok(await qr.evaluate(el => BK.app.menus.focusEl === el));
  }
}

async function install() {
  const A = BK.app, M = A.menus, { Online } = await import('/src/ui/online.js');
  const { encode } = await import('/vendor/uqr/uqr.js');
  const pending = [], streams = [], taken = [], workers = new Set();
  const video = () => document.querySelector('.ol-scan video');
  const scanning = () => !document.querySelector('.ol-scan').hidden;
  const released = () => !workers.size && streams.every(s => !s.active) && !video()?.srcObject;
  const press = () => document.querySelector('.ol-scan-btn').click();
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args); workers.add(this);
      this.addEventListener('message', e => { if (e.data?.reason) window.lastPhoto = e.data; });
    }
    terminate() { workers.delete(this); super.terminate(); }
    postMessage(...args) { if (!window.hang) super.postMessage(...args); }
  };
  const media = navigator.mediaDevices;
  media.enumerateDevices = async () => window.BKShell || !window.statusCamera ? [{ kind: 'videoinput' }] : [];
  media.getUserMedia = options => new Promise((resolve, reject) => {
    if (options.audio !== false || !options.video) throw Error('video only');
    pending.push({ resolve, reject });
  });
  function feed(text = '', muted = false, request = pending.shift()) {
    const c = document.createElement('canvas'); c.width = 720; c.height = 1280;
    const ctx = c.getContext('2d'), s = c.captureStream(12), [track] = s.getVideoTracks();
    streams.push(s);
    if (muted) Object.defineProperty(track, 'muted', { get: () => true });
    const qr = text && encode(text, { ecc: 'M', border: 4 });
    let i = 0;
    function draw() {
      if (!s.active) return;
      ctx.fillStyle = muted || window.black ? 'black' : i++ % 2 ? '#eeeeee' : '#ffffff';
      ctx.fillRect(0, 0, 720, 1280);
      if (qr) {
        const k = Math.floor((i % 12 < 6 ? 438 : 372) / qr.size);
        ctx.fillStyle = '#12142b';
        qr.data.forEach((row, y) => row.forEach((v, x) => {
          if (v) ctx.fillRect(360 + k * (x - qr.size / 2), 640 + k * (y - qr.size / 2), k, k);
        }));
      }
      setTimeout(draw, 100);
    }
    draw(); request.resolve(s);
    return s;
  }
  const O = A.online = new Online(A);
  await O.css;
  O.preview = (c, hint) => taken.push('join ' + c + (hint ? ' ' + hint : ''));
  O.watch = c => taken.push('watch ' + c);
  const mount = async params => { M.reset('onlineJoin', params); await new Promise(r => setTimeout(r, 100)); };
  Object.assign(window, { pending, streams, taken, video, scanning, released, press, feed, mount });
}

async function edgeCases() {
  const check = (ok, label) => { if (!ok) throw Error(label); };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const until = async (fn, label) => {
    for (let i = 0; i < 120; i++) { if (fn()) return; await wait(50); }
    throw Error(label);
  };
  const A = BK.app, original = A.openPad;
  A.openPad = c => { taken.push('pad ' + c); return true; };
  for (const [params, url, result] of [[{ watch: true }, '/r/GHJK', 'watch GHJK'], [{ controller: true }, '/pad/#LMNP', 'pad LMNP']]) {
    await mount(params); press(); feed(location.origin + url);
    await until(() => taken.length, url);
    check(taken.shift() === result && released(), result);
  }
  await mount({ scan: true });
  const late = pending.shift();
  press(); press();
  const old = pending.shift();
  press(); press();
  const current = feed();
  await until(() => video().videoWidth, 'play');
  const stale = feed('', false, late);
  old.reject(new DOMException('denied', 'NotAllowedError'));
  await wait(200);
  check(!stale.active && current.active && video().srcObject === current, 'stale permission');
  press(); check(released(), 'cancel');
  press(); pending.shift().reject(new DOMException('denied', 'NotAllowedError')); await wait(100);
  check(!scanning() && !pending.length && released(), 'denied');
  const settings = () => document.querySelector('.ol-camera-settings');
  const deny = () => pending.shift().reject(new DOMException('denied', 'NotAllowedError'));
  window.access = 'granted'; window.black = true;
  press(); feed();
  await until(() => !scanning(), 'black preview despite authorization');
  window.black = false;
  check(released() && !pending.length && !settings() && !document.querySelector('.ol-photo-btn').hidden,
    'black preview should offer a photo without starting another capture');
  window.access = 'restricted';
  press(); deny(); await wait(100);
  check(!settings() && !scanning(), 'restricted');
  window.access = 'denied';
  press(); deliver('app.pause', 'background'); deliver('app.resume', 'background');
  check(pending.length === 1, 'pending prompt on return');
  deny(); await until(settings, 'settings');
  window.refuseOpen = true;
  settings().click(); await until(() => !settings(), 'manual fallback');
  check(!pending.length && !scanning(), 'no automatic retry');
  window.defer = true; press(); deny(); await until(() => window.late, 'pending status');
  document.querySelector('.ol-key').click(); window.late(); await wait(100);
  check(!settings() && !document.querySelector('.ol-err').textContent, 'late Settings advice after typing');
  window.defer = false; window.access = 'granted';
  press(); deliver('app.pause', 'inactive'); feed(); deliver('app.resume', 'inactive');
  await until(() => video().videoWidth, 'permission sheet');
  check(!pending.length, 'single prompt');
  deliver('app.pause', 'inactive'); deliver('app.pause', 'background');
  check(released(), 'background cleanup');
  deliver('app.resume', 'background');
  check(!pending.length, 'still inactive');
  deliver('app.resume', 'inactive');
  const track = feed().getVideoTracks()[0];
  await until(() => video().videoWidth, 'resumed');
  track.stop(); track.dispatchEvent(new Event('ended'));
  await until(() => pending.length, 'retry ended');
  feed(location.origin + '/pad/#LMNP');
  await until(() => taken.length, 'controller QR from general join');
  check(taken.shift() === 'pad LMNP' && released(), 'controller code goes directly to the pad');
  A.openPad = original;
  window.hang = true; press(); feed();
  await until(() => !scanning(), 'silent worker');
  window.hang = false;
  check(released(), 'worker cleanup');
  const originalPlay = video().play;
  video().play = () => Promise.reject(new DOMException('playback failed', 'NotAllowedError'));
  press(); feed(); await until(() => pending.length, 'rejected playback');
  feed(); await until(() => !scanning(), 'playback retry');
  video().play = originalPlay;
  check(released(), 'playback cleanup');
  press(); const after = pending.shift();
  A.menus.close(); feed('', false, after); await wait(100);
  check(released() && (!window.state || state.scanning === false), 'late answer after close');
  await mount({}); press(); feed();
  await until(() => video().videoWidth, 'open before pad');
  A.openPad('LMNP');
  check(released() && !scanning(), 'controller link hides scanner');
}

async function checkActions(page) {
  const layout = await page.evaluate(() => {
    const screen = document.querySelector('.screen-onlineJoin');
    const rect = q => screen.querySelector(q).getBoundingClientRect();
    const keys = rect('.ol-keys'), msg = rect('.ol-err'), actions = rect('.ol-qr-actions');
    return {
      fits: screen.scrollHeight <= screen.clientHeight + 1 && actions.left >= 0 && actions.right <= innerWidth,
      adjacent: innerWidth > innerHeight ? msg.bottom <= keys.top : keys.bottom <= msg.top && msg.bottom <= actions.top,
    };
  });
  assert.deepEqual(layout, { fits: true, adjacent: true }, JSON.stringify(page.viewportSize()));
}

async function checkFiles(page) {
  const image = await page.evaluate(async () => {
    const { encode } = await import('/vendor/uqr/uqr.js');
    const c = document.createElement('canvas'); c.width = 1024; c.height = 2160;
    const g = c.getContext('2d');
    const draw = (url, y) => {
      const qr = encode(url, { ecc: 'M', border: 4 });
      g.fillStyle = '#12142b';
      qr.data.forEach((row, i) => row.forEach((v, j) => { if (v) g.fillRect(30 + j * 9, y + i * 9, 9, 9); }));
    };
    const save = () => c.toDataURL().split(',')[1];
    draw(location.origin + '/r/BCDF?screen=TV', 60);
    const single = save();
    draw(location.origin + '/r/GHJK', 1560);
    return { single, both: save() };
  });
  const photo = page.locator('.ol-photo-btn');
  const choose = async base64 => {
    const chooser = page.waitForEvent('filechooser');
    await photo.click();
    await (await chooser).setFiles({ name: 'invite.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') });
  };
  // A browser that never sends a cancel event must still allow another choice.
  await Promise.all([page.waitForEvent('filechooser'), photo.click()]);
  await choose(image.both);
  assert.equal(await page.locator('input[type=file]').count(), 0);
  await page.waitForFunction(() => window.lastPhoto?.reason === 'multiple');
  assert.ok(await page.evaluate(() => !taken.length && !pending.length && released()));
  await choose(image.single);
  await page.waitForFunction(() => taken.length);
  assert.equal(await page.evaluate(() => taken.shift()), 'join BCDF TV');
  await page.evaluate(async () => { await mount({ code: 'BC' }); press(); pending.shift().reject(new DOMException('', 'NotAllowedError')); });
  await photo.waitFor();
}

async function photoCases() {
  const check = (ok, why) => { if (!ok) throw Error(why); };
  const wait = () => new Promise(r => setTimeout(r, 100));
  const open = async params => {
    window.access = 'denied';
    await mount({ code: 'BC', ...params }); press();
    pending.shift().reject(new DOMException('blocked', 'NotAllowedError')); await wait();
    document.querySelector('.ol-photo-btn').click();
    check(picker?.cmd === 'qr.photo' && !pending.length && released(), 'photo with camera off');
  };
  await open({});
  window.access = 'granted';
  deliver('app.resume', 'background'); await wait();
  picker.finish({ cancelled: true }); await wait();
  check(!pending.length && !window.picker && !document.querySelector('.ol-camera-settings') &&
    document.querySelector('.ol-err.ok') && document.querySelector('.ol-photo-btn').hidden, 'grant during picker');
  await open({ watch: true });
  for (const text of ['https://example.org/r/BCDF', location.origin + '/pad/?room=BCDF#LMNP', location.origin + '/pad/#LMNP']) {
    picker.finish({ text }); await wait();
    check(!taken.length && !pending.length && document.querySelector('.ol-boxes').textContent === 'BC', 'unexpected photo destination');
    document.querySelector('.ol-photo-btn').click();
  }
  picker.finish({ text: location.origin + '/r/GHJK' }); await wait();
  check(taken.shift() === 'watch GHJK', 'watch from photo');
  await open({});
  document.querySelector('.ol-key').click();
  picker.finish({ text: location.origin + '/r/GHJK' }); await wait();
  check(!taken.length && document.querySelector('.ol-boxes').textContent === 'BCB', 'late photo after typing');
  await open({});
  await mount({}); picker.finish({ text: 'GHJK' }); await wait();
  check(!taken.length && !pending.length, 'late photo after navigation');
  const app = BK.app, original = app.openPad;
  app.openPad = code => { taken.push('pad ' + code); return true; };
  await open({ controller: true });
  picker.finish({ text: location.origin + '/pad/#LMNP' }); await wait();
  check(taken.shift() === 'pad LMNP', 'controller from photo');
  app.openPad = original;
  await open({});
  picker.finish({ text: location.origin + '/?c=000-443' }); await wait();
  check(taken.shift() === 'join BCDF', 'party invitation');
  window.access = 'granted';
}

async function systemScanner() {
  const wait = () => new Promise(r => setTimeout(r, 100));
  window.access = 'granted';
  await mount({ code: 'BC' });
  window.black = true;
  press(); feed();
  for (let i = 0; i < 85 && scanning(); i++) await wait();
  window.black = false;
  if (scanning() || pending.length || !released() || document.querySelector('.ol-photo-btn').hidden) throw Error('blank camera');
  window.google = true; window.access = 'prompt';
  await mount({ code: 'BC' }); press();
  pending.shift().reject(new DOMException('blocked', 'NotAllowedError')); await wait(); press();
  picker.finish({ cancelled: true }); await wait();
  if (pending.length || taken.length || document.querySelector('.ol-boxes').textContent !== 'BC') throw Error('scanner cancel');
  press();
  if (pending.length !== 1 || window.picker) throw Error('retry after scanner cancel');
  press(); pending.shift().reject(new DOMException('blocked', 'NotAllowedError'));
  window.access = 'denied';
  await mount({ code: 'BC' }); press();
  pending.shift().reject(new DOMException('blocked', 'NotAllowedError')); await wait();
  if (window.picker || pending.length) throw Error('automatic fallback');
  press();
  if (picker?.cmd !== 'qr.scan' || pending.length) throw Error('expected delegated scan');
  deliver('app.pause', 'background'); deliver('app.resume', 'background');
  picker.finish({ text: location.origin + '/r/BCDF?screen=TV' }); await wait();
  if (taken.shift() !== 'join BCDF TV' || pending.length) throw Error('delegated scan route');
  await mount({}); press();
  pending.shift().reject(new DOMException('blocked', 'NotAllowedError')); await wait(); press();
  picker.finish({ reason: 'unavailable' }); await wait();
  if (!document.querySelector('.ol-camera-settings') || pending.length || taken.length) throw Error('delegated scan failure');
}
