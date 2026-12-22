// Block the whole game, including its translation module, on a published site.
// The inline launcher must still offer a working retry in the requested language.
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import { serve } from './serve.mjs';
import { launchBrowser } from '../browser.mjs';
import { takeSlot } from '../slot.mjs';

await takeSlot('localized launch');
const root = resolve(process.argv[2] || '_site');
const original = JSON.parse(await readFile(join(root,'manifest.webmanifest')));
const { server, origin } = await serve(root);
const browser = await launchBrowser(), out = process.env.BK_I18N_SHOTS;
if (out) await mkdir(out,{recursive:true});
try {
  for (const [tag, preference, width, height, native] of [
    ['vi','vi-VN',390,844], ['es','es-MX',820,1180], ['zh-Hant','zh-TW',1280,720],
    ['zh-Hans','auto',1280,720], ['ar','ar',844,390,true], ['es','es-419',844,390,true],
  ]) {
    const page = await browser.newPage({ locale:'zh-CN', viewport:{width,height}, serviceWorkers:'block' });
    const pack = JSON.parse(await readFile(join(root,'i18n/packs',tag+'.json')));
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error' && !m.location().url.endsWith('/src/main.js')) errors.push(m.text()+' '+m.location().url);});
    await page.route('**/api/**',route=>route.fulfill({json:{}}));
    await page.route('**/healthz',route=>route.fulfill({json:{ok:true}}));
    await page.route('**/src/main.js',route=>route.fulfill({status:503}),{times:1});
    await page.addInitScript(({native,preference})=>{
      localStorage.setItem('bk-language','fr');
      if (native) window.BKShell={languages:['en-US'],launchUrl:'bkart://open/play?lang='+preference,post(){}};
    }, {native,preference});
    await page.goto(origin+'/play?go=menu'+(native?'':'&lang='+preference));
    const message=page.locator('.boot-fail span'), retry=page.locator('.boot-fail button');
    await retry.waitFor({timeout:5000});
    assert.equal(await message.textContent(),pack["The game didn't load."]);
    assert.equal(await retry.textContent(),pack[native?'Try again':'Reload']);
    assert.equal(await page.locator('#boot').getAttribute('dir'),tag==='ar'?'rtl':'ltr');
    const url = await page.locator('link[rel=manifest]').evaluate(el=>el.href);
    if (native) assert.equal(url,origin+'/manifest.webmanifest');
    else {
      const manifest=await (await page.request.get(url)).json();
      assert.equal(manifest.lang,tag);
      assert.equal(manifest.description,pack[original.description]);
      assert.equal(manifest.id,original.id);
    }
    await page.evaluate(()=>BKBoot.fail('webgl'));
    assert.equal(await message.textContent(),pack[native?'3D graphics are unavailable. Try restarting the app.':'3D graphics are unavailable. Try another browser.']);
    if (out) await page.screenshot({path:join(out,tag+(native?'-app':'')+'.png')});
    if (!native) {
      await retry.click();
      await page.waitForFunction(tag=>!document.getElementById('boot') && document.documentElement.lang===tag && window.BK?.app?.menus?.screen?.spec.name==='main',tag,{timeout:24000});
      assert.equal(await page.evaluate(()=>localStorage.getItem('bk-language')),'fr');
    }
    assert.deepEqual(errors,[]);
    await page.close();
    console.log(tag,native?'app':'web','OK');
  }
} finally {
  await browser.close(); server.close();
}
