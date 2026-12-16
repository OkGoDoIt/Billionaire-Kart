# 07 — Desktop shell (Electron) for Windows, macOS, Linux, Steam Deck

Author: design-phase research agent, 14 Dec 2026. Read-only phase: nothing was built. Labels used below:
**[V]** verified here (command output, the repo, or a primary page fetched today), **[S]** secondary or community source,
**[I]** my inference, needs a test. Repo paths are relative to the worktree
`/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps` (level with main).

---

## 0. Summary of recommendations

| Topic | Recommendation |
|---|---|
| Runtime | Electron **45.7.0** (npm `latest`, released 9 Dec 2026), Chromium **156.0.8078.129**, Node 24.23.0, V8 15.6 [V: `npm view electron dist-tags`, https://releases.electronjs.org/release/v45.7.0]. 44.12.x is the previous supported line; 46 is in beta (46.0.0-beta.4). Pin exact version; bump with each 45.x security release. |
| Packager | **`@electron/packager` 20.3.1** (official, Node >= 22.12) producing **plain folders** per OS; zip them with `ditto`/`zip`. No installer for v1. Its dependency list includes `resedit` (pure-JS PE resource editor) [V: `npm view @electron/packager dependencies`], so Windows exe icon/version info should not need Wine [I: verify by building win32-x64 on this Mac]. electron-builder 26.18.0 runs `rcedit` through **Wine** for Windows targets on macOS [V: https://www.electron.build/docs/toolsets]; Wine is not installed here [V: `which wine`]. Use electron-builder later only if an MSIX/AppImage is wanted, and run it on the matching CI runner. |
| Targets | Windows **x64** (folder + zip). macOS **universal** (x64+arm64, `@electron/universal`) signed + notarized. Linux **x64** folder (Steam depot) + tar.gz/zip. Skip Windows arm64 and Linux arm64 for v1 [I]. |
| Steam binding | **`steamworks-ffi-node` 0.12.0** (MIT, koffi FFI, released 2 Dec 2026, active monthly releases since May 2026) in the **main process only**. Not `steamworks.js` (last npm release 0.4.0 on 6 Aug 2024 [V]) and not Greenworks (npm 0.1.0, 2022 [V]). Caveat: it needs the Steamworks SDK `redistributable_bin`, which is downloaded from the partner site after login [V: its STEAMWORKS_SDK_SETUP.md]. |
| Bundled copy | Served by `protocol.handle` on a privileged scheme `bk://game/` (standard, secure, supportFetchAPI, stream, codeCache; **no** allowServiceWorkers). |
| Live vs bundled | Main process probes `https://<live>/version.txt` with a 4 s timeout **before** loading. A `did-fail-load` on the main frame, or a `BKBoot.fail()` from the page, also switches to bundled. Do not use "page loaded" as the test, because the live origin's service worker serves a cached shell offline (section 3.4). |
| Save | One JSON file in a folder that maps to a Steam Auto-Cloud root, hydrated into `localStorage` **synchronously by the preload** before any page script runs, and mirrored back by `save.put` bridge calls. `src/core/save.js` needs no change. |
| Smoke test | Packaged binary in a self-test mode (env `BK_SMOKE=out.png`) that loads the bundled copy with the game's own URL parameters, waits for `race.time > 0.5`, captures the page, and exits 0 or 1. Run with SwiftShader flags; Linux under `xvfb-run`. This avoids Playwright's `_electron`, which needs the Node inspector that a hardened fuse turns off. |

---

## 1. What the game already does that the shell touches (repo facts) [V]

- Saves: one key `billionaire-kart-v2` plus `billionaire-kart-v2:ghost:<track>:<cc>` (`src/core/save.js:2`, read sync at `:86`, write `:89`, ghosts `:109-110`). Other localStorage keys are origin-specific and should **not** sync: `bk-install`, `bk-room`, `bk-sheet-seen`, `bk-app-seen` (`src/ui/install.js:28-29`) and `billionaire-kart-tally` (`src/core/tally.js:15`).
- Server hosts list `SERVER_HOSTS` (`src/core/tally.js:13`), used as `ONLINE_HOSTS` in `src/game/app.js:24,341` and `src/ui/install.js:30,49`. The bundled origin `bk://game` is not in the list, so Online and analytics stay off in the bundled copy with no code change. That is correct for offline play.
- WebSocket URL from `location.host` (`src/net/conn.js:52`) and room links from `location.origin` (`src/ui/online.js:44`). Both are correct in live mode because the shell loads the real https origin.
- Fullscreen: `App.fullscreen()` calls `requestFullscreen` (`src/game/app.js:225-230`). In Electron this triggers the `fullscreen` permission, and HTML fullscreen inside a window is not the same as window fullscreen. The platform module should route it to the bridge `window.setMode` when the shell has the `window` capability.
- Wake lock `navigator.wakeLock` (`src/game/app.js:304`) was present in Electron in the earlier experiment [V: research_notes/.../local_experiments_and_code_analysis.md §4].
- Rumble goes through `vibrationActuator.playEffect('dual-rumble')` with an explicit zero/reset (`src/core/input.js:318-346`). Pads are capped at 4 (`input.js:187`). Glyph family is `padFamily(id)` → `'ps' | 'xb'` from the Gamepad id string (`input.js:42`).
- Camera QR: `getUserMedia({video})` (`src/ui/online.js:87,521`), with BarcodeDetector or vendored jsQR (`tools/build-site.mjs:13` ships `vendor/jsqr`).
- Web Share: `navigator.share` with a clipboard fallback (`src/ui/online.js:619`, `src/ui/menus.js:451`, `src/ui/share.js:226-238`). `navigator.share` is undefined in Electron on macOS [V: earlier experiment], so the fallback is used.
- The one free-text field is the private-room name input `ol-name-in`, max 16 characters (`src/ui/online.js:568`). The room code uses an on-screen keypad (`styles/online.css:55 .ol-key`), so it is already controller-usable.
- Service worker: registered unless the hostname is localhost (`index.html:125-134`). It is network-first for code and stale-while-revalidate for media, and an offline navigation gets the cached `index.html` (`sw.js`).
- Dev URL parameters for an automated race: `?track=…&r=…&auto=1&intro=0&seed=…&laps=…&cc=…` (`src/main.js:58-67`). `tools/boot-check.mjs:46-53` uses `?track=silicon-valley&r=elon&auto=1&intro=0&seed=4` and waits for `BK.app.session.race.time > 0.5`. Its CI GL flags are `--enable-unsafe-swiftshader --use-gl=angle --use-angle=swiftshader --ignore-gpu-blocklist` (`boot-check.mjs:30-33`).
- The renderer asks for `powerPreference: 'high-performance'` (`src/render/gfx.js:156`). The sim steps at a fixed 1/60 s (`src/game/session.js:29`) and the renderer interpolates (`src/render/raceview.js:377`), so 120/144 Hz displays give smoother motion without sim changes.
- There is no main-menu Quit. Menus only have "Quit to menu" (`src/ui/menus.js:473`). A desktop app needs a real "Quit game" item, gated on the shell's `app.quit` capability.
- The game never hides the cursor (no `cursor: none` in `styles/` or `src/`).
- Icons: the largest is 512 px (`assets/icons/icon-512.png`, `icon-maskable-512.png`, `manifest.webmanifest:13-16`). A macOS `.icns` wants 1024 px, so make a 1024 master from the icon's generator script.
- Payload: 619 tracked files under the published paths, about 31 MB (assets 25 MB, src 3.0 MB, vendor 3.4 MB) [V: `git ls-files | wc -l`, `du`].

---

## 2. Main process: secure baseline for remote origin plus bundled fallback

### 2.1 webPreferences (per Electron security checklist, https://www.electronjs.org/docs/latest/tutorial/security) [V list titles]

```js
new BrowserWindow({
  show: false, backgroundColor: '#0b0d20', // match boot screen
  autoHideMenuBar: true,
  webPreferences: {
    preload: path.join(__dirname, 'preload.js'),
    contextIsolation: true,   // default since 12; set explicitly (checklist #3)
    sandbox: true,            // default since 20 (checklist #4)
    nodeIntegration: false,   // (#2)
    webSecurity: true,        // (#6)
    spellcheck: false,        // no squiggles in the room-name field
    backgroundThrottling: true, // keep default; see 5.4
    autoplayPolicy: 'no-user-gesture-required', // [I: verify default; title music can start at once]
    enableBlinkFeatures: undefined, experimentalFeatures: false, // (#9, #10)
  },
});
```
The checklist items that matter here: #1 secure content only (https live, `bk:` bundled), #5 permission handler, #13 limit navigation, #14 limit new windows, #15 `shell.openExternal` only for vetted https URLs, #16 current Electron, #17 validate IPC sender, #18 custom protocol instead of `file://`, #19 fuses, #20 expose no Electron APIs.

### 2.2 Preload with contextBridge (expose only the bridge)
```js
// preload.js (sandboxed: only electron's contextBridge/ipcRenderer are available)
const { contextBridge, ipcRenderer } = require('electron');
const ALLOWED = ['https://<live-host>', 'bk://game'];
if (ALLOWED.includes(location.origin)) {
  // 1) one synchronous save hydration before page scripts (see §3.5)
  const snap = ipcRenderer.sendSync('bk:save-snapshot');           // {keys:{k:v}, updatedAt}
  try { for (const [k, v] of Object.entries(snap.keys)) localStorage.setItem(k, v); } catch {}
  // 2) the bridge: JSON strings in, JSON strings out
  contextBridge.exposeInMainWorld('bkNative', {
    post: json => ipcRenderer.send('bk:msg', String(json)),
    on: cb => ipcRenderer.on('bk:msg', (_e, json) => cb(String(json))),
  });
}
```
- An isolated-world preload shares the page's **DOM storage** (same origin, same Storage area), so it can seed `localStorage` before `src/core/save.js` reads it [I: standard Chromium isolated-world behavior; verify in the first spike]. It **cannot** patch the page's `Storage.prototype` (separate JS globals). Writes therefore come back through the web module (`save.put`).
- The main process validates every message: `event.senderFrame === win.webContents.mainFrame` and `new URL(event.senderFrame.url).origin` is in ALLOWED (checklist #17). Parse the JSON, check `cmd` against an allowlist, and size-cap messages (64 KB, larger for `save.put` of ghosts).

### 2.3 Navigation and new windows
- `app.on('web-contents-created', (_, wc) => { wc.on('will-navigate', e => { if (!ALLOWED.includes(new URL(e.url).origin)) e.preventDefault(); }); wc.on('will-redirect', same); wc.setWindowOpenHandler(({url}) => { if (/^https:\/\//.test(url)) setImmediate(() => shell.openExternal(url)); return { action: 'deny' }; }); wc.on('will-attach-webview', e => e.preventDefault()); })`.
- Live-host `?room=` navigations stay inside the app (same origin). Links to `/admin` or other paths on the live host are same-origin too. If the lead wants `/admin` kept out of the app, block it by pathname [I].
- Block page zoom with `wc.setVisualZoomLevelLimits(1, 1)`. With no application menu on Windows and Linux there are no zoom or reload accelerators, which is what we want: Ctrl+R must not reload mid-race.

### 2.4 Permission handlers (camera only, plus what the game needs to not break)
```js
const ses = session.defaultSession;
ses.setPermissionRequestHandler((wc, perm, cb, details) => {
  const origin = new URL(details.requestingUrl).origin;
  if (!ALLOWED.includes(origin)) return cb(false);
  if (perm === 'media') return cb(!(details.mediaTypes || []).includes('audio')); // camera for QR only
  if (perm === 'clipboard-sanitized-write') return cb(true);                       // "Copy link" fallback
  if (perm === 'fullscreen') return cb(true);   // harmless; the platform module routes to window mode anyway
  return cb(false);                              // notifications, geolocation, midi, hid, serial, display-capture…
});
ses.setPermissionCheckHandler((wc, perm, origin) => ALLOWED.includes(new URL(origin).origin) && ['media','clipboard-sanitized-write','fullscreen'].includes(perm));
```
- macOS camera also needs `NSCameraUsageDescription` in Info.plist (packager `extendInfo`), the hardened-runtime entitlement `com.apple.security.device.camera`, and `systemPreferences.askForMediaAccess('camera')` before the first `getUserMedia` [I: standard; verify].
- Allowing `clipboard-sanitized-write` keeps `navigator.clipboard.writeText` working. Deny-all would silently break the share fallback [I: verify which permission string Electron 45 reports for writeText].
- BarcodeDetector exists in desktop Chromium only on macOS (and ChromeOS) [I]. On Windows and Linux the vendored jsQR path is used, which the game already has.

### 2.5 Bundled copy: `protocol.handle` on a standard, secure scheme
```js
protocol.registerSchemesAsPrivileged([{ scheme: 'bk', privileges: {
  standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);   // before 'ready'
app.whenReady().then(() => {
  const ROOT = path.join(process.resourcesPath, 'game');               // the build-site.mjs output
  protocol.handle('bk', req => {
    const u = new URL(req.url);
    if (u.host !== 'game') return new Response(null, { status: 404 });
    const rel = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname);
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT + path.sep)) return new Response(null, { status: 403 });
    return net.fetch(pathToFileURL(file).toString());                  // MIME from extension
  });
});
```
- Pattern and privilege names come from https://www.electronjs.org/docs/latest/api/protocol [V: page shows `standard`, `secure`, `bypassCSP`, `supportFetchAPI`, `stream`; it mentions service-worker and code-cache privileges without listing their names. The names `allowServiceWorkers`, `codeCache`, and `corsEnabled` are from my knowledge of the API, to confirm against `electron.d.ts`]. The docs also recommend checking `request.initiatorOrigin` [V].
- `stream: true` matters if any audio goes through `<audio>` or media elements [I: the game mostly uses Web Audio `decodeAudioData`].
- Leave out `allowServiceWorkers`. Then `navigator.serviceWorker.register` in `index.html:133` rejects and its `.catch(() => {})` swallows it, so the bundled copy has no SW, which it does not need [I: verify that `serviceWorker` exists but rejects, rather than being undefined; either way the code is safe].
- Put `game/` in `extraResource` (outside ASAR) so Steam patches touch only changed files, and the folder is identical to `_site` from `node tools/build-site.mjs`. Ship `version.txt` (the commit SHA) next to it.
- Add a 404 log in the handler. The smoke test fails if any request 404s, which mirrors `boot-check.mjs`.

### 2.6 Choosing live or bundled, and detecting a failed or slow live load
1. At launch (the window is hidden and shows the bundled boot screen colour): `const ok = await net.fetch('https://<live>/version.txt', { cache: 'no-store', signal: AbortSignal.timeout(4000) }).then(r => r.ok).catch(() => false)`. `version.txt` is written by `ops/deploy.sh:57` and is on the list of URLs agents may touch [V: RULES.md].
2. If ok: `win.loadURL('https://<live>/' + query)`. Otherwise `win.loadURL('bk://game/' + query)`.
3. Fallback triggers once live is loading:
   - `did-fail-load` with `isMainFrame` and errorCode in {-105 NAME_NOT_RESOLVED, -106 INTERNET_DISCONNECTED, -109 ADDRESS_UNREACHABLE, -118 CONNECTION_TIMED_OUT, -130 PROXY_CONNECTION_FAILED, -137 NAME_RESOLUTION_FAILED, -2xx cert errors} → bundled.
   - Slow: if `did-finish-load` has not fired within 20 s → bundled [I: tune; the cold live load is about 31 MB but the boot screen comes early].
   - Page-side: the boot script's `BKBoot.fail()` (`index.html` module `onerror`) means a module failed to load. The platform module sends `app.useBundled {reason:'boot'}`.
4. **Why the probe comes first.** Once the live SW is installed, an offline navigation to the live URL **succeeds** with the cached `index.html` (`sw.js` navigate fallback), so `did-fail-load` never fires. The page then boots with only the startup shell plus tracks already played. The bundled copy is complete, so offline should go to it.
5. While in bundled mode, re-probe every 60 s and on `powerMonitor` resume and `online` events. Send `app.liveAvailable` so the web module can offer a "Play online" button that calls `app.goLive`. Do **not** switch automatically mid-race.
6. Version skew: the live game and the bundled copy may differ. The bundled copy never talks to the server (it is not in `SERVER_HOSTS`), so there is no protocol risk. The shared save JSON must stay forward-compatible, which `save.js` already handles by merging defaults [I: check `save.js` migration code].

### 2.7 Session persistence (cookie identity, SW)
- Use `session.defaultSession` (persistent under `app.getPath('userData')`). The `bk_player` cookie is first-party Secure, SameSite=Lax (docs/online-protocol.md HTTP table), so it works unchanged in live mode. No server change is needed [I: high confidence; verify the online round trip in the spike].
- Set `app.setName`/`productName` **once, permanently**. The userData folder name comes from it, and renaming it later loses cookies, SW cache, and localStorage.
- Do not turn on the `EnableCookieEncryption` fuse in v1. On Linux gaming mode there is no keyring, and turning it on later invalidates existing cookies, which loses the guest identity [I].
- Option: because the main process **can** read the HttpOnly cookie (`session.cookies.get({name:'bk_player'})`), the shell could keep the player's online identity in the Steam-Cloud save file and restore it on another machine with `cookies.set`. That gives one Rich List identity across a player's PCs and Deck with no server change. It is a bearer token sitting in Steam Cloud, so it is a lead decision.

### 2.8 Single instance, deep links, command line
- `if (!app.requestSingleInstanceLock()) app.quit()`; then `app.on('second-instance', (e, argv) => { focus(); handleArgs(argv); })`.
- Custom scheme: `app.setAsDefaultProtocolClient('bkart')` (proposed name; avoid the real-brand words). Links look like `bkart://room/BCDF`.
  - macOS: `app.on('open-url', …)`. Register it **before** `ready`, and list `CFBundleURLTypes` in Info.plist.
  - Windows: delivered in `argv` on first launch and via `second-instance`. `setAsDefaultProtocolClient` writes HKCU at runtime.
  - Linux: needs a `.desktop` file with `MimeType=x-scheme-handler/bkart;`. A plain Steam folder installs none, so on Linux the scheme only works from AppImage or Flatpak builds. Steam joins use `+connect` arguments instead (§6.3) [I].
- Command-line arguments the shell understands: `--room=BCDF` (join), `+connect <string>` (from Steam), `--windowed` / `--fullscreen`, `--display=<id>`, `--offline` (force bundled), `--software-gl` (SwiftShader), `--in-process-gpu` (Steam overlay experiment), and env `BK_SMOKE=<png>`. Forward `track/r/auto/intro/seed/laps/cc` as the page query only in smoke or dev mode [I: keep the shipping surface small].
- Deep-link payloads reach the page as the event `app.deepLink {room}`. The web module opens the online hub at that room, the same path as `?room=` (`src/ui/online.js:103`).

### 2.9 Window: size memory, fullscreen, borderless, display, Alt+Enter, F11, Quit
- Persist `{x, y, width, height, display, mode}` to `userData/window.json`. This is machine-local and **not** in the cloud folder. On restore, check that the rectangle intersects some `screen.getAllDisplays()` workArea, or else center on the primary display.
- Fullscreen on Windows and Linux: `win.setFullScreen(true)` gives a **borderless** fullscreen window. Chromium has no exclusive fullscreen mode [I: consistent with prior notes; nothing to configure].
- macOS: `setFullScreen` uses a native Space with animation. `setSimpleFullScreen(true)` is the instant pre-Lion style and suits a game better [I: pick one; Ctrl+Cmd+F via the menu role `togglefullscreen`].
- Default mode: windowed 1280x800 on first run, **fullscreen on Steam Deck / Big Picture** (§6.7), then remember the player's choice.
- Display selection: `win.setBounds(display.bounds)` and then `setFullScreen(true)`. Expose `window.displays` with id, label, size, scaleFactor, displayFrequency, and primary, so Options can show a picker **only when more than one display exists**.
- Keys: `wc.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && ((i.key === 'Enter' && i.alt) || i.key === 'F11')) { e.preventDefault(); toggleFullscreen(); } })`. `preventDefault` keeps Alt+Enter from also firing the game's Enter (item) binding (`src/core/keyboard.js:6`). The keyboard rebinding editor should refuse F11 when `window` is a capability [I].
- Quit: macOS needs an application menu with `{ role: 'quit' }` and an **Edit** menu (`undo, redo, cut, copy, paste, selectAll`). Without the Edit menu, Cmd+V does not paste into the name field [I: long-standing Electron behavior]. On Windows and Linux use `Menu.setApplicationMenu(null)`. Use `app.on('window-all-closed', () => app.quit())` on every OS, macOS included, as games do. The bridge command `app.quit` backs a "Quit game" main-menu item, which a controller-only Deck player needs (player-facing string to review: "Quit game").
- Clean exit: on `before-quit`, flush the save file (fsync and rename), call `steam.shutdown()`, then `app.exit(0)`. Steam needs the process to end to stop "Running" and to run Auto-Cloud upload [S: steam-electron-build].
- Crash handling: on `render-process-gone`, reload the same mode. On a GPU `child-process-gone`, if it happens twice in 60 s, relaunch with `--software-gl` and tell the page (`app.gpuFallback`) to drop the quality tier [I].

### 2.10 Fuses (`@electron/fuses` 2.1.3) [V checklist #19 recommends; values are my picks]
- `RunAsNode: false`, `EnableNodeOptionsEnvironmentVariable: false`, `EnableNodeCliInspectArguments: false`, `EnableEmbeddedAsarIntegrityValidation: true` (macOS/Windows), `OnlyLoadAppFromAsar: true`, `GrantFileProtocolExtraPrivileges: false`, `EnableCookieEncryption: false` (see 2.7).
- Consequence: Playwright's `_electron.launch` needs the Node inspector and will not attach to a fused build [I]. Hence the self-test mode (§8).
- Native modules (koffi `.node`, `libsteam_api`) live in `app.asar.unpacked` or `extraResource`, which `OnlyLoadAppFromAsar` allows [I].

---

## 3. Saves: one save across live and bundled

### 3.1 The file
- `save.json = { v: 1, updatedAt: <ms>, keys: { "billionaire-kart-v2": "<json string>", "billionaire-kart-v2:ghost:<track>:<cc>": "<json>" … } }`.
- Write atomically: write a temp file, fsync, rename. Debounce 500 ms, then flush on `before-quit`, on `powerMonitor` `suspend`, and on window `blur`.
- Location, so Steam Auto-Cloud can use it with no code (roots per https://partner.steamgames.com/doc/features/cloud [V]):
  - Windows: `%APPDATA%\<Product>\save\` → root **WinAppDataRoaming** (= `app.getPath('appData')`).
  - macOS: `~/Library/Application Support/<Product>/save/` → root **MacAppSupport**.
  - Linux: `$XDG_DATA_HOME` or `~/.local/share/<Product>/save/` → root **LinuxXdgDataHome**. Electron's userData on Linux is `~/.config/<Product>`, and **no** documented root maps XDG_CONFIG_HOME [V: the page lists only LinuxHome and LinuxXdgDataHome], so the Linux save must not sit in userData.
  - Use a `{64BitSteamID}` subdirectory in the Steam flavour so two Steam users on one Deck or PC keep separate saves [V: placeholder documented].
- Do **not** cloud the Chromium profile (LevelDB, locked while running) [S prior notes; I].

### 3.2 Hydrate (preload, synchronous) and mirror (web module)
- At page start the preload copies `keys` into `localStorage` (§2.2), so `save.js` reads the native save with no code change in the game.
- The web module (`src/platform/`) wraps `localStorage.setItem/removeItem` in the main world **only when `bkNative` exists**, and forwards keys matching `^billionaire-kart-v2(:|$)` as `save.put {key, value}` or `save.remove {key}`. This is the only game-side touch.
- First run of the app with an empty file: adopt whatever is in this origin's localStorage, which is empty for a new install. After that the file is the truth. On every page load, the native snapshot overwrites localStorage for the synced keys. Live and bundled are two origins with two localStorages, and both follow the file.
- `sendSync` is acceptable once per page load. Payload is the save plus ghosts, likely a few hundred KB to a few MB [I: measure the ghost size].

### 3.3 Alternative considered (Electron only): keep one origin offline
Electron can intercept `https` for the live host: `protocol.handle('https', req => offline && host === LIVE ? serveBundled(req) : net.fetch(req, { bypassCustomProtocolHandlers: true }))`. Then the bundled copy runs **as the live origin**, with one localStorage and no save merge. I did not pick it:
- (a) The live SW would cache bundled (older) files under live URLs, mixing versions.
- (b) Every live request goes through a JS handler, and the cookie and `Set-Cookie` behaviour of passthrough `net.fetch` needs proving.
- (c) iOS cannot do the same (WKURLSchemeHandler cannot take `https`), so the cross-shell save design is needed anyway. [I]

### 3.4 Service worker on the live origin
Keep it. It speeds launches and is network-first for code, so the app always runs the current web code when online. The offline case is handled by the probe in §2.6.

---

## 4. Graphics and input

### 4.1 GPU selection on dual-GPU laptops
- `app.commandLine.appendSwitch('force_high_performance_gpu')`: "Force using discrete GPU when there are multiple GPUs available" [V: https://www.electronjs.org/docs/latest/api/command-line-switches]. The page does not restrict it to one OS. Its effect on Windows hybrid laptops is [I] and needs a real Optimus laptop. Windows users can also set the per-app preference in Settings → System → Display → Graphics.
- The game already requests `powerPreference: 'high-performance'` (`src/render/gfx.js:156`). On macOS Chromium uses that to activate the discrete GPU [I].

### 4.2 Frame rate above 60
- Nothing to set. Chromium drives `requestAnimationFrame` at the display's refresh rate. The earlier experiment saw a steady 120 fps on this Mac's 120 Hz display (that run was flagged as tainted for timing, but the rate itself is clear) [V: local_experiments §4].
- Do not ship `disable-frame-rate-limit` or `disable-gpu-vsync`. They tear, and steam-electron-build reports they crash the GPU process on macOS [S].
- Expose `displayFrequency` in `window.displays` for an optional "Frame rate: Match display / 60" setting [I]. The game's interpolation makes higher rates worthwhile.

### 4.3 Background throttling
- Keep `backgroundThrottling: true` (the default): hidden or minimised means rAF stops and timers drop to once a second. That saves battery and fans. Online is already safe: the client "fast-forwards without rendering" when more than 2 s behind (docs/online-protocol.md "Clock").
- Do **not** add `disable-renderer-backgrounding` [V: switch exists]. The game window is the only renderer.
- The Steam overlay being open leaves the window visible, so nothing is throttled. The game pauses itself on the `steam.overlay` event (§6.5).

### 4.4 Gamepad API in Electron
- Same as Chrome: the Gamepad API is present and needs no permission [V: earlier experiment]. Four pads are supported by the game (`input.js:187`).
- Rumble (`vibrationActuator.playEffect('dual-rumble')`) by OS [S/I, no authoritative matrix found]:
  - **Windows, XInput pads (Xbox, and anything Steam Input emulates as XInput):** works [I: Chromium's XInput backend implements dual-rumble].
  - **Windows, DualSense/DualShock over HID:** Chromium supports dual-rumble for these [I].
  - **macOS:** Chromium's mac backend supports dual-rumble on Xbox and PlayStation pads. A blink-dev intent for trigger-rumble says it is "fully supported on Windows and macOS" [S: https://groups.google.com/a/chromium.org/g/blink-dev/c/ZdpePHn-UIM].
  - **Linux:** depends on the kernel driver exposing `FF_RUMBLE`. The trigger-rumble intent says Linux works "over Bluetooth but not over USB, because xpad lacks that capability". A wired Xbox 360 pad reportedly works [S: same thread; https://chromium.googlesource.com/chromium/src.git/+/f5b6747cb083223c931351a999be7e0ad25375d3]. **Steam Deck built-in controls:** unknown through Chromium [I]. The Steam Input haptics API (`steam.input.triggerVibration(handle, l, r)` 0-65535 [V: steamworks-ffi-node INPUT_MANAGER.md]) is the native fallback.
  - Bridge plan: if the shell sees `actuator` missing or failing for a pad that Steam Input owns, the web module sends `pad.rumble {index, strong, weak, ms}` and the shell calls `triggerVibration`. Mapping a Gamepad-API index to a Steam handle uses `getControllerForGamepadIndex(i)`. That mapping is XInput slot order, and on Windows **XInput slot ≠ Gamepad API index in general** [I], so test with four pads.
- **Duplicate pads under Steam Input** (prior research: steam-for-linux #10175, Tandemonium #362). The cause [I]: Steam hides the physical device from SDL games with `SDL_GAMECONTROLLER_IGNORE_DEVICES`, which Chromium does not read, so Chromium may list both the physical pad and Steam's virtual pad (Valve vendor `28de`, virtual product `11ff`; the Deck's own controls are `28de:1205`).
  - Proposed fix in the web module, active only when the shell reports `steamInput: true`: if any Gamepad `id` contains `28de` / `11ff` ("Steam Virtual Gamepad"), ignore every non-virtual pad. On Windows also handle XInput names that carry no vendor id. This must be proven on a Deck and on Windows with Steam Input on and off.
- **Deck risk** [I, high priority]: Chromium enumerates Linux pads through udev. Inside Steam's pressure-vessel container (Steam Linux Runtime 3.0 "sniper"), hotplug and udev visibility may differ, which could explain the "Steam Deck inputs not recognised in any browser" report (prior notes). Test the native Linux build **and** the Windows build under Proton on a real Deck before choosing the Deck depot.

### 4.5 Hiding the cursor
- Web side, gated on the `window` capability or on any desktop: add `html.cursor-idle { cursor: none }` after 2.5 s without `pointermove` while a race runs or a pad or keyboard was the last device. Remove it on any mouse move. This is pure CSS and JS in `src/platform/` or the HUD. No pointer lock is needed (the game has no mouse steering).
- In Deck gaming mode, gamescope draws no cursor once there is no mouse input [I].

---

## 5. Packaging from one Mac (no Wine)

### 5.1 Tool choice
- **@electron/packager** (official, the engine under Forge). Platforms `darwin`, `mas`, `win32`, `linux`. Windows arches x64, arm64 (ia32 only up to Electron 43). macOS x64, arm64, universal. It notes the ".app bundle can only be signed when building on a host macOS platform" [V: https://github.com/electron/packager].
- It has built-in `osxSign` (`@electron/osx-sign` 2.7.2) and `osxNotarize` (`@electron/notarize` 3.1.2) and depends on `@electron/windows-sign` and `resedit` [V: npm]. It produces exactly the plain folders Steam depots want.
- **electron-builder** adds installers (NSIS, AppImage, MSIX, dmg) but needs Wine on macOS for Windows targets [V: toolsets doc]. Do not use it for v1.
- **Electron Forge** 8.0.1 is scaffolding plus packager plus makers. More config than we need [I].
- New devDependencies, in a separate `desktop/` package so the game's root `package.json` is untouched: `electron@45.7.0`, `@electron/packager`, `@electron/fuses`, `steamworks-ffi-node` (Steam flavour only). Nothing else.

### 5.2 Targets and layout
| Target | Output | Notes |
|---|---|---|
| Windows x64 | `<Product>-win32-x64/` with `<Product>.exe`, `resources/app.asar`, `resources/game/`, plus `steam_api64.dll` next to the exe in the Steam flavour | Steam depot = this folder. Direct download = zip of it. |
| Windows arm64 | optional later | Steam on Windows-on-ARM runs x64 games under emulation [I]. Not worth a second depot in v1. |
| macOS universal | `<Product>.app` (signed + notarized + stapled), `libsteam_api.dylib` in `Contents/Frameworks` or `Resources` | koffi universal needs `npx steamworks-fetch-universal-koffi` [V: ffi-node README]. Size roughly double arm64 [I]. |
| Linux x64 | folder with `<product>` binary (lowercase), `chrome-sandbox`, `resources/`, `libsteam_api.so` | Steam: a plain folder in a depot with a launch option pointing at the binary [S: steam-electron-build]. Direct: tar.gz. AppImage or Flatpak later. |

### 5.3 Icons
- **Windows** `.ico` with 16, 24, 32, 48, 64, 128, and 256 px (PNG-compressed 256). Write it with a 30-line Node script (ICO is a simple container), with no dependency.
- **macOS** `.icns` from a 1024 master via `iconutil -c icns` (built into macOS) [I]. macOS 26 and later put non-conforming icons in a grey rounded square, so design the mac icon as a full-bleed squircle or use an Icon Composer `.icon` [I].
- **Linux** 512 PNG, used for the window icon (`BrowserWindow({icon})`) and a `.desktop` file when one exists.
- **Steam** client and library icons are uploaded in Steamworks, separately from the binary.
- The repo's largest icon is 512 px (§1), so a 1024 master must be generated, with its prompt in `tools/gen-*.mjs` per CONTRIBUTING.

### 5.4 Size [V for mac arm64 runtime; rest I]
- Electron runtime unpacked: 259 MB on macOS arm64 (measured earlier). Plus game 31 MB. Plus steam libs about 1-2 MB.
- Expect zipped downloads of about 110-140 MB for Windows and Linux and about 200-250 MB for macOS universal [I]. During the race about 1 GB RAM across processes (measured earlier on Mac).

### 5.5 ASAR
- Shell code (`main.js`, `preload.js`) goes in `app.asar` with integrity validation.
- Unpacked: koffi `.node`, steamworks-ffi-node's native overlay addon, SDK redistributables [V: ffi-node says ASAR breaks it unless these are unpacked].
- The game folder goes outside ASAR as an `extraResource`, for small Steam deltas and an identical tree to `_site`.

### 5.6 macOS signing and notarization
- Needs a **Developer ID Application** certificate. Only the **Account Holder** of the paid Apple Developer Program team can create one, from Xcode → Settings → Accounts → Manage Certificates, or on the developer site [I: long-standing Apple rule].
- This Mac currently has only an **Apple Development** identity (team 6LB9F8GFYZ), no Developer ID [V: `security find-identity -v -p codesigning`].
- Hardened runtime is required for notarization. Entitlements:
  - `com.apple.security.cs.allow-jit` (V8).
  - `com.apple.security.device.camera` (QR).
  - For the Steam overlay: `com.apple.security.cs.disable-library-validation` and `com.apple.security.cs.allow-dyld-environment-variables` [S: Valve Platforms page via prior notes]. Add these only to the Steam flavour.
- Notarize with `notarytool` (1.1.3 installed [V]) through `@electron/notarize`, using an App Store Connect **API key** (issuer id, key id, `.p8`) stored as CI secrets. Then staple.
- Steam requires notarized 64-bit macOS builds [S: Steamworks Platforms page, rule dated 2019].
- Unsigned or unnotarized builds downloaded from a browser: macOS 15 and later no longer allow the Control-click "Open" bypass. Users must go to System Settings → Privacy & Security → "Open Anyway" [I: Sequoia change]. Never ship that to players.

### 5.7 Windows signing and SmartScreen
- Steam installs carry no Mark-of-the-Web, so an **unsigned** exe launched from Steam gets no SmartScreen prompt [I: general knowledge].
- A zip downloaded in a browser does carry MOTW. The unsigned exe then shows "Windows protected your PC" → More info → Run anyway [I].
- A signing certificate no longer buys instant SmartScreen reputation. Microsoft's cloud signing (Azure Artifact/Trusted Signing) is a monthly subscription [I: about $10/month, unverified], which the owner's no-subscriptions rule argues against.
- Recommendation: unsigned for Steam and itch, Microsoft Store for signed Windows distribution (the Store signs MSIX itself, §9) [I].

---

## 6. Steam

### 6.1 Binding choice (as of today)
| | steamworks-ffi-node | steamworks.js (ceifa) | Greenworks |
|---|---|---|---|
| npm latest | **0.12.0, 2 Dec 2026** [V]. Releases 0.10.3 (May), 0.10.4 (Jun), 0.11.x (Aug-Sep), 0.12.0 (Dec) | **0.4.0, 6 Aug 2024** [V]. 643 stars, 53 open issues, 17 open PRs, no notice [V GitHub]. Forks claim to continue (prior notes) | npm 0.1.0 from 2022 [V]. Historic NW.js/Electron binding. Dead for our purposes |
| Mechanism | koffi FFI (no per-Electron-ABI rebuild) [V], koffi ^3.1.6 | Rust napi prebuilds | C++ addon per Electron ABI |
| SDK | 1.64; **you supply** `redistributable_bin` from the partner download (login needed) [V] | bundles the libs in the npm package (8.9 MB, 15 files) [V size; I contents] | — |
| Platforms | Windows, macOS, Linux x64/x86/ARM64 [V] | win64/linux64/mac per its CI [S] | — |
| APIs we need | achievements, cloud, rich presence, friends (list, names, avatars), overlay dialogs incl. **`activateGameOverlayInviteDialogConnectString`** and `onGameOverlayActivated`, utils incl. **`showFloatingGamepadTextInput`**, `isSteamInBigPictureMode`, `isSteamRunningOnSteamDeck`, input incl. `getInputTypeForHandle`, glyph PNG/SVG, `triggerVibration` [V: docs] | achievements, cloud, `setRichPresence`, overlay dialogs, `showFloatingGamepadTextInput`, `isSteamRunningOnSteamDeck`, input basics. **No** `GameRichPresenceJoinRequested` callback, no friends list or `InviteUserToGame` [V: client.d.ts] | — |
| Electron | main process only, unpack from ASAR, `shutdown()` on `before-quit` [V] | README tells you to disable contextIsolation; not needed if used only in main [V/I] | — |

- **Pick steamworks-ffi-node** and wrap it in one `steam.js` module in the shell, so swapping binding is local.
- **Gap to check in the spike:** its docs do not mention a `GameRichPresenceJoinRequested_t` handler or `InviteUserToGame` [V: FRIENDS/RICH_PRESENCE docs silent]. If they are missing, call them through koffi directly (the library already loads `steam_api`) or send a small upstream PR.
- **Account gap:** steamworks-ffi-node needs the SDK zip from partner.steamgames.com, which needs a login [V]. Whether a free Steamworks login (no $100 app fee) can download the SDK is an open question. Until then, Steam code cannot even be smoke-tested locally.
- **Note:** Steamworks SDK 1.65 (July 2026) **removed** `ISteamUtils::IsRunningOnSteamDeck` and added `IsRunningOnSteamHardware()` (returns `ESteamHardwareType`), "for analytics, support or diagnostic purposes", plus `IsRunningUnderProton()`. Valve says to use feature-specific calls for behaviour [S: https://www.gamingonlinux.com/2026/07/valves-steamworks-sdk-v1-65-brings-changes-for-steam-machine-steam-frame-and-steam-deck/; the ISteamUtils page marks it "Deprecated as of Steamworks SDK 1.65" [V: https://partner.steamgames.com/doc/api/ISteamUtils]]. steamworks-ffi-node is on 1.64, so `isSteamRunningOnSteamDeck()` exists today but is on its way out. Do not build features on it.

### 6.2 Achievements and stats
- Map existing trophies and records (cup trophies per cc, Time Trial records, and so on) to achievement API names defined in Steamworks.
- Bridge: `steam.achievement {id}` (idempotent). Optional `steam.stat {name, value}`.
- Send the web event only when `caps.includes('achievements')`. The shell maps game ids to Steam API names in a table it owns, so the web code stays platform-neutral and can also map to Game Center and Play Games ids.
- When an achievement fires while offline (bundled mode), steamworks still works: Steam caches and uploads it later [I].

### 6.3 Rich presence, Join Game, invites
- `setRichPresence('steam_display', '#Status_Racing')` plus keys like `track`, `lap`, `cup`, using localization tokens defined in Steamworks [V: ffi-node RICH_PRESENCE doc]. There is a 30-key limit [V: ISteamFriends].
- **Connect string:** while in an online room, set `connect` to `+bkroom BCDF`. Friends then get "Join Game" in Steam. If the friend's game is not running, Steam launches it with the string on the command line. If it is running, the game gets `GameRichPresenceJoinRequested_t` with the connect string [V: https://partner.steamgames.com/doc/api/ISteamFriends, InviteUserToGame section]. Also implement `ISteamApps::GetLaunchCommandLine` to suppress Steam's warning popup [V same page].
  - The shell parses `+bkroom XXXX` (4 letters from `BCDFGHJKLMNPQRSTVWXZ`, docs/online-protocol.md "Rooms"; validate strictly) and emits `app.deepLink {room}`.
  - Clear `connect` when leaving the room or when the room is public and full.
- **Invites:** two ways.
  - (a) `activateGameOverlayInviteDialogConnectString('+bkroom BCDF')` opens Steam's own picker, which needs a working overlay.
  - (b) An in-game "Invite Steam friends" list from `getAllFriends`, `getFriendPersonaName`, and `getMediumFriendAvatar` → `getImageRGBA`, sending with `InviteUserToGame(friend, connect)`. This works **without** the overlay, which is fragile in Electron (§6.5). Recommend (b) on desktop and (a) when `steam.overlay` is known to work (Deck gaming mode).
  - Player-facing strings to review: "Invite Steam friends", "Invite".
- Steam lobbies are **not** needed. Our server owns rooms, and Steam only carries the 4-letter code. Online play stays identical to web, iOS, and Android players, so cross-play is untouched.

### 6.4 Steam Cloud
- Use Auto-Cloud on the save file folder (§3.1), with roots WinAppDataRoaming, MacAppSupport, and LinuxXdgDataHome, subdirectory `<Product>/save/{64BitSteamID}`, pattern `save.json`. Use Cross-Platform root overrides if one root definition is preferred [V: cloud doc].
- Auto-Cloud syncs at launch and exit only. Atomic writes and a clean exit are therefore essential.
- Cannot be tested before the app exists. Developer-only mode "has no effect on unreleased games" [V: cloud doc].

### 6.5 Overlay with Electron
- **Windows:** Steam's injected overlay hooks the process that presents frames. Chromium presents from the GPU process, so the long-standing community fix is `--in-process-gpu` (plus sometimes `--disable-direct-composition`) [S: https://www.github.com/Spacetech/electronsteamoverlaytest, https://github.com/JamesMoulang/electron-steam-notes, https://www.Github.com/ceifa/steamworks.js/issues/95, where one report says disable-direct-composition causes problems]. There is no 2026 confirmation. Costs [I]: a GPU crash then kills the whole app, and frame pacing may change.
- **steamworks-ffi-node's own approach:** offscreen capture mirrored into a native Metal or OpenGL window that Steam can hook. It is "experimental", X11-only on Linux [S: prior notes], and steam-electron-build treats it as a diagnostic only [S].
- **Steam Deck gaming mode:** gamescope composites the Steam overlay as its own layer, so the overlay (Steam button, QAM, invites, floating keyboard) works over any app with no hooks [I: strong, test].
- **macOS:** unreliable. Treat it as unavailable.
- Plan:
  - Ship without overlay hacks.
  - Offer `--in-process-gpu` as an opt-in launch option for Windows and test it.
  - Subscribe to `onGameOverlayActivated` and send `steam.overlay {active}` so the game pauses (single-player) or opens the pause menu (online: `{t:"away"}` already exists).
  - Never depend on the overlay for core flows: use invites (b) and achievements with Steam's own toast, which may not show without the overlay. That is acceptable.

### 6.6 Steam Input and controller glyphs
- Ship a default Steam Input configuration using the **Gamepad** template (XInput-style). The game keeps reading the Gamepad API and does **not** adopt the Steam Input action API in v1. Deck Verified requires that the default config reaches all content without changing in-game settings [V: compat page].
- Glyphs must match the active input. Deck, Steam Controller, or Xbox glyphs are all acceptable, and keyboard glyphs must not show when a pad is the active input [V: compat page]. The Deck's face buttons are A/B/X/Y in Xbox positions, so the game's `'xb'` family is acceptable on Deck [I].
- Problem: under Steam Input a DualSense appears as an Xbox virtual pad, so `padFamily()` shows Xbox glyphs on a PlayStation pad.
  - Fix: the shell calls `steam.input.init()` and, per Gamepad-API index, `getControllerForGamepadIndex(i)` → `getInputTypeForHandle(h)` [V: names in INPUT_MANAGER.md]. It sends `pad.types {pads:[{index, family:'xb'|'ps'|'switch'|'deck'}]}`, and the web module overrides `padFamily`.
  - The index-mapping caveat in §4.4 applies.
  - Initialising Steam Input in-process can change how Steam routes pads [I]. Test it.
- Do not use `getGlyphPNGForActionOrigin`. It needs the action API. The game's own button names are enough.

### 6.7 Floating on-screen keyboard, Deck detection, gaming mode
- When `ol-name-in` (or any text input) gets focus and the shell reports `steam.bigPicture` true or the env `SteamDeck=1`, the web module sends `steam.keyboard {x, y, w, h, mode:'single'}` with the input's `getBoundingClientRect()` in CSS px times `devicePixelRatio` (window-relative pixels).
  - The shell calls `showFloatingGamepadTextInput(0 /*SingleLine*/, x, y, w, h)`. Steam "sends OS keyboard keys directly to the game" and in single-line mode "Enter dismisses the keyboard" [V: ISteamUtils doc]. The existing `<input>` receives the typing, so no result plumbing is needed.
  - On blur, call `dismissFloatingGamepadTextInput()`. Hook `FloatingGamepadTextInputDismissed_t` if exposed.
- Detection, in order:
  1. env `SteamDeck=1`. Set by the SteamOS Steam client on every process it launches, in both modes [S: forum reports, https://forums.unrealengine.com/t/steam-deck-and-ue4-ue5-a-guide/503473/10].
  2. `isSteamInBigPictureMode()` for "controller-first UI, start fullscreen" [V: API exists; only true when launched via Steam as a game-type app].
  3. env `SteamGamepadUI` / `SteamOS` reportedly set in gaming mode only [S: single report].
  4. `GAMESCOPE_*` env vars [I].
- Use the result for: fullscreen by default, the floating keyboard, Steam-Input pad handling, and hiding "Quit game" redundancy (the Steam button already exits) [I].

### 6.8 Remote Play Together for split-screen
- It needs no code. Valve enables it for games tagged Local Multiplayer, Local Co-op, or Shared/Split Screen. Guests stream the host's game and appear as local controllers. Up to 4 players by default [S: Steam FAQ, via prior notes].
- Our split-screen already handles 4 pads (`input.js:187`). Guests' pads arrive as Steam virtual XInput pads, which makes duplicate-pad handling (§4.4) essential.
- Guests can also share keyboard and mouse, which merges with the host keyboard (the P1/P2 keyboard split still works) [I].
- It **cannot be tested without our app id and store categories** [I].
- Strong store bullet: "Online couch play with Remote Play Together".

### 6.9 Steam Deck Verified, item by item for this game (requirements [V: https://partner.steamgames.com/doc/steamdeck/compat])
| Item | Requirement | Status for this game | Action |
|---|---|---|---|
| Controller support | Must support Deck physical controls | Gamepad API path; the Deck pad reaching Chromium inside the runtime is **unproven** (§4.4) | Test native Linux and Proton on a Deck |
| Default config | All content reachable with the default config, no in-game toggles | Menus are pad-navigable (`input.js` `_menu`). **There is no Quit item** | Add "Quit game" (desktop only) |
| Glyphs | Match the active input; no KB/M glyphs when not active | Xbox/PS families exist; Steam Input hides the real type | `pad.types` bridge event (§6.6). Verify the keyboard hints hide when a pad is the last device |
| Text input | Steam OSK API or controller-only entry | Room-name field is free text; room code has a keypad | Floating keyboard (§6.7) |
| Framerate | Playable default; benchmark 30 fps at 800p | Quality tiers plus dynamic resolution exist; no Deck numbers | Measure on a Deck; pick the default tier by GPU |
| Resolution | Supported resolution, 1280x800 preferred | HUD tested at 14 shapes (`tools/hud-check.mjs`) | Add 1280x800 and 1280x800 four-way split to hud-check |
| Text legibility | Smallest glyph ≥ 9 px at 1280x800 (aim 12) | HUD sizes from `--u` units; four-way split is the risk | Measure computed font sizes at 1280x800 in all split layouts |
| No unsupported warnings | — | None | — |
| Launcher | None, or controller-navigable | None | — |
| Proton/middleware | Native Linux build, or Proton without blocking bugs | Either works | Choose after the Deck test |
- Not on the page but expected [I]: suspend and resume mid-online-race (the socket drops; the protocol already reconnects or ends the race), and external links (keep `shell.openExternal` off on Deck; gaming mode has no regular desktop browser).

### 6.10 Running without Steam (itch.io, direct download)
- Two build flavours from one codebase: `steam` (libs, `steam.init()` attempted, Steam-only entitlements on mac) and `plain` (no libs, no Steam code paths).
- In the Steam flavour, if `init()` fails (Steam not running, or launched outside Steam), keep running with no `steam` capability.
- Do **not** call `SteamAPI_RestartAppIfNecessary` until the store page exists [I].
- On Steam, do not ship `steam_appid.txt` in depots. Use it only locally (`480`, Spacewar) [V: ffi-node SDK setup].

### 6.11 What can be tested with no Steam app id
- **With Spacewar (480), a Steam client signed in by the owner, and the SDK redistributables:**
  - `init()`, persona name, achievement unlock and reset on Spacewar's own achievements.
  - `setRichPresence` (friends see "Spacewar"), connect-string joins between **two owner accounts**, and `InviteUserToGame`.
  - `isSteamInBigPictureMode`, the floating keyboard in Big Picture or on a Deck.
  - The overlay hook experiments, and controller types via Steam Input.
  - Adding the built Linux folder as a **non-Steam game** on a Deck to test gaming mode, gamescope overlay, and pads.
- **Without Steam at all:** everything in §2-5 and §8.
- **Cannot be tested until the $100 app exists:**
  - Our own achievements, icons, and rich-presence tokens.
  - Auto-Cloud on our file.
  - Our default Steam Input config.
  - Remote Play Together.
  - Depots, branches, and the launch options UI.
  - Deck compatibility review, store page, and build review.

---

## 7. Bridge commands and events for the desktop shell
These are additive JSON messages over `window.bkNative.post/on` (§2.2): `{id?, cmd, ...}` from page to shell, and `{id?, ev|re, ...}` from shell to page. The shell announces itself first.

**Hello (shell → page on load):** `{ev:'hello', shell:'desktop', os:'win'|'mac'|'linux', shellVersion, bundledVersion, mode:'live'|'bundled', caps:[...], steam?:{bigPicture, deck, steamInput, overlay:'unknown'|'yes'|'no'}}`. Possible caps:
- `save`, `window`, `displays`, `quit`, `clipboard`, `deeplink`, `fallback`
- `pad.types`, `pad.rumble`
- `achievements`, `presence`, `invite`, `friends`, `keyboard`, `overlay`

| Feature | Page → shell | Shell → page |
|---|---|---|
| Save | `save.put {key, value}`, `save.remove {key}` (the snapshot is pulled by the preload) | — |
| Live/bundled | `app.useBundled {reason}`, `app.goLive` | `app.liveAvailable`, `app.gpuFallback` |
| Window | `window.setMode {mode:'windowed'|'fullscreen', display?}`, `window.displays` | `window.mode {mode, display}` (after F11/Alt+Enter), `re {displays:[{id,label,primary,w,h,scale,hz}]}` |
| Quit | `app.quit` | — |
| Links | `app.openExternal {url}` (https only, vetted) | `app.deepLink {room}` (bkart://, --room, +bkroom, Steam join) |
| Clipboard/share | `clipboard.write {text}` (main `clipboard.writeText`; avoids permission quirks) | — |
| Pads | `pad.rumble {index, strong, weak, ms}` (fallback only) | `pad.types {pads:[{index, family}]}` |
| Achievements | `steam.achievement {id}`, `steam.stat {name, value}` | — |
| Presence | `steam.presence {state:'menu'|'racing'|'online', track?, lap?, laps?, cup?, room?}` (the shell builds tokens and `connect`) | — |
| Invites | `steam.friends`, `steam.invite {friend?}` (friend → InviteUserToGame; none → overlay dialog) | `re {friends:[{id, name, avatar:dataURL, online}]}` |
| OSK | `steam.keyboard {x, y, w, h}`, `steam.keyboardClose` | `steam.keyboardClosed` |
| Overlay | — | `steam.overlay {active}` |

Rules:
- Unknown `cmd` → `{re, error:'unsupported'}`, and the page continues.
- Unknown `ev` → the page ignores it.
- The page decides from `caps`, never from `os`.

---

## 8. CI: build and smoke test on three OSes

### 8.1 Workflow sketch (`.github/workflows/desktop.yml`, `workflow_dispatch` plus PRs touching `desktop/`)
```yaml
strategy: { fail-fast: false, matrix: { os: [windows-latest, ubuntu-latest, macos-latest] } }
steps:
  - checkout; setup-node 22 (packager needs >= 22.12)
  - npm ci (root, for build-site) && npm --prefix desktop ci
  - node tools/build-site.mjs desktop/game          # exact live payload
  - npm --prefix desktop run package -- --flavour plain   # per-OS native build: no cross-OS koffi issues
  - smoke (below), upload the screenshot and logs as an artifact always
  - mac only, secrets present: import Developer ID .p12 into a temp keychain; notarize via API key; staple
```
- Building each OS on its own runner avoids cross-platform native module problems (koffi 3's package is only 1.8 MB, so it probably fetches or builds per platform [I]) and needs no Wine.
- **macos-latest is arm64**. The universal build still works because `@electron/get` downloads both arch zips [I].

### 8.2 Smoke mode inside the packaged app
- Env `BK_SMOKE=/path/out.png` plus `BK_SMOKE_QUERY=track=silicon-valley&r=elon&auto=1&intro=0&seed=4` makes the main process:
  - force bundled mode and load `bk://game/?<query>`;
  - collect `console-message` errors, `render-process-gone`, `did-fail-load`, and protocol-handler 404s;
  - poll `executeJavaScript('window.BK?.app?.session?.race?.time || 0')` until > 0.5 (timeout 180 s; software GL is slow, as `boot-check.mjs:53` notes);
  - `capturePage()` → PNG, check it is not a single flat colour, and write a JSON report;
  - `app.exit(errors ? 1 : 0)`.
- This tests the real fused, signed binary. Optionally also boot the title screen and press Enter, as boot-check does.
- GPU-less runners: when `BK_SOFTWARE_GL=1` (set in CI), append `use-angle=swiftshader`, `enable-unsafe-swiftshader`, and `ignore-gpu-blocklist` (the same set `tools/boot-check.mjs:30` uses for CI; `use-gl=angle` is the default in Chromium now [I]).
- Linux: `xvfb-run -a ./<product> …`.
  - Ubuntu 24.04 restricts unprivileged user namespaces through AppArmor, so Electron's sandbox usually fails to start on GitHub's ubuntu-latest. Either pass `--no-sandbox` for the CI run only, or run `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` first [I: widely reported; prefer the sysctl so CI exercises the sandbox].
  - Also `--disable-dev-shm-usage` is harmless [S].
- Windows runners: no GPU. SwiftShader as above.
- Alternative: launch with `--remote-debugging-port=9222` and drive with Playwright `chromium.connectOverCDP` (the repo already has Playwright 1.56). Not blocked by the Node-inspector fuse [I]. Use it only if the built-in smoke mode is not enough.
- Heavy-job rule for local runs: wrap packaging and smoke runs in `heavy.mjs` (RULES.md).

---

## 9. Other desktop stores (one line each)
- **itch.io:** free, and `butler push` uploads the per-OS folders as channels (`windows`, `osx`, `linux`). The existing HTML5 build can sit on the same page. No signing required, but a mac build downloaded via browser still needs notarization to open nicely [S prior notes; I]. Best "direct download" home.
- **Microsoft Store:** individual registration is free since Sept 2025 [S prior notes]. Submit an **MSIX** (electron-builder `appx` target on windows-latest, or `makeappx` from the Windows SDK). The Store signs MSIX, which solves SmartScreen at no standing cost [I]. A PWA listing of the live site is an even cheaper alternative [S prior notes].
- **Mac App Store:** Electron supports a `mas` build (App Sandbox, network-client, camera, and Bluetooth/USB entitlements for pads) [I]. Better: ship the **Apple WKWebView shell** to Mac, either as the iPad app on Apple silicon Macs (opt-in in App Store Connect) or as a macOS target in the same XcodeGen project. One Apple codebase and Game Center already wired [I].
- **Epic Games Store:** $100 recoupable fee, 0% on the first $1M per year (secondary sources) [S prior notes]. EOS achievements need the C SDK, and no maintained Node binding was found [I]. Later, if ever.
- **GOG:** curated submission, DRM-free zips of the same `plain` build. Galaxy features need the C++ SDK [I]. Low priority.
- **Flathub (Linux):** free. Electron apps use the `zypak` sandbox helper [I]. Optional, after Steam.

---

## Challenges to the working decisions

1. **Decision 2: "detecting a failed live load".** The live origin's **service worker** (`sw.js`) answers an offline navigation with the cached `index.html`, so load events report success and the player gets a partial game. Every shell (Electron, Android, and WKWebView, if SW is enabled there) must decide live versus bundled with an explicit network probe (`/version.txt`, short timeout) **before** loading, not from load errors alone. [V: sw.js navigate fallback]
2. **Decision 2: one native-backed save.** Agreed. On Electron it costs no game change: the preload seeds `localStorage` synchronously and the web module forwards writes. The Linux save file must **not** live in Electron's userData (`~/.config`), because Steam Auto-Cloud has no root for it (only LinuxHome and LinuxXdgDataHome). [V: cloud doc]
3. **Decision 3 / security baseline: sandbox on every OS.** On Linux under Steam (pressure-vessel, sniper) the Chromium sandbox often cannot start, and field reports and kits ship `--no-sandbox` [S: steam-electron-build; https://steamcommunity.com/app/1675200/discussions/1/4826187053916237100]. With sandbox off and **remote** content loaded, navigation lock-down and sender validation become the only guards. Budget for testing the sandbox inside the runtime, and accept `--no-sandbox` on Linux Steam only if it fails.
4. **"Electron Linux for Steam Deck".** Whether Chromium sees the Deck's controls inside the Steam Linux Runtime is unproven (udev inside the container; prior field reports of Deck input missing in browsers). Keep the **Windows build under Proton** as a ready alternative Deck depot until a real Deck test decides.
5. **Decision 5: rumble "through the bridge".** On desktop, rumble works through the Gamepad API itself for most pads, so a bridge command is only a fallback for Steam-Input-owned pads and Linux. Do not route all rumble through the bridge on desktop.
6. **Steam overlay.** Do not plan features that need it (the invite dialog, an overlay friends list). Plan an in-game Steam friend picker with `InviteUserToGame` instead. The overlay hook in Electron is unreliable on Windows and macOS. Deck gaming mode is the exception.
7. **Mac App Store via Electron.** Not recommended. Use the Apple shell for MAS, and Electron for Steam and direct macOS only.

## Open questions
- Can a free Steamworks login (before paying the $100 app fee) download the SDK `redistributable_bin`? If not, all Steam code waits for the account, or uses steamworks.js's bundled libs only for local Spacewar testing.
- Does steamworks-ffi-node expose `GameRichPresenceJoinRequested_t`, `InviteUserToGame`, and `FloatingGamepadTextInputDismissed_t`? None appear in its docs.
- Does Chromium (Electron 45) see the Deck controls and Steam virtual pads inside Steam Linux Runtime 3.0, and does `vibrationActuator` reach them?
- Does `force_high_performance_gpu` select the discrete GPU on Windows Optimus laptops?
- Is the Windows Gamepad-API index equal to the XInput slot that `getControllerForGamepadIndex` uses, with four pads under Steam Input?
- Should the `bk_player` cookie ride in the Steam-Cloud save (one online identity across a player's devices)? It is a lead or owner decision.
- macOS fullscreen: native Space (`setFullScreen`) or `setSimpleFullScreen`?
- The product or bundle name is used for the userData path and cannot change later. Owner to confirm.
- Exact privilege property names (`allowServiceWorkers`, `codeCache`, `corsEnabled`) and the permission string for `navigator.clipboard.writeText` in Electron 45: check `electron.d.ts` in the spike.

## Risks
- **Deck input** inside the Steam runtime (high). Mitigation: test early, and keep the Proton depot as fallback.
- **Duplicate or misordered pads** with Steam Input or Remote Play, stealing split-screen seats (high for the couch feature). Mitigation: vendor-id dedupe, four-pad tests.
- **Overlay** not appearing on Windows and macOS (medium). Mitigation: no hard dependency, an in-game invite list.
- **Linux sandbox off** while loading remote content (medium security). Mitigation: strict navigation, origin checks, no Node in renderers, fuses.
- **Steam account gating:** SDK download, Cloud, Remote Play Together, and the Deck review are all blocked until Steamworks exists (schedule).
- **Signing:**
  - No Developer ID certificate exists on this Mac yet; the owner, as Account Holder, must create it.
  - Windows direct downloads will show SmartScreen.
  - Mitigation: Steam, itch, and MS Store MSIX.
- **Download size:** about 110-250 MB against a 31 MB game, which is acceptable for Steam but heavy for direct download.
- **Name lock-in:** changing `productName` later loses cookies, SW cache, and the Electron profile. Pick it once.
- **Two saves:** the live and bundled origins could diverge if the web module's write-forwarding misses a key. Mitigation: forward by prefix, and have the smoke test assert a round trip.
- **Wine-free Windows packaging** relies on packager's `resedit` path, which I inferred from the dependency list and did not test.
