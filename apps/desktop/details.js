'use strict';
/* "Copy details" in Options (src/ui/details.js), and in the question after repeated crashes: what the app and the computer
   are, how the last run ended, and the end of the log (log.js), as a text for the player to paste where they want it. The page
   adds the graphics card and the controllers, which it knows better. */

const { t } = require('./locale');
const SYSTEM = { macos: 'macOS', windows: 'Windows', linux: 'Linux' };

function detailsText({ version, build, game, store, os, osVersion, arch, electron, session, lastExit, lines }) {
  // Keep diagnostic identifiers and the original log readable by support.
  const system = [SYSTEM[os] || os, osVersion, arch, session].filter(Boolean).join(', ');
  return [
    `Billionaire Kart ${version} (${build})${store && store !== 'direct' ? ', ' + store : ''}`,
    t('Game: {game}', { game }),
    t('System: {system}', { system }),
    `Electron: ${electron}`,
    ...(lastExit ? [t('Last time: {reason}, {time}', { reason:lastExit.reason, time:new Date(lastExit.at).toISOString() })] : []),
    '', ...lines,
  ].join('\n');
}

function attach(kit) {
  kit.caps.push('details');
  kit.on('app.details', (_args, answer) => answer?.ok({ text: kit.details() }));
}

module.exports = { attach, detailsText };
