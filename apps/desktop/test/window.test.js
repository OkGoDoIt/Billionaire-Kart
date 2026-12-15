'use strict';
/* The window (3.6.7, 10.3): where it starts, which keys the app takes, and the macOS menu. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { initialState, keyAction, macMenuTemplate } = require('../window.js');

const MAC = { x: 0, y: 25, width: 1512, height: 919 };
const SIDE = { x: 1512, y: 0, width: 1920, height: 1080 };

test('first run: 1280 x 800 windowed, centred, fitted to a small screen; a handheld starts full screen', () => {
  assert.deepEqual(initialState(null, [MAC], 'desktop'), { bounds: { x: 116, y: 85, width: 1280, height: 800 }, mode: 'windowed', maximized: false });
  const small = initialState(null, [{ x: 0, y: 0, width: 1280, height: 720 }], 'desktop');
  assert.deepEqual(small.bounds, { x: 64, y: 36, width: 1152, height: 648 });
  assert.equal(initialState(null, [{ x: 0, y: 0, width: 1280, height: 800 }], 'handheld').mode, 'fullscreen');
  assert.equal(initialState({ mode: 'windowed' }, [MAC], 'handheld').mode, 'fullscreen');
});

test('the remembered mode and rectangle come back, but only on a display that is still there', () => {
  const saved = { x: 1600, y: 100, width: 1400, height: 900, mode: 'fullscreen' };
  assert.deepEqual(initialState(saved, [MAC, SIDE], 'desktop'), { bounds: { x: 1600, y: 100, width: 1400, height: 900 }, mode: 'fullscreen', maximized: false });
  const gone = initialState(saved, [MAC], 'desktop');        // the second display was unplugged
  assert.deepEqual(gone.bounds, { x: 116, y: 85, width: 1280, height: 800 });
  assert.equal(gone.mode, 'fullscreen');
  const big = initialState({ x: 0, y: 25, width: 3000, height: 2000, maximized: true }, [MAC], 'desktop');
  assert.deepEqual(big.bounds, { x: 0, y: 25, width: 1512, height: 919 });
  assert.equal(big.maximized, true);
  for (const junk of [{ x: 'a' }, { x: 0, y: 0, width: 10, height: 10 }, 'nope', []]) assert.equal(initialState(junk, [MAC], 'desktop').bounds.width, 1280);
});

test('F11 and Alt+Enter toggle on every OS; macOS edit keys go to the field; the rest reach the game', () => {
  const k = (key, mods = {}, type = 'keyDown') => ({ type, key, alt: false, control: false, meta: false, shift: false, ...mods });
  for (const os of ['win32', 'linux', 'darwin']) {
    assert.equal(keyAction(k('F11'), os), 'toggle');
    assert.equal(keyAction(k('Enter', { alt: true }), os), 'toggle');
    assert.equal(keyAction(k('Enter'), os), null);
    assert.equal(keyAction(k('F11', {}, 'keyUp'), os), null);
    assert.equal(keyAction(k('Escape'), os), null);
    assert.equal(keyAction(k('ArrowUp'), os), null);
  }
  assert.equal(keyAction(k('v', { meta: true }), 'darwin'), 'paste');
  assert.equal(keyAction(k('z', { meta: true, shift: true }), 'darwin'), 'redo');
  assert.equal(keyAction(k('q', { meta: true }), 'darwin'), null);     // the menu's Quit
  assert.equal(keyAction(k('v', { meta: true }), 'win32'), null);      // Ctrl+V works there without help
  assert.equal(keyAction(k('f', { meta: true, control: true }), 'darwin'), null);   // the menu's Enter Full Screen
});

test('the macOS menu: About, Hide, Quit, and the Window menu with full screen; nothing else', () => {
  const t = macMenuTemplate('Billionaire Kart', false);
  assert.equal(t.length, 2);
  assert.deepEqual(t[0].submenu.filter(i => i.role).map(i => i.role), ['about', 'hide', 'quit']);
  assert.deepEqual(t[0].submenu.filter(i => i.label).map(i => i.label), ['About Billionaire Kart', 'Hide Billionaire Kart', 'Quit Billionaire Kart']);
  assert.equal(t[1].role, 'windowMenu');
  assert.deepEqual(t[1].submenu.filter(i => i.role).map(i => i.role), ['minimize', 'zoom', 'togglefullscreen', 'front']);
  assert.equal(t[1].submenu.find(i => i.role === 'togglefullscreen').label, 'Enter Full Screen');
  assert.equal(macMenuTemplate('Billionaire Kart', true)[1].submenu.find(i => i.role === 'togglefullscreen').label, 'Exit Full Screen');
});
