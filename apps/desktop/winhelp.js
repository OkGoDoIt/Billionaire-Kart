'use strict';
/* The small native helper for Windows (native/win/bkwin.cc), or null: on the other systems, in a package made on another
   computer, and where it will not load. Whoever uses it offers the player nothing without it. */
const path = require('node:path');

function loadHelper({ platform = process.platform, dev = false, resources = process.resourcesPath, log = () => {}, load = require } = {}) {
  if (platform !== 'win32') return null;
  const file = dev ? path.join(__dirname, 'native', 'win', 'build', 'Release', 'bkwin.node') : path.join(resources, 'bkwin.node');
  try {
    const h = load(file);
    return typeof h.getKeys === 'function' ? h : null;
  } catch (e) { log('no Windows helper:', String(e && e.message || e).split('\n')[0]); return null; }
}

module.exports = { loadHelper };
