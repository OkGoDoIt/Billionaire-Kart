'use strict';
/* A newer app for Linux (app-update.js finds it). A package or a folder is the player's to replace, so nothing is fetched: the
   page shows a row in Options (src/ui/new-version.js). Capability `newVersion`, BKShell.newVersion ("1.0.2" or null), and the event
   app.newVersion { version }. Only in a package made for a release (BK_RELEASE=1): one from Steam is kept up to date by Steam. */
const updates = require('./app-update');

function managedByApt() {
  return process.execPath === '/opt/billionaire-kart/billionaire-kart.bin' &&
    require('node:fs').existsSync('/etc/apt/sources.list.d/billionaire-kart.sources');
}

function attach(kit, { installers = updates.installers, onUpdate = updates.onUpdate, managed = managedByApt } = {}) {
  if (kit.os !== 'linux' || kit.pkg.store === 'snap') return;
  // Identical .deb bytes are offered standalone and through APT. Let enrolled systems handle their own upgrades.
  if (managed()) return;
  kit.caps.push('newVersion');
  kit.fields.newVersion = null;
  function show(version) {
    kit.fields.newVersion = version;
    kit.send('app.newVersion', { version });
  }
  // An answered check can withdraw a release. A network error keeps the previous offer.
  onUpdate(update => {
    if (update.state === 'idle' && kit.fields.newVersion) show(null);
  });
  installers.linux = async release => {
    show(release.version);
    return 'told';
  };
}

module.exports = { attach };
