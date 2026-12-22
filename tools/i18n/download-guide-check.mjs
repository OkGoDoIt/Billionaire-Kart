// Inventory, placeholder safety, and optional interaction checks against a build.
import assert from 'node:assert/strict';
import { globSync, readFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { parseFragment } from 'parse5';
import { validEntry } from '../../src/i18n/index.js';
import { guideMessages, guideParts, guideText } from '../../src/site/guide-copy.js';
import { downloadGuides } from './download-guides.mjs';

const { inventory, groups, pages } = downloadGuides();
const read = path => JSON.parse(readFileSync(path));
const sources = new Set(read('i18n/sources/public.json'));
for (const key of inventory.keys()) {
  assert.ok(sources.has(key), 'missing guide message ' + key);
  assert.doesNotMatch(key, /https?:\/\/|[a-f0-9]{40}|\.apk$|^sudo |<\/?[a-z]+>/i);
}
for (const [url, copy] of [
  ['download/android/guide.js','Tap {b1}Install unknown apps{end1}.'],
  ['download/ios/ios.js','Tap {b1}Share{end1}, then {b2}View More{end2} if needed.'],
  ['download/mac/mac-store.js','Mac beta · macOS {version} or later'],
  ['download/tv/guide.js','Connect wirelessly'],
  ['download/windows/more-info.svg','More info']
]) assert.ok(inventory.get(copy)?.has(url), url + ' misses ' + copy);

// The same button and link must survive a translator moving the action.
const sample = parseFragment('Open <a href="/game">the game</a> and <button>start</button>.');
guideMessages(sample, ({ tokens }) => {
  const parts = guideParts('{button2}Los{end2} mit {a1}dem Spiel{end1}.', tokens);
  assert.equal(parts[0].node, sample.childNodes[3]);
  assert.equal(parts[2].node, sample.childNodes[1]);
  assert.equal(parts[2].node.attrs[0].value, '/game');
  assert.equal(guideParts('{button2}Los{end2}.', tokens), undefined);
  assert.equal(guideParts('{button2}{a1}Los{end1}{end2}.', tokens), undefined);
});
const args = [];
guideText('Android 12L example. Open full screenshot', (key, data) => {
  args.push([key, data]); return 'example';
});
assert.deepEqual(args, [['Android {version} example',{version:'12L'}],['{caption}. Open full screenshot',{caption:'example'}]]);

const translated = globSync('i18n/locales/*/guide-*.json');
for (const path of translated) {
  for (const [key, value] of Object.entries(read(path))) {
    assert.ok(validEntry(key, value), path + ' fields: ' + key);
    if (groups.has(key)) assert.ok(guideParts(value, groups.get(key)), path + ' structure: ' + key);
  }
}
console.log('Download guides:', pages.length, 'pages,', inventory.size, 'messages,', translated.length, 'translated batches checked.');

const option = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const site = option('--site');
if (site) {
  const { takeSlot } = await import('../slot.mjs');
  const { serve } = await import('./serve.mjs');
  const { chromium } = await import('playwright');
  await takeSlot('localized download guides');
  const browser = await chromium.launch();
  const { origin, server } = await serve(resolve(site));
  const shots = process.env.BK_I18N_SHOTS;
  const errors = [];
  try {
    if (shots) mkdirSync(shots, { recursive:true });
    for (const tag of option('--lang','es,vi').split(',')) for (const width of [390,820,1366]) {
      if (+option('--width', width) !== width) continue;
      const touch = width < 1000;
      const page = await browser.newPage({viewport:{width,height:844}, reducedMotion:'reduce', serviceWorkers:'block', hasTouch:touch, isMobile:touch});
      page.setDefaultTimeout(8000);
      page.on('pageerror', e => errors.push([page.url(),e.message]));
      page.on('console', msg => { if (msg.type()==='error') errors.push([page.url(),msg.text(),msg.location().url]); });
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/download/android.json') return route.fulfill({ json:{
          version:'1.2.3', build:123, name:'BillionaireKart-1.2.3.apk', url:'/download/BillionaireKart-1.2.3.apk', sha256:'a'.repeat(64), size:10000000
        } });
        if (url.pathname.endsWith('.apk') && route.request().method() === 'HEAD')
          return route.fulfill({ status:200, headers:{'Content-Length':'10000000'} });
        if (url.pathname.startsWith('/api/') || /^\/download\/\w+\.json$/.test(url.pathname)) return route.fulfill({json:{}});
        return url.origin === origin ? route.continue() : route.abort();
      });
      const click = selector => touch ? page.tap(selector) : page.click(selector);
      for (const path of pages) {
        const name = path.split('/')[1], label = tag + '-' + width + '-' + name;
        await page.goto(origin + '/download/' + name + '/?lang=' + tag);
        await page.waitForSelector('html[lang="' + tag + '"] main[translate="no"]', {state:'attached'});
        await page.waitForSelector('footer select', {state:'attached'});
        await page.evaluate(async () => {await document.fonts.ready;});
        const check = async step => {
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          if (overflow > 1) errors.push([label,step,'overflow',overflow]);
          const text = await page.innerText('main');
          assert.doesNotMatch(text, /\{(?:[a-z]+\d+|caption|model|version)\}/, label);
          assert.doesNotMatch(text, /Race on |Play in browser|Eight egos\./, label);
          if (shots) await page.screenshot({path:join(shots,label+'-'+step+'.png'),animations:'disabled'});
        };
        await check('start');
        await click(({ios:'#webApp',mac:'#web',windows:'#win-web'})[name] || '#primary');
        if (name === 'android') {
          await page.selectOption('#device','samsung');
          await page.selectOption('#osVersion','14');
          assert.equal(await page.getAttribute('#apkFile','download'), 'BillionaireKart-1.2.3.apk');
          assert.equal(await page.textContent('#apkHash'),'a'.repeat(64));
          await click('#nextStep');
          await page.selectOption('#promptChoice','manual');
          assert.doesNotMatch(await page.innerText('#menuText'), /Open Settings|Install unknown apps/);
          await click('#skip');
          assert.doesNotMatch(await page.innerText('#nextStep'), /Done/);
        }
        if (name === 'ios') {
          await page.selectOption('#device','iPad');
          assert.equal(await page.inputValue('#device'),'iPad');
          assert.doesNotMatch(await page.innerText('#shareStep'), /Tap Share/);
        }
        if (name === 'mac') {
          await page.selectOption('#browser','safari');
          assert.equal(await page.textContent('#browserName'),'Safari');
          assert.doesNotMatch(await page.innerText('#install'), /Install the web app/);
        }
        if (name === 'tv') for (const method of ['wireless','cable','controller','friends']) {
          if (method !== 'wireless') await click('#previous');
          const selector = '[data-route="'+method+'"]';
          const original = await page.getAttribute(selector,'data-title');
          await click(selector);
          assert.notEqual(await page.innerText('#how'),original);
          await check(method);
        }
        if (name === 'windows') {
          await click('label:has([name="win-browser"][value="edge"])');
          assert.equal(await page.isVisible('b[data-browser="edge"]'),true);
          assert.equal(await page.isVisible('b[data-browser="chrome"]'),false);
          await page.waitForSelector('.win-shot img[src^="data:image/svg+xml"]', {state:'attached'});
        }
        await page.waitForSelector('#guide');
        await check('steps');
      }
      await page.close();
      console.log('Download guide interactions:', tag, width);
    }
  } finally {
    await browser.close();
    server.close();
  }
  assert.deepEqual(errors, []);
}
