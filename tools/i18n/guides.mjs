// Localized visitor journey, using a checkout after i18n:packs or the built site.
import { chromium } from 'playwright';
import { takeSlot } from '../slot.mjs';
import { serve } from './serve.mjs';
import { resolve, join } from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import { TRACKS } from '../../src/content/tracks.js';
import { languages } from '../../src/i18n/index.js';
import assert from 'node:assert/strict';

const option = (flag, fallback) => process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag)+1] : fallback;
const tags = option('--lang', 'vi,es').split(',');
const root = resolve(option('--site', '.')), out = process.env.BK_I18N_SHOTS;
if (out) await mkdir(out, {recursive:true});
await takeSlot('guide translations');
const { origin, server } = await serve(root);
const browser = await chromium.launch();
const issues = [];
const published = process.argv.includes('--published');
try {
  for (const tag of tags[0] === 'all' ? Object.keys(languages).slice(1) : tags) {
    for (const [device,width,height,touch] of [['phone',390,844,true],['tablet',1024,768,true],['desktop',1280,800,false]]) {
      if (option('--device',device) !== device) continue;
      const context = await browser.newContext({viewport:{width,height}, locale:tag, isMobile:touch, hasTouch:touch, reducedMotion:'reduce', serviceWorkers:'block'});
      await context.addInitScript(()=>{
        Object.defineProperty(navigator,'share',{value:async data=>{window.shared=data;}});
      });
      const page = await context.newPage();
      page.setDefaultTimeout(9000);
      const stem = tag + '-' + device + '-';
      const report = msg => { const item = stem + new URL(page.url()).pathname+' '+msg; issues.push(item); console.warn(item); };
      page.on('pageerror', e=>report(e.message));
      page.on('console', m=>{if(m.type()==='error') report(m.text()+' '+m.location().url);});
      await page.route('**/api/**', route=>route.fulfill({json:{}}));
      const click = button => touch ? button.tap() : button.click();
      const shot = async (name, target=page) => {
        if (out) await target.screenshot({path:join(out,stem+name+'.png'),animations:'disabled'});
      };
      const ready = async () => {
        await page.locator('html[lang="'+tag+'"]').waitFor({state:'attached'});
        await page.evaluate(async()=>{await document.fonts.ready;});
        const excess = await page.evaluate(()=>document.documentElement.scrollWidth - innerWidth);
        if (excess>2) report('horizontal overflow '+excess);
      };
      const open = async path => { await page.goto(origin+path); await ready(); };
      try {
        for (const {id} of TRACKS) {
          if (process.argv.includes('--quick') && id !== 'wework-memorial') continue;
          await open('/tracks/'+id+'/');
          assert.equal(await page.locator('.mast .btn').getAttribute('data-race'), id);
          if (id === 'davos' && tag !== 'en') {
            const name = JSON.parse(await readFile(join(root,'i18n/packs/'+tag+'.site.json')))['Davos Circuit'];
            assert.equal(await page.locator('.forum-opener h1').textContent(),name+'.',tag+' full track name');
          }
          if (published) {
            const art=origin+'/tracks/'+id+'/poster.'+tag+'.jpg';
            const thumbnail=page.locator('.poster img');
            assert.equal(await thumbnail.evaluate(img=>img.src),art);
            const downloads=await page.locator('main a[download]').evaluateAll(links=>links.map(a=>a.href));
            assert.ok(downloads.includes(art) && downloads.every(url=>url===art),id+' poster downloads');
          }
          await shot(id);
          if (id !== 'wework-memorial') continue;
          const repair = page.locator('.repair'), button = repair.locator('[data-action=repair]');
          await click(button);
          await repair.locator('[role=status]').waitFor();
          await shot('neon',repair);
          const fit = await repair.evaluate(el=>{
            const [l,r] = [...el.querySelectorAll('text')].map(e=>e.getBBox());
            const o = el.querySelector('.loose').getBoundingClientRect(), socket = el.querySelector('ellipse').getBoundingClientRect();
            return l.x>=0 && r.x+r.width<=455 && r.x-(l.x+l.width)>=29 && Math.abs(o.x-socket.x)<3;
          });
          if (!fit) report('neon letters or bulb out of position');
          await click(button);
          if (published) {
            const preview = await context.request.get(origin + '/t/'+id+'/?hl='+tag);
            const html = await preview.text();
            assert.ok(html.includes('<html lang="'+tag+'"') && html.includes('/t/'+id+'/?hl='+tag+'"'));
            await click(page.locator('.send'));
            const data = await page.evaluate(()=>window.shared);
            assert.ok(data.url.endsWith('/tracks/'+id+'/'+tag+'.html'));
          }
          assert.equal(await repair.evaluate(el=>el.classList.contains('done')),false);
        }
        await open('/quiz/');
        // Automatic is the stored choice. The closed picker should still
        // tell a reader which language loaded, including after a reset.
        const footer = page.locator('footer .footer-language');
        const select = footer.getByRole('combobox');
        const language = async (active, preference) => {
          await page.locator('html[lang="'+active+'"] footer .language-name').waitFor();
          assert.equal(await footer.locator('.language-name').innerText(), languages[active]);
          assert.equal(await select.inputValue(), preference);
          assert.ok((await select.getAttribute('aria-label')).includes(languages[active]));
          const rect = await select.boundingBox();
          assert.ok(rect.height >= 44 && rect.x >= -1 && rect.x + rect.width <= width + 1);
        };
        await language(tag, 'auto');
        if (tag === 'vi' || tag === 'es') {
          const other = tag === 'vi' ? 'es' : 'vi';
          await select.selectOption(other);
          await language(other, other);
          await select.selectOption('auto');
          await language(tag, 'auto');
          assert.equal(await page.evaluate(()=>localStorage.getItem('bk-language')),null);
        }
        await shot('quiz');
        const answer = page.locator('.round:visible .answers a').first();
        for (let i=0;i<4;i++) await click(answer);
        await page.locator('.license').waitFor();
        await ready();
        await shot('license');
        await shot('footer', page.locator('.links'));
        if (!await page.locator('.links').evaluate(el=>[...el.children].every(node=>{
          const r = node.getBoundingClientRect();
          return r.left>=0 && r.right<=innerWidth+1;
        }))) report('clipped quiz links');
        if (published) {
          const dir = new URL(page.url()).pathname;
          const [file] = await Promise.all([page.waitForEvent('download'),click(page.locator('.pass a[download]'))]);
          const posted = await readFile(join(root,dir,'poster.'+tag+'.jpg'));
          assert.ok((await readFile(await file.path())).equals(posted),'Save picture should return the translated JPG');
          await click(page.locator('.pass button'));
          const shared = await page.evaluate(()=>window.shared);
          assert.ok(shared.url.endsWith(dir+tag+'.html'));
          const preview = new URL(shared.url).pathname;
          const reader = await browser.newPage({javaScriptEnabled:false});
          await reader.goto(origin+preview);
          assert.equal(await reader.locator('html').getAttribute('lang'),tag);
          assert.equal(await reader.locator('meta[property="og:title"]').getAttribute('content'),shared.title);
          assert.ok((await reader.locator('meta[property="og:image"]').getAttribute('content')).endsWith(dir+'poster.'+tag+'.jpg'));
          assert.equal(await reader.locator('.license').textContent(),await page.locator('.license').textContent());
          // Without scripts the benchmark needs an explanation, and the
          // TV setup button must still lead to readable instructions.
          if (device==='phone') {
            const copy=JSON.parse(await readFile(join(root,'i18n/packs/'+tag+'.site.json'),'utf8'));
            await reader.goto(origin+'/tracks/davos/'+tag+'.html');
            assert.equal(await reader.locator('.forum-opener h1').textContent(),copy['Davos Circuit']+'.');
            await reader.goto(origin+'/tracks/singularity-speedway/'+tag+'.html');
            const poster='poster.'+tag+'.jpg';
            assert.equal(await reader.locator('.poster').getAttribute('href'),poster);
            assert.equal(await reader.locator('.poster img').getAttribute('src'),poster);
            assert.ok((await reader.locator('script[type="application/ld+json"]').textContent()).includes('/'+poster));
            for (const stem of ['pit-wall','singularity-speedway/model-card']) {
              const name=stem.split('/').at(-1);
              const href=await reader.locator('a[href*="'+name+'."]').getAttribute('href');
              const url=new URL(href,reader.url());
              assert.equal(url.href,origin+'/tracks/'+stem+'.'+tag+'.txt');
              assert.equal((await context.request.get(url.href)).status(),200);
            }
            await reader.goto(origin+'/'+tag+'.html');
            assert.equal(await reader.locator('link[rel=manifest]').getAttribute('href'),'/manifest.'+tag+'.webmanifest');
            const data=await reader.locator('script[type="application/ld+json"]').textContent();
            assert.ok(data.includes('/og.'+tag+'.jpg'));
            const films=await reader.locator('html').getAttribute('data-films');
            if (films?.split(' ').some(id=>id.startsWith(tag+'-')))
              assert.doesNotMatch(data,/\/assets\/site\/(items|split|phone)\.webp/);
            await reader.goto(origin+'/tracks/kartbench/'+tag+'.html');
            assert.ok((await reader.locator('main').textContent()).includes(copy['Turn on JavaScript to run the test.']));
            await reader.goto(origin+'/download/tv/'+tag+'.html');
            const tv=reader.locator('main a[href="/support/'+tag+'.html#tv"]');
            assert.equal(await tv.textContent(),copy['TV setup']);
            await tv.click();
            assert.equal(await reader.locator('html').getAttribute('lang'),tag);
            assert.equal(await reader.locator('#tv').count(),1);
          }
          await reader.close();
          // The preview speaks the sender's language. The recipient has
          // explicitly selected another language on this same kind of device.
          const other = tag==='vi'?'es':'vi';
          await page.evaluate(tag=>localStorage.setItem('bk-language',tag),other);
          await page.goto(origin+preview+'?source=shared#result');
          await page.waitForURL(origin+dir+'?source=shared&hl='+other+'#result');
          await page.locator('html[lang="'+other+'"] .license').waitFor();
          const address = new URL(page.url());
          const canonical = new URL(await page.locator('link[rel=canonical]').getAttribute('href'));
          for (const link of [address,canonical]) {
            assert.equal(link.searchParams.get('hl'),other);
            assert.equal(link.searchParams.has('lang'),false);
          }
          // Share this page again after opening it in the other language.
          // Preview readers get the sender's license. The browser uses its own.
          await page.goto(origin+dir+'?hl='+tag);
          await page.locator('html[lang="'+other+'"] .pass button').waitFor();
          await click(page.locator('.pass button'));
          const again = await page.evaluate(()=>window.shared);
          assert.ok(again.url.endsWith(dir+other+'.html'));
          assert.equal(again.title,await page.locator('meta[property="og:title"]').getAttribute('content'));
          assert.ok((await page.locator('meta[property="og:image"]').getAttribute('content')).endsWith('/poster.'+other+'.jpg'));
          await page.evaluate(()=>localStorage.removeItem('bk-language'));
        }
        await open('/support/?lang='+tag);
        const help = page.locator('#starting-grid');
        await click(help.locator('summary').first());
        await help.locator('p:visible').first().waitFor();
        await shot('support');
        const controller=await page.locator('a[href*="/pad/"]').evaluate(a=>a.href);
        assert.equal(controller,origin+'/pad/?lang='+tag);
        if (device==='phone') {
          const saved=tag==='vi'?'es':'vi';
          await page.evaluate(other=>localStorage.setItem('bk-language',other),saved);
          await page.goto(controller);
          await page.locator('html[lang="'+tag+'"] .pad-language select').waitFor({state:'attached'});
          assert.equal(await page.evaluate(()=>localStorage.getItem('bk-language')),saved);
        }
        console.log('checked',tag,device);
      } finally { await context.close(); }
    }
  }
  assert.equal(issues.length,0,'See guide failures above');
} finally { await browser.close(); server.close(); }
