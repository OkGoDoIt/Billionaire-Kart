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
        v: 1, mode: 'bundled', liveOrigin: location.origin, form, platform: form === 'desktop' ? 'desktop' : 'ios', os: form === 'desktop' ? 'windows' : 'ios', caps: ['cameraAccess'],
        listen(fn) { window.reply = fn; window.deliver = (ev, reason) => fn({ ev, data: { reason } }); },
        post(text) {
          const m = JSON.parse(text);
          if (m.cmd === 'app.state') window.state = m.args;
          if (!m.cmd.startsWith('camera.')) return;
          if (state.screen !== 'onlineJoin' || state.scanning || Object.keys(m.args).length) console.error('bad camera request');
          if (m.cmd === 'camera.status') {
            const send = () => reply({ re: m.id, ok: true, value: { state: access } });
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
      assert.equal(await page.getByRole('button', { name: 'Scan a QR code' }).count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Open Settings' }).count(), 1);
      assert.equal(await page.evaluate(() => !scanning() && released() && !opens && !pending.length), true);
      if (shots) await page.screenshot({ path: join(shots, form + '-denied.png') });
      assert.ok(await keypadFits(), form);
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
      await page.evaluate(() => feed(location.origin + '/r/BCDF?screen=04AC13BD02&i=abcdefghij'));
      await page.waitForFunction(() => taken.length > 0);
      assert.equal(await page.evaluate(() => released() && taken.shift()), 'join BCDF 04AC13BD02');
      if (form === 'phone') await page.evaluate(edgeCases);
      else {
        await press();
        await page.keyboard.type('ghjk');
        assert.equal(await page.evaluate(() => !scanning() && taken.shift()), 'join GHJK');
      }
      console.log('ok', form, 'recovery, retry and routing');
    }
    await page.close();
  }
  assert.deepEqual(problems, []);
} finally { await browser?.close(); server.close(); }

async function install() {
  const A = BK.app, M = A.menus, { Online } = await import('/src/ui/online.js');
  const { encode } = await import('/vendor/uqr/uqr.js');
  const pending = [], streams = [], taken = [], workers = new Set();
  const video = () => document.querySelector('.ol-scan video');
  const scanning = () => !document.querySelector('.ol-scan').hidden;
  const released = () => !workers.size && streams.every(s => !s.active) && !video()?.srcObject;
  const press = () => document.querySelector('.ol-scan-btn').click();
  window.Worker = class extends Worker {
    constructor(...args) { super(...args); workers.add(this); }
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
      ctx.fillStyle = muted ? 'black' : i++ % 2 ? '#eeeeee' : '#ffffff';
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
  await mount({});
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
