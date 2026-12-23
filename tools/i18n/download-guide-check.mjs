// Inventory, placeholder safety, and optional interaction checks against a build.
import assert from 'node:assert/strict';
import { globSync, readFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { parse, parseFragment } from 'parse5';
import { languages, validEntry } from '../../src/i18n/index.js';
import { qrSvg } from '../../src/ui/qr.js';
import { guideMessages, guideParts, guideText } from '../../src/site/guide-copy.js';
import { guideSupportURL, translateGuide } from '../../src/site/guide-localize.js';
import { systemLabels, systemPaths } from '../../src/site/system-labels.js';
import { manifestURL } from '../../src/site/windows-downloads.js';
import { filmPath } from '../../src/site/films.js';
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

const support='https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DDesktop&hl=en';
const mirror='https://support.apple.com/en-us/102661#mirroriOS';
const macHelp='https://support.apple.com/guide/mac-help/mchld7e543a0/27/mac/27';
assert.equal(guideSupportURL(support,'zh-Hant'),support.replace('hl=en','hl=zh-Hant'));
assert.equal(guideSupportURL(mirror,'vi'),mirror.replace('en-us','vi-vn'));
assert.equal(guideSupportURL(mirror,'hi'),mirror);
assert.equal(guideSupportURL(macHelp,'hi'),macHelp.replace('/guide/','/hi-in/guide/'));
assert.equal(guideSupportURL(support.replace('google.com','example.org'),'es'),support.replace('google.com','example.org'));
let still='../../assets/site/phone.webp';
const poster={getAttribute:()=>still,setAttribute:(key,value)=>{still=value;}};
const preview={dataset:{films:'vi-abcdef0123456789'},querySelectorAll:()=>[],querySelector:s=>s.startsWith('#art')?poster:null};
translateGuide(preview,null,'es');
assert.equal(still,'../../assets/site/phone.webp');
translateGuide(preview,null,'vi');
assert.equal(still,'/films/vi-abcdef0123456789/phone.webp');

const translated = globSync('i18n/locales/*/guide-*.json');
const installButton = (pack, action) => {
  const source = action + ' {b1}Install{end1}.';
  return guideParts(pack[source] || source, groups.get(source)).find(part => part.label).label;
};
for (const tag of Object.keys(languages).filter(tag => tag !== 'en')) {
  const pack = read('i18n/locales/' + tag + '/guide-desktop.json');
  assert.equal(installButton(pack, 'Select') !== installButton(pack, 'Choose'), ['hi', 'uk'].includes(tag), tag + ' Edge and Chrome installation buttons');
}
for (const source of systemPaths.keys()) assert.ok(inventory.has(source),'stale English reference: ' + source);
// English labels must survive translating and reordering the sentence.
// Don't give a returning tester contradictory steps or translate an app name.
const signatures = new Map([
  ['{b1}“Windows protected your PC”?{end1} Select {b2}More info{end2}.', 'Windows protected your PC · More info'],
  ['For the {b1}Billionaire Kart{end1} installer, choose {b2}Run anyway{end2} if it’s offered.', 'Run anyway'],
  ['Tap {b1}Accept{end1}, then {b2}Install{end2}. Returning tester? Tap {b3}Update{end3} if shown. Tap {b4}Open{end4} to play.', 'Accept → Install or Update → Open'],
  ['Use the arrows and {b1}OK{end1} to choose a race.', undefined],
  ['Open {b1}Options → Phone controllers{end1}.', undefined]
]);
for (const source of signatures.keys()) {
  assert.ok(inventory.has(source));
  assert.equal(systemLabels(source,source),undefined);
}
for (const path of translated) {
  for (const [key, value] of Object.entries(read(path))) {
    assert.ok(validEntry(key, value), path + ' fields: ' + key);
    if (groups.has(key)) assert.ok(guideParts(value, groups.get(key)), path + ' structure: ' + key);
    if (signatures.has(key)) assert.equal(systemLabels(key,value),signatures.get(key),path+' menu path');
  }
}
// The live Android guide positions the control within a cropped full-size
// picture. A misplaced frame can point at the opposite installer action.
for (const tag of Object.keys(languages).filter(tag=>tag!=='en')) {
  const dir='download/android/steps/16/'+tag;
  const layout=read(join(dir,'layout.json'));
  for (const role of ['files','prompt','settings','install','installed','menuApps','menuSearch','menuSpecial',
    'menuInstall','menuSource','menuSettings']) assert.ok(layout[role],dir+' misses '+role);
  for (const [role,rect] of Object.entries(layout)) {
    const file=join(dir,(role==='menuSearch'?'menuApps':role)+'.png');
    const img=readFileSync(file);
    assert.equal(img.readUInt32BE(16),1080,file);
    assert.equal(img.readUInt32BE(20),2400,file);
    const [top,bottom,x,y,w,h]=rect;
    assert.ok(top>=0 && bottom<=2400 && x>=0 && y>=top && w>0 && h>0 && x+w<=1080 && y+h<=bottom,file);
  }
}
console.log('Download guides:', pages.length, 'pages,', inventory.size, 'messages,', translated.length, 'translated batches checked.');

const option = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const site = option('--site');

// Parse the published files with no JavaScript, just as a crawler would.
// Compare their metadata to the interactive page and the approved copy.
function metadata(file) {
  const html = parse(readFileSync(file,'utf8')).childNodes.find(node=>node.tagName==='html');
  const head = html.childNodes.find(node=>node.tagName==='head');
  const fields = { lang: html.attrs.find(attr=>attr.name==='lang')?.value };
  function still(node) {
    if (node.tagName==='img' && node.attrs.some(a=>a.name==='id' && a.value==='art'))
      fields.art=node.attrs.find(a=>a.name==='src').value;
    for (const child of node.childNodes || []) still(child);
  }
  still(html);
  for (const node of head.childNodes) {
    if (node.tagName==='title') fields.title = node.childNodes[0].value;
    if (node.tagName!=='meta') continue;
    const attr=Object.fromEntries(node.attrs.map(a=>[a.name,a.value]));
    fields[attr.name || attr.property] = attr.content;
  }
  return fields;
}

if (site) {
  const { takeSlot } = await import('../slot.mjs');
  const { serve } = await import('./serve.mjs');
  const { tallyServer } = await import('../tally-server.mjs');
  const { chromium } = await import('playwright');
  const published = process.argv.includes('--published');
  await takeSlot('localized download guides');
  const browser = await chromium.launch(published && process.platform === 'darwin' ? {channel:'chrome'} : {});
  const { server } = await serve(resolve(site));
  const { origin, events } = await tallyServer((req, res) => server.emit('request', req, res));
  const shots = process.env.BK_I18N_SHOTS;
  const errors = [];
  try {
    if (shots) mkdirSync(shots, { recursive:true });
    for (const tag of option('--lang','es,vi').split(',')) for (const width of [390,820,1366]) {
      if (+option('--width', width) !== width) continue;
      const pack = read(join(site,'i18n/packs/'+tag+'.site.json'));
      const touch = width < 1000;
      const page = await browser.newPage({viewport:{width,height:844}, reducedMotion:'reduce', serviceWorkers:'block', hasTouch:touch, isMobile:touch});
      page.setDefaultTimeout(8000);
      page.on('pageerror', e => errors.push([page.url(),e.message]));
      page.on('console', msg => { if (msg.type()==='error') errors.push([page.url(),msg.text(),msg.location().url]); });
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.href === manifestURL) return route.fulfill({json:{},headers:{'Access-Control-Allow-Origin':'*'}});
        if (url.pathname === '/download/android.json') return route.fulfill({ json:{
          version:'1.2.3', build:123, name:'BillionaireKart-1.2.3.apk', url:'/download/BillionaireKart-1.2.3.apk', sha256:'a'.repeat(64), size:10000000
        } });
        if (url.pathname.endsWith('.apk') && route.request().method() === 'HEAD')
          return route.fulfill({ status:200, headers:{'Content-Length':'10000000'} });
        if (url.pathname === '/api/tally') return route.continue();
        if (url.pathname.startsWith('/api/') || /^\/download\/\w+\.json$/.test(url.pathname)) return route.fulfill({json:{}});
        return url.origin === origin ? route.continue() : route.abort();
      });
      const click = selector => touch ? page.tap(selector) : page.click(selector);
      events.length = 0;
      for (const path of pages) {
        const name = path.split('/')[1], label = tag + '-' + width + '-' + name;
        await page.goto(origin + '/download/' + name + '/?lang=' + tag);
        await page.waitForSelector('html[lang="' + tag + '"] main[translate="no"]', {state:'attached'});
        await page.waitForSelector('footer select', {state:'attached'});
        await page.evaluate(async () => {await document.fonts.ready;});
        const help = await page.locator('footer a[href*="/support/"]').first().getAttribute('href');
        assert.equal(new URL(help,page.url()).searchParams.get('lang'),tag);
        assert.doesNotMatch(await page.innerText('footer'),/Made by Roger/);
        for (const link of await page.locator('a[download],a[href*="apps.apple.com"],a[href*="github.com"],a[href*="testflight.apple.com"]').all())
          assert.doesNotMatch((await link.getAttribute('href')) || '',/[?&]lang=/);
        const check = async (step,count=0) => {
          // Wait for the image behind the overlay, including assets that
          // appear only after a TV or installer template is opened.
          await page.waitForFunction(count => {
            const images = [...document.querySelectorAll('#instructions [data-variant]:not([hidden]) .tvCrop img')];
            return images.length === count && images.every(img=>{
              const rect = img.getBoundingClientRect(), box = img.parentElement.getBoundingClientRect();
              return img.complete && img.naturalWidth && rect.width && box.height && rect.top <= box.top+1 &&
                rect.bottom >= box.bottom-1 && img.parentElement.classList.contains('loaded');
            });
          },count);
          await page.evaluate(async () => {
            await Promise.all([...document.querySelectorAll('main img')].filter(img=>{
              const rect = img.getBoundingClientRect();
              return rect.width && rect.height && rect.top < innerHeight && rect.bottom > 0;
            }).map(img=>img.decode()));
            await new Promise(r=>requestAnimationFrame(r));
          });
          if (published && count) for (const img of await page.locator('#instructions [data-variant]:not([hidden]) .tvCrop img').all()) {
            const src = await img.getAttribute('src');
            assert.ok(src.startsWith('/assets/site/support/tv-') && src.endsWith('.'+tag+'.jpg'),label+' '+src);
            assert.equal(await img.evaluate(node=>node.src===node.closest('a').href),true);
          }
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          if (overflow > 1) errors.push([label,step,'overflow',overflow]);
          const text = await page.innerText('main');
          assert.doesNotMatch(text, /\{(?:[a-z]+\d+|caption|model|version)\}/, label);
          assert.doesNotMatch(text, /Race on |Play in browser|Eight egos\./, label);
          for (const url of await page.locator('main a[href^="https://support."]').evaluateAll(links=>links.map(a=>a.href))) {
            const article=new URL(url);
            if (article.hostname==='support.google.com') {
              assert.equal(article.searchParams.get('hl'),tag,label+' '+url);
              if (article.pathname==='/chrome/answer/9658361')
                assert.equal(article.searchParams.get('co'),'GENIE.Platform=Desktop',label);
            }
            if (article.hostname==='support.apple.com') {
              assert.equal(url,guideSupportURL(article.pathname.endsWith('/102661')?mirror:macHelp,tag),label);
            }
          }
          if (shots) await page.screenshot({path:join(shots,label+'-'+step+'.png'),animations:'disabled'});
        };
        await check('start');
        if (published) {
          const source=metadata(join(site,path));
          const preview=metadata(join(site,'download',name,tag+'.html'));
          const image='/assets/site/og-'+name+'.'+tag+'.jpg';
          assert.equal(preview.lang,tag,label);
          assert.equal(preview.title,pack[source.title],label);
          assert.equal(preview.description,pack[source.description],label);
          assert.equal(preview['og:url'],source['og:url']+tag+'.html',label);
          for (const network of ['og:','twitter:']) {
            assert.equal(preview[network+'image'],new URL(image,source['og:url']).href,label);
            for (const field of ['title','description','image:alt'])
              assert.equal(preview[network+field],pack[source[network+field]],label);
          }
          assert.equal(await page.title(),preview.title,label);
          for (const field of ['og:url','og:image','twitter:image','og:image:alt','twitter:image:alt','description'])
            assert.equal(await page.getAttribute('meta:is([name="'+field+'"],[property="'+field+'"])','content'),preview[field],label);
          assert.deepEqual(await page.evaluate(async url=>{
            const img=new Image();
            img.src=url;
            await img.decode();
            return [img.naturalWidth,img.naturalHeight];
          },image),[1200,630],label);
          const replace = filmPath(tag,await page.getAttribute('html','data-films')) || (path=>path);
          const file = name === 'ios' || name === 'android' ? 'phone' : 'hero';
          assert.equal(new URL(preview.art,preview['og:url']).pathname,replace('/assets/site/'+file+'.webp'),label);
          const current = selector=>page.locator(selector).evaluate(el=>new URL(el.currentSrc).pathname);
          assert.equal(await current('#art'),replace('/assets/site/'+file+'.webp'),label);
          assert.equal(await page.getAttribute('#film','src'),null);
          await click('#motion');
          await page.waitForFunction(()=>document.querySelector('#film').currentTime>0);
          assert.equal(await current('#film'),replace('/assets/site/hero.mp4'),label);
          await click('#motion');
        }
        await click(({ios:'#webApp',mac:'#web',windows:'#win-web'})[name] || '#primary');
        if (name === 'linux') {
          // The direct release feed is empty here. The Store and web app are independent.
          assert.equal(await page.innerText('[data-route="snap"] small'), pack['Automatic updates']);
          assert.equal(await page.locator('#options .method:visible').count(), 2);
          await check('install options');
          await click('[data-route="snap"]');
          assert.equal(await page.getAttribute('#instructions .stepLink', 'href'), 'https://snapcraft.io/billionaire-kart');
          // A strict Snap reads gamepads only after the second command.
          assert.deepEqual(await page.locator('#instructions code').allInnerTexts(),
            ['sudo snap install billionaire-kart', 'sudo snap connect billionaire-kart:joystick']);
          if (touch) await page.locator('#instructions code').first().selectText(); else await click('#instructions code');
          await check('snap');
          await click('#previous');
          await click('[data-route="web"]');
        }
        if (name === 'android') {
          // The language can come from this link, independently of the
          // browser and model. Never substitute an unrelated Android version.
          await page.selectOption('#device','pixel');
          await page.selectOption('#osVersion','16');
          // Stock Android and Samsung can give the same control different
          // names. Check both the native picker and the other shared steps.
          const phoneLabels = async samsung => {
            const marked = (start,id) => Object.entries(pack).find(([key])=>key.startsWith(start))[1]
              .split('{b'+id+'}')[1].split('{end'+id+'}')[0];
            const downloads = marked(samsung ? 'Open {b1}My Files{end1},' : 'Missed it? Open {app1}',2);
            const settings = marked(samsung ? 'Open {b1}Settings{end1} and tap {b2}Security and privacy' :
              'Tap {b1}Settings{end1}. Look for',1);
            assert.equal(await page.textContent('#fileRoute b:not(#filesApp)'),downloads,label);
            assert.equal(await page.textContent('#transfer b'),downloads,label);
            assert.equal(await page.textContent('#sourceStep [data-mode=settings] b'),settings,label);
            assert.equal(await page.getAttribute('#promptChoice option[value=settings]','data-local-label'),settings,label);
            if (samsung) assert.equal(await page.textContent('#myFiles .tile'),downloads,label);
          };
          await phoneLabels(false);
          // A closed select silently shortens its text without overflowing
          // the page. Measure the native field with all choices in this font.
          assert.ok(await page.locator('#device').evaluate(async device => {
            await document.fonts.ready;
            const natural = device.cloneNode(true);
            natural.removeAttribute('id');
            natural.style.cssText = 'position:fixed;visibility:hidden;width:max-content;max-width:none';
            device.after(natural);
            const fits = natural.offsetWidth <= device.offsetWidth + 1;
            natural.remove();
            return fits;
          }),label+' truncated device choice');
          const shot = async (role,file=role)=>{
            const url='steps/16/'+tag+'/'+file+'.png';
            const figure=page.locator('figure[data-shot="'+role+'"]');
            await figure.locator('img[src="'+url+'"]').waitFor();
            await figure.scrollIntoViewIfNeeded();
            const frame=await figure.evaluate(async el=>{
              const img=el.querySelector('img');
              await img.decode();
              const a=el.querySelector('a'),mark=el.querySelector('i').getBoundingClientRect();
              const box=a.getBoundingClientRect();
              return img.src===a.href && img.naturalWidth===1080 && img.naturalHeight===2400 &&
                mark.width>1 && mark.height>1 && mark.left>=box.left-1 && mark.top>=box.top-1 &&
                mark.right<=box.right+1 && mark.bottom<=box.bottom+1;
            });
            assert.ok(frame,label+' '+role+' has missing or clipped artwork');
          };
          await shot('files');
          await click('#nextStep');
          await shot('prompt');
          await shot('settings');
          await check('android16-permission');
          await page.selectOption('#promptChoice','manual');
          assert.equal(await page.locator('#promptChoice').inputValue(),'manual');
          assert.equal(await page.locator('#whichPrompt .guide-choice > div').textContent(),pack["I can’t find the switch"]);
          for (const role of ['menuApps','menuSpecial','menuInstall','menuSource']) await shot(role);
          await shot('settings','menuSettings');
          await check('android16-manual');
          await page.selectOption('#promptChoice','settings');
          assert.equal(await page.locator('#whichPrompt .guide-en > :last-child').textContent(),'Settings');
          await click('#nextStep');
          await shot('install');
          await shot('installed');
          await check('android16-install');
          await click('#backStep');
          await click('#backStep');
          await page.selectOption('#device','samsung');
          await page.selectOption('#osVersion','14');
          await phoneLabels(true);
          await page.selectOption('#device','pixel');
          await phoneLabels(false);
          await page.selectOption('#device','samsung');
          await page.selectOption('#osVersion','14');
          assert.equal(await page.locator('#fileRoute .guide-en > :last-child').textContent(),'My Files → Downloads');
          assert.equal(await page.getAttribute('#apkFile','download'), 'BillionaireKart-1.2.3.apk');
          assert.equal(await page.textContent('#apkHash'),'a'.repeat(64));
          await click('#nextStep');
          await page.selectOption('#promptChoice','manual');
          const menuLabels = page.locator('#menuText .guide-en');
          assert.ok((await menuLabels.count()) > 1);
          assert.match((await menuLabels.allTextContents()).join(' '), /Install unknown apps/);
          const localized = await page.locator('#menuText').evaluate(el => {
            const copy = el.cloneNode(true);
            for (const line of copy.querySelectorAll('.guide-en')) line.remove();
            return copy.textContent;
          });
          assert.doesNotMatch(localized, /Open Settings|Install unknown apps/);
          await check('permission');
          await click('#skip');
          assert.doesNotMatch(await page.innerText('#nextStep'), /Done/);
          const installed = page.locator('figure[data-shot=install]');
          await installed.scrollIntoViewIfNeeded();
          await installed.locator('img').first().evaluate(img=>img.decode());
          assert.equal(await installed.locator('a').getAttribute('href'),'steps/android-14-install.png');
          assert.doesNotMatch(await installed.locator('a').getAttribute('aria-label'),/Open full screenshot/);
        }
        if (name === 'ios') {
          await page.selectOption('#device','iPad');
          assert.equal(await page.inputValue('#device'),'iPad');
          assert.doesNotMatch(await page.innerText('#shareStep'), /Tap Share/);
          await page.locator('.game-install').scrollIntoViewIfNeeded();
          if (published) assert.equal(await page.getAttribute('.game-install img','src'),'/assets/site/support/ios-install.'+tag+'.jpg');
          await check('ipad');
          await click('#primary');
          await page.locator('.invitation').scrollIntoViewIfNeeded();
        }
        if (name === 'mac') {
          await page.selectOption('#browser','safari');
          assert.equal(await page.textContent('#browserName'),pack.Safari || 'Safari');
          assert.doesNotMatch(await page.innerText('#install'), /Install the web app/);
        }
        if (name === 'tv') for (const method of ['wireless','cable','controller','friends']) {
          if (method !== 'wireless') await click('#previous');
          const selector = '[data-route="'+method+'"]';
          const original = await page.getAttribute(selector,'data-title');
          await click(selector);
          assert.notEqual(await page.innerText('#how'),original);
          await check(method, ['controller','friends'].includes(method) ? 1 : 0);
          if (method==='controller') {
            await click('#instructions label:has(input[value="app"])');
            await check('controller-app',2);
          }
        }
        if (name === 'windows') {
          // The browsers share an English button name, but use different
          // translations in Ukrainian and Hindi. Switch the whole path together.
          const install = page.locator('#win-guide [data-method=web] li:nth-child(3) b:visible');
          for (const [key, browserName, action] of [['chrome','Google Chrome','Choose'], ['edge','Microsoft Edge','Select']]) {
            await click('label:has([name="win-browser"][value="' + key + '"])');
            assert.deepEqual(await page.locator('#win-guide b[data-browser]:visible').allTextContents(), [browserName], label);
            assert.deepEqual(await install.allTextContents(), [installButton(pack,action)], label + ' ' + browserName);
          }
          await page.waitForSelector('.win-shot img[src^="data:image/svg+xml"]', {state:'attached'});
          await click('#primary');
          await page.waitForSelector('.win-shot[href="run-anyway.svg"] img[src^="data:image/svg+xml"]');
          const hints=page.locator('.win-prompt .guide-en[lang=en][dir=ltr][translate=no] > :last-child');
          assert.deepEqual(await hints.allTextContents(), ['Windows protected your PC · More info','Run anyway']);
          assert.ok(await page.locator('.win-shot[href="run-anyway.svg"] img').evaluate(async img=>{
            await img.decode();
            const svg = new DOMParser().parseFromString(decodeURIComponent(img.src.split(',')[1]),'image/svg+xml');
            const x = +svg.querySelector('rect[y="693"]').getAttribute('x');
            const rect = img.getBoundingClientRect();
            return rect.x + rect.width * x / 960 >= img.parentElement.getBoundingClientRect().x;
          }), label+' clipped example');
          await click('.win-shot');
          await check('example1');
          // Rotating the phone with the example open must leave both actions
          // visible. A tap helper could otherwise scroll a clipped button in.
          const example = page.locator('#win-example[open]');
          async function visibleExample(action) {
            await page.waitForFunction(text => document.querySelector('#win-caption .guide-en > :last-child')?.textContent === text,action);
            assert.ok(await example.evaluate(async dialog => {
              await document.fonts.ready;
              await dialog.querySelector('img').decode();
              const frame = dialog.getBoundingClientRect();
              return dialog.scrollWidth <= dialog.clientWidth + 1 && dialog.scrollHeight <= dialog.clientHeight + 1 &&
                [...dialog.querySelectorAll('button')].every(button => {
                  const box = button.getBoundingClientRect();
                  return box.height >= 44 && box.top >= frame.top && box.bottom <= frame.bottom &&
                    box.top >= 0 && box.bottom <= innerHeight;
                });
            }),label+' hidden example controls for '+action);
          }
          if (width === 390) await page.setViewportSize({width:568,height:320});
          await visibleExample('More info');
          await click('#win-other');
          await visibleExample('Run anyway');
          if (width === 390) await page.setViewportSize({width,height:844});
          await check('example2');
          await page.keyboard.press('Escape');
          await example.waitFor({state:'hidden'});
        }
        await page.waitForSelector('#guide');
        if (name !== 'tv') await check('steps');
        // No reader leaves a page this soon after a choice. Let its tracker start.
        await page.evaluate(() => import('/src/core/tally.js').then(() => {}));
        if (name==='mac' && published) {
          await page.selectOption('#platform','../tv/');
          await page.waitForURL(origin+'/download/tv/?lang='+tag);
        }
        if (!touch && published && (name==='ios' || name==='android')) {
          // A camera should open the guide directly. A pasted link gets the
          // sender's artwork but keeps the receiver's own language preference.
          const link=metadata(join(site,path))['og:url'];
          assert.ok(await page.locator('.mobile-qr .code svg').evaluate((svg,source)=>{
            const ref=document.createElement('template');
            ref.innerHTML=source;
            return svg.isEqualNode(ref.content.firstElementChild);
          },await qrSvg(link)),label+' should encode the direct URL');
          await page.evaluate(()=>{
            Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text;}}});
          });
          await click('.mobile-qr .copy');
          const copied=await page.evaluate(()=>window.copied);
          assert.equal(copied,link+tag+'.html',label);
          const receiver=tag==='vi'?'es':'vi';
          await page.evaluate(language=>localStorage.setItem('bk-language',language),receiver);
          await page.goto(origin+new URL(copied).pathname+'?source=shared#guide');
          await page.waitForURL(origin+new URL(link).pathname+'?source=shared&hl='+receiver+'#guide');
          await page.waitForSelector('html[lang="'+receiver+'"] main[translate=no]',{state:'attached'});
          await page.evaluate(()=>localStorage.removeItem('bk-language'));
          console.log('Verified QR and copied preview:',name,tag+' → '+receiver);
        }
        if (name==='android' && tag==='vi' && width===390) {
          // One corrupt asset must restore its own original frame and link.
          await page.route('**/steps/16/vi/prompt.png',route=>route.fulfill({contentType:'image/png',body:'corrupt'}));
          await page.reload();
          await click('#primary');
          await page.selectOption('#device','pixel');
          await page.selectOption('#osVersion','16');
          await click('#nextStep');
          await page.waitForSelector('[data-shot="settings"] img[src="steps/16/vi/settings.png"]');
          await page.waitForSelector('[data-shot="prompt"] a[href="steps/bk-prompt.png"]');
          await page.locator('[data-shot="prompt"] img').evaluate(img=>img.decode());
        }
      }
      // Which steps the TV guide opens first depends on the computer that runs this.
      const recorded = () => [...new Set(events.filter(e=>e.p?.choice).map(({n,p}) =>
        [n==='command_copy' ? 'copied' : 'chose', p.page, p.choice, p.page==='tv' ? '' : p.step].filter(Boolean).join(' ')))].sort();
      const expected = ['chose android primary', 'chose android primary install', 'chose android primary manual',
        'chose android primary permission', 'chose android primary settings', 'chose ios primary', 'chose ios webApp',
        'chose linux snap', 'chose linux web', 'chose mac webapp', 'chose steam webapp', 'chose tv app-controller', 'chose tv cable', 'chose tv friends',
        'chose tv phone-controller', 'chose tv wireless', 'chose windows direct', 'chose windows web', 'copied linux snap'];
      // Each page was open for a moment only. The last one sends what the others could not.
      for (let i=0; i<75 && recorded().length<expected.length; i++) await page.waitForTimeout(200);
      assert.deepEqual(recorded(), expected, tag+' '+width);
      assert.deepEqual([...new Set(events.filter(e=>e.n==='page').map(({p})=>[p.name,p.guide].filter(Boolean).join(' ')))].sort(),
        ['download android','download ios','download linux','download mac','download steam','download windows','tvguide'], tag+' '+width);
      if (published) {
        await page.goto(origin+'/support/?lang='+tag);
        await page.waitForSelector('html[lang="'+tag+'"] footer select',{state:'attached'});
        for (const name of ['players','touch','menu','controller']) {
          const img=page.locator('img[src$="/'+name+'.'+tag+'.jpg"]').first();
          await img.evaluate(async node=>{node.loading='eager';await node.decode();});
        }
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
