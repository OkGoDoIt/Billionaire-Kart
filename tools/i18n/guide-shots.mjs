// Capture in-game screens used by the iOS and TV installation guides from a
// local web build. Never take pictures of a real player, code, or store page.
import { resolve, join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { launchBrowser } from '../browser.mjs';
import { takeSlot } from '../slot.mjs';
import { serve } from './serve.mjs';
import { languages } from '../../src/i18n/index.js';

const tags = process.argv[3]?.split(',') || Object.keys(languages).filter(k => k !== 'en');
const root = resolve(process.argv[2] || '_site');
const dir = resolve(process.env.BK_GUIDE_SHOTS || 'assets/site/support');
await mkdir(dir,{recursive:true});
await takeSlot('installation illustrations');
const {server,origin} = await serve(root);
const browser = await launchBrowser();
try {
  for (const tag of tags) {
    assert.ok(Object.hasOwn(languages,tag));
    const errors = [], photos = {}, positions = {};
    const page = await browser.newPage({locale:tag,timezoneId:'UTC',viewport:{width:390,height:844},deviceScaleFactor:1.5,
      hasTouch:true,isMobile:true,serviceWorkers:'block',reducedMotion:'reduce'});
    page.setDefaultTimeout(12000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type()==='error') errors.push(m.text()+' '+m.location().url); });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (/^\/(api\/|healthz)/.test(url.pathname)) return route.fulfill({json:{}});
      return route.continue();
    });
    async function load(query) {
      await page.goto(origin+'/play?lang='+tag+'&'+query);
      await page.locator('html[lang="'+tag+'"]').waitFor({state:'attached'});
    }
    async function ready(el) {
      await el.waitFor();
      await page.waitForFunction(() => !document.getElementById('boot') && !BK.app.wipe.active);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      });
    }
    // Store the crop and target relative to the original full resolution.
    // The live guide can show the actual original when the player taps.
    async function photo(key,target,xPad,above,below) {
      await ready(target);
      await target.scrollIntoViewIfNeeded();
      const {width,height} = page.viewportSize();
      const rect = await target.boundingBox();
      const x = Math.floor(rect.x), y = Math.floor(rect.y);
      const right = Math.ceil(rect.x+rect.width), bottom = Math.ceil(rect.y+rect.height);
      assert(x>=0 && y>=0 && right<=width && bottom<=height, key+' does not fit '+JSON.stringify(rect));
      const left = Math.max(0,x-xPad), top = Math.max(0,y-above);
      const w = Math.min(width,right+xPad)-left, h = Math.min(height,bottom+below)-top;
      positions[key] = [width,left,top,w,h,y-top,w-right+left,h-bottom+top,x-left];
      photos[key] = await page.screenshot({type:'jpeg',quality:90});
    }
    try {
      await load('go=quick');
      await ready(page.locator('.screen-racers .r-go'));
      await page.locator('.screen-racers .r-go').tap();
      await photo('invite',page.locator('.engine-actions .players-button'),24,25,90);
      await load('go=options');
      await ready(page.locator('.opt').first());
      // The offline fixture has no pairing service. Open the menu without
      // asking for a code or initiating a connection.
      await page.evaluate(()=>BK.app.menus.open('phoneOptions'));
      await photo('pair',page.locator('.pj-options .c2'),46,150,40);
      // Same menu code as in the iPhone shell, with a local fixture for the
      // display capabilities. No input, mirroring or actual pairing required.
      await page.evaluate(async () => {
        const {default:P}=await import('/src/platform/platform.js');
        // Match the handset shell, not a desktop Mac with a touch screen.
        P.native=true;
        P.os='ios';
        const has=P.has;
        P.has=key=>key==='externalDisplay' || key==='display.controller' || has(key);
        Object.defineProperty(P.display,'external',{value:{width:1920,height:1080}});
        Object.defineProperty(P.fullscreen,'supported',{value:false});
        BK.app.menus.open('options');
      });
      const tv = await page.evaluate(async ()=>(await import('/src/i18n/index.js')).t('Play on TV'));
      const row = page.locator('.opt').filter({has:page.getByText(tv,{exact:true})});
      await photo('options',row,16,145,60);
      await row.tap();
      await photo('connected',page.locator('.tv-choice.go'),25,200,16);
      const art = await page.locator('.tv-picture').evaluate(el=>getComputedStyle(el).backgroundImage);
      assert.ok(art.includes('silicon-valley.webp') && (tag === 'en' || art.includes('data:image')), tag+' TV artwork');
      await page.setViewportSize({width:1024,height:768});
      await load('install=ios&get=app');
      const sheet = page.locator('.install-sheet');
      await ready(sheet);
      photos.install = await sheet.screenshot({type:'jpeg',quality:90});
      assert.deepEqual(errors,[]);
      for (const [key,buffer] of Object.entries(photos))
        await writeFile(join(dir,(key==='install'?'ios-':'tv-')+key+'.'+tag+'.jpg'),buffer);
      await writeFile(join(dir,'tv.'+tag+'.json'),JSON.stringify(positions)+'\n');
      console.log(tag, Object.keys(photos).join(', '));
    } catch(error) {
      console.error(tag,errors,await page.locator('body').innerText().catch(()=>''));
      throw error;
    } finally {await page.close();}
  }
} finally {await browser.close();server.close();}
