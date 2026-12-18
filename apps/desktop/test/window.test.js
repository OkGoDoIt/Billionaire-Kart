'use strict';
/* The window (3.6.7, 10.3): where it starts, which keys the app takes, and the macOS menu. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { initialState, keyAction, menuTemplate, WindowControl } = require('../window.js');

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
  let opened = 0;
  const macMenuTemplate = (name, full, game, choose) => menuTemplate(name, full, game, choose, true, () => opened++);
  const said = [], t = macMenuTemplate('Billionaire Kart', false, null, id => said.push(id));
  const own = menu => Object.fromEntries(menu.flatMap(m => m.submenu).filter(i => i.id && i.type !== 'separator').map(i => [i.id, i]));
  assert.deepEqual(t.map(m => m.label || m.role), ['Billionaire Kart', 'Game', 'Edit', 'View', 'Player', 'Race', 'windowMenu', 'Help']);
  t[0].submenu[0].click(); t.at(-1).submenu.at(-1).click();
  assert.equal(opened, 2);
  const full = on => macMenuTemplate('Billionaire Kart', on).find(m => m.label === 'View').submenu.find(i => i.role === 'togglefullscreen').label;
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
  assert.equal(now.cup.visible, false);
  bar.setGame({ items: { cup: true } });
  assert.ok(now.cup.visible && now.cup.enabled);
  bar.setGame({ items: { cup: false } });
  assert.ok(now.cup.visible && !now.cup.enabled);
  bar.setGame(null);
  assert.deepEqual([made, now.pause.enabled, now.pause.label, now.sound.checked], [1, false, 'Pause', true]);
  own(t).gp.click();
  assert.deepEqual(said, ['gp']);
  // the two Mac apps have one menu
  const swift = ['Mac/MainMenu', 'Shared/GameCommand'].map(file => require('node:fs').readFileSync(require('node:path').join(__dirname, '../../apple/' + file + '.swift'), 'utf8')).join('\n');
  for (const i of Object.values(own(t)).filter(i => !i.role && i.id !== 'steamInvite')) assert.ok(swift.includes(`("${i.id}", "${i.label}"`), `${i.id} in the Mac App Store app`);
});

test('single-display Windows and Linux, including Steam, get native menus even without a second monitor', () => {
  for (const platform of ['win32', 'linux']) {
    const sent = [];
    const Menu = { setApplicationMenu() {}, buildFromTemplate(t) { return { getMenuItemById: id => t.flatMap(m => m.submenu).find(i => i.id === id) }; } };
    const bar = new WindowControl({ win: { isFullScreen: () => false }, form: 'desktop', platform, Menu, send: (...args) => sent.push(args), remember: false });
    bar.setMenu();
    bar.setGame({ items: { steamInvite: true, onlineName: false, pause: true, leave: true }, net: true });
    const item = id => bar.menu.getMenuItemById(id);
    assert.ok(item('steamInvite').visible && item('steamInvite').enabled);
    item('steamInvite').click();
    assert.deepEqual(sent, [['menubar.choose', { id: 'steamInvite' }]]);
    assert.equal(item('pause').label, 'Open Race Menu');
    assert.equal(item('leave').label, 'Leave Race');
    bar.setGame(null);
    assert.ok(!item('steamInvite').visible && !item('pause').enabled);
    bar.form = 'handheld'; bar.setMenu();
    assert.equal(bar.menu, null);
  }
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

test('move to a second screen, keep the window mode, and recover when the screen goes away', () => {
  const { EventEmitter } = require('node:events');
  const left = { id: 1, label: 'Panel', workArea: MAC };
  const side = { id: 2, label: 'Panel', workArea: { ...SIDE, width: 1024, height: 768 } };
  for (const platform of ['darwin', 'linux', 'win32']) {
    let screens = [left], rect, full = false, max = false, modeRequested, changes = 0, currentMenu;
    const screen = Object.assign(new EventEmitter(), {
      getPrimaryDisplay: () => left, getAllDisplays: () => screens,
      getDisplayMatching: r => screens.length > 1 && r.x >= SIDE.x ? side : left,
    });
    const win = Object.assign(new EventEmitter(), {
      webContents: new EventEmitter(), isDestroyed: () => false, isMinimized: () => false,
      isFullScreen: () => full, setFullScreen: requested => { modeRequested = requested; },
      isMaximized: () => max, maximize: () => { max = true; }, unmaximize: () => { max = false; },
      setBounds: r => { rect = { ...r }; }, getBounds: () => rect,
    });
    const Menu = {
      setApplicationMenu: menu => { currentMenu = menu; changes++; },
      buildFromTemplate: template => {
        const all = items => items.flatMap(i => [i, ...all(i.submenu || [])]);
        return { getMenuItemById: id => all(template).find(i => i.id === id) };
      },
    };
    const w = new WindowControl({ win, platform, form: 'desktop', Menu, screen, remember: false });
    w.place(); w.start();
    const pick = id => currentMenu?.getMenuItemById('display-' + id);
    if (platform === 'darwin') w.setUpdateItem({ label: 'Check for Updates', enabled: true, click() {} });
    assert.ok(!pick(1));
    screens = [left, side]; screen.emit('display-added');
    assert.ok(pick(1).checked); assert.notEqual(pick(1).label, pick(2).label);
    const original = rect, before = changes;
    pick(1).click(); assert.deepEqual(rect, original);
    win.maximize(); pick(2).click();
    assert.deepEqual(rect, side.workArea); assert.ok(max && pick(2).checked);
    win.unmaximize(); full = true; pick(1).click();
    assert.equal(modeRequested, false);
    assert.deepEqual(rect, side.workArea, 'wait for the end of the full-screen animation');
    full = false; win.emit('leave-full-screen');
    assert.equal(modeRequested, true); assert.ok(rect.x < SIDE.x);
    full = true; win.emit('enter-full-screen');
    assert.equal(changes, before);
    const stale = pick(2); stale.click();
    screens = [left]; screen.emit('display-removed');
    full = false; win.emit('leave-full-screen');
    assert.equal(modeRequested, true); assert.ok(rect.x < SIDE.x);
    full = true; win.emit('enter-full-screen');
    assert.ok(!pick(1)); stale.click(); assert.equal(modeRequested, true);
    if (platform === 'darwin') assert.equal(currentMenu.getMenuItemById('app-update').label, 'Check for Updates');
    full = false; screens = [left, side]; screen.emit('display-added'); pick(2).click();
    screens = [left]; screen.emit('display-removed');
    assert.ok(rect.x + rect.width <= MAC.width);
    win.emit('closed'); assert.equal(screen.listenerCount('display-added'), 0);
    screens = [left, side];
    for (const opts of [{ form: 'handheld' }, { form: 'desktop', wayland: true }]) {
      assert.equal(new WindowControl({ win, Menu, screen, ...opts, remember: false }).displayMenu(), null);
    }
  }
});
