'use strict';
/* The window (3.6.7, 10.3): where it starts, which keys the app takes, and the macOS menu. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { initialState, keyAction, macMenuTemplate, WindowControl } = require('../window.js');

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

test('the macOS menu: the Mac\'s own items, and the game\'s, which follow what the page says', () => {
  const said = [], t = macMenuTemplate('Billionaire Kart', false, null, id => said.push(id));
  const own = menu => Object.fromEntries(menu.flatMap(m => m.submenu).filter(i => i.id).map(i => [i.id, i]));
  assert.deepEqual(t.map(m => m.label || m.role), ['Billionaire Kart', 'Game', 'View', 'windowMenu', 'help']);
  assert.deepEqual(t[0].submenu.filter(i => i.role).map(i => i.role), ['about', 'hide', 'hideOthers', 'unhide', 'quit']);
  assert.deepEqual(t[3].submenu.filter(i => i.role).map(i => i.role), ['minimize', 'zoom', 'close', 'front']);
  const full = on => macMenuTemplate('Billionaire Kart', on)[2].submenu.find(i => i.role === 'togglefullscreen').label;
  assert.deepEqual([full(false), full(true)], ['Enter Full Screen', 'Exit Full Screen']);
  assert.ok(Object.values(own(t)).every(i => !i.enabled || i.role), 'nothing can be chosen before the page has spoken');
  const race = own(macMenuTemplate('Billionaire Kart', false, { items: { pause: true, gp: false }, paused: true, sound: false }));
  assert.deepEqual([race.pause.enabled, race.pause.label, race.gp.enabled, race.gp.visible, race.achievements.visible, race.sound.checked], [true, 'Resume', false, true, false, false]);
  // made once, then changed in place: a menu that is open stays open
  let made = 0, set = 0;
  const Menu = { setApplicationMenu: () => { set++; }, buildFromTemplate: tpl => { made++; const items = own(tpl); return { items, getMenuItemById: id => items[id] || null }; } };
  const bar = new WindowControl({ win: { isFullScreen: () => full.on, isDestroyed: () => false }, file: '/nonexistent/window.json', form: 'desktop', platform: 'darwin', Menu, remember: false });
  bar.setMenu(); full.on = true; bar.setGame({ items: { pause: true, gp: false }, paused: true, sound: false }); bar.setMenu();
  const now = bar.menu.items;
  assert.deepEqual([made, set, now.pause.enabled, now.pause.label, now.gp.visible, now.website.visible, now.sound.checked, now.fullscreen.label], [1, 1, true, 'Resume', true, false, false, 'Exit Full Screen']);
  bar.setGame(null);
  assert.deepEqual([made, now.pause.enabled, now.pause.label, now.sound.checked], [1, false, 'Pause', true]);
  own(t).gp.click();
  assert.deepEqual(said, ['gp']);
  // the two Mac apps have one menu
  const swift = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../apple/Mac/MainMenu.swift'), 'utf8');
  for (const i of Object.values(own(t)).filter(i => !i.role)) assert.ok(swift.includes(`game("${i.id}", "${i.label}"`), `${i.id} in the Mac App Store app`);
});

test('a remembered rectangle that sticks out of its display is moved inside it, title bar reachable', () => {
  const above = initialState({ x: 300, y: -500, width: 1000, height: 700 }, [MAC], 'desktop');
  assert.deepEqual(above.bounds, { x: 300, y: 25, width: 1000, height: 700 });
  const right = initialState({ x: 1400, y: 900, width: 800, height: 600 }, [MAC], 'desktop');
  assert.deepEqual(right.bounds, { x: 712, y: 344, width: 800, height: 600 });
});

test('a held F11 or Alt+Enter toggles once; on a handheld the keys reach the game and no window events are sent', () => {
  const k = (key, mods = {}) => ({ type: 'keyDown', key, alt: false, control: false, meta: false, shift: false, ...mods });
  for (const os of ['win32', 'linux', 'darwin']) {
    assert.equal(keyAction(k('F11', { isAutoRepeat: true }), os), 'swallow');
    assert.equal(keyAction(k('Enter', { alt: true, isAutoRepeat: true }), os), 'swallow');
    assert.equal(keyAction(k('F11'), os, 'handheld'), null);
    assert.equal(keyAction(k('Enter', { alt: true }), os, 'handheld'), null);
  }
  assert.equal(keyAction(k('v', { meta: true }), 'darwin', 'handheld'), 'paste');
  const fake = () => {
    const on = {};
    return { on: (ev, fn) => { on[ev] = fn; }, fire: ev => on[ev](), isFullScreen: () => true, isDestroyed: () => false,
      isMaximized: () => false, isMinimized: () => false, getBounds: () => ({ x: 0, y: 0, width: 1280, height: 800 }),
      setFullScreen() {}, webContents: { on() {} } };
  };
  for (const [form, want] of [['handheld', 0], ['desktop', 2]]) {
    const sent = [], win = fake();
    const w = new WindowControl({ win, file: '/nonexistent/window.json', form, platform: 'linux', send: (ev, d) => sent.push([ev, d]), remember: false });
    w.start(); w.hello(); win.fire('enter-full-screen');
    clearTimeout(w._pendT);
    assert.equal(sent.length, want, form);
  }
});
