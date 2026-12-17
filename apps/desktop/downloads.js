'use strict';
/* Where a download goes: straight into the Downloads folder, with no save dialog, under a name not already taken
   ("card.jpg", then "card (2).jpg", ...). The game's only download is the result picture (src/ui/share.js), and it
   says "Picture saved" the moment it starts, so that has to be true without the player choosing a folder.
   Because nobody is asked, only that picture is taken (amendment 9): a blob: URL made by the game's own page, a JPEG
   or PNG under 20 MB, at most one every 2 s, saved with the extension of its type. Anything else is cancelled. */
const path = require('node:path');
const fs = require('node:fs');

function safeName(name) {
  const base = path.basename(String(name || '')).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 120);
  return base || 'download';
}

/* A free path in dir for name. taken(file) also counts files other downloads in progress are about to write. */
function downloadPath(dir, name, taken = () => false) {
  const file = safeName(name), ext = path.extname(file), stem = file.slice(0, file.length - ext.length) || 'download';
  for (let n = 1; n < 1000; n++) {
    const p = path.join(dir, n === 1 ? stem + ext : `${stem} (${n})${ext}`);
    if (!taken(p) && !fs.existsSync(p)) return p;
  }
  return path.join(dir, `${stem} (${Date.now()})${ext}`);
}

const PICTURE = { 'image/jpeg': '.jpg', 'image/png': '.png' };
const MAX_BYTES = 20 * 1024 * 1024;
const GAP_MS = 2000;

/* Is this download the game's picture? -> { ok: true, name } with the name to save under, or { ok: false, why }.
   url, mime, and total come from the DownloadItem; origins are the game's own (the page that made the blob);
   last is when the previous picture was taken (ms), now the time now. */
function checkPicture({ url, mime, total, name, origins, last = 0, now = Date.now() }) {
  const m = /^blob:([a-z][a-z0-9+.-]*:\/\/[^/?#]+)\//i.exec(String(url || ''));
  if (!m || !origins.has(m[1])) return { ok: false, why: 'not a picture from the game' };
  const ext = PICTURE[String(mime || '').toLowerCase()];
  if (!ext) return { ok: false, why: 'type ' + String(mime || '?').slice(0, 40) };
  if (!(total > 0 && total <= MAX_BYTES)) return { ok: false, why: 'size ' + total };
  if (now - last < GAP_MS) return { ok: false, why: 'too soon after the last one' };
  const file = safeName(name), stem = file.slice(0, file.length - path.extname(file).length) || 'picture';
  return { ok: true, name: stem + ext };
}

/* A picture the page hands over in a message ({ mime, base64, name }: share.open) -> { name, data }, or null. */
function pictureOf(image) {
  const ext = PICTURE[String(image?.mime || '').toLowerCase()];
  if (!ext || typeof image.base64 !== 'string') return null;
  const data = Buffer.from(image.base64, 'base64'), file = safeName(image.name), stem = file.slice(0, file.length - path.extname(file).length) || 'picture';
  const real = ext === '.png' ? data.subarray(0, 4).toString('latin1') === '\x89PNG' : data[0] === 0xff && data[1] === 0xd8;
  return real ? { name: stem + ext, data } : null;
}

module.exports = { downloadPath, safeName, checkPicture, pictureOf, MAX_BYTES, GAP_MS };
