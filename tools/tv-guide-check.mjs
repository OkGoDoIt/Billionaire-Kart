#!/usr/bin/env node
// node tools/tv-guide-check.mjs [_site] [screenshots/tv-guide]
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { webkit } from 'playwright';
import { takeSlot } from './slot.mjs';
import { launchBrowser } from './browser.mjs';
import { tallyServer } from './tally-server.mjs';
import { availableGuides, withGuidePicker } from './home-downloads.mjs';

const root = resolve(process.argv[2] || '.'), shots = process.argv[3];
const {origin, events} = await tallyServer(), path = '/download/tv/', game = 'https://billionaire-kart.okgodoit.com/play';
const source = await readFile(join(root, path, 'index.html'), 'utf8');
const live = availableGuides(root);
const all = ['mac','ios','android','windows','linux','steam','tv'].map(id => ({id, name:id}));
const variants = {wireless:['ios','android','mac','chrome'], cable:['ios','android','computer'], controller:['app','pair'], friends:['phones','pads']};
const recorded = [...variants.wireless.map(key => 'wireless '+key), ...variants.cable.map(key => 'cable '+key),
  'app-controller', 'phone-controller', 'friends', 'gamepads'].sort();
if (shots) await mkdir(shots, {recursive:true});
await takeSlot('TV setup guide');
// WebKit can skip a lazy image clipped by its parent even when Chrome loads it.
for (const engine of ['chromium','webkit']) {
  const browser = engine==='webkit' ? await webkit.launch() : await launchBrowser();
  try { await check(browser, engine); } finally { await browser.close(); }
}

async function check(browser, engine) {
  const errors = [];
  for (const [width, height, agent, initial, touch] of [
    [390,844,'iPhone','ios',true], [360,740,'Android','android',true],
    [820,1080,'Macintosh','ios',true], [1366,860,'Macintosh','mac',false],
    [768,1024,'Windows','chrome',true], [320,680,'Windows','chrome',true]
  ]) {
    const page = await browser.newPage({viewport:{width,height}, isMobile:touch, hasTouch:touch,
      reducedMotion:'reduce', userAgent:'Mozilla/5.0 ('+agent+')'});
    // Desktop-mode iPad reports a Mac platform and several touch points. A
    // Playwright touch context alone reports only one, including on a Mac host.
    await page.addInitScript(({agent,touch}) => {
      const platform = {Windows:'Win32', Macintosh:'MacIntel', Android:'Linux armv8l', iPhone:'iPhone'}[agent];
      Object.defineProperty(navigator, 'platform', {value:platform});
      Object.defineProperty(navigator, 'maxTouchPoints', {value:touch ? 5 : 0});
    }, {agent,touch});
    page.setDefaultTimeout(6500);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type()==='error') errors.push(m.text()); });
    // Use the built picker for normal cases and the full inventory to exercise
    // long button labels before every other guide has gone live.
    const fixture = width === 320;
    const html = fixture ? withGuidePicker(source, all, 'tv') : process.argv[2] ? source : withGuidePicker(source, live, 'tv');
    events.length = 0;
    const choices = () => events.filter(e => e.n==='guide_choice' && e.p.page==='tv').map(e => e.p.choice+(e.p.step ? ' '+e.p.step : '')).sort();
    const arrived = async (expected, message) => {
      for (let i = 0; i < 60 && choices().length < expected.length; i++) await page.waitForTimeout(200);
      assert.deepEqual(choices(), expected, message);
    };
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/api/tally') return route.continue();
      if (url.pathname === path) return route.fulfill({body:html, contentType:'text/html'});
      return route.fulfill({path:join(root,url.pathname)});
    });
    await page.goto(origin + path);
    await page.evaluate(() => document.fonts.ready);
    const use = sel => touch ? page.tap(sel) : page.click(sel);
    const shot = async (name, element) => {
      if (!shots || engine!=='chromium') return;
      const target = element ? page.locator(element) : page;
      await target.screenshot({path:join(shots,name+'.jpg'), quality:90, ...(!element && {fullPage:true})});
    };
    assert.equal(await page.locator('#play').getAttribute('href'), game);
    const inventory = fixture ? all : live;
    const allowed = inventory.map(g => g.url || origin+'/download/'+g.id+'/');
    assert.equal(await page.locator('#platform option').count(), inventory.length);
    assert.equal(await page.locator('#platform').inputValue(), '../tv/');
    if (touch) await use('#primary');
    else { await page.focus('#primary'); await page.keyboard.press('ArrowDown'); }
    if (width===390) await shot('menu');
    for (const [task, keys] of Object.entries(variants)) {
      const entry = '[data-route="'+task+'"]';
      if (touch) await use(entry); else await page.press(entry, 'Enter');
      if (task==='wireless') assert.equal(await page.locator('#instructions :checked').inputValue(),initial);
      for (const key of keys) {
        await use('#instructions input[value="'+key+'"]');
        const current = page.locator('[data-variant]:visible');
        assert.equal(await current.getAttribute('data-variant'),key);
        // Exercise the same first load as a player. Forcing eager loading here
        // hid a bug where only the outline appeared in the clipped preview.
        const photos = {app:2, pair:1, phones:1, pads:1}[key];
        if (photos) {
          await page.waitForFunction(count => {
            const images = document.querySelectorAll('#instructions [data-variant]:not([hidden]) .tvCrop img');
            return images.length === count && [...images].every(img => {
              const crop = img.parentElement, frame = crop.getBoundingClientRect(), picture = img.getBoundingClientRect();
              return img.complete && img.naturalWidth > 0 && frame.width > 0 && frame.height > 0 &&
                picture.top <= frame.top && picture.bottom >= frame.bottom &&
                getComputedStyle(crop, '::after').outlineStyle !== 'none';
            });
          }, photos);
          if (photos === 1 && width >= 768) {
            assert(await current.locator('ol').evaluate(list => {
              const image = list.querySelector('.tv-shot').getBoundingClientRect();
              let bottom = -Infinity;
              for (const row of list.children) {
                const step = row.getBoundingClientRect();
                if (step.top < bottom || step.right > image.left) return false;
                bottom = step.bottom;
              }
              return [...list.querySelectorAll('.tvDesktop')].every(link => link.scrollWidth <= link.clientWidth + 1);
            }), engine+' '+width+' '+key+': one uninterrupted list beside the screenshot, with room for every computer option');
          }
        }
        for (const link of await current.locator('.stepLink').evaluateAll(a => a.map(x=>x.href))) {
          assert(link===game || allowed.includes(link), 'Unavailable destination '+link);
        }
        if (['mac','ios','android'].includes(key) && task==='wireless') {
          const target = allowed.find(url => url.endsWith('/download/'+key+'/')) || game;
          assert.equal(await current.locator('.tvLaunch').evaluate(a => a.href), target);
        }
        if (key==='chrome' && fixture) {
          for (const w of [280,309,310,320,360,380,381,390,650,700,701,768,320]) {
            await page.setViewportSize({width:w,height});
            const buttons = await current.locator('.tvDesktop').evaluateAll(nodes=>nodes.map(btn=>{
              const rect=btn.getBoundingClientRect(), range=document.createRange();
              range.selectNodeContents(btn);
              return {y:rect.y, fits:range.getClientRects().length===1 && btn.scrollWidth<=btn.clientWidth+1 &&
                rect.height>=44 && rect.left>=0 && rect.right<=innerWidth};
            }));
            assert.equal(buttons.length,4);
            assert(buttons.every(b => b.fits), 'Desktop choices at '+w);
            assert.equal(new Set(buttons.map(b=>b.y)).size, w<310 ? 4 : w<=700 ? 2 : 1);
          }
          await shot('small-computer', '#guide');
        }
        if (fixture && key==='computer') {
          assert((await current.locator('.tvPlatforms + small').boundingBox()).width>200);
          await shot('small-hdmi', '#guide');
        }
        if (width===390 && key==='app') await shot('controller');
        if (width===1366 && ['pair','phones','pads'].includes(key)) await shot(key, '#guide');
        if (task==='wireless' && key===initial && !fixture) await shot('wireless-'+width);
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
          document.querySelector('#guide').scrollWidth<=document.querySelector('#guide').clientWidth+1), 'Width '+width+' '+task+' '+key);
      }
      await use('#previous');
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.route),task);
    }
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#primary').getAttribute('aria-expanded'),'false');
    await page.goto(origin + path + '#phone-controller');
    const chosen = page.locator('#instructions input:checked');
    assert.equal(await chosen.inputValue(),'pair');
    await page.evaluate(() => { location.hash = 'friends'; });
    await page.locator('[data-variant="phones"]').waitFor();
    await use('label:has(input[value="pads"])');
    assert.equal(new URL(page.url()).hash, '#gamepads');
    await page.reload();
    assert.equal(await chosen.inputValue(),'pads');
    await page.evaluate(() => document.fonts.ready);
    const heading = await page.locator('#how').boundingBox();
    assert(heading.y >= 0 && heading.y < height / 2, 'The selected guide opens in view');
    await arrived(recorded, 'Each choice is recorded once, and sent as the page is left');
    if (width===390) {
      await arrived([...recorded, 'gamepads'].sort(), 'A link that opens a choice records it');
      const pages = events.filter(e => e.n==='page');
      assert(pages.length && pages.every(e => e.p.name==='tvguide') && events.find(e => e.n==='page' || e.n==='guide_choice').n==='page',
        'The page itself is told of first: a reader who opens nothing counts, too');
      assert(!events.some(e => e.n==='press'));
    }
    await use('#previous');
    assert.equal(new URL(page.url()).hash,'');
    await page.keyboard.press('Escape');
    await page.reload();
    assert(await page.locator('#guide').isHidden());
    assert.deepEqual(errors,[]);
    await page.close();
    console.log(engine, 'TV setup OK at', width);
  }
}
