'use strict';
/* A new version of the Mac app that is downloaded: fetched and checked by Electron's own updater, which takes only an app
   signed by the same developer, and put in place when the player quits. The app menu has Check for Updates, and Restart to
   Update once one is ready. app-update.js decides when to look. */
const fs = require('node:fs');
const path = require('node:path');

/* The updater reads the same file again: it wants { url, sha256, size } there, which is what the file says. */
function install(_release, kit, feed, autoUpdater = require('electron').autoUpdater) {
  return new Promise((done, failed) => {
    // Electron shares this emitter across attempts. Remove only our own listeners, including on setup failure.
    const finish = error => {
      autoUpdater.off('update-downloaded', downloaded);
      autoUpdater.off('update-not-available', gone);
      autoUpdater.off('error', finish);
      if (error) failed(error); else done();
    };
    const downloaded = () => finish(), gone = () => finish(new Error('no longer offered'));
    autoUpdater.once('update-downloaded', downloaded);
    autoUpdater.once('update-not-available', gone);
    autoUpdater.once('error', finish);
    try {
      autoUpdater.setFeedURL({ url: feed, serverType: 'default' });
      autoUpdater.checkForUpdates();
    } catch (error) { finish(error); }
  });
}

/* The app menu's item for each state of the update. DRAFT strings for the owner. */
function menuItem(state, racing) {
  if (state === 'ready') return { label: 'Restart to Update', enabled: !racing };
  if (state === 'fetching') return { label: 'Downloading Update…', enabled: false };
  return { label: 'Check for Updates…', enabled: state === 'idle' };
}

function attach(kit, update, changed, { autoUpdater, dialog } = require('electron')) {
  // A failed restart can emit an error after the download has already completed.
  autoUpdater.on('error', e => kit.log('app update:', String(e?.message || e).slice(0, 300)));
  const say = (message, detail = '') => dialog.showMessageBox(kit.win, { type: 'info', message, detail, buttons: ['OK'] }).catch(() => {});
  const click = async () => {
    if (update.state === 'ready') {
      if (racing || kit.screen === 'race') return;   // a click queued just as a race started
      kit.log('app update: restarting for it');
      return autoUpdater.quitAndInstall();
    }
    const r = await update.look();
    if (r === 'current') say(`Billionaire Kart ${kit.app.getVersion()} is the newest version.`);
    else if (r === 'failed') say('Couldn’t check for updates.', 'Check your connection and try again.');
    else if (r === 'fetching' && update.found) say(`Billionaire Kart ${update.found.version} is on its way.`, 'It installs when you quit.');
  };
  let racing = false;   // also while a race is paused: the menu bar hears whether there is one to leave
  const show = () => kit.windowControl.setUpdateItem({ ...menuItem(update.state, racing), click });
  show();
  changed(show);
  kit.on('menubar.state', a => { racing = a.items?.leave === true; show(); });
  kit.on('app.ready', () => offerToMove(kit, dialog).catch(e => kit.log('not moved:', String(e?.message || e))));
}

/* An app that runs from the disk image or from Downloads may not be able to replace itself. The question is asked once. */
const ASKED = 'moved.json';
async function offerToMove(kit, dialog) {
  const { app } = kit, note = path.join(app.getPath('userData'), ASKED);
  if (kit.dev || app.isInApplicationsFolder() || fs.existsSync(note)) return;
  // Check the actual filename, even if the player renamed this copy. Never replace a different install.
  const filename = path.basename(path.resolve(app.getPath('exe'), '../../..'));
  if (fs.existsSync(path.join('/Applications', filename))) return;
  try { fs.writeFileSync(note, '{}'); } catch { return; }   // asked once, whatever the answer
  const { response } = await dialog.showMessageBox(kit.win, { type: 'question', message: 'Move Billionaire Kart to your Applications folder?', detail: 'It can then keep itself up to date.',
    buttons: ['Move to Applications', 'Not Now'], defaultId: 0, cancelId: 1 });
  // Another install can finish while the question is on screen.
  if (response === 0) app.moveToApplicationsFolder({ conflictHandler: () => false });
}

module.exports = { install, attach, menuItem };
