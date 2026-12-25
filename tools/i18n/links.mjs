// Browser and native URLs should select a pack for one launch, independently
// of the recipient's stored preference and without abandoning an active race.
import './need-packs.mjs';
import assert from 'node:assert/strict';
import { resolve,join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { serve } from './serve.mjs';
import { launchBrowser } from '../browser.mjs';
import { takeSlot } from '../slot.mjs';

await takeSlot('language links');
const {server,origin}=await serve(resolve(process.argv[2] || '.'));
const browser=await launchBrowser();
const out = process.env.BK_I18N_SHOTS;
if(out) await mkdir(out,{recursive:true});
try {
  const errors=[];
  const page=await browser.newPage({locale:'en-US',timezoneId:'America/Los_Angeles',viewport:{width:1280,height:720},serviceWorkers:'block'});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text()+' '+m.location().url);});
  await page.route('**/healthz',r=>r.fulfill({json:{ok:true}}));
  await page.route('**/api/**',r=>r.fulfill({json:{}}));
  await page.addInitScript(()=>{
    if(!localStorage.getItem('bk-language'))localStorage.setItem('bk-language','fr');
    if(!sessionStorage.getItem('native'))return;
    const launchUrl = sessionStorage.getItem('cold');
    sessionStorage.removeItem('cold');
    let send;
    window.openLink=url=>send(JSON.stringify({v:1,ev:'link.open',data:{url}}));
    window.BKShell={
      v:1,platform:'ios',os:'ios',form:'desktop',store:'dev',mode:'bundled',caps:['links'],languages:['en-US'],region:'US',units:sessionStorage.units,
      liveOrigin:location.origin,bundledBuild:'0'.repeat(40),launchUrl,
      listen(fn){send=fn;},
      post(text){
        const m=JSON.parse(text);
        if(m.cmd==='app.ready')window.appLanguage=m.args.language;
        if(m.id)queueMicrotask(()=>send(JSON.stringify({v:1,re:m.id,ok:false,error:'unsupported'})));
      }
    };
  });
  async function check(lang,screen,native=false) {
    try {
      await page.waitForFunction(([tag,name,app])=>document.documentElement.lang===tag && (!app || window.appLanguage===tag) &&
        !document.getElementById('boot') && window.BK?.app?.menus?.screen?.spec?.name===name && !BK.app.wipe.active,[lang,screen,native],{timeout:18000});
    } catch(e) {
      console.error(await page.evaluate(()=>[location.href,history.state,document.documentElement.lang,window.appLanguage,window.BK?.app?.menus?.screen?.spec?.name]),errors.slice(0,3));
      throw e;
    }
    assert.equal(await page.evaluate(()=>localStorage.getItem('bk-language')),'fr');
    if(out) await page.screenshot({path:join(out,lang+'-'+screen+'-'+(native?'app':'web')+'.png'),animations:'disabled'});
    console.log(lang,screen,native?'app':'web');
  }
  const speed = async expected=>assert.equal(await page.evaluate(async()=>(await import('/src/core/units.js')).METRIC),expected);
  const speedRow = async()=>page.locator('.screen-options button.opt').filter({hasText:await page.evaluate(async()=>(await import('/src/i18n/index.js')).t('Speed unit'))});
  await page.goto(origin+'/?lang=vi-VN');
  await page.locator('html[lang=vi] .hero .language-shortcut').waitFor();
  const play = new URL(await page.locator('.hero .play').first().evaluate(el=>el.href));
  assert.equal(play.searchParams.get('lang'),'vi-VN');
  play.searchParams.set('go','menu');
  await page.goto(play.href);
  await check('vi','main');
  await speed(false);
  // Two platform APIs for the primary preference can differ in what they retain.
  assert.deepEqual(await page.evaluate(async()=>{
    const units=await import('/src/core/units.js');
    const read=(languages,language)=>{
      Object.defineProperties(navigator,{languages:{value:languages,configurable:true},language:{value:language,configurable:true}});
      units.configureUnits('vi');
      return units.METRIC;
    };
    return [read(['es-US-u-ms-metric'],'es-US'),read(['es-US'],'es-US-u-ms-metric'),
      read(['es-US','fr-FR-u-ms-metric'],'es-US')];
  }),[true,true,false]);
  await page.goto(origin+'/play?go=options&lang=es_MX&lang=vi');
  await check('es','options');
  const resume=opts=>page.evaluate(async args=>(await import('/src/core/server.js')).goQuery(args),opts);
  assert.equal(await resume({room:'BCDF',screen:2}),'?go=online&room=BCDF&screen=2&lang=es-MX');
  await page.goto(origin+'/play'+await resume({go:'options'}));
  await check('es','options');
  await speed(false);
  await page.goto(origin+'/play?lang=es-US&go=options');
  await check('es','options');
  await speed(false);
  await (await speedRow()).click(); // automatic -> km/h
  await speed(true);
  await page.goto(origin+'/play?lang=es-US&go=options');
  await check('es','options');
  await speed(true);
  await (await speedRow()).click(); // km/h -> mph
  await speed(false);
  await page.goto(origin+'/play?lang=vi&go=options');
  await check('vi','options');
  await speed(false);
  await (await speedRow()).click(); // mph -> automatic
  await speed(false);
  await page.goto(origin+'/play?lang=bogus&go=menu');
  await check('fr','main');
  assert.equal(await resume({room:'BCDF'}),'?go=online&room=BCDF');
  await page.evaluate(()=>{sessionStorage.native='1';sessionStorage.units='metric';sessionStorage.cold='bkart://open/play?lang=vi-u-ms-ussystem';});
  await page.goto(origin+'/play');
  await check('vi','main',true);
  assert.equal(await resume({watch:'BCDF'}),'?go=online&watch=BCDF&lang=vi-u-ms-ussystem');
  await speed(true);
  const deliver=url=>page.evaluate(url=>openLink(url),url);
  await deliver('https://billionaire-kart.okgodoit.com/play?lang=es-MX&go=options');
  await check('es','options',true);
  assert.equal(await resume({go:'menu'}),'?go=menu&lang=es-MX');
  assert.equal(await page.evaluate(()=>history.state?.bkLanguageLink),undefined);
  await speed(true);
  // Release the system preference. The US time zone now decides for both languages.
  await page.evaluate(()=>sessionStorage.removeItem('units'));
  await deliver('bkart://open/play?lang=es-US&go=howto');
  await check('es','howto',true);
  await speed(false);
  await deliver('https://example.org/play?lang=vi');
  await deliver('bkart://open/play?lang=not_a_language');
  await page.waitForTimeout(500);
  await check('es','howto',true);
  await deliver('bkart://open/t/davos/?lang=vi');
  await check('vi','racers',true);
  assert.equal(await page.evaluate(()=>BK.app.save.data.last.track),'davos');
  for (const [language,unit,next] of [['vi','mph','es-US'],['es','mi/h','vi']]) {
    await page.evaluate(()=>{
      const app=BK.app;
      app.motionNeedsTap=false;
      app.flow={mode:'vs',players:1,devices:['any'],racers:['elon'],cc:100,level:'normal'};
      app.menus.reset('main');
      app.startSingle('davos');
    });
    await page.waitForFunction(()=>BK.app.session && !BK.app.attract && !BK.app.wipe.active);
    await page.evaluate(()=>BK.app.session.skipIntro?.());
    await page.waitForFunction(()=>BK.app.session.race?.state==='racing');
    await page.keyboard.down('ArrowUp');
    await page.waitForFunction(()=>Number(document.querySelector('.hud-speed b').textContent)>18);
    await page.keyboard.up('ArrowUp');
    assert.equal(await page.locator('.hud-speed span').first().textContent(),unit);
    if(out) await page.screenshot({path:join(out,language+'-davos.png')});
    await deliver('bkart://open/play?lang='+next+'&go=menu');
    await page.waitForTimeout(850);
    assert.deepEqual(await page.evaluate(()=>[document.documentElement.lang,BK.app.pendingLink?.lang,BK.app.session.race.state]),[language,next,'racing']);
    await page.evaluate(()=>BK.app.quitToMenu());
    await check(next.split('-')[0],'main',true);
  }
  await deliver('bkart://open/play?lang=auto&go=menu');
  await check('en','main',true);
  await page.goto(origin+'/play?go=menu');
  await check('fr','main',true);
  // Choosing the current preview explicitly must make it stick on the next launch.
  await page.evaluate(()=>sessionStorage.removeItem('native'));
  await page.goto(origin+'/?lang=vi');
  await page.locator('html[lang=vi] .hero .language-shortcut').click();
  await page.locator('.site-languages button[lang=vi][aria-pressed=true]').click();
  await page.waitForURL(origin+'/');
  await page.locator('html[lang=vi] .hero .language-shortcut').waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('bk-language')),'vi');

  // A default en-US browser in a Canadian time zone keeps English and gets kilometres.
  // Both translated options screens should say what Automatic is actually showing.
  for (const [lang,width,height] of [['en',1280,720],['vi',390,844],['es',1024,768]]) {
    const local=await browser.newPage({locale:'en-US', timezoneId:'America/Toronto', viewport:{width,height},
      hasTouch:lang!=='en',isMobile:lang!=='en',serviceWorkers:'block'});
    local.on('pageerror',e=>errors.push(e.message));
    local.on('console',m=>{if(m.type()==='error')errors.push(m.text()+' '+m.location().url);});
    await local.route('**/healthz',r=>r.fulfill({json:{ok:true}}));
    await local.route('**/api/**',r=>r.fulfill({json:{}}));
    const code=lang==='en'?'auto':lang==='vi'?'vi':'es-US';
    await local.goto(origin+'/play?go=options&lang='+code);
    await local.waitForFunction(tag=>document.documentElement.lang===tag && !document.getElementById('boot') && document.querySelector('.screen-options') &&
      !window.BK?.app?.wipe.active,lang,{timeout:18000});
    const auto=local.locator('.screen-options button.opt').filter({hasText:'(km/h)'});
    await auto.waitFor();
    assert.ok(await auto.evaluate(b=>b.scrollWidth<=b.clientWidth && b.querySelector('span').getBoundingClientRect().width>40));
    if(out)await local.screenshot({path:join(out,lang+'-canada.png'),animations:'disabled'});
    if(lang==='en')await auto.click();else await auto.tap();
    assert.equal(await local.evaluate(()=>BK.app.save.data.settings.speedUnit),'km/h');
    await local.close();
    console.log(lang,'Toronto, Automatic → km/h');
  }
  assert.deepEqual([...new Set(errors)],[]);
} finally {await browser.close(); server.close();}
