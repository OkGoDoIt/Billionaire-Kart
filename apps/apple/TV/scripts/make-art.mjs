// Makes the Apple TV app icon (three parallax layers) and the top shelf images from the game's own art: the web
// icon (assets/icons/icon-512.png, the design of record) and the title logo as the game draws it (Luckiest Guy, the
// four letter colours, the ink outline). No new artwork. Renders with the repo's Playwright Chromium and writes into
// apps/apple/TV/Assets.xcassets. Run from anywhere, then commit the images:
//   node <heavy.mjs>  "tv art" -- node apps/apple/TV/scripts/make-art.mjs
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TV = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = join(TV, '..', '..', '..');
const BRAND = join(TV, 'Assets.xcassets', 'App Icon & Top Shelf Image.brandassets');
const url = p => pathToFileURL(join(REPO, p)).href;

/* One picture: the night-to-violet backdrop (back), the icon as a rounded tile (middle), the logo (front). */
const html = (w, h, layers) => `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: "Luckiest Guy"; src: url("${url('assets/fonts/luckiestguy-latin.woff2')}") format("woff2"); }
html, body { margin: 0; width: ${w}px; height: ${h}px; overflow: hidden; background: transparent; }
.back { position: absolute; inset: 0; background: radial-gradient(120% 140% at 75% 30%, #3d7bff 0%, #4a4fe6 38%, #5a2fc4 70%, #0b1026 100%); }
.row { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: ${h * 0.1}px; }
.tile { width: ${h * 0.74}px; height: ${h * 0.74}px; border-radius: ${h * 0.15}px; background: url("${url('assets/icons/icon-512.png')}") center / cover;
        box-shadow: 0 ${h * 0.03}px ${h * 0.07}px rgba(0,0,0,0.45); }
.logo { font-family: "Luckiest Guy"; text-align: center; line-height: 0.86; color: #fff; filter: drop-shadow(0 ${h * 0.02}px 0 rgba(0,0,0,0.38)); }
.top { font-size: ${h * 0.13}px; paint-order: stroke fill; -webkit-text-stroke: 0.16em #12142b; letter-spacing: 0.04em; transform: rotate(-3deg); }
.main { font-size: ${h * 0.36}px; paint-order: stroke fill; -webkit-text-stroke: 0.1em #12142b; transform: rotate(-3deg); }
.main span:nth-child(1) { color: #ffd23c; } .main span:nth-child(2) { color: #ff4d6d; } .main span:nth-child(3) { color: #38b6ff; } .main span:nth-child(4) { color: #2ee6a6; }
.hide { visibility: hidden; }
</style>
${layers.includes('back') ? '<div class="back"></div>' : ''}
<div class="row">
  <div class="logo ${layers.includes('front') ? '' : 'hide'}"><div class="top">BILLIONAIRE</div><div class="main"><span>K</span><span>A</span><span>R</span><span>T</span></div></div>
  <div class="tile ${layers.includes('middle') ? '' : 'hide'}"></div>
</div>`;

const json = (dir, obj) => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'Contents.json'), JSON.stringify({ ...obj, info: { author: 'xcode', version: 1 } }, null, 2) + '\n'); };

const tmp = mkdtempSync(join(tmpdir(), 'bk-tv-art-'));
// the installed Chrome, as tools/boot-check.mjs uses; Playwright's own build when there is none
const browser = await chromium.launch({ channel: 'chrome', headless: true }).catch(() => chromium.launch());
async function render(w, h, scale, layers, out) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  const file = join(tmp, 'art.html');
  writeFileSync(file, html(w, h, layers));
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out, omitBackground: true });
  await page.close();
  console.log('wrote', out.slice(TV.length + 1));
}

// App icon stacks: back, middle, front layers (tvOS moves them apart when the icon is focused).
const stacks = [['App Icon.imagestack', 400, 240, [1, 2]], ['App Icon - App Store.imagestack', 1280, 768, [1]]];
for (const [name, w, h, scales] of stacks) {
  const dir = join(BRAND, name);
  json(dir, { layers: ['Front', 'Middle', 'Back'].map(l => ({ filename: `${l}.imagestacklayer` })) });
  for (const layer of ['front', 'middle', 'back']) {
    const L = layer[0].toUpperCase() + layer.slice(1);
    const set = join(dir, `${L}.imagestacklayer`, 'Content.imageset');
    json(join(dir, `${L}.imagestacklayer`), {});
    const images = [];
    for (const s of scales) {
      const f = `${layer}${s > 1 ? '@' + s + 'x' : ''}.png`;
      mkdirSync(set, { recursive: true });
      await render(w, h, s, [layer], join(set, f));
      images.push({ filename: f, idiom: 'tv', scale: `${s}x` });
    }
    json(set, { images });
  }
}
// Top shelf images: the same picture, flat.
for (const [name, w, h] of [['Top Shelf Image.imageset', 1920, 720], ['Top Shelf Image Wide.imageset', 2320, 720]]) {
  const dir = join(BRAND, name), images = [];
  mkdirSync(dir, { recursive: true });
  for (const s of [1, 2]) {
    const f = `top-shelf${s > 1 ? '@2x' : ''}.png`;
    await render(w, h, s, ['back', 'middle', 'front'], join(dir, f));
    images.push({ filename: f, idiom: 'tv', scale: `${s}x` });
  }
  json(dir, { images });
}
json(BRAND, {
  assets: [
    { filename: 'App Icon - App Store.imagestack', idiom: 'tv', role: 'primary-app-icon', size: '1280x768' },
    { filename: 'App Icon.imagestack', idiom: 'tv', role: 'primary-app-icon', size: '400x240' },
    { filename: 'Top Shelf Image Wide.imageset', idiom: 'tv', role: 'top-shelf-image-wide', size: '2320x720' },
    { filename: 'Top Shelf Image.imageset', idiom: 'tv', role: 'top-shelf-image', size: '1920x720' },
  ],
});
json(join(TV, 'Assets.xcassets'), {});
json(join(TV, 'Assets.xcassets', 'LaunchBackground.colorset'), {
  colors: [{ idiom: 'universal', color: { 'color-space': 'srgb', components: { red: '0x0B', green: '0x10', blue: '0x26', alpha: '1.000' } } }],
});
await browser.close();
rmSync(tmp, { recursive: true, force: true });
