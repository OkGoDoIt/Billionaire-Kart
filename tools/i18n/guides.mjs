// Localized visitor journey, using a checkout after i18n:packs or the built site.
import { chromium } from 'playwright';
import { takeSlot } from '../slot.mjs';
import { serve } from './serve.mjs';
import { resolve, join } from 'node:path';
import { mkdir } from 'node:fs/promises';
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
try {
  for (const tag of tags[0] === 'all' ? Object.keys(languages).slice(1) : tags) {
    for (const [device,width,height,touch] of [['phone',390,844,true],['tablet',1024,768,true],['desktop',1280,800,false]]) {
      if (option('--device',device) !== device) continue;
      const context = await browser.newContext({viewport:{width,height}, locale:tag, isMobile:touch, hasTouch:touch, reducedMotion:'reduce', serviceWorkers:'block'});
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
          await shot(id);
          if (id !== 'wework-memorial') continue;
          const repair = page.locator('.repair'), button = repair.locator('[data-action=repair]');
          await click(button);
          await repair.locator('[role=status]').waitFor();
          await shot('neon',repair);
          const fit = await repair.evaluate(el=>{
            const [l,r] = [...el.querySelectorAll('text')].map(e=>e.getBBox()).sort((a,b)=>a.x-b.x);
            const o = el.querySelector('.loose').getBoundingClientRect(), socket = el.querySelector('ellipse').getBoundingClientRect();
            return l.x>=0 && r.x+r.width<=455 && r.x-(l.x+l.width)>=29 && Math.abs(o.x-socket.x)<3;
          });
          if (!fit) report('neon letters or bulb out of position');
          await click(button);
          assert.equal(await repair.evaluate(el=>el.classList.contains('done')),false);
        }
        await open('/quiz/');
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
        await open('/support/');
        const help = page.locator('#starting-grid');
        await click(help.locator('summary').first());
        await help.locator('p:visible').first().waitFor();
        await shot('support');
        console.log('checked',tag,device);
      } finally { await context.close(); }
    }
  }
  assert.equal(issues.length,0,'See guide failures above');
} finally { await browser.close(); server.close(); }
