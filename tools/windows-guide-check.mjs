#!/usr/bin/env node
// node tools/windows-guide-check.mjs [site root] [screenshot folder]
// For a source checkout, run node tools/i18n/packs.mjs first.
// Only inert downloads are served by the isolated browser. Never launch an EXE.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { availableGuides, withGuidePicker } from './home-downloads.mjs';
import { takeSlot } from './slot.mjs';
import { manifestURL } from '../src/site/windows-builds.js';

const root = resolve(process.argv[2] || '.'), shots = process.argv[3];
const origin = 'https://guide.test', path = '/download/windows/';
const source = await readFile(join(root, path, 'index.html'), 'utf8');
const html = withGuidePicker(source, availableGuides(root), 'windows');
const release = 'https://github.com/OkGoDoIt/Billionaire-Kart/releases/download/';
const game = 'https://billionaire-kart.okgodoit.com/play';
const fallback = /releases\/download\/(windows-v[^/]+)/.exec(html)[1];
// 3150 was the first published installer with the Windows app updater.
assert(Number(fallback.split('-')[2]) >= 3150, 'Fallback must be able to update at quit');
const upcoming = {version:'1.0.1',build:98765,shell:98700,signature:'unsigned',commit:'f'.repeat(40),
  files:Object.fromEntries(['x64','arm64','universal'].map((arch,i)=>[arch,{size:(123+i)*1e6,sha256:'1'.repeat(64)}]))};
const cases = [
  [1366,900,'x64'], [820,1080,'arm64'], [390,844,'universal'],
  [320,720,'denied'], [1024,820,'32'], [1280,780,'wow64','fr'], [1440,900,'late','fr']
];
if (shots) await mkdir(shots, { recursive: true });
await takeSlot('Windows download guide');
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({headless:true});
  const errors = [];
  try {
    for (const [width, height, mode, lang] of cases) {
      const touch = width <= 820;
      const page = await browser.newPage({ viewport:{width,height}, hasTouch:touch, isMobile:touch,
        reducedMotion:'reduce', serviceWorkers:'block' });
      page.setDefaultTimeout(8000);
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => {if(m.type()==='error') errors.push(m.text())});
      await page.addInitScript(mode => {
        const hints = { platform:'Windows', async getHighEntropyValues() {
          if (mode==='denied') throw Error('permission denied');
          if (mode==='late') await new Promise(resolve => { window.finishHints = resolve; });
          return { architecture:mode==='arm64'?'arm':'x86', bitness:mode==='32'?'32':'64', wow64:mode==='wow64' };
        }};
        Object.defineProperty(navigator,'userAgentData',{ value:mode==='universal'?undefined:hints });
      },mode);
      let lookups = 0;
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.href===manifestURL) {
          lookups++;
          assert(!route.request().headers().referer);
          const json = mode==='wow64' || lookups > 1 ? upcoming : mode==='late' ? {...upcoming,build:1} : {};
          return route.fulfill({json,headers:{'Access-Control-Allow-Origin':'*'}});
        }
        // WebKit doesn't emit download events for intercepted cross-origin attachments.
        if (url.href.startsWith(release) && engine === webkit) return route.abort('aborted');
        if (url.href.startsWith(release)) return route.fulfill({body:'Inert check',headers:{
          'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+url.pathname.split('/').pop()+'"'}});
        if (url.origin!==origin) return route.abort();
        if (url.pathname===path) return route.fulfill({body:html, contentType:'text/html'});
        return route.fulfill({path:join(root,url.pathname)});
      });
      await page.goto(origin+path+(lang?'?lang='+lang:''));
      if (lang) await page.waitForSelector('html[lang="'+lang+'"] main[translate="no"]');
      await page.evaluate(()=>document.fonts.ready);
      const press = locator => touch ? locator.tap() : locator.click();
      const capture = async name => {
        if (shots && engine === chromium) await page.screenshot({path:join(shots,name+'.png'),fullPage:true});
      };
      assert.equal(await page.locator('.actions > :first-child').getAttribute('href'), game);
      assert.equal(await page.locator('#platform').inputValue(), '../windows/');
      assert.equal(lookups,0);
      const direct = page.locator('[data-open=direct]');
      assert.equal(await direct.isVisible(), mode!=='32');
      if (mode==='32') {
        assert.equal(await page.locator('a.download').count(),0);
        await capture('browser-only');
      } else {
        const labels = page.locator('a.download .win-size');
        const before = await labels.allTextContents();
        if (lang==='fr') assert(before.every(text=>/^· \d+ Mo$/.test(text)));
        await press(direct);
        if (mode==='wow64') {
          await page.waitForSelector('a[data-arch=x64][href*="-98765-"]');
          assert.deepEqual((await labels.allTextContents()).sort(),['· 123 Mo','· 124 Mo','· 125 Mo']);
        }
        const expected = mode==='wow64'?'x64':['denied','late'].includes(mode)?'universal':mode;
        assert.equal(await page.locator('a.download:visible').getAttribute('data-arch'),expected);
        await press(page.locator('#win-alternatives summary'));
        if (mode==='late') {
          await page.evaluate(()=>window.finishHints());
          assert.equal(await page.locator('#win-recommended a').getAttribute('data-arch'),'universal');
        }
        assert.equal(await page.locator('a.download:visible').count(),3);
        await page.locator('.win-shot img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
        const frames = await page.locator('.win-shot').evaluateAll(list=>list.map(el=>{
          const {left,width,height} = el.getBoundingClientRect();
          return {left,width,height};
        }));
        assert.deepEqual(frames[0],frames[1]);
        if (['x64','arm64','universal'].includes(mode)) await capture(mode);
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
          [...document.querySelectorAll('a.download,.actions .btn')].every(a=>a.scrollWidth<=a.clientWidth+2 && a.getBoundingClientRect().height>=44)));
        const tags = new Set();
        for (const arch of ['x64','arm64','universal']) {
          const link = page.locator('a[data-arch='+arch+']');
          const url = await link.getAttribute('href');
          const name = 'Billionaire-Kart-Setup'+(arch==='x64'?'':'-'+arch)+'.exe';
          assert(url.startsWith(release) && url.endsWith('/'+name));
          tags.add(url.slice(release.length,-name.length-1));
          assert.equal(await link.getAttribute('download'),name);
          if (engine === webkit) {
            await Promise.all([page.waitForRequest(url),press(link)]);
          } else {
            const [download] = await Promise.all([page.waitForEvent('download'),press(link)]);
            assert.equal(download.suggestedFilename(),name);
            assert.equal(download.url(),url);
            await download.delete();
          }
        }
        assert.equal(tags.size,1);
        assert.equal([...tags][0],mode==='wow64'?'windows-v1.0.1-98765-ffffffffffff':fallback);
        if (mode!=='wow64') assert.deepEqual(await labels.allTextContents(),before);
        assert.match([...tags][0],/^windows-v\d+\.\d+\.\d+-\d+-[0-9a-f]{12}$/);
        await press(page.locator('.win-shot').first());
        await press(page.locator('#win-other'));
        assert(await page.isVisible('#win-example'));
        if (touch) await page.touchscreen.tap(4,100);
        else await page.mouse.click(4,100);
        assert(!await page.isVisible('#win-example'));
        assert(await page.isVisible('#win-pc'));
        if (width===390) {
          // Put a live button directly behind the backdrop. The tap must only dismiss
          // the dialog, even when WebKit would otherwise activate the guide toggle.
          await press(page.locator('.win-shot').first());
          const { x, y } = await direct.evaluate(button => {
            const dialog = document.querySelector('#win-example');
            const target = dialog.getBoundingClientRect().top / 2;
            const before = button.getBoundingClientRect();
            window.scrollBy(0, before.top + before.height / 2 - target);
            const box = button.getBoundingClientRect();
            return { x:box.left + box.width / 2, y:box.top + box.height / 2 };
          });
          assert(y>0 && y<(await page.locator('#win-example').boundingBox()).y);
          await page.touchscreen.tap(x,y);
          assert(!await page.isVisible('#win-example'));
          assert(await page.isVisible('#win-pc'), 'dismissing the example activated the button behind it');
        }
        await press(page.locator('.win-shot').last());
        await page.keyboard.press('Escape');
        assert(!await page.isVisible('#win-example'));
        assert(await page.isVisible('#win-pc'));
      }
      await press(page.locator('[data-open=web]'));
      assert.equal(await page.locator('#guide .stepLink:visible').getAttribute('href'),game);
      for (const key of ['edge','chrome']) {
        await press(page.locator('input[value='+key+']'));
        const steps = await page.locator('span[data-browser='+key+']').evaluateAll(list=>list.map(el=>el.checkVisibility()));
        assert(steps.length && steps.every(Boolean));   // every step that differs by browser
      }
      await page.keyboard.press('Escape');
      assert(!await page.isVisible('#guide'));
      assert.equal(lookups,mode==='32'?0:1);
      if (mode==='universal' || mode==='wow64') {
        // The first response was incomplete on mobile. Try again on reopen, but
        // never repeat a successful lookup or update only the recommended file.
        // Chromium can retain :active briefly after a touch. The guide must
        // leave a download in progress alone, so finish that interaction first.
        await page.waitForFunction(() => !document.querySelector('a[data-arch]:is(:focus,:active)'));
        await press(direct);
        await page.waitForFunction(() => document.querySelectorAll('a[data-arch][href*="-98765-"]').length === 3);
        assert.equal(lookups,mode==='universal'?2:1);
      }
      await page.close();
      console.log(engine.name(),width,mode,'passed');
    }
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
}
