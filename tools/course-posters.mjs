#!/usr/bin/env node
// node tools/course-posters.mjs [index | course-id ...]
// The guide posters have their own art direction. /t/ still shares an unobstructed view of the course.
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';
import { courses } from './course-data.mjs';
import { editorial } from './course-editorial.mjs';
import { TRACKS } from '../src/content/tracks.js';

const root = new URL('../', import.meta.url);
// Condense longer stories to one visual beat. The second line goes in the sticker.
const art = {
  report: ['We asked AI to go faster. It deleted the brakes.', 'All tests passed'],
  window: [null, 'Desktop.exe'],
  exchange: ['Is the liquidity real? They pointed at the ocean.', '−99.9%'],
  bill: [null, 'Balance: 0 gal'],
  filing: [null, 'Page 4,612'],
  festival: ['Pack light. Bring someone to carry it.', 'VIP access'],
  listing: ['One bed. One bath. Zero atmosphere.', 'Open house'],
  chat: ['It’s a kart race. Why is AI telling me to walk?', 'Thinking…'],
  summit: [null, 'Panel • 9 AM'],
  postcard: [null, 'Duty free'],
  memo: [null, 'All staff'],
  transit: [null, 'Express'],
  keynote: [null, 'Easy mode'],
  index: ['Thirteen tracks. Zero adult supervision.', 'All 13 tracks'],
};

const esc = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
export function poster({ id, name }, t = text => text, base = root.href, lang = 'en', photo = false) {
  const index = id === 'index';
  const { type, driver, color, shade } = index
    ? { type: 'index', driver: 'elon', color: '#ffd23c', shade: '#2346a0' } : courses[id];
  const [line, sticker] = art[type];
  const scene = index ? 'assets/bridge-wide.webp' : 'assets/tracks/og/' + (photo ? lang + '/' : '') + id + '.jpg';
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><base href="${base}">
<link rel="stylesheet" href="styles/main.css"><link rel="stylesheet" href="styles/site.css">
<link rel="stylesheet" href="tools/course-posters.css">
<body class="${type}" style="--accent:${color};--shade:${shade}">
<img class="scene" src="${scene}">
<div class="slant"></div>
<main>
<div class="logo"><span class="logo-top">BILLIONAIRE</span><span class="logo-main"><span>K</span><span>A</span><span>R</span><span>T</span></span></div>
<h1>${esc(t(line || editorial[id].headline))}</h1>
<div class="ribbon">${esc(t(name))}</div>
</main>
${index ? '' : '<img class="kart" src="assets/site/kart-' + driver + '.webp">'}
<div class="sticker">${esc(t(sticker))}</div>`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await generate();

async function generate() {
  const ids = process.argv.slice(2);
  await takeSlot('course-posters');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    // A real local URL lets the page use the site's fonts and artwork offline.
    await page.goto(new URL('styles/main.css', root).href);
    for (const track of [{ id: 'index', name: 'Track Guides' }, ...TRACKS]) {
      if (ids.length && !ids.includes(track.id)) continue;
      const folder = new URL(track.id === 'index' ? 'tracks/' : 'tracks/' + track.id + '/', root);
      await mkdir(folder, { recursive: true });
      await page.setContent(poster(track));
      await page.evaluate(async () => {
        await Promise.all([...document.images].map(i => i.decode()));
        await document.fonts.ready;
        const title = document.querySelector('h1');
        for (let size = 84; title.offsetHeight > 310 || title.scrollWidth > 596; size -= 2) {
          if (size < 54) throw new Error('Shorten poster headline: ' + title.textContent);
          title.style.fontSize = size + 'px';
        }
      });
      await page.screenshot({ path: fileURLToPath(new URL('poster.jpg', folder)), quality: 90 });
      console.log('poster:', track.id);
    }
  } finally { await browser.close(); }
}
