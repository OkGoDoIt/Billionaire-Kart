'use strict';
/* Only the Snap build may use snapd's sandbox in place of Chromium's process sandbox.
   snapctl checks the caller with snapd. Setting SNAP in a terminal is not enough. */
function confined(pkg, { platform, env, execPath } = process, connected = () =>
  require('node:child_process').spawnSync('/usr/bin/snapctl', ['is-connected', 'browser-support'], { timeout: 5000 }).status === 0) {
  return platform === 'linux' && pkg.store === 'snap' && pkg.gameUpdates === false && pkg.appUpdates === false
    && !pkg.testCopy && !!pkg.gameCsp && env.SNAP_NAME === 'billionaire-kart' && !!env.SNAP_USER_COMMON
    && !!env.SNAP && execPath === env.SNAP + '/app/billionaire-kart' && connected();
}

module.exports = { confined };
