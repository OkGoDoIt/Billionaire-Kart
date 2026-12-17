'use strict';
/* A newer app for Linux (app-update.js finds it). A package or a folder is the player's to replace, so nothing is fetched: the
   page shows a row in Options (src/ui/new-version.js). Capability `newVersion`, BKShell.newVersion ("1.0.2" or null), and the event
   app.newVersion { version }. Only in a package made for a release (BK_RELEASE=1): one from Steam is kept up to date by Steam. */
const updates = require('./app-update');

function attach(kit, { installers = updates.installers } = {}) {
  if (kit.os !== 'linux') return;
  kit.caps.push('newVersion');
  kit.fields.newVersion = null;
  installers.linux = async release => {
    kit.fields.newVersion = release.version;
    kit.send('app.newVersion', { version: release.version });
    return 'told';
  };
}

module.exports = { attach };
