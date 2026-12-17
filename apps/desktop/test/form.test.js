'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { formOf } = require('../form.js');

test('gaming mode is told from a desk by the session, on any machine', () => {
  for (const [what, env, want, platform = 'linux'] of [
    ['a Deck in gaming mode', { SteamDeck: '1', SteamGamepadUI: '1', XDG_CURRENT_DESKTOP: 'gamescope' }, 'handheld'],
    ['a Deck at a monitor, in its desktop', { SteamDeck: '1', XDG_CURRENT_DESKTOP: 'KDE' }, 'desktop'],
    ['another handheld in gaming mode', { XDG_CURRENT_DESKTOP: 'gamescope' }, 'handheld'],
    ['a desktop in Big Picture', { SteamGamepadUI: '1', XDG_CURRENT_DESKTOP: 'GNOME' }, 'handheld'],
    ['a game in a gamescope window', { XDG_CURRENT_DESKTOP: 'KDE', GAMESCOPE_WAYLAND_DISPLAY: 'gamescope-0' }, 'desktop'],
    ['Steam on a desktop', { SteamAppId: '480', XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }, 'desktop'],
    ['nothing said', {}, 'desktop'],
    ['trying a Deck on a Mac', { SteamDeck: '1' }, 'handheld', 'darwin'],
    ['trying a Deck on Windows', { SteamDeck: '1' }, 'handheld', 'win32'],
    ['Big Picture on Windows', { SteamGamepadUI: '1' }, 'desktop', 'win32'],
    ['SteamDeck=0', { SteamDeck: '0' }, 'desktop'],
  ]) assert.equal(formOf(env, platform), want, what);
});
