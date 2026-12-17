'use strict';
/* A new version of the Mac app that is downloaded: fetched and checked by Electron's own updater, which takes only an app
   signed by the same developer, and put in place when the player quits. The app menu has Check for Updates, and Restart to
   Update once one is ready. app-update.js decides when to look. */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/* The updater reads the same file again: it wants { url, sha256, size } there, which is what the file says. */
function install(_release, kit, feed) {
  const { autoUpdater } = require('electron');
  return new Promise((done, failed) => {
    autoUpdater.removeAllListeners();
    autoUpdater.once('update-downloaded', done);
    autoUpdater.once('update-not-available', () => failed(new Error('no longer offered')));
    autoUpdater.on('error', e => { kit.log('app update:', String(e?.message || e).slice(0, 300)); failed(e); });
    autoUpdater.setFeedURL({ url: feed, serverType: 'default' });
    autoUpdater.checkForUpdates();
  });
}

/* The app menu's item for each state of the update. DRAFT strings for the owner. */
function menuItem(state, racing) {
  if (state === 'ready') return { label: 'Restart to Update', enabled: !racing };
  if (state === 'fetching') return { label: 'Downloading Update…', enabled: false };
  return { label: 'Check for Updates…', enabled: state === 'idle' };
}

function attach(kit, update, changed) {
  const { Menu, MenuItem, autoUpdater, dialog } = require('electron');
  const menu = Menu.getApplicationMenu()?.items[0]?.submenu;
  const say = (message, detail = '') => dialog.showMessageBox(kit.win, { type: 'info', message, detail, buttons: ['OK'] }).catch(() => {});
  const item = menu && new MenuItem({ ...menuItem('idle'), click: async () => {
    if (update.state === 'ready') { kit.log('app update: restarting for it'); return autoUpdater.quitAndInstall(); }
    const r = await update.look();
    if (r === 'current') say(`Billionaire Kart ${kit.app.getVersion()} is the newest version.`);
    else if (r === 'failed') say('Couldn’t check for updates.', 'Check your connection and try again.');
    else if (r === 'fetching') say(`Billionaire Kart ${update.found.version} is on its way.`, 'It installs when you quit.');
  } });
  if (item) menu.insert(1, item);   // under About
  let racing = false;   // also while a race is paused: the menu bar hears whether there is one to leave
  const show = () => { if (item) Object.assign(item, menuItem(update.state, racing)); };
  changed(show);
  kit.on('menubar.state', a => { racing = a.items?.leave === true; show(); });
  kit.on('app.ready', () => offerToMove(kit, dialog));
}

/* An app that runs from the disk image or from Downloads may not be able to replace itself. The question is asked once. */
const NAME = 'Billionaire Kart.app', ASKED = 'moved.json';
async function offerToMove(kit, dialog) {
  const { app } = kit, note = path.join(app.getPath('userData'), ASKED);
  if (kit.dev || app.isInApplicationsFolder() || fs.existsSync(note)) return;
  const there = path.join('/Applications', NAME);
  if (fs.existsSync(there) && bundleId(there) !== bundleId(path.resolve(process.execPath, '../../..'))) return;   // the App Store's app has the same name
  try { fs.writeFileSync(note, '{}'); } catch { return; }   // asked once, whatever the answer
  const { response } = await dialog.showMessageBox(kit.win, { type: 'question', message: 'Move Billionaire Kart to your Applications folder?', detail: 'It can then keep itself up to date.',
    buttons: ['Move to Applications', 'Not Now'], defaultId: 0, cancelId: 1 });
  if (response === 0) try { app.moveToApplicationsFolder(); } catch (e) { kit.log('not moved:', String(e?.message || e)); }
}
function bundleId(bundle) {
  try { return execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', path.join(bundle, 'Contents', 'Info.plist')], { encoding: 'utf8', timeout: 2000 }).trim(); } catch { return null; }
}

module.exports = { install, attach, menuItem };
