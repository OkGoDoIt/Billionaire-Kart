/* Pre-render two tiny invitation captions per language. The race server needs
   no fonts for these scripts or code to shape them. Only a name and the four
   ASCII letters of the room code change per request. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { takeSlot } from '../slot.mjs';
import { launchBrowser } from '../browser.mjs';
import { languages } from '../../src/i18n/index.js';

const output = 'server/src/BillionaireKart.Server/Invites';
const json = p => JSON.parse(readFileSync(p, 'utf8'));
const keys = json('i18n/sources/links.json');
const captions = Object.keys(languages).filter(k => k !== 'en').map(tag => {
  const lines = json('i18n/locales/' + tag + '/links.json');
  for (const key of keys) if (typeof lines[key] !== 'string' || !lines[key].trim()) throw Error(tag + ': ' + key);
  return { tag, personal: lines['WANTS TO RACE YOU'], generic: lines['COME AND RACE'] };
});
const manifest = 'docs/i18n/invite-captions.json';
const generate = process.argv.includes('--write');
if (generate) {
  await takeSlot('invitation captions');
  const browser = await launchBrowser({ draw:false });
  try {
    const page = await browser.newPage();
    const data = readFileSync(join(output,'LuckiestGuy.ttf')).toString('base64');
    await page.evaluate(async data => {
      const face = new FontFace('Kart', 'url(data:font/ttf;base64,' + data + ')');
      document.fonts.add(await face.load());
    }, data);
    for (const copy of captions) {
      const png = await page.evaluate(({ tag, personal, generic }) => {
        document.documentElement.lang = tag;
        const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
        cv.width = 736; cv.height = 256;
        ctx.direction = tag === 'ar' ? 'rtl' : 'ltr';
        ctx.textAlign = 'left';
        ctx.lineJoin = 'round';
        const display = /^(es|fr|pt-BR|id|de|it)$/.test(tag);
        function line(text, center, max, color) {
          for (let size = max; size >= 22; size--) {
            ctx.font = display ? size + 'px Kart, sans-serif' : '900 ' + size + 'px system-ui, sans-serif';
            const m = ctx.measureText(text), rise = m.actualBoundingBoxAscent, drop = m.actualBoundingBoxDescent;
            const edge = size * .105;
            if (m.actualBoundingBoxLeft + m.actualBoundingBoxRight > 688 || rise + drop + 2*edge > (center === 64 ? 80 : 114)) continue;
            const x = 24 + m.actualBoundingBoxLeft, y = center + (rise - drop)/2;
            ctx.lineWidth = edge * 2;
            ctx.strokeStyle = '#12142b';
            ctx.strokeText(text,x,y);
            ctx.fillStyle = color;
            ctx.fillText(text,x,y);
            return;
          }
          throw Error(tag + ' invitation is too long');
        }
        line(personal,64,64,'#2ee6a6');
        line(generic,192,88,'white');
        return cv.toDataURL().split(',')[1];
      }, copy);
      writeFileSync(join(output, 'caption-' + copy.tag + '.png'), Buffer.from(png,'base64'));
    }
  } finally { await browser.close(); }
}
const stamps = captions.map(copy => ({...copy, image:createHash('sha256').update(readFileSync(join(output,'caption-'+copy.tag+'.png'))).digest('hex')}));
const fresh = JSON.stringify(stamps,null,2) + '\n';
if (generate) writeFileSync(manifest, fresh);
else if (fresh !== readFileSync(manifest,'utf8')) throw Error('Regenerate invitation captions with node tools/i18n/cards.mjs --write');
console.log(captions.length + ' matching invitation caption pairs');
