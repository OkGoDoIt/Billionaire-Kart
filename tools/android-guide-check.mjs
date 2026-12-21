#!/usr/bin/env node
// Run against the published site folder, or the live URL after a release.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { launchBrowser } from './browser.mjs';
import { takeSlot } from './slot.mjs';
import { validRelease } from '../download/android/release.js';

const target = process.argv[2] || '_site', shots = process.argv[3];
const live = target.startsWith('https://');
const root = resolve(target), path = '/download/android/';
let missing = false;
const mime = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.webp':'image/webp',
  '.png':'image/png', '.mp4':'video/mp4', '.json':'application/json', '.woff2':'font/woff2', '.apk':'application/vnd.android.package-archive'};
const server = createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://localhost');
    const file = join(root, url.pathname === path ? path + 'index.html' : url.pathname);
    if (!file.startsWith(root + '/')) throw Error();
    const size = (await stat(file)).size;
    const type = missing && file.endsWith('.apk') ? 'text/html' : mime[extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : await readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
const origin = live ? new URL(target).origin : await new Promise(done => {
  server.listen(0, '127.0.0.1', () => done('http://127.0.0.1:' + server.address().port));
  server.unref();
});
const bytes = async file => live ? Buffer.from(await (await fetch(origin + file)).arrayBuffer()) : readFile(join(root, file));
const release = JSON.parse(await bytes('/download/android.json'));
assert(validRelease(release));
const hash = data => createHash('sha256').update(data).digest('hex');
const home = String(await bytes('/home.html'));
assert.match(home, /href="download\/android\/"/);
if (shots) await mkdir(shots, { recursive: true });

await takeSlot('Android guide');
const browser = await launchBrowser(), errors = [];
try {
  for (const [width, height, model, version] of [
    [390, 844, 'SM-S931U', '15'], [820, 1080, 'Pixel Tablet', '14'], [1366, 860], [320, 690, 'KFRASWI', '11']
  ]) {
    const mobile = !!model;
    const page = await browser.newPage({
      viewport: { width, height }, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce',
      timezoneId: 'America/Los_Angeles', acceptDownloads: true,
      userAgent: mobile ? 'Mozilla/5.0 (Linux; Android 10; K) Chrome/143.0.0.0 Mobile Safari/537.36' :
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/143.0.0.0 Safari/537.36'
    });
    page.setDefaultTimeout(12000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.addInitScript(([model, version]) => {
      Object.defineProperty(navigator, 'userAgentData', { value: {
        platform: model ? 'Android' : 'macOS', mobile: !!model,
        getHighEntropyValues: async () => ({ model, platformVersion: model === 'KFRASWI' ? '' : version + '.0.0' })
      } });
    }, [model, version]);
    const tap = selector => mobile ? page.tap(selector) : page.click(selector);
    const noOverflow = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow at ' + width);
    const save = async (name, box) => {
      await noOverflow();
      if (!shots) return;
      const element = box ? page.locator(box) : page;
      await element.screenshot({ path: join(shots, name + '.jpg'), quality: 90, animations: 'disabled' });
    };
    await page.goto(origin + path);
    await page.waitForSelector('#primary:visible');
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.inputValue('#platform'), '../android/');
    assert.equal(await page.isVisible('#homeAction'), mobile);
    assert.equal(await page.isVisible('#guide'), false);
    assert.equal(await page.evaluate(() => document.getElementById('art').naturalWidth > 0 && !document.getElementById('film').src), true);
    if (!mobile) {
      await page.waitForSelector('.mobile-qr .code');
      await save('desktop');
      await tap('.mobile-qr .code');
      assert(await page.isVisible('dialog'));
      await page.keyboard.press('Escape');
      await tap('#motion');
      await page.waitForSelector('#film.playing');
      await tap('#motion');
      await page.waitForSelector('#film:not(.playing)');
    } else await save('landing-' + width);
    await tap('#primary');
    assert.equal(await page.isVisible('#hashes[open]'), false);
    assert.equal(await page.locator('#installer input[type=file]').count(), 0);
    assert.equal(await page.getAttribute('#apkFile', 'download'), release.name);
    assert.equal(await page.textContent('#apkHash'), release.sha256);
    if (mobile) {
      const expected = width === 390 ? 'samsung' : width === 820 ? 'pixel' : 'fire';
      await page.waitForFunction(([brand, version]) => document.querySelector('#device').value === brand &&
        document.querySelector('#osVersion').value === version, [expected, version]);
    } else {
      assert.deepEqual(await page.locator('#device option:not([hidden])').evaluateAll(a => a.slice(0,4).map(o => o.value)),
        ['samsung', 'pixel', 'one', 'moto']);
    }
    if (width === 390) {
      await save('galaxy', '#guide');
      const [download] = await Promise.all([page.waitForEvent('download'), tap('#apkFile')]);
      const data = await readFile(await download.path());
      assert.equal(download.suggestedFilename(), release.name);
      assert.equal(data.length, release.size);
      assert.equal(hash(data), release.sha256);
      await tap('#hashes summary');
      await noOverflow();
      await tap('#hashes summary');
    }
    await tap('#nextStep');
    await save('permission-' + width, '#guide');
    await tap('#findSwitch');
    await save('menu-' + width, '#guide');
    if (width === 390) {
      const result = await page.evaluate(() => {
        const get = id => document.getElementById(id);
        const select = (el,v) => { el.value=v; el.dispatchEvent(new Event('change')); };
        const device = get('device'), os = get('osVersion'), prompt = get('promptChoice'), variant = get('variant');
        let total = 0;
        for (const d of [...device.options].filter(o => !o.hidden)) {
          select(device,d.value);
          for (const v of os.options) {
            select(os,v.value);
            const blocker = d.value === 'samsung' && (!v.value || parseInt(v.value) >= 14);
            if (!!prompt.querySelector('[value=blocked]') !== blocker) throw Error('wrong Galaxy route');
            for (const p of prompt.options) {
              select(prompt,p.value);
              if (!get('installer').querySelector('[data-mode="'+p.value+'"]:not([hidden])')) throw Error(p.value);
              if (p.value !== 'manual') { total++; continue; }
              const paths = Array.from(variant.options, o => o.value);
              for (const n of paths.length ? paths : ['']) {
                select(variant,n);
                if (get('menuText').children.length < 3 || !get('menuText').contains(get('switchStep')) ||
                    get('menuText').textContent.includes('undefined')) throw Error(d.value + ' steps');
                total++;
              }
            }
          }
        }
        return total;
      });
      console.log(result + ' device, version, prompt and menu combinations');
      await page.selectOption('#device','samsung');
      await page.selectOption('#osVersion','9');
      await page.selectOption('#promptChoice','settings');
      await save('galaxy-9', '#guide');
    }
    await page.selectOption('#device', 'pixel');
    await page.selectOption('#osVersion', '15');
    await page.selectOption('#promptChoice', 'settings');
    await tap('#skip');
    assert.equal(await page.locator('.progress button').nth(2).getAttribute('aria-current'), 'step');
    await page.evaluate(async () => {
      for (const im of document.querySelectorAll('section:not([hidden]) figure:not([hidden]) img')) {
        im.loading='eager'; await im.decode();
      }
    });
    if (width === 390) await save('install', '#guide');
    await tap('#backStep');
    await tap('#nextStep');
    await tap('#nextStep');
    assert.equal(await page.isVisible('#guide'), false);
    if (!live && width === 320) {
      missing = true;
      await page.reload({ waitUntil: 'networkidle' });
      assert.equal(await page.isVisible('#primary'), false);
      assert(await page.isVisible('#play'));
    }
    await page.close();
    console.log(width, 'ok');
  }
  assert.deepEqual(errors, []);
  console.log('android-guide: ok', release.build, release.sha256);
} finally { if (!live) server.close(); await browser.close(); }
