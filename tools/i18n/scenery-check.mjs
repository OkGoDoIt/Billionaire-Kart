/* Contract test at the drawing boundary. No window, GPU, or installed fonts
   needed. Use tools/text-check.mjs separately for actual type and clipping. */
import assert from 'node:assert/strict';
import { loadLanguage } from '../../src/i18n/index.js';
import { bannerTexture, fitText, AD_SETS, AD_IMAGES, sponsorKey, skylineTexture } from '../../src/render/textures.js';
import { Sky } from '../../src/render/sky.js';
import { slogans } from '../../src/render/sponsor-copy.js';
import { paintLabel } from '../../src/render/sign-text.js';
import { fitText as paintCove } from '../../src/models/props-crypto-cove.js';
import { fitText as paintValley } from '../../src/models/props-silicon-valley.js';
import { fitText as paintBurn, neonWord } from '../../src/models/props-burning-circuit.js';
import { ballroomRoofLetters, fewDraws } from '../../src/models/props-capitol-hill.js';

const ink = [], requests = [];
const ctx = {
  direction: 'ltr', canvas: { width: 2048, height: 512 }, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  measureText(text) { return { width: [...text].length * parseFloat(this.font) }; },
  fillText(text) { ink.push({ text, width: this.measureText(text).width, direction: this.direction, align: this.textAlign }); },
  fillRect() {}, strokeRect() {}, strokeText() {}, createLinearGradient() { return { addColorStop() {} }; },
  drawImage() {}, setTransform() {}, scale() {}, translate() {},
};
globalThis.document = { createElement() { return { getContext: () => ctx }; } };
globalThis.Image = class { set src(url) { requests.push(url); } };

const entries = { 'LAP {lap}/{total}': '第{lap}圈（共{total}圈）', 'HOLD IT WRONG': '你拿的姿势不对', 'DESERT ROSE':'沙漠玫瑰' };
for (const [id, n] of Object.entries({ ...AD_SETS, '': AD_IMAGES })) {
  assert.equal(slogans[id].length, n);
  for (const key of slogans[id]) entries[key] = '★' + key;
}
await loadLanguage('zh-Hans', { request: async () => ({ ok: true, json: async () => entries }) });
for (const draw of [paintValley, paintCove, paintBurn, (g, text, x, y, w, px, font, fill, opts) => fitText(g, text, x, y, w, 130, px, font, { fill, ...opts })]) {
  ink.length = 0;
  draw(ctx, 'HOLD IT WRONG', 100, 70, 140, 50, 'sans-serif', '#fff', { lines: 2 });
  assert.equal(ink.map(row => row.text).join(''), '你拿的姿势不对');
  assert.ok(ink.every(row => row.width <= 140));
}
ctx.font = '100px sans-serif';
paintLabel(ctx, 'LAP {lap}/{total}', 0, 45, 120, { lap: 2, total: 3 });
assert.equal(ink.at(-1).text, '第2圈（共3圈）');
assert.ok(ink.at(-1).width <= 120);
assert.equal(ctx.font, '100px sans-serif');
for (const set of Object.keys(slogans)) {
  ink.length = 0;
  const tex = bannerTexture(null, 27, { set });
  assert.equal(tex.userData.boards, AD_SETS[set] || 4);
  assert.equal(ink.filter(line => line.text.startsWith('★')).length, tex.userData.boards * 2);
  tex.dispose();
}
assert.equal(requests.length, 0, 'English image requests would overwrite painted translations');
// Both towns must display the same inscription, even on the flipped bitmap
// path. Other tracks continue to mirror the scenery at the horizon seam.
const desert = 'assets/backdrops/boring-tunnel.webp';
const panorama = () => ({ image: { width:4096, height:512 }, userData:{}, flipY:false });
const sky = new Sky();
ink.length = 0;
const town = skylineTexture(panorama(), desert);
assert.equal(ink.map(line => line.text).join('').split('沙漠玫瑰').length, 3);
assert.ok(town.flipY);
sky.setPanorama(town);
assert.equal(sky.uniforms.uPanoOn.value, 4);
sky.setPanorama(skylineTexture(panorama(), 'assets/backdrops/international-waters.webp'));
assert.equal(sky.uniforms.uPanoOn.value, 1);
await loadLanguage('ar', { request: async () => Response.json({
  DUSTY: 'غبار', BALLROOM: 'قاعة الرقص', 'DJ SERIES B': 'دي جي جولة التمويل B', 'LAKE {percent}%': 'البحيرة {percent}٪',
}) });
// Isolated textures default to LTR even when the page is RTL. Mixed-script
// labels need an RTL paragraph without moving the cell or the next counter.
fitText(ctx, 'DJ SERIES B', 200, 70, 400, 120, 30, 'sans-serif');
assert.equal(ink.at(-1).direction, 'rtl');
assert.equal(ctx.direction, 'ltr');
for (const [align, physical] of Object.entries({ start: 'left', end: 'right', left: 'left', right: 'right', center: 'center' })) {
  ctx.textAlign = align;
  paintLabel(ctx, 'LAKE {percent}%', 0, 45, 120, { percent: 2 });
  assert.equal(ink.at(-1).text, 'البحيرة 2٪');
  assert.equal(ink.at(-1).direction, 'rtl');
  assert.equal(ink.at(-1).align, physical);
  assert.equal(ctx.direction, 'ltr');
  assert.equal(ctx.textAlign, align);
}
// Sculpted English letters have no font fallback. Shape a complete translation
// on their original supports, even for a script whose letters have to join.
ink.length = 0;
const neon = neonWord(), roof = fewDraws(ballroomRoofLetters());
assert.deepEqual(ink.map(line => line.text), ['غبار', 'قاعة الرقص']);
assert.ok(neon.children.some(part => part.material.map && part.material.emissiveMap));
assert.ok(roof.children.some(part => part.material?.map && part.material.alphaTest));
await loadLanguage('en');
assert.equal(skylineTexture(panorama(), desert).image.width, 4096);
const original = neonWord();
assert.equal(original.children.some(part => part.material.map), false);
const frame = group => group.children.find(part => part.name === 'frame').geometry.attributes.position.array;
assert.deepEqual(frame(original), frame(neon), 'Translation must leave the scaffold in place');
assert.equal(ballroomRoofLetters().children.length, 1, 'English keeps its original block letters');
assert.equal(sponsorKey('international-waters', 1), null);
const strip = bannerTexture(null, 27, { set: 'davos' });
assert.equal(requests.length, AD_SETS.davos);
assert.ok(requests.every(path => path.includes('assets/boards/davos/')));
strip.dispose();
console.log('scenery-check: ok');
