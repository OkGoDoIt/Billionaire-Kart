#!/usr/bin/env node
/* Public screenshots, separate from PR evidence. See docs/website.md. Run with --capture to photograph
   a fresh site build, or --check for a cheap reminder in CI (no browser, Git history, or server needed). */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser } from './browser.mjs';
import { takeSlot } from './slot.mjs';
import { ITEMS } from '../src/race/items.js';

process.chdir(resolve(import.meta.dirname, '..'));
const pageFile = 'support/index.html', inventory = 'docs/support-shots.json';
const common = ['styles/main.css', 'styles/menu.css', 'styles/menu-parts.css', 'styles/portrait.css', 'assets/fonts/fredoka-latin.woff2', 'assets/fonts/luckiestguy-latin.woff2'];
// Only the controls shown in the crop matter. Never capture a QR code, a real name, or live player counts.
const shots = {
  menu: { controls: ['.main-nav .c1', '.pr-join'], files: ['src/ui/menus.js', 'src/ui/discover.js', 'styles/private.css'] },
  players: { controls: ['.screen-racers .players-button', '.screen-racers .r-go'], files: ['src/ui/players.js', 'src/ui/private.js', 'src/ui/menus.js', 'styles/players.css', 'styles/private.css', 'styles/racers.css'] },
  controller: { controls: ['.pj-options'], files: ['src/ui/menus.js', 'styles/join.css'] },
  touch: { controls: ['.pad-diagram'], files: ['src/ui/menus.js', 'src/ui/touch.js', 'src/core/save.js', 'styles/touch.css'] },
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
const inputs = Object.fromEntries([...new Set([...common, ...Object.values(shots).flatMap(s => s.files)])].map(f => [f, hash(readFileSync(f))]));
let html = readFileSync(pageFile, 'utf8');
const images = [...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map(m => m[1]);
// Item art comes straight from the game. Make sure each entry still has the right picture and in-game description.
const icons = Object.values(ITEMS).map(item => '../assets/items/' + item.img + '.webp');
const guide = [...html.matchAll(/<img [^>]*src="(\.\.\/assets\/items\/[^"]+)"[^>]*><span><b>([^<]+)<\/b> <span class="item-line">([^<]+)<\/span>/g)];
assert.deepEqual(guide.map(m => [m[2], m[1], m[3]]).sort(), Object.values(ITEMS).map((item, i) => [item.name, icons[i], item.desc]).sort(), 'Refresh the support item guide');
assert.deepEqual(images.filter(src => !icons.includes(src)).sort(), Object.keys(shots).map(k => k + '.jpg').sort(), 'List every support screenshot in tools/support-shots.mjs');

if (process.argv.includes('--check')) {
  const saved = JSON.parse(readFileSync(inventory, 'utf8'));
  for (const [key, shot] of Object.entries(shots)) {
    const file = 'support/' + key + '.jpg';
    assert.equal(hash(readFileSync(file)), saved.images[key], file + ' changed outside the capture tool');
    const changed = [...common, ...shot.files].filter(f => inputs[f] !== saved.inputs[f]);
    if (changed.length) console.warn(`::warning file=${file}::Review ${file} after changes to ${changed.join(', ')}. Refresh with node tools/support-shots.mjs --capture`);
  }
  console.log('Checked support screenshots from', saved.commit);
} else if (process.argv.includes('--capture')) {
  await takeSlot('support screenshots');
  execFileSync('git', ['fetch', 'origin', 'main', '--quiet']);
  execFileSync('git', ['merge-base', '--is-ancestor', 'origin/main', 'HEAD']);
  // --stamp packages HEAD. Never record fingerprints for uncommitted game or style edits.
  execFileSync('git', ['diff', '--exit-code', 'HEAD', '--', 'src', 'styles', 'assets', 'index.html']);
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const work = mkdtempSync(join(tmpdir(), 'bk-support-')), site = join(work, 'site');
  const project = resolve('server/src/BillionaireKart.Server'), db = 'bk_support_' + process.pid;
  const base = 'http://localhost:5360';
  let browser, server, created = false;
  try {
    assert(!await fetch(base + '/healthz').then(() => true, () => false), 'Port 5360 in use');
    execFileSync(process.execPath, ['tools/build-site.mjs', site, '--stamp'], { stdio: 'inherit' });
    execFileSync('dotnet', ['build', project, '--nologo', '-v', 'q'], { stdio: 'inherit' });
    execFileSync('createdb', [db]); created = true;
    server = spawn('dotnet', ['bin/Debug/net10.0/BillionaireKart.Server.dll', '--urls', base], {
      cwd: project, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development',
        ConnectionStrings__Kart: 'Host=localhost;Database=' + db, Kart__StaticRoot: site, Kart__SiteRoot: site, Kart__KeyDirectory: join(work, 'keys') },
    });
    for (let i = 0; !await fetch(base + '/healthz').then(r => r.ok, () => false); i++) {
      assert(server.exitCode === null && i < 160, 'Local game server did not start');
      await sleep(250);
    }
    assert.equal((await (await fetch(base + '/version.txt')).text()).trim(), commit);
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const errors = [], photos = {};
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    async function capture(key) {
      const boxes = [];
      for (const selector of shots[key].controls) {
        const el = page.locator(selector);
        await el.waitFor({ state: 'visible' });
        await page.waitForFunction(() => !document.querySelector('#boot') && !BK.app.wipe.active);
        await page.evaluate(() => document.fonts.ready);
        boxes.push(await el.boundingBox());
      }
      const x = Math.max(0, Math.floor(Math.min(...boxes.map(b => b.x))) - 12);
      const y = Math.max(0, Math.floor(Math.min(...boxes.map(b => b.y))) - 12);
      const width = Math.min(390, Math.ceil(Math.max(...boxes.map(b => b.x + b.width))) + 12) - x;
      const height = Math.min(844, Math.ceil(Math.max(...boxes.map(b => b.y + b.height))) + 15) - y;
      photos[key] = await page.screenshot({ type: 'jpeg', quality: 92, clip: { x, y, width, height } });
      html = html.replace(new RegExp(`src="${key}.jpg" width="[0-9]+" height="[0-9]+"`), `src="${key}.jpg" width="${width * 2}" height="${height * 2}"`);
    }
    await page.goto(base + '/play?go=menu');
    await capture('menu');
    await page.goto(base + '/play?go=quick');
    await capture('players');
    await page.goto(base + '/play?go=options');
    await page.locator('.opt.pj-pair').tap();
    await capture('controller');
    await page.goto(base + '/play?go=howto');
    await capture('touch');
    assert.deepEqual(errors, []);
    const images = {};
    for (const key of Object.keys(shots)) {
      writeFileSync('support/' + key + '.jpg', photos[key]);
      images[key] = hash(photos[key]);
    }
    writeFileSync(pageFile, html);
    writeFileSync(inventory, JSON.stringify({ commit, inputs, images }, null, 2) + '\n');
    console.log('Inspect each new image in support/ before committing.');
  } finally {
    await browser?.close();
    server?.kill('SIGKILL');
    if (created) execFileSync('dropdb', ['--force', db]);
    rmSync(work, { recursive: true, force: true });
  }
} else throw Error('Use --capture or --check');
