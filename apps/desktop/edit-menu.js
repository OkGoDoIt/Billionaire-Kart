'use strict';
/* The right mouse button in a text field (a name, a room code): Cut, Copy, Paste, and Select All, in the system's own words.
   Nowhere else in the game does it do anything. */
function editItems({ isEditable, editFlags = {} } = {}) {
  if (!isEditable) return null;
  return [{ role: 'cut', enabled: !!editFlags.canCut }, { role: 'copy', enabled: !!editFlags.canCopy }, { role: 'paste', enabled: !!editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll', enabled: !!editFlags.canSelectAll }];
}

function attach(kit) {
  const { Menu } = require('electron');
  kit.win.webContents.on('context-menu', (_e, p) => {
    const items = editItems(p);
    if (items) Menu.buildFromTemplate(items).popup({ window: kit.win, x: p.x, y: p.y });
  });
}

module.exports = { attach, editItems };
