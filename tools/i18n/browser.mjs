/* Local integration test. Temporary Playwright contexts only. */
import { chromium, devices } from 'playwright';
import { takeSlot } from '../slot.mjs';
import { createServer } from 'node:http';
import { resolve, extname, join, sep } from 'node:path';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

await takeSlot('language check');
const before = process.argv.includes('--before'), root = resolve(process.argv[2] || '.');
const out = process.env.BK_I18N_SHOTS;
const both = !before && process.argv.includes('--both');
const mime = { '.html':'text/html', '.js':'text/javascript', '.json':'application/json', '.css':'text/css', '.webp':'image/webp', '.woff2':'font/woff2', '.png':'image/png', '.mp3':'audio/mpeg', '.mp4':'video/mp4', '.svg':'image/svg+xml' };
const server = createServer(async (req, res) => {
  let path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/') path = '/home.html';
  if (path === '/play') path = '/index.html';
  const file = join(root, path);
  try {
    if (!file.startsWith(root + sep)) throw Error();
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Cache-Control':'no-cache' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  const options = { headless: true, args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };
  browser = process.platform === 'darwin' ? await chromium.launch({ ...options, channel: 'chrome',
    args: [...options.args, '--use-angle=metal', '--enable-gpu'] }).catch(() => chromium.launch(options))
    : await chromium.launch(options);
  for (const [kind,width,height,touch] of [['phone',390,844,true], ['desktop',1280,720,false], ['tablet',1024,768,true]]) {
   if (process.argv.includes('--cards') && kind !== 'desktop') continue;
   for (const language of both ? ['vi','es'] : [!before && process.argv.includes('--vi') ? 'vi' : 'es']) {
    const vi = language === 'vi', languageMark = language.toUpperCase();
    const shots = out && (both ? join(out,language) : out);
    if (shots) await mkdir(shots, { recursive: true });
    const userAgent = kind === 'phone' ? devices['iPhone 13'].userAgent : kind === 'tablet' ? devices['iPad Pro 11'].userAgent : undefined;
    const context = await browser.newContext({ userAgent, viewport:{width,height}, hasTouch:touch, isMobile:touch, locale:vi ? 'vi-VN' : 'es-MX', deviceScaleFactor:touch ? 2 : 1, serviceWorkers:'block', reducedMotion:'reduce' });
    const page = await context.newPage(), errors = [], packs = [];
    page.setDefaultTimeout(60000);
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (r.url().includes('/i18n/packs/')) packs.push(r.url()); });
    const click = loc => touch ? loc.tap() : loc.click();
    async function shot(name) {
      await page.evaluate(() => document.fonts.ready);
      if (name === 'site' && !before) {
        await page.locator('.hero-film .bridge-signs').waitFor();
        assert.ok(await page.locator('.bridge-signs').evaluate(el => getComputedStyle(el).backgroundImage.startsWith('url("data:image/')));
        await page.evaluate(async () => {
          const image = new Image();
          image.src = getComputedStyle(document.querySelector('.bridge-signs')).backgroundImage.slice(5,-2);
          await image.decode();
        });
      }
      if (name !== 'site') await page.waitForTimeout(640); // let the 440ms scene wipe and screen entrance settle
      if (!before && ['title','install','menu','site'].includes(name)) {
        assert.equal(await page.locator('.language-shortcut:visible .language-badge').last().innerText(), languageMark);
        const { x, y, width:w, height:h } = await page.locator('.language-shortcut:visible').last().boundingBox();
        assert.ok(w >= 44 && w <= 48 && w === h && y <= 24 && (name === 'site' ? x : width-x-w) <= 24,
          name + ' language button must stay thumb sized and in the corner');
        const shortcut = page.locator('.language-shortcut:visible').last();
        const glyph = await shortcut.locator('svg path:last-child').boundingBox();
        const badge = await shortcut.locator('.language-badge').boundingBox();
        if (shots) await page.screenshot({ clip:{ x:Math.max(0, x-8), y:Math.max(0,y-8), width:w+26, height:h+30 },
          path:join(shots, 'after-' + kind + '-' + name + '-corner.png') });
        assert.ok(badge.y >= glyph.y + glyph.height + 1 && badge.x + badge.width <= width - 2,
          name + ' active badge must clear the Chinese character and stay on screen ' + JSON.stringify({glyph,badge,x,y,w,h}));
      }
      if (shots) await page.screenshot({ animations:'disabled', scale:'css', path: join(shots, [before ? 'before' : 'after',kind,name].join('-') + '.png') });
    }
    try {
      await page.goto(origin + '/');
      await page.locator(before ? '.hero' : 'html[lang=' + language + '] .hero').waitFor();
      if (!before) assert.equal(await page.locator('.hero .play').first().evaluate(el => el.firstChild.data), vi ? 'Chơi ngay' : 'Jugar ahora');
      await shot('site');
      if (!before) {
        await click(page.locator('.hero .language-shortcut .language-badge'));
        const dialog = page.locator('.site-languages[open]');
        await dialog.waitFor();
        assert.equal(await dialog.locator('button[lang]').count(), 20);
        assert.equal(await dialog.locator('button .language-badge').count(), 19);
        const markers = await dialog.locator('button .language-badge').allTextContents();
        assert.equal(new Set(markers).size, 19);
        await shot('site-languages');
        await click(dialog.locator('.language-close'));
        await dialog.waitFor({ state:'detached' });
      }
      await page.goto(origin + '/play');
      await page.locator('#boot').waitFor({state:'hidden'});
      const title = page.locator('.screen-title');
      if (!before) {
        await shot(touch ? 'install' : 'title');
        await click(page.locator(touch ? '.install-overlay .language-shortcut' : '.screen-title .language-shortcut'));
        await page.locator('.screen-language').waitFor();
        await click(page.locator('.screen-language .back'));
        await title.waitFor();
      }
      if (await page.locator('.install-play').isVisible()) {
        await shot('install');
        await click(page.locator('.install-play'));
      } else if (await title.isVisible()) { if (before) await shot('title'); await click(title.locator('.press')); }
      await page.locator('.main-nav').waitFor();
      console.log(kind, await page.locator('.main-nav').innerText());
      await shot('menu');
      if (!before) {
        await click(page.locator('.screen-main .language-shortcut'));
        await page.locator('.language-list').waitFor();
        assert.equal(await page.locator('.language-list button').count(), 20);
        await click(page.locator('.screen-language .back'));
      }
      await click(page.getByText(before ? 'Options' : vi ? 'Tùy chọn' : 'Opciones', { exact:true }).first());
      await page.locator('.screen-options').waitFor();
      await shot('options');
      if (before) continue;
      const hash = JSON.parse(await readFile(join(root, 'i18n/packs', language + '.json')))['@voice'];
      const allowed = [language + '.json', language + '.site.json', 'voices/' + hash + '.json'];
      assert.ok(packs.every(url => allowed.includes(url.split('/i18n/packs/')[1])), 'only the selected language should load');
      if (kind === 'desktop') {
        const cards = await page.evaluate(async () => {
          const { cardWords, drawCard } = await import('./src/ui/share.js');
          const { RACERS } = await import('./src/content/racers.js');
          const { TRACK_BY_ID } = await import('./src/content/tracks.js');
          const result = { mode:'single', rank:1, fieldSize:8, racer:RACERS.find(r => r.id === 'elon'),
            track:TRACK_BY_ID['silicon-valley'], cc:150, time:117.7 };
          const captures = {};
          const { lettering } = await import('./src/i18n/thumbnails.js');
          const localized = lettering(result.track.id).image;
          if (!localized) throw Error('Missing translated track preview');
          const sample = document.createElement('canvas');
          sample.width = 640; sample.height = 360;
          const g = sample.getContext('2d');
          for (const track of Object.values(TRACK_BY_ID)) {
            const overlay = lettering(track.id).image;
            if (!overlay) continue;
            const image = new Image();
            image.src = track.thumb;
            await image.decode();
            g.drawImage(image,0,0,640,360);
            g.drawImage(overlay,0,0);
            captures['thumb-' + track.id] = sample.toDataURL().split(',')[1];
          }
          for (const [id, options] of Object.entries({ win:{}, dnf:{ rank:8, estimated:true }, trial:{mode:'trial', trial:'best'} })) {
            const race = { ...result, ...options }, words = cardWords(race, () => .02);
            const { canvas } = await drawCard(race, words);
            if (!words.head || !words.title || /\{\w+\}/.test(JSON.stringify(words))) throw Error('Bad card: ' + id);
            captures[id] = canvas.toDataURL().split(',')[1];
          }
          return captures;
        });
        if (shots) for (const [id, data] of Object.entries(cards))
          await writeFile(join(shots,'after-card-' + id + '.png'), Buffer.from(data, 'base64'));
      }
      // Switch a title to its two-word version, then edit and save. Spanish
      // displays the noun first. The saved ID still uses the English banks.
      await page.evaluate(() => {
        const { app } = BK;
        app.save.data.racerNames = { 0:{title:1, number:72} };
        app.menus.open('localName', { seat:0, defaults:true });
      });
      const editor = page.locator('.name-picker');
      await editor.waitFor();
      assert.equal(await editor.locator('.piece').textContent(), vi ? 'Trùm lập công ty' : 'Fundador en serie');
      await click(editor.locator('.piece'));
      await click(editor.locator('[data-id=pair]'));
      await editor.locator('.plate.double .strip').waitFor();
      await shot('name');
      assert.deepEqual(await editor.locator('.plate .piece').allTextContents(), vi ? ['Nhà sáng lập','liên hoàn'] : ['Fundador','en serie']);
      await click(editor.locator('[aria-selected=true] + [role=option]'));
      await click(editor.locator('[data-id=save]'));
      await editor.waitFor({ state:'detached' });
      const saved = await page.evaluate(() => BK.app.save.data.racerNames[0]);
      assert.deepEqual(saved, { title:1101, number:72 });
      await page.evaluate(() => BK.app.menus.open('localName', { seat:0, defaults:true }));
      await editor.waitFor();
      assert.deepEqual(await editor.locator('.plate .piece').allTextContents(), vi ? ['Nhà đầu tư','liên hoàn'] : ['Inversor','en serie']);
      await click(editor.locator('.back'));
      await editor.waitFor({ state:'detached' });
      await click(page.getByText(vi ? 'Ngôn ngữ' : 'Idioma',{exact:true}).first());
      await page.locator('.language-list').waitFor();
      await shot('language');
      const metrics = await page.locator('.language-list').evaluate(el =>
        [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth]);
      assert.ok(metrics.every(d => d <= 2), kind + ' choices should fit: ' + metrics);
      await click(page.locator('.language-list button[lang=en]'));
      await page.waitForFunction(() => localStorage.getItem('bk-language') === 'en');
      await page.waitForLoadState('load');
      await page.locator('html[lang=en] .screen-title,html[lang=en] .main-nav').first().waitFor();
      await page.goto(origin + '/');
      await page.locator('.language-picker').first().waitFor();
      assert.equal(await page.locator('.language-picker').first().inputValue(), 'en');
      await click(page.locator('.hero .language-shortcut'));
      await click(page.locator('.site-languages button[lang="ar"]'));
      await page.locator('html[lang=ar][dir=rtl] .language-picker').first().waitFor();
      assert.equal(await page.locator('.language-picker').first().inputValue(), 'ar');
      await click(page.locator('.hero .language-shortcut'));
      assert.equal(await page.locator('.hero .language-shortcut .language-badge').innerText(), 'ع');
      await shot('site-rtl');
      await page.keyboard.press('Escape');
      await page.locator('.language-picker').first().selectOption('auto');
      await page.locator('html[lang=' + language + '] .language-picker').first().waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem('bk-language')), null);
      if (kind === 'phone') {
        for (const [tag, mark] of [['pt-BR','PT'], ['zh-Hans','简'], ['zh-Hant','繁']]) {
          await click(page.locator('.hero .language-shortcut'));
          await click(page.locator('.site-languages button[lang="' + tag + '"]'));
          const active = page.locator('html[lang="' + tag + '"] .hero .language-shortcut');
          await active.waitFor();
          assert.equal(await active.locator('.language-badge').innerText(), mark);
          await click(active);
          const current = page.locator('.site-languages [aria-pressed=true]');
          assert.equal(await current.getAttribute('lang'), tag);
          assert.equal(await current.locator('.language-badge').innerText(), mark);
          await shot('site-' + tag);
          await page.keyboard.press('Escape');
        }
      }
      assert.deepEqual([...new Set(errors)], []);
    } finally { if (errors.length) console.log(errors.slice(0,5)); await context.close(); }
   }
  }
} finally { await browser?.close(); server.close(); }
