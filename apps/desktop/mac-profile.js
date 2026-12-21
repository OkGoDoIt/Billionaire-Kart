'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Electron 45 reads the application name in PostCreateMainMessageLoop to choose
// its macOS Safe Storage service. Development builds used the game's display
// name, so a signed release could ask to unlock a different binary's Keychain item.
function prepareMacProfile(app, pkg) {
  if (!app.isPackaged || !pkg.appUpdates || pkg.testCopy || pkg.store) return false;

  // Keep old encrypted cookies with their original key. Chromium gets a fresh
  // persistent cache. The game's SaveStore and update files stay under userData.
  const data = path.join(app.getPath('userData'), 'Mac Browser');
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  app.setPath('sessionData', data);
  const name = app.getName();
  app.setName('com.okgodoit.billionairekart.desktop');
  app.once('will-finish-launching', () => app.setName(name));
  return true;
}

module.exports = { prepareMacProfile };
