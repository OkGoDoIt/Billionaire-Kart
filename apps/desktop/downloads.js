'use strict';
/* Where a download goes: straight into the Downloads folder, with no save dialog, under a name not already taken
   ("card.jpg", then "card (2).jpg", ...). The game's only download is the result picture (src/ui/share.js), and it
   says "Picture saved" the moment it starts, so that has to be true without the player choosing a folder. */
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

module.exports = { downloadPath, safeName };
