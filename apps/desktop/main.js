'use strict';
const { t } = require('./locale');
/* Billionaire Kart for Windows, macOS, and Linux: one window holding the web game, always from this computer (served on
   bkapp://game): the copy that came with the app, or a newer one it downloaded (versions.js, load.js, and
   docs/native/offline-updates.md). Only online play uses the network. The page talks to the app
   only through window.BKShell (preload.js); every message is checked here for its sender frame and origin.
   Architecture: native design 20-architecture.md sections 3, 5, and 10.3. */
const { app, BrowserWindow, clipboard, crashReporter, protocol, ipcMain, session, shell, net, powerMonitor, powerSaveBlocker, Menu, systemPreferences, screen, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { Readable } = require('node:stream');
const { SaveStore, saveDir } = require('./store');
const { LoadController, origin, allowedSender, shellUserAgent } = require('./load');
const { GameVersions, keptRace } = require('./versions');
const { Device } = require('./device');
const { ProblemLog } = require('./problems');
const links = require('./links');
const { downloadPath, checkPicture } = require('./downloads');
const { WindowControl } = require('./window');
const { smokeOptions, Smoke, SOFTWARE_GL } = require('./smoke');
const { readMessage } = require('./message');
const { chosenUnits } = require('./units');
const { Graphics } = require('./graphics');
const { LogFile } = require('./log');
const { detailsText } = require('./details');
const { mayName } = require('./sound');
const pkg = require('./package.json');
const { loadHelper } = require('./winhelp');
const FEATURES = ['./mac', './windows', './attention', './name', './pads', './steam', './power', './shortcuts', './details', './edit-menu', './linux-update', './app-update'].map(f => require(f));   // see kit, below

const DEV = !app.isPackaged;   // a "debug build" in the contract's sense (3.4): only then are overrides honoured
const SNAP = !DEV && pkg.store === 'snap';
if (SNAP && !require('./snap').confined(pkg)) {
  // The Snap check runs before Electron is ready to provide its preferred languages.
  const { LC_ALL, LC_MESSAGES, LANG } = process.env;
  require('./locale').start([LC_ALL || LC_MESSAGES || LANG || 'en']);
  console.error(t('Start Billionaire Kart through snap run billionaire-kart with browser-support connected.'));
  process.exit(1);
}
const RELEASE_LIVE = 'https://billionaire-kart.okgodoit.com';
const BUNDLED = 'bkapp://game';
const DEBUG_LIVE_RE = /^http:\/\/localhost:\d{2,5}$/;

/* Facts about this machine. A handheld (a Steam Deck in gaming mode: form.js) starts full screen and offers no window
   control (3.1, 3.6.7, 9.4). */
const OS = { darwin: 'macos', win32: 'windows', linux: 'linux' }[process.platform] || 'linux';
const FORM = require('./form').formOf(process.env);
const unitsChosen = chosenUnits(key => systemPreferences.getUserDefault(key, 'string'));
let units = null;             // BKShell.units, once known: before the first page loads
const MICROSOFT = process.platform === 'win32' && pkg.store === 'microsoft';
const UPDATES = !MICROSOFT && pkg.gameUpdates !== false;
if (MICROSOFT) pkg.appUpdates = false;
// Fixed system destinations only. The page cannot supply a URL or choose another permission.
const cameraSettings = OS === 'windows' ? 'ms-settings:privacy-webcam'
  : OS === 'macos' ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera' : null;
const CAPS = ['store', ...(cameraSettings ? ['cameraAccess'] : []), ...(UPDATES ? ['updates', 'updates.kept'] : []), 'links', 'openExternal', 'quit', 'keepAwake', 'deviceInfo', 'problems', 'graphicsLost', ...(FORM === 'desktop' ? ['window', 'menubar'] : [])];

/* A terminal that started the app and was then closed leaves nobody to read the log: Electron would show the failed write to the player as a crash. */
for (const out of [process.stdout, process.stderr]) out.on('error', () => {});
let logFile = null;           // log.js, once the app knows whose folder it is in
const log = (...a) => { console.log('[bk]', ...a); logFile?.write(...a); };
const helper = loadHelper({ dev: DEV, log });   // Windows' own calls (winhelp.js), or null
const logged = new Set();
const logOnce = (...a) => { const k = a.join(' '); if (!logged.has(k)) { logged.add(k); log(...a); } };

/* A packaged app never runs with a debugger port, pipe, or Node inspector open (no fuse blocks the Chromium
   switches), nor with Chromium switches that change whom it trusts: certificate checks, where a host name points,
   a proxy, the web security and sandbox, another profile, or V8 flags. Any program could start the real app with them
   and read its cookie or hand the bridge to a page of its own. (The smoke switches are the app's own, not these.) */
const BAD_SWITCHES = ['remote-debugging-port', 'remote-debugging-pipe', 'inspect', 'inspect-brk',
  'ignore-certificate-errors', 'ignore-certificate-errors-spki-list', 'allow-insecure-localhost',
  'unsafely-treat-insecure-origin-as-secure', 'host-resolver-rules', 'host-rules', 'proxy-server', 'proxy-pac-url',
  'disable-web-security', ...(SNAP ? [] : ['no-sandbox']), 'user-data-dir', 'js-flags'];
if (!DEV) {
  const bad = BAD_SWITCHES;
  if (bad.some(s => app.commandLine.hasSwitch(s)) || process.argv.some(a => bad.some(s => a === '--' + s || a.startsWith('--' + s + '=')))) process.exit(1);
}

/* Smoke mode (smoke.js): honoured in packaged builds too, but it can only force the bundled copy, on a throwaway
   profile. */
const SMOKE = smokeOptions(process.argv, process.env);
// Without a GPU Chromium blocks WebGL on llvmpipe by default. Allow Mesa software GL in
// that case only, and in the Snap's software test. Keep the normal driver checks on hardware.
if (SNAP && (SMOKE?.softwareGl || (!fs.existsSync('/dev/dri') && !fs.existsSync('/dev/nvidiactl')))) {
  process.env.LIBGL_ALWAYS_SOFTWARE = '1';
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
}
const directMac = process.platform === 'darwin' && !SMOKE && require('./mac-profile').prepareMacProfile(app, pkg);
if (SMOKE) {
  // a smoke run always ends with its line, even if the app breaks before the run's own timeout starts (CI must never
  // hang on it, nor on an error dialog nobody answers)
  const bail = why => smokeReport({ ok: false, reason: String(why).slice(0, 500), mode: 'bundled' }, 1);
  process.on('uncaughtException', e => bail('uncaught: ' + (e && e.stack || e)));
  process.on('unhandledRejection', e => bail('unhandled rejection: ' + (e && e.stack || e)));
  setTimeout(() => bail(`timeout: the app did not finish within ${Math.round(SMOKE.timeoutMs / 1000) + 10} s`), SMOKE.timeoutMs + 10000);
  if (SMOKE.softwareGl && !SNAP) for (const [k, v] of SOFTWARE_GL) app.commandLine.appendSwitch(k, v);
  // never touch the login keychain: on a Mac it can put up a dialog nobody answers (a new ad-hoc signature does)
  if (process.platform === 'darwin') app.commandLine.appendSwitch('use-mock-keychain');
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'bkart-smoke-')));
} else if (MICROSOFT && !DEV) {
  require('./windows').storeProfile(app);
}

/* Development overrides (unpackaged only, 10.3 and 11). */
const env = DEV ? process.env : {};
const liveOrigin = (() => {
  if (!DEV && !pkg.testCopy) return RELEASE_LIVE;
  if (!env.BK_LIVE_URL) return 'http://localhost:5210';
  const v = env.BK_LIVE_URL.replace(/\/+$/, '');
  if (DEBUG_LIVE_RE.test(v)) return v;
  log('BK_LIVE_URL ignored: it must look like http://localhost:5210');
  return 'http://localhost:5210';
})();
const ALLOWED = new Set([BUNDLED]);   // the only place a page of the game ever comes from
const noUpdates = !!SMOKE || !UPDATES || env.BK_GAME_UPDATES === '0' || (DEV && !env.BK_LIVE_URL);
const startPath = SMOKE ? null : /^\/(?!\/)[A-Za-z0-9._~!$&'()*+,;=:@%/?-]{0,500}$/.test(env.BK_START_PATH || '') ? env.BK_START_PATH : null;
if (env.BK_START_PATH && !startPath) log('BK_START_PATH ignored: it must be a path starting with /');
const externalDry = env.BK_EXTERNAL_DRY === '1';   // log system-browser opens instead of opening them (automated checks)
if (DEV && !SMOKE && app.commandLine.hasSwitch('user-data-dir')) {
  const dir = app.commandLine.getSwitchValue('user-data-dir');
  if (path.isAbsolute(dir)) app.setPath('userData', dir);
}

/* A player who starts the game again before its update is in: this start goes, and the installer starts the new one. */
if (process.platform === 'win32' && !DEV && !SMOKE && pkg.appUpdates === true && require('./win-update').underWay(path.join(app.getPath('userData'), 'update'))) process.exit(0);

/* A second launch only hands its link to the window that is open: it writes no log and no note of its own. A smoke run is
   beside a player's running game. */
const FIRST = !!SMOKE || app.requestSingleInstanceLock();
if (!SMOKE && FIRST) {
  crashReporter.start({ uploadToServer: false });   // crash files stay in the player's own folder (userData/Crashpad)
  logFile = new LogFile({ dir: path.join(app.getPath('userData'), 'logs') });
  log(`start: app ${app.getVersion()} (${pkg.buildNumber || 1}), ${process.platform} ${process.getSystemVersion()} ${process.arch}`);
  process.on('uncaughtExceptionMonitor', e => log('broken:', e));
}

const GAME = DEV ? (path.isAbsolute(env.BK_GAME_DIR || '') ? env.BK_GAME_DIR : path.join(__dirname, 'game')) : path.join(process.resourcesPath, 'game');
const DEV_PROBE = path.join(__dirname, '..', 'shared', 'probe.html');   // the bridge probe, at bkapp://game/__dev/probe.html only when unpackaged
const ICON = DEV ? path.join(__dirname, 'icons', 'icon.png') : path.join(process.resourcesPath, 'icon.png');   // Linux window and desktop entry

protocol.registerSchemesAsPrivileged([{ scheme: 'bkapp', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);
app.commandLine.appendSwitch('force_high_performance_gpu');
if (process.platform === 'win32' && !DEV && !MICROSOFT && !process.windowsStore) {   // what the installer's shortcut says too (scripts/installer.iss): notifications and the jump list go by it
  app.setAppUserModelId('OkGoDoIt.BillionaireKart');
  app.setToastActivatorCLSID('{A5856508-F16C-4D5E-98AB-F3D59072ED1D}');
}
app.disableDomainBlockingFor3DAPIs();   // else a second lost picture within two minutes is the last (graphics.js)
const graphics = new Graphics({ file: path.join(app.getPath('userData'), 'graphics.json'), electron: process.versions.electron, status: () => app.getGPUFeatureStatus().webgl, log });
if (!SMOKE && FIRST) for (const [k, v] of graphics.switches()) app.commandLine.appendSwitch(k, v);

let win = null;
let store = null;
let ctl = null;
let versions = null;
let device = null;            // what this computer is, for the play statistics (device.js)
let problems = null;          // what went wrong outside the page, until it has reached the server (problems.js)
let player = null;            // the player cookie a build that still loaded the site was given (BKShell.player)
let booted = false;           // the current document has its BKShell snapshot: events and links reach it (the preload
                              // queues them until the page listens)
let docLaunch = null;         // the launchUrl the current document's snapshot carried
let lastScreen = null;        // from the current document's app.state
let scanSession = null;       // an outstanding macOS answer belongs only to this scan
let lastExternal = 0;
let launchUrl = SMOKE ? null : links.fromArgv(process.argv, liveOrigin);   // a link that started the app; delivered once
let windowCtl = null;
let smoke = null;
let wantAwake = false;        // the page asked to keep the display awake (screen.keepAwake, 3.6.8)
let awakeId = null;           // the powerSaveBlocker holding it

/* Feature modules: one file each, with attach(kit), called once when the window is there and before the first page. Each adds
   what it offers: capabilities (kit.caps), fields of BKShell (kit.fields), and answers to the page's commands:
   kit.on('cmd', (args, answer) => {}), where `answer` is null for a notice, else { ok(value), fail(code, message) }.
   Several may listen to one notice, also to those this file handles itself (app.hello, app.ready, app.state). */
const commands = new Map();
const kit = {
  app, pkg, log, send, caps: CAPS, fields: {}, dev: DEV, env, os: OS, form: FORM, liveOrigin, powerMonitor, systemPreferences,
  helper,
  get win() { return win; },
  get saveDir() { return store.dir; },
  get saveStore() { return store; },
  get windowControl() { return windowCtl; },
  details: () => detailsText({ version: app.getVersion(), build: String(pkg.buildNumber || 1), store: pkg.store, os: OS, osVersion: process.getSystemVersion(), arch: process.arch, electron: process.versions.electron,
    session: OS === 'linux' ? process.env.XDG_SESSION_TYPE : '', game: versions ? `${(versions.running.sha || BUNDLED_BUILD).slice(0, 12)}, ${versions.running.downloaded ? 'downloaded' : 'shipped'}` : 'none', lastExit: device?.lastExit(), lines: logFile?.tail() || [] }),
  get screen() { return lastScreen; },         // the page's app.state
  on: (cmd, fn) => { commands.set(cmd, [...(commands.get(cmd) || []), fn]); },
  link: (url, source = 'menu') => takeLink(url, source),   // a game link, by default from the app's own menus
};

/* The friends' room the player is in, as a link: a page or an app that has to start again goes back to it, and the server still
   holds the seat. */
let friends = null;
kit.on('room.state', a => { friends = a.room && !a.room.public ? links.fromPage(a.room.url, liveOrigin) : null; });
const backToRoom = () => { if (friends) launchUrl = friends; };

if (SMOKE) start();   // a smoke run is its own instance, beside a player's running game
else if (!FIRST) app.quit();
else start();

function start() {
  app.on('second-instance', (_e, argv) => {
    log('second launch: bringing the window to the front');
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    takeLink(links.fromArgv(argv, liveOrigin), 'scheme');
  });
  app.on('open-url', (e, url) => { e.preventDefault(); if (!SMOKE) takeLink(links.fromScheme(url, liveOrigin), 'scheme'); });   // macOS; before ready
  app.on('window-all-closed', () => app.quit());
  app.on('child-process-gone', (_e, d) => graphics.gone(d));
  app.on('web-contents-created', (_e, wc) => {
    wc.on('will-attach-webview', e => e.preventDefault());
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https:/i.test(url)) openExternal(url, 'new window'); else logOnce('window.open dropped:', scheme(url));
      return { action: 'deny' };
    });
  });
  app.whenReady().then(ready).catch(e => { if (SMOKE) smokeReport({ ok: false, reason: 'start failed: ' + String(e && e.stack || e).slice(0, 480), mode: 'bundled' }, 1); else throw e; });
}

function ready() {
  const system = app.getPreferredSystemLanguages();
  const tag = launchUrl && new URL(launchUrl).searchParams.get('lang');
  require('./locale').start(tag && tag !== 'auto' && tag.length <= 100 && /^[A-Za-z0-9_-]+$/.test(tag) ? [tag, ...system] : system);
  if (DEV) log('unpackaged: server', liveOrigin, noUpdates ? '(no updates)' : '', startPath ? 'start path ' + startPath : '');
  // The bkart scheme: registered by the packaged app only. An unpackaged run would claim it for the generic
  // Electron binary on this machine; links are tested there through the command line (second-instance).
  // On Linux the system finds the handler through a desktop entry, which a plain folder does not install: the app
  // writes its own (linux-entry.js). A copy from Steam is in the menus through Steam, so its entry is only for links.
  if (!DEV && !SMOKE && !SNAP) {   // snapd installs the desktop entry and bkart: handler
    if (process.platform === 'linux') {
      const r = require('./linux-entry').installDesktopEntry({ env: process.env, home: os.homedir(), exe: process.execPath, icon: ICON, hidden: pkg.store === 'steam' });
      if (r !== true) log('desktop entry not written:', r);
    }
    // macOS registers Info.plist's scheme. Leave the player's chosen handler (including TestFlight) alone.
    if (process.platform !== 'darwin' && !MICROSOFT && !process.windowsStore && !app.setAsDefaultProtocolClient(links.SCHEME)) log('could not register', links.SCHEME + '://');
  }
  app.userAgentFallback = shellUserAgent(app.userAgentFallback, app.getName(), app.getVersion(), OS, FORM);   // 4.5, amendment 6

  const saves = SNAP && !SMOKE ? path.join(process.env.SNAP_USER_COMMON, 'save') : saveDir({
    platform: process.platform, env: process.env, home: os.homedir(), appData: app.getPath('appData'),
    userDataOverride: SMOKE || (DEV && app.commandLine.hasSwitch('user-data-dir')) ? app.getPath('userData') : null,
  });
  const windows = process.platform === 'win32' && !DEV && !SMOKE && (!pkg.store || pkg.store === 'direct' || MICROSOFT);
  store = windows ? require('./windows-save').openWindowsSaves(saves, helper, {
    log, privateDir: MICROSOFT ? path.join(app.getPath('userData'), 'save') : null,
  })
    : new SaveStore(SMOKE ? saves : require('./steam').saveFolder(saves, { pkg, dev: DEV, dir: path.join(DEV ? path.join(__dirname, 'out') : process.resourcesPath, 'steam'), log }), { log });
  log('save folder', `(${Object.keys(store.snapshot()).length} keys)`);
  const partition = require('./steam').partition(store.dir);
  const profile = partition ? session.fromPartition(partition) : session.defaultSession;
  const playerDir = partition ? profile.storagePath : app.getPath('userData');

  versions = new GameVersions({ shipped: GAME, dir: path.join(app.getPath('userData'), 'game'), enabled: !noUpdates, origin: liveOrigin, fetch: (u, o) => net.fetch(u, o), log });
  device = new Device({
    file: path.join(playerDir, 'last-exit.json'), versions, startedAt: process.getCreationTime(),
    send: data => send('device.changed', data),
    facts: () => ({ osVersion: process.platform === 'linux' ? null : process.getSystemVersion(), ...(app.runningUnderARM64Translation ? { arch: 'arm64' } : {}),
      refreshHz: win && !win.isDestroyed() ? Math.round(screen.getDisplayMatching(win.getBounds()).displayFrequency) || null : null }),
    online: () => net.isOnline(),
    thermal: () => (process.platform === 'darwin' ? powerMonitor.getCurrentThermalState() : null),
    onThermal: look => { if (process.platform === 'darwin') powerMonitor.on('thermal-state-change', look); },
  });
  problems = new ProblemLog({
    dir: playerDir, server: SMOKE ? '' : liveOrigin, log, fetch: (u, o) => net.fetch(u, o),
    facts: async () => { const i = await device.info(); return { os: OS, form: FORM, version: app.getVersion(), build: versions.running.sha, maker: i.maker, model: i.model, osVersion: i.osVersion }; },
  });
  if (!SMOKE) {
    problems.state('on'); problems.wait();
    process.on('uncaughtExceptionMonitor', e => { problems.fault(e); });   // only looks: Electron's own dialog follows, as ever
    process.on('unhandledRejection', e => { log('unhandled rejection', String(e && e.stack || e)); problems.fault(e); });
    app.on('child-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') problems.note('part_gone', { message: `${d.type} ${d.reason}`, code: d.exitCode, name: d.name || d.serviceName }); });
  }
  app.on('will-quit', () => { device.ended(); problems.state('ended'); });
  profile.protocol.handle('bkapp', serveGame);
  setPermissions(profile);
  // Downloads (the result picture) go straight to Downloads: no dialog, so "Picture saved" is true and the window
  // keeps focus (a dialog would blur it and pause a race). Only that picture, from the game's own window.
  const saving = new Set();
  let lastPicture = 0;
  profile.on('will-download', (_e, item, from) => {
    const r = from && win && !win.isDestroyed() && from === win.webContents
      ? checkPicture({ url: item.getURL(), mime: item.getMimeType(), total: item.getTotalBytes(), name: item.getFilename(), origins: ALLOWED, last: lastPicture })
      : { ok: false, why: 'not from the game window' };
    if (!r.ok) { item.cancel(); return logOnce('download refused:', r.why); }
    lastPicture = Date.now();
    const dir = SNAP ? path.join(process.env.SNAP_USER_COMMON, 'Downloads') : app.getPath('downloads');
    try { fs.mkdirSync(dir, { recursive: true }); } catch {}
    const file = downloadPath(dir, r.name, f => saving.has(f));
    saving.add(file);
    item.setSavePath(file);
    log('download', path.basename(file), item.getMimeType(), item.getTotalBytes() + ' bytes');
    item.once('done', (_d, state) => { saving.delete(file); log('download', state, path.basename(file)); });
  });
  win = new BrowserWindow({
    width: 1280, height: 800, show: false, backgroundColor: '#0b1026', autoHideMenuBar: FORM !== 'desktop', title: 'Billionaire Kart',
    minWidth: 640, minHeight: 400,
    ...(process.platform === 'linux' ? { icon: ICON } : {}),
    webPreferences: {
      session: profile,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false,
      backgroundThrottling: !SMOKE, autoplayPolicy: 'no-user-gesture-required',
      additionalArguments: ['--bk-origins=' + encodeURIComponent(JSON.stringify([...ALLOWED]))],
    },
  });
  const wc = win.webContents;
  // 10.3 (also Electron's default). It rejects when the first frame is replaced by the first load: nothing to do then.
  wc.setVisualZoomLevelLimits(1, 1).catch(() => {});
  const ozone = app.commandLine.getSwitchValue('ozone-platform');
  const wayland = OS === 'linux' && (ozone === 'wayland' || (ozone !== 'x11' && process.env.XDG_SESSION_TYPE === 'wayland'));
  windowCtl = new WindowControl({ win, file: path.join(app.getPath('userData'), 'window.json'), form: FORM, send, log, Menu, screen, about: showAbout, remember: !SMOKE, wayland });
  if (SMOKE) {
    smoke = new Smoke({ opts: SMOKE, build: BUNDLED_BUILD, version: app.getVersion(), os: OS, arch: process.arch, log, report: smokeReport });
    smoke.attach(win);
    wc.on('did-finish-load', () => log('smoke: page loaded', wc.getURL()));
    app.on('child-process-gone', (_e, d) => { if (d.type === 'GPU') smoke.problem('GPU process gone: ' + d.reason); });
    wc.on('console-message', e => smoke.onConsole(e.level, e.message, e.sourceId));
    Menu.setApplicationMenu(null);
  } else {
    windowCtl.place();
    win.show();   // the background colour is the splash until the page draws its own loading screen
    windowCtl.start();
    for (const f of FEATURES) f.attach(kit);
  }

  wc.on('will-navigate', guardNavigation);
  wc.on('will-redirect', guardNavigation);
  // the game has no frames of its own: a frame inside the page stays on the game's origins (no other page shows
  // inside the window, and none of them can start a download)
  wc.on('will-frame-navigate', e => {
    if (e.isMainFrame || ALLOWED.has(origin(e.url))) return;
    e.preventDefault();
    logOnce('frame navigation dropped:', scheme(e.url), origin(e.url) || '');
  });
  // A new document is on its way: links wait for its snapshot. (Prevented navigations fire this too, so only an
  // allowed one counts; the next bk:boot sets booted again.)
  wc.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument && navAllowed(d.url)) booted = false; });
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) log('load failed', code, desc, url);
    if (smoke && isMainFrame && code !== -3) smoke.onFailLoad(code, url);
    if (isMainFrame) ctl.onFailLoad(code);
  });
  if (!SMOKE) {
    let told = 0;   // what went wrong in the page, for the log: the first of it says the most
    wc.on('console-message', e => { if (e.level === 'error' && told++ < 50) log('page error:', e.message, `${String(e.sourceId || '').split('/').pop()}:${e.lineNumber}`); });
  }
  wc.on('render-process-gone', (_e, d) => {
    log('renderer gone', d.reason, d.exitCode);
    const gone = lastScreen;
    booted = false; lastScreen = null; scanSession = null; keepAwake(false);
    if (smoke) return smoke.onGone(d.reason);
    if (d.reason === 'clean-exit') return;
    problems.pageEnded({ by: 'render_process', reason: d.reason, code: d.exitCode, away: ctl.hidden, screen: gone });   // before the next page is loaded, which is told
    device.webProcessEnded(); backToRoom(); ctl.onCrash(d.reason);
  });

  let blurredAt = 0;
  win.on('blur', () => { blurredAt = Date.now(); send('app.pause', { reason: 'blur' }); });
  win.on('focus', () => {
    send('app.resume', { reason: 'blur' });
    ctl.onForeground(blurredAt ? Date.now() - blurredAt : 0); blurredAt = 0;
    if (stoppedAsk && ctl.state !== 'stopped') stoppedAsk.abort();   // it reloaded on its own: the question is answered
  });
  win.on('minimize', holdAwake);   // a window nobody can see does not keep the display on
  win.on('restore', holdAwake);
  win.on('closed', () => { win = null; holdAwake(); });
  win.on('session-end', () => { device.ended(); problems.state('ended'); });   // Windows shuts down or signs out: the app hears nothing else of it
  app.on('before-quit', () => { if (windowCtl) windowCtl.save(); });
  powerMonitor.on('suspend', () => { ctl.onSuspend(); send('app.pause', { reason: 'suspend' }); });
  powerMonitor.on('resume', () => { send('app.resume', { reason: 'suspend' }); ctl.onAwake(); });

  ipcMain.on('bk:boot', e => {
    const from = senderOrigin(e, 'bk:boot');
    if (!from) { e.returnValue = null; return; }
    // a new document, before any of its scripts: it starts with no screen, and the current launchUrl is its own
    booted = true; docLaunch = launchUrl; lastScreen = null; scanSession = null; keepAwake(false); device.page(); if (!smoke) windowCtl.setGame(null);
    if (DEV) log('page snapshot', from, launchUrl ? 'with launchUrl' : '');
    e.returnValue = bootData();
  });
  ipcMain.on('bk:hidden', (e, hidden) => { if (!senderOrigin(e, 'bk:hidden')) return; ctl.onHidden(hidden === true); if (!smoke) problems.state('on', hidden !== true); });
  ipcMain.on('bk:msg', (e, raw) => {
    const from = senderOrigin(e, 'bk:msg');
    if (from) onMessage(from, raw);
  });

  ctl = new LoadController({
    versions, origin: BUNDLED, startPath, log,
    // the current document is on its way out: events and links wait for the next one's snapshot. From another version,
    // nothing Chromium kept of the last one may be used again (caches only, never the storage).
    load: async (url, changed) => {
      booted = false;
      if (changed) await profile.clearCache().catch(() => {});
      device.loading();
      if (win && !win.isDestroyed()) wc.loadURL(url).catch(() => {});
    },
    onStopped: () => { askAfterCrashes(); problems.send(); },   // no page is coming to take them
    onProblem: (kind, details) => problems.note(kind, details),
  });
  Promise.all([
    // Only old web-based builds used this cookie. The Mac download starts from its bundled game.
    directMac ? null : profile.cookies.get({ url: liveOrigin, name: 'bk_player' }).then(c => { player = c[0]?.value || null; }, () => {}),
    unitsChosen.then(u => { units = u; }),
  ]).then(() => ctl.start());
}

/* ---- bridge -------------------------------------------------------------------------------------------------- */

function senderOrigin(e, channel) {
  const main = win && !win.isDestroyed() ? win.webContents.mainFrame : null;
  const from = allowedSender(e.senderFrame, main, ALLOWED);
  if (!from) logOnce(channel, 'dropped: not the main frame of an allowed origin', e.senderFrame ? origin(e.senderFrame.url) : '(no frame)');
  return from;
}

function pageOrigin() { return win && !win.isDestroyed() ? origin(win.webContents.getURL()) : null; }

function bootData() {
  return {
    v: 1, platform: 'desktop', os: OS, form: FORM, store: DEV || pkg.testCopy ? 'dev' : pkg.store || 'direct',
    shellVersion: app.getVersion(), shellBuild: String(pkg.buildNumber || '1'), caps: CAPS, units, languages: app.getPreferredSystemLanguages(), region: app.getLocaleCountryCode(),
    liveOrigin: SMOKE ? '' : liveOrigin,   // a self-test stays off the network
    player, bundledBuild: BUNDLED_BUILD, kept: !!versions.visiting, launchUrl, save: store.snapshot(), more: kit.fields, problems: problems.pending, trail: problems.lastTrail,
  };
}

function post(obj) { if (win && !win.isDestroyed()) win.webContents.send('bk:msg', JSON.stringify(obj)); }
function send(ev, data) { if (booted) post({ v: 1, ev, data }); }   // the preload holds events until the page listens (3.5)
function reply(re, value) { post({ v: 1, re, ok: true, value }); }
function fail(re, code, message = '') { post({ v: 1, re, ok: false, error: { code, message } }); }

function onMessage(from, raw) {
  const r = readMessage(raw);
  if (r.drop) return logOnce('bk:msg dropped:', r.drop);
  if (r.error) { log('bk:msg refused:', r.message); return fail(r.id, r.error, r.message); }
  const { m, id, args } = r, own = commands.get(m.cmd);
  if (own) for (const fn of own) fn(args, id ? { ok: value => reply(id, value), fail: (code, message) => fail(id, code, message) } : null);
  switch (m.cmd) {
    case 'app.hello':
      if (windowCtl) windowCtl.hello();
      return;
    case 'app.boot': case 'app.bootFailed': case 'app.ready':
      if (m.cmd !== 'app.boot') log('page', m.cmd, from, args.reason || '');
      // only now has the page taken its launchUrl: a version that does not start leaves the link to the one before it
      if (m.cmd === 'app.ready') {
        launchDelivered(); graphics.ready();
        // Rebuild app-owned menus only after the selected game pack loaded.
        // Keep the OS preferences intact for the next launch or Automatic.
        if (typeof args.language === 'string' && /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(args.language)) {
          require('./locale').start([args.language]);
          if (windowCtl && !smoke) windowCtl.refreshLanguage();
        }
      }
      if (smoke) { if (m.cmd === 'app.ready') smoke.onReady(); else if (m.cmd === 'app.bootFailed') smoke.onBootFailed(args.reason); }
      if (m.cmd === 'app.bootFailed' && !smoke && !graphics.canDraw) return noPicture();   // no version of the game could start
      return ctl.onMessage(m.cmd, `${args.reason || ''} ${args.detail || ''}`);
    case 'app.graphicsLost': return noPicture();
    case 'app.quit':
      log('quit (from the game)');
      return app.quit();
    case 'window.get':
      if (!CAPS.includes('window')) return id ? fail(id, 'unsupported', m.cmd) : undefined;
      return id ? reply(id, { mode: windowCtl.mode }) : undefined;
    case 'window.setMode':
      if (CAPS.includes('window') && !smoke) windowCtl.setMode(args.mode, 'page');
      return;
    case 'app.state':
      if (typeof args.screen === 'string') {
        lastScreen = args.screen.slice(0, 40);
        // Older game copies only tell us the screen.
        scanSession = lastScreen === 'onlineJoin' && args.scanning !== false ? scanSession || {} : null;
        ctl.onScreen(lastScreen);
      }
      return;
    case 'screen.keepAwake': return keepAwake(args.on === true);
    case 'menubar.state': if (CAPS.includes('menubar') && !smoke) windowCtl.setGame(args); return;
    case 'app.setBackHandling': return;
    case 'store.set': {
      const r = store.set(args);
      if (r.conflict) post({ v: 1, ev: 'store.changed', data: { ...r.conflict, source: 'conflict' } });   // an answer to this page's own write
      else if (!r.ok) log('store.set dropped:', r.error, typeof args.key === 'string' ? args.key.slice(0, 140) : '');
      return;
    }
    case 'device.info':
      if (!id) return;
      if (Object.keys(args).length) return fail(id, 'invalid', m.cmd);
      device.info().then(value => reply(id, value));
      return;
    case 'problems.taken': return problems.taken(args.ids);
    case 'problems.trail': return problems.trail(args.text);
    case 'problems.sharing': return problems.share(args.on);
    case 'update.get': {
      if (!id) return;
      if (!UPDATES) return fail(id, 'unsupported', m.cmd);
      const kept = keptRace(args);
      if (kept === undefined) return fail(id, 'invalid', m.cmd);
      let told = 0;
      ctl.get((done, total) => { const now = Date.now(); if (now - told >= 100 || done === total) { told = now; send('update.progress', { done, total }); } }, kept)
        .then(result => reply(id, { result }));
      return;
    }
    case 'update.use': {
      const url = args.url == null ? null : links.fromPage(args.url, liveOrigin);
      if (args.url != null && !url) return logOnce('update.use dropped: not a game link');
      const was = launchUrl;
      launchUrl = url || launchUrl;
      if (!ctl.use()) { launchUrl = was; log('update.use: no other version is ready'); }
      return;
    }
    case 'camera.status': case 'camera.openSettings': {
      if (!id) return;
      if (!cameraSettings || Object.keys(args).length || !booted || lastScreen !== 'onlineJoin' || scanSession) return fail(id, 'denied');
      const state = systemPreferences.getMediaAccessStatus('camera');
      if (m.cmd === 'camera.status') return reply(id, { state: state === 'not-determined' ? 'prompt' : state });
      const now = Date.now();
      if (state !== 'denied' || ctl.hidden || !win || win.isDestroyed() || !win.isFocused() || now - lastExternal < 2000) return fail(id, 'denied');
      lastExternal = now;
      if (externalDry) return reply(id, {});
      return shell.openExternal(cameraSettings).then(() => reply(id, {}), () => fail(id, 'failed'));
    }
    case 'app.openExternal': {
      if (!id) return;
      const r = openExternal(args.url, 'app.openExternal');
      return r === true ? reply(id, {}) : fail(id, r);
    }
    default: if (id && !own) fail(id, 'unsupported', m.cmd);
  }
}

// Electron's built-in About panel only supports a website on Linux. Keep the same native
// dialog and the same fixed homepage on all three desktops, even if the game failed to load.
async function showAbout() {
  const sha = (versions.running.sha || BUNDLED_BUILD).slice(0, 12);
  const detail = t('Version {version} (Build {build})', { version: app.getVersion(), build: pkg.buildNumber || 1 }) + (sha ? '\n' + t('Game {revision}', { revision: sha }) : '');
  const { response } = await dialog.showMessageBox(win, {
    title: t('About Billionaire Kart'), message: 'Billionaire Kart', detail, type: 'info',
    buttons: [t('OK'), t('Visit Homepage'), t('Copy Version')], defaultId: 0, cancelId: 0, noLink: true,
  });
  if (response === 1) openExternal(RELEASE_LIVE + '/', 'About');
  if (response === 2) clipboard.writeText('Billionaire Kart ' + detail);
}

/* The game has no picture and gets none by itself (graphics.js). */
function noPicture() {
  const what = graphics.lost();
  backToRoom();
  if (what === 'reload') return ctl.start('graphics lost');
  if (what === 'restart') return restart('graphics lost');
  ctl.stop();   // asks, below
}

/* The app starts itself again: the only way back to a graphics card that Chromium has given up on. */
function restart(why) {
  log('starting again:', why);
  kit.restarting = true;
  app.relaunch({ args: [...links.withoutLinks(process.argv.slice(1)), ...(friends ? [friends.replace(liveOrigin, links.SCHEME + '://open')] : [])] });
  app.quit();
  setTimeout(() => app.exit(0), 3000);   // a window that will not close does not keep the new one waiting
}

/* The page kept crashing and the app stopped reloading it (amendment 4): the window would be empty, so the player is
   asked, in the system's own dialog (there is no page to draw one), whether to reload or quit. DRAFT strings. */
let stoppedAsk = null, triedAt = -Infinity;
function askAfterCrashes() {
  if (!win || win.isDestroyed() || stoppedAsk) return;
  // a controller cannot answer the system's question: on a handheld the game is tried once more, and then the app ends, which
  // puts the player back in Steam's library
  if (FORM === 'handheld') {
    if (!graphics.canDraw || Date.now() - triedAt < 10 * 60000) { log('the game stopped again: quitting'); return app.quit(); }
    triedAt = Date.now();
    log('the game stopped: trying once more');
    return void setTimeout(() => ctl.reload(), 3000);
  }
  const ask = stoppedAsk = new AbortController();
  log('the game stopped: asking Try again or Quit');
  dialog.showMessageBox(win, { type: 'warning', title: 'Billionaire Kart', message: t('The game stopped.'), buttons: [t('Try again'), t('Quit'), t('Copy details')],
    defaultId: 0, cancelId: 0, noLink: true, signal: ask.signal }).then(({ response }) => {
    stoppedAsk = null;
    // Quit first, aborted or not: when the dialog closes, Windows and Linux can give the window its focus before this
    // answer, and focus reloads and aborts. An aborted dialog answers cancelId (Try again), so 1 is always a real press.
    if (response === 1) { log('quit (the game stopped)'); return app.quit(); }
    if (response === 2) { clipboard.writeText(kit.details()); return askAfterCrashes(); }
    if (!ask.signal.aborted) { if (graphics.canDraw) ctl.reload(); else restart('asked for'); }
  }, () => { stoppedAsk = null; });
}

/* Keep the display awake while the page asks (a race) and the window is not minimized; a new page starts without it. */
function keepAwake(on) { wantAwake = !!on; holdAwake(); }
function holdAwake() {
  const hold = wantAwake && !!win && !win.isDestroyed() && !win.isMinimized();
  if (hold && awakeId == null) awakeId = powerSaveBlocker.start('prevent-display-sleep');
  else if (!hold && awakeId != null) { powerSaveBlocker.stop(awakeId); awakeId = null; }
}

/* The current document's launchUrl reached it: drop it, unless a newer link has replaced it meanwhile (a link that
   came after its snapshot went to it as link.open). */
function launchDelivered() {
  if (docLaunch && launchUrl === docLaunch) launchUrl = null;
  docLaunch = null;
}

/* A link from the OS: a page that already has its snapshot gets it as link.open; otherwise the next document's snapshot
   carries it as launchUrl. The page decides what it means and when, and never interrupts a race for it. */
function takeLink(url, source) {
  if (!url) return;
  log('link', source, booted ? '(to the page)' : '(for the next page)', links.kind(url));
  if (booted) send('link.open', { url, source });
  else launchUrl = url;
}

/* Smoke mode: one line of JSON on stdout (and in the --smoke=<file>.json file), then exit. */
function smokeReport(line, code) {
  if (OS === 'windows') line = { ...line, helper: !!helper };   // the native part is in the package and loads
  const text = JSON.stringify(line);
  if (SMOKE.out) { try { fs.writeFileSync(SMOKE.out, text + '\n'); } catch (e) { log('smoke: could not write', SMOKE.out, String(e)); } }
  try { fs.writeSync(1, text + '\n'); } catch {}
  const dir = app.getPath('userData');
  try { if (path.basename(dir).startsWith('bkart-smoke-')) fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  // end at once: the result is out, and a stuck GPU or renderer could keep a normal exit from finishing
  process.reallyExit(code);
}

/* ---- system browser, navigation lock, permissions ------------------------------------------------------------- */

const scheme = url => { const m = /^([a-z][a-z0-9+.-]*):/i.exec(url || ''); return m ? m[1].toLowerCase() : '?'; };

/* https only, only while the window is in front, at most one every 2 s (3.4). Returns true or an error code. */
function openExternal(url, why) {
  let u;
  try { u = new URL(url); } catch { return 'invalid'; }
  if (u.protocol !== 'https:') return 'invalid';
  if (!win || win.isDestroyed() || !win.isFocused()) { log('external refused (not in front):', u.origin); return 'denied'; }
  const now = Date.now();
  if (now - lastExternal < 2000) { log('external refused (too soon):', u.origin); return 'denied'; }
  lastExternal = now;
  log('external', why, u.href.slice(0, 300), externalDry ? '(dry run: not opened)' : '');
  if (!externalDry) shell.openExternal(u.href).catch(e => log('external failed', String(e)));
  return true;
}

/* The main frame stays on the game's own address; any https page, the game's website included, opens in the system
   browser, and every other scheme is dropped. */
const navAllowed = url => ALLOWED.has(origin(url));

function guardNavigation(e) {
  if (!e.isMainFrame || navAllowed(e.url)) return;
  e.preventDefault();
  if (/^https:/i.test(e.url)) openExternal(e.url, 'navigation');
  else log('navigation dropped:', scheme(e.url), origin(e.url) || '');
}

/* Allowed origins, main frame only: the camera (video, never audio) only on the join-by-QR screen, clipboard
   writes, and fullscreen. Everything else is refused (the race keeps the display awake through screen.keepAwake). */
function permissionOk(perm, url, isMainFrame, mediaTypes) {
  if (!isMainFrame || !ALLOWED.has(origin(url))) return false;
  if (perm === 'media') return !!scanSession && mediaTypes.length === 1 && mediaTypes[0] === 'video';
  return perm === 'clipboard-sanitized-write' || perm === 'fullscreen';
}

function setPermissions(ses) {
  ses.setPermissionRequestHandler((wc, perm, cb, d) => {
    const session = scanSession;
    const allowed = () => permissionOk(perm, d.requestingUrl, d.isMainFrame, d.mediaTypes || [])
      && (perm !== 'media' || (session === scanSession && booted && !ctl.hidden && wc && !wc.isDestroyed()
        && win?.webContents === wc && origin(wc.getURL()) === origin(d.requestingUrl)));
    const ok = allowed();
    if (!ok) logOnce('permission refused:', perm, origin(d.requestingUrl) || '');
    if (ok && perm === 'media' && process.platform === 'darwin') return systemPreferences.askForMediaAccess('camera').then(granted => cb(granted && allowed()), () => cb(false));
    cb(ok);
  });
  ses.setPermissionCheckHandler((_wc, perm, requestingOrigin, d) =>
    permissionOk(perm, d.requestingUrl || requestingOrigin, d.isMainFrame, d.mediaType ? [d.mediaType] : [])
    || (mayName(perm, d.mediaType) && d.isMainFrame && ALLOWED.has(origin(d.requestingUrl || requestingOrigin))));
}

/* ---- the game on bkapp://game, from the version that is running --------------------------------------------------- */

const MIME = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json', webmanifest: 'application/manifest+json', webp: 'image/webp',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', mp3: 'audio/mpeg', ogg: 'audio/ogg',
  wav: 'audio/wav', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8',
};

function serveGame(req) {
  const status = (code, why) => { if (code === 404) { log('game 404', why); if (smoke) smoke.on404(why); } return new Response(null, { status: code }); };
  let u, p;
  try { u = new URL(req.url); p = decodeURIComponent(u.pathname || '/'); } catch { return status(400); }
  if (u.host !== 'game') return status(404, req.url);
  if (p.includes('\0') || p.split(/[\\/]/).includes('..')) return status(403);
  if (p.endsWith('/')) p += 'index.html';
  let file = versions.file(p.slice(1));
  if (p === '/__dev/probe.html' && DEV) file = DEV_PROBE;   // the shared probe page on the game's origin
  else if (!file) return status(404, p);
  else if (!versions.running.downloaded && !file.startsWith(GAME + path.sep)) return status(403);
  let st;
  try { st = fs.statSync(file); } catch { return status(404, p); }
  if (!st.isFile()) return status(404, p);
  const headers = { 'Content-Type': MIME[path.extname(p).slice(1).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' };
  if (SNAP && p.endsWith('.html')) headers['Content-Security-Policy'] = pkg.gameCsp;
  let start = 0, end = st.size - 1, code = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = +range[1]; if (range[2]) end = Math.min(+range[2], end); }
    else start = Math.max(0, st.size - +range[2]);
    if (start > end || start >= st.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${st.size}` } });
    code = 206; headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['Content-Length'] = String(st.size ? end - start + 1 : 0);
  if (req.method === 'HEAD' || !st.size) return new Response(null, { status: code, headers });
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status: code, headers });
}

/* ---- the shipped copy's build ------------------------------------------------------------------------------------ */

const BUNDLED_BUILD = (() => {
  try { const s = fs.readFileSync(path.join(GAME, 'version.txt'), 'utf8').trim(); return /^[0-9a-f]{7,40}$/.test(s) ? s : ''; } catch { return ''; }
})();
