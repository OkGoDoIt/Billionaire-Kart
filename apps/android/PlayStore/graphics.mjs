#!/usr/bin/env node
/* Draws Google Play's feature graphic (1024 by 500) and TV banner (1280 by 720) in the look of the app's own TV banner
   (apps/android/tools/make-banner.mjs). Run from the repository root:
     node apps/android/PlayStore/graphics.mjs <folder> */
import { chromium } from 'playwright';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { takeSlot } from '../../../tools/slot.mjs';

const root = path.resolve(import.meta.dirname, '../../..'), out = path.resolve(process.argv[2] || '.');
const f = p => 'file://' + encodeURI(path.join(root, p));
const page = (w, h, u) => `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="${f('styles/main.css')}"><link rel="stylesheet" href="${f('styles/menu-parts.css')}">
<style>
html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden}
.b{position:relative;width:${w}px;height:${h}px;overflow:hidden;--u:${u}px;background:linear-gradient(170deg,#096cfc 0%,#4d5cfc 50%,#9a2cfd 100%)}
.ic{position:absolute;left:0;top:0;width:${h}px;height:${h}px;background:url("${f('apps/apple/iOS/Assets.xcassets/AppIcon.appiconset/icon-1024.png')}") center/cover;-webkit-mask-image:linear-gradient(90deg,#000 78%,transparent 100%)}
.lg{position:absolute;left:${h * .93}px;right:${h * .02}px;top:0;bottom:0;display:flex;align-items:center;justify-content:center}
.lg .logo{margin:0;text-align:center} .lg .logo-main span{animation:none}
</style></head><body><div class="b"><div class="ic"></div><div class="lg"><div class="logo"><div class="logo-top">BILLIONAIRE</div>
<div class="logo-main"><span>K</span><span>A</span><span>R</span><span>T</span></div></div></div></div></body></html>`;
await takeSlot('play graphics');
const dir = mkdtempSync(path.join(tmpdir(), 'bk-play-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const browser = await chromium.launch({ channel: 'chrome' });
for (const [name, w, h, u] of [['feature-graphic', 1024, 500, 10], ['tv-banner', 1280, 720, 11.4]]) {
  const file = path.join(dir, name + '.html'); writeFileSync(file, page(w, h, u));
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  await p.goto('file://' + file); await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(out, name + '.png') });
}
await browser.close();
