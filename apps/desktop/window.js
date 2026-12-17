'use strict';
/* The game's window (architecture 3.6.7, 4.6, 10.3): windowed or full screen, with the mode, size, and place
   remembered in userData/window.json (machine-local, not part of the save). F11 and Alt+Enter toggle full screen on
   every OS; on macOS so do the green button and Window > Enter Full Screen (Ctrl+Cmd+F). Every change, however it was
   made, reaches the page as window.changed. macOS gets a small application menu. With more than one screen,
   View > Display also appears on Windows and X11 (Alt, or right-click on the game).
   The pure parts (restoring a rectangle, the keys, the menu template) run under plain Node in tests. */
const fs = require('node:fs');
const path = require('node:path');

const FIRST = { width: 1280, height: 800 };   // first run, windowed (10.3)
const MIN = { width: 640, height: 400 };
const SAVE_MS = 500;

/* Overlap of two {x, y, width, height} rectangles, in px². */
function overlap(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const num = v => Number.isFinite(v) ? Math.round(v) : NaN;

/* What the window starts as: { bounds, mode, maximized }. `saved` is what window.json held (or null), `areas` the
   work areas of the connected displays (primary first). A saved rectangle is used only if a usable part of it
   (64 x 64 px) is on some display, moved and shrunk to fit inside that display; otherwise the first-run size, centred on the
   primary display and fitted to it. A handheld (Steam Deck) always starts full screen. */
function initialState(saved, areas, form) {
  const primary = areas[0] || { x: 0, y: 0, width: FIRST.width, height: FIRST.height };
  const s = saved && typeof saved === 'object' ? saved : {};
  const r = { x: num(s.x), y: num(s.y), width: num(s.width), height: num(s.height) };
  let bounds = null;
  if ([r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width >= MIN.width && r.height >= MIN.height) {
    const best = areas.map(a => [a, overlap(r, a)]).sort((p, q) => q[1] - p[1])[0];
    if (best && best[1] >= 64 * 64) {
      const a = best[0];
      const width = Math.min(r.width, a.width), height = Math.min(r.height, a.height);
      // wholly inside that display's work area, so the title bar can always be reached
      bounds = { x: clamp(r.x, a.x, a.x + a.width - width), y: clamp(r.y, a.y, a.y + a.height - height), width, height };
    }
  }
  if (!bounds) {
    const width = Math.max(MIN.width, Math.min(FIRST.width, Math.floor(primary.width * 0.9)));
    const height = Math.max(MIN.height, Math.min(FIRST.height, Math.floor(primary.height * 0.9)));
    bounds = { x: primary.x + Math.round((primary.width - width) / 2), y: primary.y + Math.round((primary.height - height) / 2), width, height };
  }
  const mode = form === 'handheld' ? 'fullscreen' : s.mode === 'fullscreen' ? 'fullscreen' : 'windowed';
  return { bounds, mode, maximized: s.maximized === true && mode === 'windowed' };
}

/* What a key press means to the app, from Electron's before-input-event input: 'toggle' (F11, Alt+Enter; a held key's
   repeats are 'swallow', kept from the page but toggling nothing), an edit command on macOS (Cmd+X/C/V/A/Z,
   Shift+Cmd+Z: there is no Edit menu to carry them, and the room-name field needs them), or null (the page gets it).
   Only a desktop has window modes: on a handheld (Steam Deck) the keys reach the game as usual. */
function keyAction(input, platform, form = 'desktop') {
  if (!input || input.type !== 'keyDown') return null;
  const { key, alt, control, meta, shift } = input;
  const toggle = (key === 'F11' && !alt && !control && !meta && !shift) || (key === 'Enter' && alt && !control && !meta);
  if (toggle && form === 'desktop') return input.isAutoRepeat ? 'swallow' : 'toggle';
  if (platform === 'darwin' && meta && !control && !alt) {
    const k = String(key).toLowerCase();
    if (k === 'z') return shift ? 'redo' : 'undo';
    if (!shift && ({ x: 'cut', c: 'copy', v: 'paste', a: 'selectAll' })[k]) return ({ x: 'cut', c: 'copy', v: 'paste', a: 'selectAll' })[k];
  }
  return null;
}

/* The macOS menu bar, the same as the Mac App Store app's (apps/apple/Mac/MainMenu.swift). `game` is what the page last
   said of its own items (menubar.state: { items: { id: true | false }, paused, sound }; null before it has): one it never
   names is not in this copy of the game, and is left out. `choose(id)` passes a choice to the page. No Edit menu: see
   keyAction. Labels are DRAFT strings for the owner. */
function macMenuTemplate(name, fullscreen, game = null, choose = () => {}) {
  const items = game?.items || {};
  const own = (id, label, accelerator, more) => ({ id, label, enabled: items[id] === true, visible: game ? id in items : id !== 'website' && id !== 'cup', ...(accelerator && { accelerator }), ...more, click: () => choose(id) });
  return [
    { label: name, submenu: [
      { role: 'about', label: `About ${name}` },
      { type: 'separator' },
      own('settings', 'Settings…', 'Cmd+,'),
      { type: 'separator' },
      { role: 'hide', label: `Hide ${name}` },
      { role: 'hideOthers' },
      { role: 'unhide' },
      { type: 'separator' },
      { role: 'quit', label: `Quit ${name}` },
    ] },
    { label: 'Game', submenu: [
      own('cup', 'Continue Cup'),
      own('gp', 'Grand Prix', 'Cmd+1'), own('quick', 'Quick Race', 'Cmd+2'), own('trial', 'Time Trial', 'Cmd+3'), own('online', 'Online', 'Cmd+4'),
      { type: 'separator' },
      own('pause', game?.paused ? 'Resume' : 'Pause'), own('restart', 'Restart Race'), own('leave', 'Leave Race'),
      { type: 'separator' },
      own('records', 'Records'), own('achievements', 'Achievements'), own('leaderboards', 'Leaderboards'),
    ] },
    { label: 'View', submenu: [
      own('sound', 'Sound', null, { type: 'checkbox', checked: game?.sound !== false }),
      { type: 'separator' },
      { id: 'fullscreen', role: 'togglefullscreen', label: fullscreen ? 'Exit Full Screen' : 'Enter Full Screen' },
    ] },
    { role: 'windowMenu', submenu: [
      { role: 'minimize' },
      { role: 'zoom' },
      { role: 'close' },
      { type: 'separator' },
      { role: 'front' },
    ] },
    { role: 'help', submenu: [
      own('howto', 'How to Play'),
      { type: 'separator' },
      own('support', 'Support'), own('privacy', 'Privacy Policy'), own('website', 'Billionaire Kart Website'),
    ] },
  ];
}

function readState(file) {
  try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

function writeState(file, state) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state), { flush: true });
    fs.renameSync(tmp, file);
  } catch { /* a window size is not worth an error */ }
}

/* Drives one BrowserWindow. `send(ev, data)` reaches the page; `remember` false (the smoke run) keeps window.json
   untouched. Call place() before showing the window and start() right after. */
class WindowControl {
  constructor({ win, file, form, platform = process.platform, send = () => {}, log = () => {}, Menu = null, screen = null, appName = 'Billionaire Kart', remember = true, wayland = false }) {
    Object.assign(this, { win, file, form, platform, send, log, Menu, screen, appName, remember });
    const areas = screen ? [screen.getPrimaryDisplay(), ...screen.getAllDisplays()].map(d => d.workArea) : [];
    this.state = initialState(remember ? readState(file) : null, areas, form);
    this.windowed = { ...this.state.bounds };   // the last windowed rectangle, kept while full screen
    this.wanted = null;                         // a mode asked for while macOS was still animating the last change
    this._saveT = null;
    this.pending = false;
    this.game = null;                           // what the page said of its menu items
    this.displays = form === 'desktop' && !wayland ? screen : null;  // Wayland does not let apps move their windows
    this.nextDisplay = null;
  }

  get mode() { return this.win.isFullScreen() ? 'fullscreen' : 'windowed'; }

  /* Size and place the window as remembered (still hidden). */
  place() {
    this.win.setBounds(this.state.bounds);
    if (this.state.maximized) this.win.maximize();
    this.setMenu();
  }

  /* Wire the keys and events, and enter full screen if that is how the player left it. */
  start() {
    const { win } = this;
    win.webContents.on('before-input-event', (e, input) => {
      const act = keyAction(input, this.platform, this.form);
      if (!act) return;
      e.preventDefault();   // F11 and Alt+Enter never reach the game (Enter would also pick a menu item)
      if (act === 'swallow') return;
      if (act === 'toggle') this.setMode(this.mode === 'fullscreen' ? 'windowed' : 'fullscreen', input.key);
      else win.webContents[act]();
    });
    win.on('enter-full-screen', () => this._changed());
    win.on('leave-full-screen', () => this._changed());
    for (const ev of ['resize', 'move']) win.on(ev, () => this._noteBounds());
    win.on('maximize', () => this._saveSoon());
    win.on('unmaximize', () => this._saveSoon());
    win.on('close', () => this.save());
    if (this.displays) {
      const events = ['display-added', 'display-removed', 'display-metrics-changed'];
      const changed = () => {
        if (win.isDestroyed()) return;
        this.setMenu();
        if (!this.pending && !win.isMinimized() && !this.displays.getAllDisplays().some(d => overlap(win.getBounds(), d.workArea) >= 64 * 64)) {
          this.moveTo(this.displays.getPrimaryDisplay().id);
        }
      };
      for (const event of events) this.displays.on(event, changed);
      win.once('closed', () => { for (const event of events) this.displays.off(event, changed); });
    }
    if (this.state.mode === 'fullscreen') this.setMode('fullscreen', 'restore');
  }

  /* window.setMode, F11, Alt+Enter. */
  setMode(mode, why = 'page') {
    if (mode !== 'fullscreen' && mode !== 'windowed') return;
    if (this.win.isDestroyed()) return;
    // macOS animates the change: until its enter/leave event isFullScreen() still reports the old mode and a second
    // call is dropped, so a mode asked for meanwhile waits as `wanted`
    if (this.pending) { this.wanted = mode; return; }
    if (mode === this.mode) return;
    this.log('window:', mode, `(${why})`);
    if (mode === 'fullscreen') this._noteBounds();
    if (this.platform === 'darwin') {
      this.pending = true;
      clearTimeout(this._pendT);
      this._pendT = setTimeout(() => { this.pending = false; this.nextDisplay = this.wanted = null; }, 3000);   // in case the event never comes
    }
    this.win.setFullScreen(mode === 'fullscreen');
  }

  /* The page's first view of the mode (sent after app.hello: a remembered full screen is not visible to it). */
  hello() { if (this.form === 'desktop') this.send('window.changed', { mode: this.mode }); }

  /* A native menu keeps display names and identifiers off the page. Check the list again on a click:
     a TV might have been disconnected while the menu was open or while full screen was animating. */
  displayMenu() {
    const screens = this.displays?.getAllDisplays() ?? [];
    if (screens.length < 2) return null;
    const current = this.displays.getDisplayMatching(this.win.getBounds());
    return { label: 'Display', submenu: screens.map(({ id, label }, i) => ({
      id: 'display-' + id, label: label ? `${i + 1} · ${this.platform === 'darwin' ? label : label.replaceAll('&', '&&')}` : `Display ${i + 1}`,
      type: 'radio', checked: current.id === id, click: () => this.moveTo(id),
    })) };
  }

  moveTo(id) {
    const { win } = this;
    if (win.isDestroyed() || this.pending || !this.displays) return;
    const display = this.displays.getAllDisplays().find(d => d.id === id);
    if (!display) return;
    const current = this.displays.getDisplayMatching(win.getBounds());
    if (id === current.id && overlap(win.getBounds(), display.workArea) >= 64 * 64) return;
    if (win.isFullScreen()) {
      this.nextDisplay = id;
      this.setMode('windowed', 'display');
      return;
    }
    const area = display.workArea, maximized = win.isMaximized();
    const width = Math.min(area.width, this.windowed.width), height = Math.min(area.height, this.windowed.height);
    const x = area.x + Math.round((area.width - width) / 2), y = area.y + Math.round((area.height - height) / 2);
    if (maximized) win.unmaximize();
    win.setBounds({ x, y, width, height });
    this._noteBounds();
    if (maximized) win.maximize();
  }

  _markDisplay() {
    if (!this.displays || !this.menu) return;
    const current = this.displays.getDisplayMatching(this.win.getBounds());
    const item = this.menu.getMenuItemById('display-' + current.id);
    if (item && !item.checked) item.checked = true;
  }

  /* Rebuild only when the available screens change. Ordinary game and window changes update items
     in place so a menu that is open stays open. */
  setMenu() {
    if (!this.Menu) return;
    const mac = this.platform === 'darwin', display = this.displayMenu();
    const key = JSON.stringify(display?.submenu.map(i => [i.id, i.label]) ?? []);
    if (!mac && !display) {
      if (key !== this.menuKey) this.Menu.setApplicationMenu(null);
      this.menu = null; this.menuKey = key;
      return;
    }
    const template = mac ? macMenuTemplate(this.appName, this.mode === 'fullscreen', this.game, id => this.send('menubar.choose', { id })) : [{ label: 'View', submenu: [] }];
    if (display) template[mac ? 2 : 0].submenu.push(display);
    if (mac && this.updateItem) template[0].submenu.splice(1, 0, this.updateItem);
    if (!this.menu || key !== this.menuKey) {
      this.menuKey = key;
      return this.Menu.setApplicationMenu(this.menu = this.Menu.buildFromTemplate(template));
    }
    for (const want of template.flatMap(m => m.submenu)) {
      const item = want.id && this.menu.getMenuItemById(want.id);
      if (item) for (const k of ['label', 'enabled', 'visible', 'checked']) if (k in want && item[k] !== want[k]) item[k] = want[k];
    }
    this._markDisplay();
  }

  setUpdateItem(options) {
    if (!this.updateItem) this.menu = null;
    this.updateItem = { id: 'app-update', ...options };
    this.setMenu();
  }

  /* menubar.state from the page; null when a new page is on its way. */
  setGame(args) {
    const had = this.game;
    this.game = args && args.items && typeof args.items === 'object' ? { items: args.items, paused: args.paused === true, sound: args.sound !== false } : null;
    if (had || this.game) this.setMenu();
  }

  save() {
    if (!this.remember || this.win.isDestroyed()) return;
    clearTimeout(this._saveT); this._saveT = null;
    this._noteBounds();
    writeState(this.file, { ...this.windowed, mode: this.mode, maximized: this.mode === 'windowed' && this.win.isMaximized() });
  }

  _changed() {
    this.pending = false;
    clearTimeout(this._pendT);
    const mode = this.mode;
    if (mode === 'windowed' && this.nextDisplay !== null) {
      const target = this.nextDisplay;
      this.nextDisplay = null;
      this.moveTo(target);
      this.wanted ??= 'fullscreen';
    }
    this.log('window: now', mode);
    this.setMenu();
    if (this.form === 'desktop') this.send('window.changed', { mode });   // a handheld has no window capability (3.6.7)
    this._saveSoon();
    if (this.wanted && this.wanted !== mode) { const w = this.wanted; this.wanted = null; this.setMode(w, 'queued'); }
    else this.wanted = null;
  }

  _noteBounds() {
    const { win } = this;
    if (win.isDestroyed() || win.isMinimized()) return;
    this._markDisplay();
    if (win.isFullScreen() || win.isMaximized()) return;
    this.windowed = win.getBounds();
    this._saveSoon();
  }

  _saveSoon() {
    if (!this.remember) return;
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this.save(), SAVE_MS);
  }
}

module.exports = { WindowControl, initialState, keyAction, macMenuTemplate, overlap, FIRST };
