#!/usr/bin/env node
/* The pictures behind a room's invitation card, one for each racer: node tools/gen-invites.mjs [racer …]
   Each is the card without its words: a track, dark on the left so that the words read (as on the result poster,
   src/ui/share.js), the racer in their kart (assets/site/kart-<id>.webp), the game's logo, and four empty boxes like the Join
   screen's. The server writes the host's name and the room's code on it (server/src/BillionaireKart.Server/Web/InviteCard.cs,
   which has the same measures), so nothing here may change place without it.
   One card serves the website and the App Store's edition: it names no racer, shows no company's logo, and uses only the
   tracks whose pictures are the same in both (editions/store/files/assets/tracks). Look at a new kart before it goes in.
   Run it when a kart or a track's picture changes, and commit the result. */
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RACERS } from '../src/content/racers.js';
import { launchBrowser } from './browser.mjs';
import { takeSlot } from './slot.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), OUT = join(ROOT, 'server/src/BillionaireKart.Server/Invites');
const TRACK = { elon: 'mars-colony', sam: 'bliss-hills', zuck: 'davos', bezos: 'international-waters', jensen: 'datacenter-dash', satya: 'bliss-hills', dario: 'capitol-hill', demis: 'davos', trump: 'capitol-hill', cook: 'davos',
  larrysergey: 'crypto-cove', bill: 'bliss-hills', thiel: 'international-waters', holmes: 'mars-colony', ellison: 'international-waters', murdoch: 'crypto-cove' };
/* A mark on a driver that the App Store's edition draws differently (src/models/driver-marks.js), and that can be seen from here: a plain stone in its place. [x, y, radius, color] */
const COVER = { demis: [955, 327, 11, '#7b4fd0'] };
await takeSlot('gen-invites');
const MIME = { '.webp': 'image/webp', '.woff2': 'font/woff2' };
const server = http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<style>@font-face { font-family: "Luckiest Guy"; src: url(/assets/fonts/luckiestguy-latin.woff2); }</style>'); }
  try { const d = await readFile(normalize(join(ROOT, p))); res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }); res.end(d); } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await launchBrowser({ draw: false }), page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.address().port}/`);

const draw = async ({ id, track, cover }) => {
  await document.fonts.load('40px "Luckiest Guy"');
  const load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const [bg, kart] = await Promise.all([load(`/assets/tracks/${track}.webp`), load(`/assets/site/kart-${id}.webp`)]);
  const W = 1200, H = 630, INK = '#12142b', cv = document.createElement('canvas'), g = cv.getContext('2d');
  cv.width = W; cv.height = H;
  // the track, out of focus, so that a sign in it is no second thing to read
  const s = Math.max(W / bg.width, H / bg.height) * 1.03, w = bg.width * s, h = bg.height * s;
  g.filter = 'blur(5px)'; g.drawImage(bg, (W - w) / 2, (H - h) / 2, w, h); g.filter = 'none';
  const dark = g.createLinearGradient(0, 0, W, 0);
  dark.addColorStop(0, 'rgba(18,20,43,0.94)'); dark.addColorStop(0.5, 'rgba(18,20,43,0.66)'); dark.addColorStop(0.8, 'rgba(18,20,43,0.05)');
  g.fillStyle = dark; g.fillRect(0, 0, W, H);
  // the kart, on its shadow
  const k = Math.min(560 / kart.width, 505 / kart.height), kw = kart.width * k, kh = kart.height * k, kx = W - kw - 34, ky = H - kh - 22;
  g.filter = 'blur(14px)'; g.fillStyle = 'rgba(8,10,30,0.6)'; g.beginPath(); g.ellipse(kx + kw * 0.52, ky + kh * 0.93, kw * 0.46, kh * 0.07, 0, 0, 7); g.fill(); g.filter = 'none';
  g.drawImage(kart, kx, ky, kw, kh);
  if (cover) { g.beginPath(); g.arc(cover[0], cover[1], cover[2], 0, 7); g.fillStyle = cover[3]; g.fill(); }
  // the logo, as on the result poster
  const word = (text, x, y, px, fill, edge) => { g.font = `${px}px "Luckiest Guy"`; g.lineJoin = 'round'; g.miterLimit = 2; g.lineWidth = px * edge * 2; g.strokeStyle = INK; g.strokeText(text, x, y); g.fillStyle = fill; g.fillText(text, x, y); };
  g.save(); g.translate(56, 30); g.scale(0.92, 0.92); g.rotate(-0.05);
  word('BILLIONAIRE', 0, 22, 31, '#fff', 0.16);
  let x = 0;
  for (const [c, fill] of [['K', '#ffd23c'], ['A', '#ff4d6d'], ['R', '#38b6ff'], ['T', '#2ee6a6']]) { word(c, x, 82, 66, fill, 0.1); x += g.measureText(c).width + 1; }
  g.restore();
  // a box for each letter of the code
  for (let i = 0; i < 4; i++) {
    const bx = 56 + i * 154, by = 402, box = dy => { g.beginPath(); g.roundRect(bx, by + dy, 136, 164, 26); };
    box(10); g.fillStyle = 'rgba(0,0,0,0.45)'; g.fill();
    box(0); g.fillStyle = INK; g.fill(); g.lineWidth = 7; g.strokeStyle = '#fff'; g.stroke();
  }
  return cv.toDataURL('image/jpeg', 0.9);
};
const only = process.argv.slice(2);
for (const { id } of RACERS) {
  if (only.length && !only.includes(id)) continue;
  if (!TRACK[id] || existsSync(join(ROOT, `editions/store/files/assets/tracks/${TRACK[id]}.webp`))) throw new Error(`${id}: a track whose picture is the same in every edition`);
  const jpeg = Buffer.from((await page.evaluate(draw, { id, track: TRACK[id], cover: COVER[id] })).split(',')[1], 'base64');
  await writeFile(join(OUT, id + '.jpg'), jpeg);
  console.log(id, Math.round(jpeg.length / 1024) + ' KB');
}
await browser.close(); server.close();
