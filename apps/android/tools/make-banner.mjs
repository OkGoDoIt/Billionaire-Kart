#!/usr/bin/env node
/* Draws the Android TV banner (res/drawable-xhdpi/banner.png 320x180, res/drawable-xxxhdpi/banner.png 640x360) from
   the game's own art: the app icon on the left, the title screen's logo (styles/menu-parts.css .logo) on the right, on the
   icon's own blue-to-purple. Run from the repository root after the icon or the logo changes:
     node apps/android/tools/make-banner.mjs            (BK_CHROMIUM=<path> to use a particular Chromium build)
   Needs the repository's Playwright; then `sips -z 180 320` makes the xhdpi copy from the 640x360 one (macOS).
   It starts a headless browser, so like the repository's own tools/*.mjs it takes one of the machine's two heavy-job
   slots first (tools/slot.mjs) and may wait for one: run it as it is, not inside another slot wrapper. */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { takeSlot } from '../../../tools/slot.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const res = path.join(root, 'apps/android/app/src/main/res');
const f = p => 'file://' + path.join(root, p);
const html = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="${f('styles/main.css')}"><link rel="stylesheet" href="${f('styles/menu-parts.css')}">
<style>
html,body{margin:0;width:320px;height:180px;overflow:hidden}
.b{position:relative;width:320px;height:180px;overflow:hidden;--u:2.25px;background:linear-gradient(170deg,#096cfc 0%,#4d5cfc 50%,#9a2cfd 100%)}
.ic{position:absolute;left:0;top:0;width:180px;height:180px;background:url(${f('assets/icons/icon-512.png')}) center/cover;-webkit-mask-image:linear-gradient(90deg,#000 78%,transparent 100%)}
.lg{position:absolute;left:168px;right:2px;top:0;bottom:0;display:flex;align-items:center;justify-content:center}
.lg .logo{margin:0;text-align:center} .lg .logo-main span{animation:none}
</style></head><body><div class="b"><div class="ic"></div><div class="lg"><div class="logo"><div class="logo-top">BILLIONAIRE</div>
<div class="logo-main"><span>K</span><span>A</span><span>R</span><span>T</span></div></div></div></div></body></html>`;
await takeSlot('android banner');
const dir = mkdtempSync(path.join(tmpdir(), 'bk-banner-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const file = path.join(dir, 'banner.html');
writeFileSync(file, html);
const browser = await chromium.launch(process.env.BK_CHROMIUM ? { executablePath: process.env.BK_CHROMIUM } : {});
const page = await browser.newPage({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 2 });
await page.goto('file://' + file);
await page.evaluate(() => document.fonts.ready);
const big = path.join(res, 'drawable-xxxhdpi/banner.png');
await page.screenshot({ path: big });
await browser.close();
execFileSync('sips', ['-z', '180', '320', big, '--out', path.join(res, 'drawable-xhdpi/banner.png')], { stdio: 'ignore' });
console.log('banner written');
