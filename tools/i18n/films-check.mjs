// Run against a published folder with its external films in BK_MEDIA_ROOT/ready.
import { chromium } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { takeSlot } from '../slot.mjs';
import { serve } from './serve.mjs';
import { filmPath } from '../../src/site/films.js';

const tags = (process.argv[3] || 'vi,es').split(',');
const out = process.env.BK_I18N_SHOTS;
if (out) await mkdir(out,{recursive:true});
await takeSlot('localized media');
const {server,origin}=await serve(resolve(process.argv[2] || '_site'));
const browser=await chromium.launch({channel:'chrome'});
try {
  for (const tag of tags) {
    for (const [width,height,touch] of [[1280,720,false],[390,844,true],[1024,768,true]]) {
      const errors=[], requests=[];
      const page=await browser.newPage({locale:'en-US',hasTouch:touch,isMobile:touch,viewport:{width,height},
        reducedMotion:touch?'reduce':'no-preference',serviceWorkers:'block'});
      page.on('console',m=>{ if(m.type()==='error') errors.push(m.text()+' '+m.location().url); });
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{ if (r.url().endsWith('.mp4')) requests.push(r.url().slice(origin.length)); });
      await page.route('**/api/**',r=>r.fulfill({json:{}}));
      await page.route('**/healthz',r=>r.fulfill({json:{ok:true}}));
      const tap=locator=>touch?locator.tap():locator.click();
      try {
        await page.goto(origin+'/?lang='+tag);
        await page.locator('html[lang="'+tag+'"] .language-shortcut').first().waitFor();
        const versions=await page.locator('html').getAttribute('data-films');
        const replace=filmPath(tag,versions) || (url=>url);
        const current=selector=>page.locator(selector).evaluate(v=>new URL(v.currentSrc).pathname);
        const plays=selector=>page.waitForFunction(sel=>{
          const v=document.querySelector(sel);
          return v && !v.paused && v.currentTime>0;
        },selector,{timeout:12000});
        if (touch) {
          assert.deepEqual(requests,[]);
          await tap(page.locator('.hero-pause'));
        }
        await plays('.hero-film video');
        const trailer=await current('.hero-film video');
        assert.ok(['hero.mp4','hero.av1.mp4'].map(name=>replace('/assets/site/'+name)).includes(trailer),trailer);
        await tap(page.locator('.hero-pause'));
        await tap(page.locator('.film[data-film$="/track-davos.mp4"] button'));
        const demo='.film[data-film$="/track-davos.mp4"] video';
        await plays(demo);
        assert.equal(await current(demo),replace('/assets/site/track-davos.mp4'));
        await page.locator('.podium').scrollIntoViewIfNeeded();
        await page.waitForFunction(()=>getComputedStyle(document.querySelector('.podium'),'::after').backgroundImage.startsWith('url("data:image/'));
        await page.locator('.podium img').evaluate(img=>img.decode());
        if(out) await page.locator('.podium').screenshot({path:join(out,tag+'-podium-'+width+'.png')});
        await page.goto(origin+'/tracks/davos/?lang='+tag);
        const fly='.flyby video';
        await page.locator('html[lang="'+tag+'"] .fly-control').waitFor();
        await page.locator(fly).scrollIntoViewIfNeeded();
        if(touch) await tap(page.locator('.fly-control'));
        await plays(fly);
        assert.equal(await current(fly),replace('/tracks/davos/flyby.mp4'));
        assert.equal(await page.locator('.race-video').getAttribute('poster'),replace('/assets/site/track-davos.webp'));
        const foreign=requests.filter(path=>replace(path)!==path || (path.startsWith('/films/') && !path.startsWith('/films/'+tag+'-')));
        assert.deepEqual(foreign,[]);
        const flyby=await current(fly);
        const photos=(await page.locator('html').getAttribute('data-photos'))?.split(' ').includes(tag);
        const folder='/assets/tracks/og/'+(photos ? tag+'/' : '');
        assert.equal(await page.locator('img.vista').getAttribute('src'),folder+'davos.jpg');
        await page.goto(origin+'/tracks/?lang='+tag);
        await page.locator('html[lang="'+tag+'"] .send:visible').waitFor();
        const tiles=await page.locator('.stamp-pic img').evaluateAll(imgs=>Promise.all(imgs.map(async img=>{
          img.loading='eager';
          await img.decode();
          return [img.closest('a').pathname.split('/')[2],img.getAttribute('src')];
        })));
        assert.ok(tiles.length);
        for(const [id,src] of tiles) assert.equal(src,folder+id+'.jpg');
        const postcard=await page.locator('.vacation').evaluate(el=>getComputedStyle(el).backgroundImage);
        assert.ok(postcard.includes(folder+'international-waters.jpg'));
        assert.deepEqual(errors,[]);
        console.log(tag,width,trailer,'and',flyby,tiles.length,'track photos');
      } catch(e) {
        console.error(tag,width,requests,errors);
        throw e;
      } finally { await page.close(); }
    }
  }
} finally {await browser.close();server.close();}
