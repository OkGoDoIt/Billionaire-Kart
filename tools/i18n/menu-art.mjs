// Small photos in settings reuse the same painted signs as the track chooser.
// A temporary room supplies real screen choices without connecting to production.
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { takeSlot } from '../slot.mjs';
import { launchBrowser } from '../browser.mjs';
import { serve } from './serve.mjs';
import { languages } from '../../src/i18n/index.js';

const out = process.env.BK_I18N_SHOTS;
if (out) await mkdir(out,{recursive:true});
await takeSlot('localized menu previews');
const browser = await launchBrowser();
const {origin,server} = await serve(resolve(process.argv[2] || '.'));
const errors=[];
try {
  for (const tag of process.argv[3] === 'all' ? Object.keys(languages).slice(1) : (process.argv[3] || 'vi,es').split(',')) {
    const page=await browser.newPage({locale:tag,viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
    page.on('console', m=>{if(m.type()==='error') errors.push(m.text());});
    page.on('pageerror', e=>errors.push(e.message));
    await page.route('**/api/**', route=>route.fulfill({json:{}}));
    await page.route('**/healthz',route=>route.fulfill({json:{ok:true}}));
    await page.goto(origin+'/play?go=options&lang='+tag);
    await page.waitForFunction(tag=>document.documentElement.lang===tag && !document.getElementById('boot') &&
      window.BK?.app?.menus?.screen?.spec?.name==='options' && !BK.app.wipe.active,tag);
    await page.evaluate(async()=>{
      const {screenChoices}=await import('/src/ui/private-guest.js');
      const menus=BK.app.menus;
      const members=['elon','bill'].map((racer,i)=>({id:i+1,screen:i+1,kind:i?'TV':'phone',connected:true,
        name:i?'Van':'Leo',racer,label:i?'Blue TV':'Red phone'}));
      menus.s_privateScreens=()=>screenChoices({menus,you:1,room:{members,code:'BKAR'},nameOf:()=>members[0].name});
    });
    for (const [width,height] of [[390,844],[320,568],[667,375],[1024,768],[1280,720]]) {
      await page.setViewportSize({width,height});
      for (const [name,selector] of [['gasPedal','.pedal-demo'],['privateScreens','.pr-views > span'],['tv','.tv-picture']]) {
        if (name!=='gasPedal' && (width===320 || width===667 || !['vi','es'].includes(tag))) continue;
        const label = tag+'-'+width+'-'+name;
        await page.evaluate(name=>BK.app.menus.open(name), name);
        await page.waitForFunction(()=>!BK.app.wipe.active);
        const photo=page.locator(selector).first();
        await photo.waitFor({timeout:6000});
        const background=await photo.evaluate(el=>getComputedStyle(el).backgroundImage);
        assert.ok(background.includes('silicon-valley.webp') && background.includes('data:image/png'),label);
        if (name==='gasPedal') {
          const buttons=page.locator('.pedal-picker .chip');
          const left=await page.evaluate(()=>BK.app.save.settings.gasLeft);
          const checkSpace=async()=> {
            const gaps=await photo.locator('.tc-zone').evaluateAll(zones=>zones.map(zone=>{
              const side=zone.classList.contains('tc-left') ? 0 : 1;
              const text=zone.querySelector('.pedal-guide').getBoundingClientRect();
              const knob=zone.querySelector('.tc-foot,.tc-knob').getBoundingClientRect();
              const bounds=zone.getBoundingClientRect();
              return [knob.top-text.bottom,bounds.bottom-knob.bottom,
                (side ? bounds.left : bounds.right)-zone.parentElement.getBoundingClientRect().left - bounds.width];
            }));
            if (gaps.length!==2 || !gaps.every(([above,below,x])=>above>=4 && below>=0 && Math.abs(x)<1)) errors.push([label,gaps]);
          };
          await checkSpace();
          await buttons.nth(left ? 1 : 0).tap();
          assert.equal(await page.evaluate(()=>BK.app.save.settings.gasLeft),!left);
          await checkSpace();
          await buttons.nth(left ? 0 : 1).tap();
          const head=await page.locator('.screen-gasPedal h1').boundingBox();
          if(head?.y < -1) errors.push([label,'heading clipped',head.y]);
        }
        if(out) await page.screenshot({path:join(out,label+'.png'),animations:'disabled'});
        await page.evaluate(()=>BK.app.menus.back());
        await page.waitForFunction(()=>!BK.app.wipe.active);
        console.log(label);
      }
    }
    await page.close();
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); server.close(); }
