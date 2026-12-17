'use strict';
/* The unpackaged app on the Windows runner. Windows setup can cover the desktop even while the game reports focus.
   Never send keys to that desktop. Wait for Electron to show the actual menu, then choose its item after the picture. */
const { existsSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

function driveMenus(Menu, profile) {
  const popup = Menu.prototype.popup;
  Menu.prototype.popup = function (options) {
    const share = this.items.find(item => item.label === 'Share…' && item.enabled && item.visible);
    const name = share ? 'share-menu' : this.items.some(item => item.role === 'cut') ? 'text-field' : null;
    if (name) this.once('menu-will-show', () => {
      const file = join(profile, name);
      writeFileSync(file + '.open', '');
      const timer = setInterval(() => {
        if (!existsSync(file + '.choose')) return;
        clearInterval(timer);
        const win = options.window;
        if (share) share.click({}, win, win.webContents);
        this.closePopup(win);
      }, 100);
      this.once('menu-will-close', () => {
        clearInterval(timer);
        writeFileSync(file + '.closed', '');
      });
    });
    return popup.call(this, options);
  };
}

module.exports = { driveMenus };

if (process.type === 'browser') {
  const { app, Menu } = require('electron');
  if (process.platform !== 'win32' || !process.env.CI || app.isPackaged) throw new Error('Windows runner only');
  // Same metadata as launching "electron ." in the parent folder.
  const pkg = require('../package.json');
  app.name = pkg.productName;
  app.setVersion(pkg.version);
  app.setAppPath(join(__dirname, '..'));
  driveMenus(Menu, app.commandLine.getSwitchValue('user-data-dir'));
  require('../main');
}
