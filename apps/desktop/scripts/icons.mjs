#!/usr/bin/env node
/* App icons for the desktop builds, derived from the same full-size art as iPhone and Mac:
     icons/icon.icns  macOS: the art on the standard macOS grid (an 824 px rounded square centred in 1024, transparent
                      margin), so the system shows it at the same size as other apps' icons
     icons/icon.ico   Windows: 16, 24, 32, 48, 64, 128, and 256 px, the art with rounded corners
     icons/icon.png   Linux: 512 px, the same rounded art (window icon and the desktop entry)
     msix/*.png  Windows package tiles and Store logo
   The results are committed, so packaging on Windows and Linux runners needs nothing from this Mac. Run it again
   (on a Mac: it uses sips and iconutil) only when the icon changes:  node scripts/icons.mjs */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync, deflateSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP = join(HERE, '..');
const ROOT = join(DESKTOP, '..', '..');
const SRC = join(ROOT, 'apps/apple/iOS/Assets.xcassets/AppIcon.appiconset/icon-1024.png');
const OUT = join(DESKTOP, 'icons');
const TMP = mkdtempSync(join(tmpdir(), 'bk-icons-'));

const sips = (args) => execFileSync('sips', args, { stdio: 'pipe' });
const resize = (from, size, to) => sips(['-s', 'format', 'png', '-z', String(size), String(size), from, '--out', to]);

/* ---- a small PNG reader and writer (8-bit RGB or RGBA, not interlaced: what sips writes) ---- */
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = buf => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };

function readPng(file) {
  const b = readFileSync(file);
  let p = 8, w, h, type, depth, inter; const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), kind = b.toString('latin1', p + 4, p + 8), data = b.subarray(p + 8, p + 8 + len);
    if (kind === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; inter = data[12]; }
    else if (kind === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  if (depth !== 8 || inter !== 0 || (type !== 2 && type !== 6)) throw new Error(`${file}: unsupported PNG (depth ${depth}, type ${type}, interlace ${inter})`);
  const bpp = type === 6 ? 4 : 3, stride = w * bpp, raw = inflateSync(Buffer.concat(idat)), px = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, up = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c);
      line[i] = (line[i] + [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f]) & 255;
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) px[(y * w + x) * 4 + k] = k < bpp ? line[x * bpp + k] : 255;
    prev = line;
  }
  return { w, h, px };
}

function writePng(file, { w, h, px }) {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const chunk = (kind, data) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(kind, 4, 'latin1');
    const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}

/* The art (size x size) on a transparent canvas, inside a rounded square of side `size` at offset `inset`, corner
   radius r, edges anti-aliased over one pixel. */
function rounded(art, canvas, inset, r) {
  const out = Buffer.alloc(canvas * canvas * 4), n = art.w;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = Math.max(r - (x + 0.5), x + 0.5 - (n - r), 0), dy = Math.max(r - (y + 0.5), y + 0.5 - (n - r), 0);
    const d = Math.hypot(dx, dy) - r;                       // > 0 outside the rounded corner
    const cover = Math.max(0, Math.min(1, 0.5 - d));
    if (!cover) continue;
    const s = (y * n + x) * 4, o = ((y + inset) * canvas + x + inset) * 4;
    out[o] = art.px[s]; out[o + 1] = art.px[s + 1]; out[o + 2] = art.px[s + 2]; out[o + 3] = Math.round(art.px[s + 3] * cover);
  }
  return { w: canvas, h: canvas, px: out };
}

function ico(pngs) {   // [{size, file}] -> .ico with PNG entries (Windows Vista and later)
  const datas = pngs.map(p => readFileSync(p.file));
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach((p, i) => {
    const e = 6 + 16 * i;
    head[e] = p.size >= 256 ? 0 : p.size; head[e + 1] = p.size >= 256 ? 0 : p.size; head[e + 2] = 0; head[e + 3] = 0;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6); head.writeUInt32LE(datas[i].length, e + 8); head.writeUInt32LE(off, e + 12);
    off += datas[i].length;
  });
  return Buffer.concat([head, ...datas]);
}

try {
  mkdirSync(OUT, { recursive: true });
  // macOS: 824 px art, radius 185 px, centred on 1024 (Apple's macOS icon grid)
  resize(SRC, 824, join(TMP, 'art-824.png'));
  const mac = join(TMP, 'mac-1024.png');
  writePng(mac, rounded(readPng(join(TMP, 'art-824.png')), 1024, 100, 185));
  const set = join(TMP, 'icon.iconset');
  mkdirSync(set);
  for (const s of [16, 32, 128, 256, 512]) {
    resize(mac, s, join(set, `icon_${s}x${s}.png`));
    resize(mac, s * 2, join(set, `icon_${s}x${s}@2x.png`));
  }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', join(OUT, 'icon.icns')]);

  // Windows and Linux: the full art with rounded corners (radius 12.5%)
  const full = join(TMP, 'full-1024.png');
  writePng(full, rounded(readPng(SRC), 1024, 0, 128));
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  for (const s of sizes) resize(full, s, join(TMP, `win-${s}.png`));
  writeFileSync(join(OUT, 'icon.ico'), ico(sizes.map(size => ({ size, file: join(TMP, `win-${size}.png`) }))));
  resize(full, 512, join(TMP, 'linux-512.png'));
  copyFileSync(join(TMP, 'linux-512.png'), join(OUT, 'icon.png'));
  mkdirSync(join(OUT, 'msix'), { recursive: true });
  for (const s of [44, 50, 150]) {
    const name = s === 50 ? 'StoreLogo' : `Square${s}x${s}Logo`;
    resize(full, s, join(OUT, 'msix', name + '.png'));
  }
  console.log(`icons: wrote ${OUT}/icon.icns, icon.ico, icon.png, and MSIX logos from ${SRC}`);
} finally {
  rmSync(TMP, { recursive: true, force: true });
}
