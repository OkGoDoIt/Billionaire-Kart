# 01 — Client touchpoints: where the web game depends on the browser, and the seam each shell needs

Scope: worktree `/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps` (branch `claude/native-apps`, level with main
at be27f63). Read in full: `index.html`, `sw.js`, `offline-shell.js` (head/tail), `manifest.webmanifest`, `src/main.js`,
`src/moved.js`, `src/core/*`, `src/game/app.js`, `src/ui/*` (menus, online, install, share, challenge, touch, driving-guide,
qr-worker), `src/net/conn.js`; grepped `src/game/session.js`, `afterfinish.js`, `race-tally.js`, `src/ui/hud.js`, `watch.js`,
`wipe.js`, `src/audio/audio.js`, `src/render/*`, `styles/*`, `t/*/index.html`, `tools/build-site.mjs`, and the server files the
client talks to (`server/src/BillionaireKart.Server/Web/{Tally,Shares,RoomHandoff,Players}.cs`, `Program.cs`,
`Analytics/Queries.cs`). No web searches were made for this note. Platform facts marked **[verified]** were checked on this
machine; **[known]** are well-established platform behavior from memory; **[inferred]** need a device test.

Legend for each finding: **Today** / **(a) phone+tablet apps** / **(b) TV apps** / **(c) desktop apps (Win, macOS, Linux, Deck)** / **Seam**.
`P` below means the proposed `src/platform/platform.js` module (inert in a browser: every call falls back to today's code).

---

## Challenges to the working decisions

1. **Apple TV cannot use decision 3 (WKWebView).** [verified] The tvOS 27 SDK on this Mac has no `WebKit.framework`:
   `$(xcode-select -p)/Platforms/AppleTVOS.platform/Developer/SDKs/AppleTVOS.sdk/System/Library/Frameworks/` contains
   `GameController`, `GameKit`, `JavaScriptCore`, `Metal*` but no `WebKit` (the iPhoneOS SDK does have `WebKit.framework`).
   JavaScriptCore alone has no DOM, no WebGL, no Web Audio, no WebSocket, so the web game cannot run on Apple TV through a thin
   shell. The earlier research says the same ("Apple TV, which has no web view at all", report line 47). Options: drop Apple TV,
   or ship an AirPlay / second-screen mode from the iPhone/iPad app (the phone renders, the TV shows it; UIScreen external
   display or plain AirPlay mirroring), which keeps "no rewrite". Android TV is fine (Android System WebView exists on TV).
2. **Live-first on iPhone/iPad conflicts with the earlier store research** (not re-verified here): the report
   (`reports/Native app and Steam port feasibility.md`, "Apple is the store where lazy is a fair worry") reads guidelines 4.2 and
   2.5.2 as ruling out "an app that loads the live website" and says the game must be bundled, playable in airplane mode, and
   updated through App Store builds. Decision 2 loads live first. If the lead keeps live-first for iOS, the bundled copy must be a
   real, complete game (it is: `tools/build-site.mjs`), and the review notes should stress it. The client seams below work either
   way (they key off `P.bundled`, not off which origin is loaded).
3. **Service worker in WKWebView needs App-Bound Domains** [known, WebKit 2020 "App-Bound Domains" post]: without
   `WKAppBoundDomains` in Info.plist (and `limitsNavigationsToAppBoundDomains = true`), `navigator.serviceWorker` is absent in a
   WKWebView, so `index.html:127` silently skips registration and the live origin has no offline cache on iOS. App-bound domains
   also restrict script injection to those domains (fine: the live origin is the bound domain). Decision 2's "service worker
   stays same-origin" is therefore true on Android WebView and Electron but needs this opt-in on iOS.
4. **A shared track link traps an app player** (see F7). Not a challenge to a decision, but it changes what "deep links deliver
   those URLs to the app" may mean: `/t/<id>/` must not be loaded as-is in an app.

---

## Findings

### F1. Fullscreen API
- **Today:** `src/game/app.js:225-230` `fullscreen(on)` calls `document.documentElement.requestFullscreen({navigationUI:'hide'})`.
  Called from the title tap on coarse pointers (`src/ui/menus.js:220`), from the `fullscreen` menu action (`app.js:122`, raised by
  Alt+F / F11 in `src/core/input.js:152`), and the Options row (`menus.js:617-625`, shown only when `document.fullscreenEnabled`,
  `menus.js:642`, synced by `fullscreenchange`). `src/render/gfx.js:131` also listens to `fullscreenchange`.
  The earlier experiment found the title tap crashed a WKWebView shell (`WKFullScreenWindowController _enterFullScreen` →
  SIGABRT; `research_notes/.../local_experiments_and_code_analysis.md:84-94`).
- **(a)** Never call element fullscreen; the app is already full screen. Hide the Options row.
- **(b)** Same as (a).
- **(c)** Electron: element fullscreen works but the right thing is window fullscreen (`BrowserWindow.setFullScreen`), state
  reported back so the Options row stays true; keep F11/Alt+F. Steam Deck Game Mode (gamescope) is always full screen: hide row.
  macOS: native green-button fullscreen; keep the row (it is real there).
- **Seam:** `P.fullscreen.supported` (bool), `P.fullscreen.isOn()`, `P.fullscreen.set(on)`, event `P.on('fullscreen', on)`.
  Web default = today's Fullscreen API. Replace `app.js:225-230`, `menus.js:220` (`if (coarse) A.fullscreen(true)` becomes
  `if (coarse && P.fullscreen.supported)`), `menus.js:619-625,642`. Shells that do not offer it (iOS, Android, TV, Deck) report
  `supported:false`; the iOS shell should additionally make `requestFullscreen` a no-op via a document-start script as a safety net
  for any old cached web build.

### F2. Install prompts, add-to-Home-Screen, installed-app detection, `POST /api/app`, room handoff
- **Today:** `src/ui/install.js` (whole file). `installContext()` (`:126-145`) sniffs UA and `display-mode`; `launchedStandalone`
  (`:124-125`) is `navigator.standalone === true || display-mode standalone|fullscreen|minimal-ui`. `installOffer()` (`:153-162`)
  returns `'ios'` for any iPhone/iPad UA and `'menu'` for any Android UA unless standalone. `autoInstall()` (`:273-282`) opens the
  get-the-app sheet on the title for coarse pointers, once per visit and for every room link (`menus.js:243`). Buttons/rows:
  main menu row `menus.js:258-269,291-292`, Options "Install app" row `menus.js:630-634,643`, How to play panel `menus.js:921`
  (`installPanel`, `install.js:303-310`). Strings: "Play in Safari/Chrome…", "Get the app", "Install app", "Add to Home Screen",
  "Open in browser", "Open Billionaire Kart from your Home Screen…", "Play it like an app", "…with no browser bars in the way"
  (`install.js:170-181,230-259,306`). `announceApp()` (`:74-78`) posts `/api/app` only when standalone; `takeRoom()` (`:94-104`)
  claims a handed-off room only when standalone; `rememberRoom/forgetRoom` (`:53-68`) write cookie `bk-room`, localStorage
  `bk-room`, `POST/DELETE /api/handoff`. `app.js:64-78` wires `launchQueue` and `claim()` on start and every return to front.
- **(a)** [known] WKWebView: `navigator.standalone` is not true and display-mode is `browser`, so in an iPhone app
  `installOffer()` = `'ios'` and the title auto-opens "Get the app … Play in Safari". Android WebView UA has `Android` and
  `Chrome/` → `'menu'` → "Play in Chrome". Both are wrong in an app. The app must count as installed: no sheet, no rows, no panel.
  Keep `announceApp()` (so the phone's browser says "Open the app" for room links; the server only needs the cookie or device
  key), but its wording ("from your Home Screen") was written for the web app; once native apps ship, the web sheet should point
  to the stores (separate web change). With Universal Links / App Links a room link opens the app directly, so the handoff is a
  fallback only; `takeRoom()` can stay.
- **(b)** Same as (a); there is no browser on the TV to hand off from.
- **(c)** `installOffer()` is already null on desktop (no prompt in Electron) [inferred: Electron never fires
  `beforeinstallprompt`]. Make it explicit.
- **Seam:** `installContext()` returns `standalone: true, app: P.kind` when `P.native`; `installOffer()` returns null when
  `P.native`. One check at `install.js:126` and `:153` covers every caller. Also skip `autoInstall()` (`:273`).

### F3. Service worker registration
- **Today:** inline script `index.html:125-135` registers `sw.js` except on localhost (and unregisters there). `sw.js` caches
  `offline-shell.js` SHELL list, network-first for code, stale-while-revalidate for media. `app.js:365` and `online.js:205` call
  `registration.update()` before reloading.
- **(a)/(b)/(c) on the live origin:** keeping it is harmless and gives the live origin its own offline cache (Android WebView
  [known: supported via `ServiceWorkerController`], Electron [known]); on iOS only with App-Bound Domains (Challenge 3).
- **On the bundled copy:** must not register. A custom scheme (`app://`, WKURLSchemeHandler) cannot register one anyway (the
  `.catch` swallows it), but Android's `WebViewAssetLoader` serves from `https://appassets.androidplatform.net/`, which is a
  secure origin, so the SW would register and cache over the bundle [inferred]. Harmless but pointless and confusing.
- **Seam:** in `index.html:127` add `&& !(window.__BK_SHELL__?.bundled)` (the shell's document-start object, see "Bridge
  bootstrap" below). This is the one change outside `src/`; `index.html` is plain, so read the global, not the module.

### F4. Sharing: `navigator.share`, clipboard, saving the share card
- **Today:**
  - Results/cup Share (`menus.js:185-207`) → `share.js:223-246 sharePrepared()`: with the race server, `navigator.share({url})`
    (must run inside the tap, `share.js:7-9`), else `navigator.clipboard.writeText` → "Link copied". Without the server
    (bundled/offline/file server): `navigator.canShare({files})` → share the JPEG; else `<a download>` blob link → "Picture saved"
    (`share.js:241-245`). Upload: `POST /api/session` then `POST /api/shares` multipart (`share.js:200-218`).
  - Tracks "Share track" (`menus.js:447-458`): `navigator.share({title,text,url})` → clipboard → `execCommand('copy')` textarea.
  - Room "Share link" (`online.js:618-625`): same pattern, text "Join my Billionaire Kart room: CODE".
  - Labels: "Link copied", "Picture saved", "One moment…", "Tap again to share", "Try again" (`menus.js:191`).
- **(a)** [known] Android WebView has no `navigator.share` → always clipboard, which is a worse experience than the system sheet.
  [inferred] WKWebView exposes `navigator.share` on iOS 15+ but whether it is user-gesture-gated the same way needs a test.
  `<a download>` of a blob: WKWebView needs `WKDownloadDelegate` (iOS 14.5+) or it does nothing; Android WebView's
  `DownloadListener` receives a `blob:` URL it cannot fetch → nothing happens. App: native share sheet
  (`UIActivityViewController` / `Intent.ACTION_SEND` with `Intent.createChooser`), with the card image as a file; "save" goes to
  Photos (`PHPhotoLibrary` add-only, `NSPhotoLibraryAddUsageDescription`) / `MediaStore.Images`.
- **(b)** No share sheet, no clipboard worth having, no photos. Hide "Share" on results and tracks; the room card's QR code is
  the way to invite (it is shown already, `online.js:629-632`; on TV make it the big one by default). "Share link" on the room
  card should be hidden on TV.
- **(c)** Electron: [inferred] `navigator.share` is undefined on Windows/Linux builds → clipboard (fine on a computer).
  `<a download>` triggers Electron's `will-download` → a save dialog (fine; or `dialog.showSaveDialog`). macOS could use
  `NSSharingServicePicker`, optional.
- **Seam:** `P.share({ title, text, url, file: {blob, name} })` → `'shared' | 'cancelled' | 'copied' | 'unavailable'`;
  `P.copyText(text)` → bool; `P.saveImage(blob, name)` → `'saved' | 'failed'`; `P.has('share')` decides whether the Share
  buttons exist (false on TV). Web default = today's code paths. Call sites: `share.js:223-246`, `menus.js:185-207,447-458`,
  `online.js:618-625`. Blobs cross the bridge as base64 (cards are ~100-200 KB JPEG) or the shell fetches a URL; base64 is
  simplest. The "inside the tap" constraint disappears for native share.

### F5. QR display and QR scanning
- **Today:** display: `online.js:85` lazy-imports `vendor/uqr/uqr.js`; `qrSvg()` `:46-51` encodes `roomUrl(code)` =
  `location.origin + location.pathname + '?room=' + code` (`:44`). Scanning: `online.js:86-89` decides `hasCamera` (coarse →
  assume yes; else `enumerateDevices()`); `s_onlineJoin` `:493-540` uses `getUserMedia({facingMode:'environment'})`, a canvas
  grab every 150 ms, and `src/ui/qr-worker.js` (jsQR in a Worker). `roomFromText()` `:35-40` accepts a link or a bare code.
  Errors: "The camera is off for this game. Type the code instead." / "No camera found. Type the code instead." (`:522`).
- **(a)** WKWebView `getUserMedia` works on iOS 14.3+ with `NSCameraUsageDescription`; grant through `WKUIDelegate`
  `webView(_:requestMediaCapturePermissionFor:…)` [known]. Android WebView needs `WebChromeClient.onPermissionRequest` plus the
  runtime `CAMERA` permission [known]. Better: a native scanner (`DataScannerViewController` from VisionKit / ML Kit barcode
  or CameraX), which also removes the jsQR worker from the hot path. The room QR encodes the live web URL, which is exactly
  what the phone's own Camera app will open: with Universal Links/App Links that opens the app straight into the room. This is
  the best TV feature: friends scan the TV with their phones.
- **(b)** No camera: `hasCamera` must be false (Android TV: `enumerateDevices` returns none [inferred]); show the QR large.
- **(c)** Electron needs `session.setPermissionRequestHandler` for media; macOS needs the camera usage string and entitlement.
  Webcam scanning a phone screen is rare; keep the existing web path.
- **Seam:** `P.has('scan')`, `P.scanCode()` → text or null. Web default = today's camera + worker. Call sites: `online.js:86-89`
  (hasCamera becomes `P.has('scan') || today's check`), `online.js:529-540` (`setScan(true)` calls `P.scanCode()` when native and
  feeds `read()`), `online.js:634-636` ("Scan their code").

### F6. Every URL shape read at start (deep-link inputs)
| Where | Reads | Meaning |
|---|---|---|
| `src/moved.js:16-33` | host `okgodoit.github.io`, `?stay=1`, `#moved=<packed save>` | old-address forwarder and save import; inert on the live host. Skip entirely in apps. |
| `src/main.js:24-95` | `?q`, `?debug=audio|motion`, `?view=kart&r&az&el&d`, `?track`, `?auto`, `?r`, `?fly(&s)`, `?cc`, `?level`, `?laps`, `?seed`, `?intro` | dev/screenshot modes; `?track` (alone) is also what `/t/<id>/` forwards to (F7) |
| `src/ui/menus.js:214` | `?room=CODE` (4 of `BCDFGHJKLMNPQRSTVWXZ`) | title shows "Tap to join room X", tap → `goOnline({room})` |
| `src/ui/menus.js:215-222` | `?c=<10-16 alnum>` | friend's challenge, fetched from `GET /api/shares/<id>` (`challenge.js:13-23`); removed from the URL after use |
| `src/game/app.js:64-73` | `launchQueue` `targetURL` `?room` | installed PWA re-launched by a room link |
| `src/game/app.js:95-102` | `openRoomLink(room)` | title: rewrites `?room` into the URL; menus: `goOnline({room})`; mid-race: dropped |
| `src/ui/install.js:83,116` | `?install=ios|android|prompt|inapp|standalone`, `?hasapp=1` | screenshot/test overrides |
| `src/ui/online.js:23-24,74-75` | `?netauto=1`, `?netlaps=N` (localhost only) | dev |
| `src/core/tally.js:48-60` | `?room`, `?c`, `utm_source/medium/campaign`, `document.referrer` (`/t/` → `track-page`) | analytics `landing` |
| `t/<id>/index.html` | forwards to `/?track=<id>` + other params + hash (meta refresh + `location.replace`) | shared track link (#421) |
| server `/s/<id>` (`Shares.cs:156-165`) | humans get `location.replace('/?c=<id>')`; link-preview bots get the card | shared result link |
- **Deep-link set the shells should claim** (live host only): `/?room=*`, `/s/*`, `/t/*`, `/?c=*`. iOS Universal Links need
  `/.well-known/apple-app-site-association`; Android App Links need `/.well-known/assetlinks.json`; neither exists
  [verified: no match in `server/`, `ops/`, `tools/`; nginx only serves `/.well-known/acme-challenge/`,
  `ops/nginx/billionaire-kart.conf:10`]. Desktop: Electron custom protocol (`app.setAsDefaultProtocolClient`) for a
  `billionaire-kart://room/CODE` form, since https links open the browser on a computer.
- **Seam:** `P.onLink(url => …)`: the shell hands the game the raw URL (cold start: the shell may simply load
  `liveOrigin + path + query`; warm: event). The game parses it in one place (new `parseGameLink(url)` →
  `{room} | {challenge} | {track}`; validation: `ROOM_RE`, `/^[A-Za-z0-9]{10,16}$/`, `TRACK_BY_ID`) and routes:
  room → `app.openRoomLink`, challenge → set `?c` and redraw title / `menus.raceChallenge`, track → F7. Never let a link make
  the WebView navigate to an arbitrary URL. Web default: today's `launchQueue` consumer (`app.js:68-73`).

### F7. Shared track links drop into the dev race mode, with no way out
- **Today:** `/t/<id>/` → `/?track=<id>` → `src/main.js:58-88`, the development path: it replaces `app.onRaceDone` (restart
  the same race every 5 s), `app.pause` (toggles pause with **no pause menu**), and `app.onMenu` (only pause/back/confirm/reset),
  and never shows the menus. Driven by touch, the pause button only toggles; keyboard Escape only toggles; no control leads to
  the main menu. On the web the address bar is the escape; in an app there is none.
- **(a)/(b)/(c)** A `/t/<id>/` deep link must not load `/?track=`. Route it into the real flow: Quick Race with that track
  preselected (`A.flow = {mode:'vs', players:1, devices:['any']}`, `save.data.last.track = id`, open racers → `startSingle(id)`),
  or open the track list focused on it.
- **Seam:** handled by `P.onLink` + `parseGameLink` (F6); additionally `src/main.js:58` should ignore a bare `?track=` when
  `P.native` (so a cold-start link cannot reach the dev path). Web behavior unchanged.

### F8. Links that leave the game
- **Today:** none in the game UI [verified: no `window.open`, `target=_blank`, or external `href` in `src/`; `share.js:24`
  only builds addresses]. The share card text "Beat that at billionaire-kart.okgodoit.com" (`share.js:161`) is an image.
- **All shells:** still need a navigation policy: allow the live origin and the bundled origin; open anything else in the
  system browser (`WKNavigationDelegate decidePolicyFor`, `WebViewClient.shouldOverrideUrlLoading`,
  Electron `will-navigate` + `setWindowOpenHandler` → `shell.openExternal`). Future legal/privacy pages go through
  `P.openExternal(url)` (web default `window.open`).

### F9. Vibration and gamepad rumble
- **Today:** touch haptics `src/ui/touch.js:14` `buzz(ms)` → `navigator.vibrate` at `:74` (brake 30 ms), `:79` (pedal down
  8 ms), `:103` (item 12 ms). Race rumble `src/game/session.js:175-181` → `Input.rumble(player, strong, weak, ms)`
  (`src/core/input.js:334-350`): `navigator.getGamepads()[i].vibrationActuator.playEffect('dual-rumble', …)`, timers per pad,
  `_endPulse` reset (`:311-325`), `stopRumble` on blur/hidden/pagehide (`:158-161`); plus `navigator.vibrate(min(60, ms/3))`
  for solo touch on strong hits (`:349`). Gating: `rumbleFocused` and `document.hidden`.
- **(a)** [known] iOS WebKit has no `navigator.vibrate`: iPhone players get no haptics today. App: `UIImpactFeedbackGenerator`
  / Core Haptics for touch; controller rumble via `GCController.haptics` (`CHHapticEngine`) [inferred whether WKWebView's
  Gamepad `vibrationActuator` works; needs test]. Android: `Vibrator`/`VibrationEffect` (WebView `navigator.vibrate` works
  [inferred] but needs `VIBRATE` permission in the manifest); controller rumble `InputDevice.getVibratorManager()` (API 31+).
- **(b)** Android TV: controller rumble only (same API). No touch haptics.
- **(c)** Electron/Chromium: `dual-rumble` works on Windows (XInput) and Linux evdev [inferred]; Steam Input may intercept on
  Deck. Keep the web path; no shell work needed unless tests show otherwise.
- **Seam:** `P.haptic(kind)` with kinds `'tap' | 'press' | 'impact-light' | 'impact-heavy'` (web default: `navigator.vibrate(ms)`
  with today's durations), call sites `touch.js:14` and `input.js:349`. `P.rumble(padIndex, strong, weak, ms)` → true when the
  shell handled it; `Input.rumble` falls back to `vibrationActuator` when false. Risk: mapping a web Gamepad `index` to a native
  controller is not guaranteed; the shell should match by the gamepad `id`/connection order, or only claim rumble when exactly
  one controller is connected.

### F10. Screen wake lock
- **Today:** `app.js:303-305` `_wake(on)` → `navigator.wakeLock.request('screen')`. On: `app.js:405` (race start),
  `online.js:334`. Off: `app.js:434` (`backToRacers`), `:436` (`quitToMenu`), `online.js:260` (`toScene`), `:405` (`raceDone`).
  Not released by `_finishRace` (`app.js:447-478`) nor `backToTracks` (`:435`); the browser releases it anyway when hidden.
- **(a)** `UIApplication.shared.isIdleTimerDisabled` / `FLAG_KEEP_SCREEN_ON`; these do not auto-release, so add an off at
  `_finishRace` and `backToTracks`. [inferred] WKWebView and Android WebView support for `navigator.wakeLock` is uncertain.
- **(b)** Android TV: `FLAG_KEEP_SCREEN_ON` during races (gamepad input may not stop the screensaver [inferred]).
- **(c)** Electron `powerSaveBlocker.start('prevent-display-sleep')`.
- **Seam:** `P.keepAwake(on)`; web default today's wakeLock. Replace the body of `app.js:303-305` only.

### F11. Orientation, rotate prompt, `pausePortrait`
- **Today:** manifest `"orientation": "landscape"` (installed PWA only). `app.js:244` `_lockLandscape(on)` →
  `screen.orientation.lock('landscape')` (works only in Android Chrome fullscreen); called `app.js:405,434,436,472`,
  `online.js:260,334,405`. `mustTurn()` `app.js:232-238` + `_onTurn()` `:245-252` pause a touch race held upright and show
  "Turn your phone sideways" / "The race is paused." / "Resume anyway" (`menus.js:470`; online "Turn your phone sideways",
  `online.js:905`); body class `must-turn` hides HUD (`styles/menu.css:422`). Option "Pause in portrait" (`menus.js:646`, always
  shown). Tilt axis reads `screen.orientation.angle` / `window.orientation` (`input.js:16-20`).
- **(a)** Phones: lock landscape natively during races (`UIWindowScene.requestGeometryUpdate(.iOS(interfaceOrientations:
  .landscape))` + `supportedInterfaceOrientations`, Android `activity.requestedOrientation = SCREEN_ORIENTATION_SENSOR_LANDSCAPE`),
  allow any orientation in menus (portrait menus exist: `styles/portrait.css`). Then the rotate prompt never shows and the
  "Pause in portrait" row can be hidden. iPad: leave unlocked (iPad multitasking requires all orientations unless
  `UIRequiresFullScreen`) [known].
- **(b)** Always landscape; hide "Pause in portrait".
- **(c)** Not applicable; hide "Pause in portrait" (today it is shown on desktops too).
- **Seam:** `P.orientation(lock)` with `'landscape' | null` → true if honored; web default today's `screen.orientation.lock`.
  `P.has('orientationLock')` hides the Options row at `menus.js:646` (together with a "has a touch screen" check).

### F12. Safe area and viewport
- **Today:** `index.html:5` `viewport-fit=cover, user-scalable=no`; `index.html:7-10` Apple standalone metas; CSS vars
  `--safe-t/r/b/l` = `env(safe-area-inset-*)` (`styles/main.css:13-18`) used throughout `hud.css`, `menu.css`;
  `--vh` = `1dvh` (`main.css:19-21`); `gfx.js:121-147 watchViewport()` sizes `#stage` from `visualViewport`.
- **(a)** WKWebView: pin to the full view, `scrollView.contentInsetAdjustmentBehavior = .never`, disable scroll/zoom; `env()`
  then reports the notch insets [known]. Android WebView edge-to-edge (forced at targetSdk 35+): [inferred] `env(safe-area-*)`
  may read 0 in some WebView versions; the shell can push real insets from `WindowInsetsCompat` (`displayCutout|systemBars`).
- **(b)** TV overscan: Android TV guidance is ~5% margins (48 dp sides, 27 dp top/bottom) [known]. Push them as insets.
- **(c)** Zero insets. Electron: remove the default menu (Ctrl+R reload, Ctrl+/- zoom) and set `zoomFactor` fixed.
- **Seam:** `P.on('insets', {t,r,b,l})` → the module sets `--safe-t/r/b/l` on `document.documentElement` (overrides the
  `:root` `env()` values, same names, zero CSS changes). Web default: nothing.

### F13. Device motion and tilt permission
- **Today:** `input.js:353-371 enableTilt()` (`DeviceOrientationEvent.requestPermission`), `:377-390 enableMotion()`
  (`DeviceMotionEvent.requestPermission` + orientation in the same tap; `'retry'` when not from a tap). App flow
  `app.js:171-222`: `_motionStart`, `_askOnFirstTap` (re-asks on the first tap of every visit because iOS forgets), the
  "Flick to trick" card before the first touch race (`menus.js:478-487`, `app.js:209-214`), Options "Tricks"/"Tilt to steer"
  (`menus.js:636-638,647`).
- **(a)** iOS app: implement `WKUIDelegate webView(_:requestDeviceOrientationAndMotionPermissionFor:initiatedByFrame:
  decisionHandler:)` (iOS 15+) and grant → no prompt, no per-visit re-ask; the flick card becomes a plain on/off choice
  (or skip it, flick on by default). Android WebView: motion events flow without permission [known].
- **(b)/(c)** No sensors; `motionSupported()` is true in Chromium even without a sensor (`DeviceMotionEvent` exists), the code
  already handles "no data" (`input.js:395`). Fine.
- **Seam:** `P.has('motionGranted')` → `app.js:186-189` treats `enableMotion()` result as final, never `_askOnFirstTap`, and
  `_askFlick` (`app.js:209-214`) can skip the card. No change to `Input`.

### F14. Audio unlock, suspend, resume, iPhone silent switch
- **Today:** `app.js:47` `input.onAnyInput → audio.unlock()` (keys, pad buttons, touch); `app.js:52` unlock on
  pointerdown/pointerup/touchend/click/keydown; `app.js:53` `visibilitychange` → `audio.suspend()` / `resumeIfAllowed()`.
  `audio.js:81-115 unlock()` creates the `AudioContext` lazily (only inside a gesture); `:116-130 _playbackSession()` sets
  `navigator.audioSession.type = 'playback'` or, on Apple UAs, loops a silent `<audio>` so the ring/silent switch does not mute
  the game; `:136-138` resume/suspend.
- **(a)** iOS app: set `AVAudioSession` category natively (`.playback` or `.ambient` mixWithOthers, owner's choice) and
  `mediaTypesRequiringUserActionForPlayback = []` so the context starts without a gesture [known]. Then the silent `<audio>`
  element is unnecessary and may show Now Playing controls on the lock screen [inferred]: skip it. Android:
  `settings.mediaPlaybackRequiresUserGesture = false`.
- **(b)** Android TV: a gamepad press is not a user activation in Chromium [inferred], so on a TV with only a controller the
  context might never start without that setting. Critical for TV.
- **(c)** Electron `webPreferences.autoplayPolicy: 'no-user-gesture-required'`.
- **Seam:** `P.has('autoplay')` → `AudioEngine` may create the context at construction; `P.has('audioSession')` →
  `_playbackSession()` returns early (`audio.js:120`). Suspend/resume come from F15's lifecycle events too.

### F15. Pause on blur or hidden; app lifecycle
- **Today:** `app.js:56` pauses a solo/offline race on `visibilitychange` hidden; online the pause panel opens but the race
  runs on (`online.js:897-910`). `input.js:155-161` clears keys and stops rumble on `blur`; `tally.js:84-85` flushes on hidden/
  `pagehide`; `index.html:97` boot watchdog. Window `blur` alone (alt-tab, Steam overlay) does **not** pause.
- **(a)** WKWebView fires `visibilitychange` on background [known]. Android WebView needs the activity to call
  `webView.onPause()/onResume()` (and `pauseTimers`) for the page to see it [inferred: whether `document.hidden` flips; test].
- **(b)** Same as Android.
- **(c)** Desktop: losing focus (alt-tab, Steam overlay Shift+Tab, Windows Game Bar) should pause a local race, as consoles do.
  The Steam overlay needs Steamworks (`GameOverlayActivated_t`) via a native module later.
- **Seam:** `P.on('pause')` / `P.on('resume')` (shell lifecycle: background, window blur, overlay). The module re-emits them
  as the game's own `pause`/`resume` handlers: `app.pause()` under the same guard as `app.js:56`, `audio.suspend()`,
  `input.stopRumble()`, tally flush. Web default: nothing extra.

### F16. Detection of keyboard, gamepad, and touch; every device-naming hint
- **Detection today:** `isTouchDevice()` = `(pointer: coarse) || 'ontouchstart' in window` (`touch.js:159`), used for touch
  controls (`session.js:92`), motion (`app.js:152,184,211`). `matchMedia('(pointer: coarse)')` directly at `menus.js:213`
  (title wording + fullscreen), `:309` (player-count cards disabled), `:615` (touch options), `:869` (How to play),
  `install.js:144`, `online.js:88`, `tally.js:51`, `gfx.js:21`. `handheldWord()` "phone"/"tablet" (`touch.js:158`).
  `Input.lastDevice`, `kbUsed`, `pads()` (`input.js:128,146,187`); `_nonTouchPlayer()` (`app.js:242`).
- **Problem for (b) and (c):** [inferred] Chromium on Android (incl. TV WebView) and on Linux with a touchscreen (Steam Deck)
  defines `ontouchstart`, so `isTouchDevice()` is true and a solo race draws the touch overlay (the stick shows at 0.42
  opacity, `styles/touch.css:10`), sets `hud-touch` layout, and turns on the steering assist (`session.js:92-101`) even when the
  player holds a controller. Android TV reports `pointer: none` → the TV is reported as `device: 'desktop'` to analytics
  (`tally.js:57`).
- **Device-naming strings** (all need to be true on each platform):
  - Title: "Tap to start" / "Press any button" / "Tap to join room X" / "Press any button to join room X" / "…to race"
    (`menus.js:226-227`) — chosen by coarse pointer only.
  - Players: "Connect controllers to race together on one screen." (`menus.js:311`).
  - Join: header "Each player presses a driving key or their controller’s confirm button. Shared keyboard: W for Player 1, ↑ for
    Player 2." (`menus.js:334`, names keyboard keys even where there is no keyboard); slots "Press a button to join",
    "Waiting", device labels `DEVICE_LABEL` "Keyboard", "Keyboard P1/P2", "Touch", "Controller 1-4" (`input.js:23`).
  - How to play: control chips Touch (coarse) / Keyboard (always) / Controller (always) (`menus.js:892-896`); keyboard rows
    incl. "Pause: Esc" (`:879`); touch rows "Slide to steer", "Hold to accelerate", "Whole phone/tablet" (`:905-907`).
  - Options: "Keyboard … Keys…" row always (`menus.js:644`), "Controller … Buttons…" always (`:628,645`), "Pause in portrait"
    always (`:646`), "Full screen" (`:642`), "Install app" (`:630-634`), "Flick phone/tablet" (`:637`).
  - Pad screen: "Tap a button to identify it. Hold A on a row to change it." (`menus.js:758`), names from
    `BUTTON_NAMES_XB/PS` (`input.js:38-45`), family from Gamepad `id` (`padFamily`, `input.js:42`).
  - Driving guide: "Hold right", "Slide left thumb", "Tap left", "Steer sharply", "Flick your phone", key names
    (`driving-guide.js:29-36,106-114`).
  - Keyboard screen: "Press a key, or Esc to cancel." etc. (`menus.js:678`).
  - Pause/rotate: "Turn your phone sideways" (`menus.js:470`, `online.js:905`); flick card (`menus.js:482-485`).
  - Share: "Tap again to share" (`menus.js:191`, says Tap on a computer too).
- **(a)** Mostly right already. **(b)** Hide Keyboard chip/row/text, touch wording; title "Press any button"; join header
  without keyboard keys. **(c)** Steam Deck: hide touch overlay unless the screen is actually touched; Xbox naming is right for
  Deck's built-in pad under Steam Input [inferred: it appears as an Xbox 360 pad].
- **Seam:** `P.formFactor` (`'phone' | 'tablet' | 'tv' | 'desktop' | 'handheld'`) and `P.has('keyboard')`,
  `P.has('touchScreen')`. Change `isTouchDevice()` (`touch.js:159`) to consult `P` when native (TV → false; handheld/desktop →
  true only after a real touch); add one `hasKeyboard()` helper used by `menus.js:334,644,879,895`. Web default: today's
  checks, unchanged.

### F17. Strings that mention a browser, reloading, installing, or the Home Screen
- `install.js:170-181,230-259,300,306` (see F2) — hidden entirely in apps by F2.
- `menus.js:274` "A new version is ready. Reload." (Online button sub-line when protocol is `old`).
- `index.html:71` "The game didn't load." + "Reload" button (`onclick="location.reload()"`).
- `menus.js:632` "Install app" / "Install" / "Guide"; `menus.js:240` title fine print is fine.
- `share.js:222` comment only. `online.js:203` pill "Updating the game…" (fine in apps).
- Not visible in apps: `index.html:15,19` meta descriptions ("Plays in your browser"), `t/*/index.html` descriptions.
- **Apps:** "Reload" on the Online button is accurate in a live-first shell (it reloads the live page), but in the bundled copy
  `onlineState` can never be `old` (no server), so no change is needed there. The boot-failure screen must not say "Reload"
  in an app: the shell should switch to the bundled copy instead (F18).

### F18. Every `location.reload` and boot failure
- `index.html:71` boot-fail button; `index.html:113` `BKBoot.fail()` after 20 s of silence or a module error (`:124`,
  `main.js:19`).
- `app.js:365` `goOnline()` when `onlineState === 'old'`: `registration.update()` then `location.reload()`.
- `online.js:202-206` `_old()` (server answered `{t:"old"}` mid-session): pill, SW update, reload after 900 ms.
- `src/net/conn.js:112` `old` with no handler → `location.reload()`.
- **Apps:** reload of the live page is fine (it fetches the new build). Two problems: (1) a reload while offline lands on a
  network error inside the WebView: the shell's navigation-failure handler must fall back to the bundled copy (Android
  `onReceivedError` for the main frame, `WKNavigationDelegate didFailProvisionalNavigation`, Electron `did-fail-load`);
  (2) `BKBoot.fail()` on the live page (partial download) should ask the shell to load the bundled copy.
- **Seam:** `P.reload()` (web default `location.reload()`), `P.bootFailed()` called from `BKBoot.fail()` (the inline script
  reads `window.__BK_SHELL__`; the shell answers by loading the bundle). In the bundled copy, `P.goLive()` lets the main menu
  offer Online again when the network returns (today `checkOnline()` answers `'none'` forever off `SERVER_HOSTS`,
  `app.js:341`, so a player who launched offline cannot go online without relaunching).

### F19. `alert`, `confirm`, `prompt`, and file downloads
- [verified] No `alert(`, `confirm(` or `prompt(` in `src/`, `index.html`, `sw.js`. Only `beforeinstallprompt`'s
  `e.prompt()` (`install.js:287`). Shells still need `WKUIDelegate` JS-panel methods implemented as no-ops/defaults so a future
  call cannot hang.
- Only download: `share.js:241-245` (F4).

### F20. localStorage, sessionStorage, and cookies (all keys)
| Key | Where | What | In apps |
|---|---|---|---|
| `billionaire-kart-v2` | `save.js:2,86,89` | the whole save (settings, last picks, trophies, bests, stats, drivingGuide, online name) | **native-backed, shared by live and bundled** |
| `billionaire-kart-v2:ghost:<track>:<cc>` | `save.js:109-110` | time-trial ghosts, separate so a full quota cannot break the save | native-backed |
| `billionaire-kart-tally` | `tally.js:15,65-68` | `{visitor, first, visits}` | native-backed (one visitor across both origins) |
| `billionaire-kart-tally:<visitId>` | `tally.js:72-78,116` | unsent analytics events | leave per-origin (bundled sends nothing anyway, `tally.js:64`) |
| `bk-install` | `install.js:28,41-42` | `{installed}` after a PWA install | irrelevant in apps |
| `bk-room` (+ cookie `bk-room`) | `install.js:29,56-67,97-99` | room handoff, 30 min | irrelevant in apps (Universal/App Links) |
| `bk-app-seen` | `install.js:29,76,84` | "the installed game ran here" | set by `announceApp()`; harmless |
| sessionStorage `bk-sheet-seen` | `install.js:276` | sheet shown this visit | irrelevant |
| cookie `bk_player` (HttpOnly) | server, `docs/online-protocol.md:52` | online identity, 400 days | lives in the WebView cookie store of the **live** origin only; cannot be mirrored by JS |
| `#moved=` fragment | `moved.js` | old-address import | skip in apps |
- **Seam:** the save is read **synchronously** in `new Save()` (`save.js:84-88`) before anything else, so the native store must
  be in the page before `main.js` runs: the shell injects `window.__BK_SHELL__.store = { '<key>': '<json string>', … }` at
  document start (WKUserScript `.atDocumentStart`; Android `WebViewCompat.addDocumentStartJavaScript` from androidx.webkit;
  Electron preload + `contextBridge`). `P.storage.get(key)` reads that snapshot (falling back to localStorage on the web);
  `P.storage.set(key, value)` writes both localStorage and the shell (async, fire-and-forget). Merge rule on first native launch:
  if localStorage already holds a save (e.g. from an earlier web visit on the same origin inside the WebView) and the native store
  does not, adopt it; if both exist, take the native one (or reuse `moved.js`'s `better()` merge, `moved.js:65-83`). Call
  sites: `save.js:86,89,109,110`, `tally.js:43-44` (visitor key only).

### F21. Analytics: what is sent, platform dimension
- **Today:** `tally.js` posts to `/api/tally` only on `SERVER_HOSTS` (`:13,64`). Per visit (`describe()`, `:47-61`):
  landing, referrer, utm_*, lang, tz, screen, view, dpr, touch, `device` (phone/tablet/desktop from coarse + screen size), cores,
  mem, net, webdriver; plus `app.js:83-93 _describeVisit()`: `platform` (ios/android/desktop), `browser`, `standalone`, `in_app`,
  quality, gpu (`WEBGL_debug_renderer_info`), progress, music, sfx; `build` from `version.txt` on the live host only (`:89`).
  Server: `Tally.cs:107-111` stores `standalone`, `platform` (≤16 chars), `browser` (≤24), `device` (≤16); admin labels in
  `Analytics/Queries.cs:24-27` (unknown values show raw). The automated-UA regex `Tally.cs:32`
  (`bot|crawl|spider|headless|lighthouse|preview|…`) must not match an app UA token.
- **Apps:** there is no app dimension today: an iPhone app visit would look like iOS Safari, not standalone.
- **Seam:** when `P.native`, `_describeVisit()` adds `standalone: true`, `browser: 'app'`, `app: P.kind`
  (`ios|ipados|android|androidtv|windows|macos|linux|steamdeck`), `app_version`, `bundled`; `describe()` uses `P.formFactor` for
  `device` (adds `tv`, `handheld`). Server: optional label mapping for `app`/`tv`/`handheld` in `Queries.cs` and a new
  "App" dimension reading `v.context->>'app'` (no migration needed: `context` is JSONB). Shells should also append a UA token
  like `BillionaireKart/<ver> (<kind>)` (`WKWebView.customUserAgent`/`applicationNameForUserAgent`, Android
  `settings.userAgentString += …`, Electron `app.userAgentFallback`) for server logs; keep the platform part intact because
  `RoomHandoff.cs:90-96` parses `iPhone … OS x_y`, `Mac OS X`, `Android x; model`.
  `conn.js:51` / `online.js:136` send `build: ''` in `hello`; the server could log `build: 'ios-app/1.2'` if the protocol doc
  allows (it is free text today).

### F22. Quality tier and device detection
- **Today:** `gfx.js:20-29 detectQuality()`: coarse or short side < 820 CSS px → `medium` for Apple (UA or MacIntel+touch) or
  ≥6 cores and ≥4 GB, else `low`; desktop: ≥8 cores → `high`, else `medium`. `navigator.deviceMemory` is undefined in
  WebKit (defaults to 4). Runtime: dynamic resolution and `onStruggle` drop (`app.js:35`). UA sniffing also in
  `install.js:134-143`, `audio.js:124`.
- **Apps:** WKWebView and Android WebView UAs look like Safari/Chrome, so detection behaves as on the web [inferred].
  Steam Deck (1280×800, 8 threads) → `small` → `medium` (reasonable). Android TV (CSS 960×540 at dpr 2, often 4 weak cores) →
  `low`. No change required; optionally `P.qualityHint` from the shell (device model) as the default for `auto`.
- **Missing:** no `webglcontextlost`/`restored` handling anywhere in `src/` [verified]. A backgrounded app is more likely than a
  browser tab to lose the GL context under memory pressure [inferred]. On restore the shell could simply reload the page.

### F23. Text entry: room code and name
- **Room code:** `online.js:470-557 s_onlineJoin`: four boxes, an on-screen grid of the 20 letters plus delete, every key
  `data-f` (focusable by D-pad), auto-submit at 4 letters; physical letter keys also type (`:543-549`). **Completable with a
  gamepad or a TV remote's D-pad.** Good as is.
- **Name in a friends' room:** `online.js:566-580` a real `<input>` (`data-f`, maxlength 16), focused by D-pad navigation;
  Enter/Escape blur. On a TV or Deck with only a controller, it cannot be typed (Android TV opens its IME on center-press
  [inferred]; Steam Deck needs Steam's on-screen keyboard). The handle is the fallback, so the flow is not blocked.
- **Seam:** `P.textInput({ title, value, maxLength })` → string or null (Steam: `ShowFloatingGamepadTextInput` via
  steamworks later; Android TV: native `EditText` dialog; iOS: not needed). Used at `online.js:566-580` when
  `P.has('textInput')` and the field is activated by a controller (`menus.keyClick`).

### F24. Can every menu and the whole online flow be done with only a gamepad or D-pad?
Navigation is spatial over `[data-f]` elements (`menus.js:151-176`), driven by gamepad polling (`input.js:275-309`: D-pad/left
stick move, Accelerate button = confirm, Brake button = back, Pause binding = pause) and keys (`input.js:108`: arrows/WASD,
Enter/Space confirm, Escape/Backspace back, P pause). Android TV remote D-pad arrives as arrow keys and center as Enter
[inferred]; its Back button does **not** reach the page (F25).
**Works:** title, main menu, players, join (each pad presses confirm; a TV remote's Enter joins as "Keyboard P2" because
Enter is in the kb2 layout, `keyboard.js:8`, `input.js:183`), racers, setup, cups, tracks, pause, results buttons, cup results,
options, pad screen, how to play chips, items, online hub, change name (200 focusable chips), join with a code, room, public
lobby, rules, track vote, online results, online pause.
**Cannot be completed or read with a gamepad/D-pad:**
1. **Rich List** (`online.js:863-895`): `.panel.ol-board` scrolls (`styles/online.css:218` `overflow-y:auto`) but its rows are
   not focusable, so rows below the fold can never be seen; no right-stick or page scrolling exists anywhere [verified: no
   `scrollBy`/`axes[2|3]` in `src/`]. (`M.screen?._scrollCheck` at `online.js:889` is called but never defined: a no-op.)
2. **Records** (`menus.js:942-960`): only the two chips are focusable; the 14-track table cannot be scrolled if it overflows
   (small phones, portrait, TV overscan).
3. **How to play** (`menus.js:868-924`): tips panel and the install panel have no focusables; overflow is unreachable.
4. **Results tables** (`menus.js:565-578`, `online.js:854-857`): focus sits on the foot buttons; rows above the fold on short
   screens cannot be scrolled back to.
5. **Shared track link** (`/?track=`, F7): no menu, no exit.
6. **Name field** (F23): reachable, not typeable.
7. **Keyboard remap** (`menus.js:651-723`): reachable, meaningless without a keyboard (hide on TV).
8. **Back at the title** does nothing (`menus.js:244` `onBack: () => false`) and there is **no Quit** (F26).
**Seam/fix (web-side, harmless to the web):** make long lists scrollable by gamepad: either give rows `data-f` +
`data-nohover` (Rich List rows, Records rows) or map the right stick / D-pad at list ends to `scrollBy` on the screen's scroll
container in `Menus._move`. This is a plain game change, not a bridge call.

### F25. System Back button (Android phones, Android TV remote, Steam's B in some setups)
- **Today:** Escape/Backspace → `back` (`input.js:108`); gamepad Brake button → `back`. Android's Back is an Activity event,
  never a key in the page [known].
- **Seam:** shell calls `P` → `P.onBack(handler)`: the module runs `app.onMenu('back', 'kb')` and returns whether anything
  handled it (`Menus.handle` returns true; the title's `onBack` returns false). When not handled at the title, the shell calls
  `moveTaskToBack(true)` (phone) / `finish()` (TV). During a race, Back → pause (same as Escape).

### F26. No Quit control
- **Today:** none [verified]; main menu (`menus.js:283-290`) has Grand Prix, Quick Race, Time Trial, Online, and the row
  How to play / Options / Records (/ Get the app).
- **(a)** iOS: never offer Quit (Apple HIG). Android phone: none; Back from the title (F25).
- **(b)** Android TV: Back from the title exits; an explicit "Quit" is optional.
- **(c)** Windows, Linux, Steam Deck: needed ("Quit" in the main menu row; Steam Deck players expect it). macOS: Cmd+Q exists;
  a Quit button is harmless.
- **Seam:** `P.has('quit')`, `P.quit()` (Electron `app.quit()`). One button appended to the main-menu row when present.
  **New string:** "Quit" (owner to review).

### F27. Cursor hiding
- **Today:** none [verified: no `cursor: none` in `styles/` or `src/`]; `.screen-title { cursor: pointer }`
  (`styles/menu.css:45`).
- **(c)** Desktop/Deck with a controller: the mouse cursor sits over the race. Hide it while a race runs and while the last
  input was a pad; show on `mousemove`. **(a)/(b)** n/a.
- **Seam:** game-side, gated on `P.formFactor` desktop/handheld: toggle `body.no-cursor { cursor: none }` from
  `Input.lastDevice` changes and race start/end. No bridge call needed.

### F28. Other things found
- **`gamepad` user activation.** Audio (F14) and motion permission need a gesture on the web; a TV/Deck player may never touch
  or click. Covered by F14's autoplay setting; motion is irrelevant there.
- **Hover focus:** `menus.js:80` moves focus on mouse `pointermove`; fine everywhere.
- **Text selection/callouts:** `user-select:none`, `-webkit-touch-callout:none`, `touch-action:none` (`main.css:23`). iOS shell:
  `allowsLinkPreview = false`, disable `scrollView` bounce and zoom. Android: `setSupportZoom(false)`,
  long-press handled by CSS.
- **`blur` stops rumble** (`input.js:158`) but does not pause (F15).
- **Online play is single local player only** (`online.js:324,706`: `players: 1, devices: ['any']`). On a TV with four pads,
  online is one person. Not a platform issue; worth knowing when designing TV features.
- **Origin policy:** the server refuses `/api` calls carrying a foreign `Origin` header and WebSockets from a non-allowed
  origin (`Program.cs:117-118`, `Players.cs:38-45,215`, `Kart:AllowedOrigins`). Confirms that only the live origin can play
  online; the bundled copy is offline-only unless the server allow-list grows (decision 2 avoids that).
- **Bundled copy and absolute paths:** `t/*/index.html` uses `/?track=`; `challenge.js:18` fetches `/api/shares/<id>`
  unguarded (fails quietly offline); `conn.js:52` uses `location.host`. The bundle must be served at the root of its origin.
- **`launch_handler` / `related_applications`** (`manifest.webmanifest:8-9`): once the Android app exists, add a
  `{"platform":"play","id":"<package>"}` entry so `navigator.getInstalledRelatedApps()` (`install.js:86`) in Chrome can tell a
  web visitor the native app is installed (needs the package to declare the site in assetlinks) [known].

---

## Bridge bootstrap (what the module needs from every shell, before `main.js`)
A document-start global, set by the shell: `window.__BK_SHELL__ = { v: 1, kind, formFactor, version, bundled, liveOrigin,
caps: [...], store: { key: jsonString, … }, insets: {t,r,b,l} }`, plus one function to post a JSON message to the shell
(`webkit.messageHandlers.bk.postMessage`, Android `WebViewCompat.addWebMessageListener` (origin-restricted) or
`@JavascriptInterface`, Electron `contextBridge` `bkShell.post`) and one global the shell calls back
(`window.__BK_SHELL__.receive(json)`). Messages: `{ id?, call, args }` → `{ id, ok, value }`; events `{ event, data }`. Unknown
calls answer `{ ok:false, error:'unknown' }` so newer game code works on older shells (additive contract). In a browser the
global is absent and `P.native === false`; every call takes its web default.

## Proposed platform API (`src/platform/platform.js`)
| Name | Args → result | Meaning | Web default | Call sites |
|---|---|---|---|---|
| `P.native`, `P.kind`, `P.formFactor`, `P.version`, `P.bundled`, `P.liveOrigin` | – | who is hosting the game | `false`, `'web'`, from today's coarse/screen checks, `null`, `false`, `location.origin` | `install.js:126,153,273`; `app.js:83-93`; `tally.js:47-61`; `touch.js:158-159`; `menus.js:213,309,615,869`; `online.js:88`; `main.js:58`; `gfx.js:20` (optional) |
| `P.has(cap)` | `'fullscreen'|'share'|'scan'|'quit'|'orientationLock'|'motionGranted'|'autoplay'|'audioSession'|'keyboard'|'touchScreen'|'textInput'|'haptics'|'rumble'` → bool | capability check | browser feature tests | everywhere below |
| `P.fullscreen.set(on)` / `.isOn()` / event `fullscreen` | bool → void | window/app fullscreen | Fullscreen API | `app.js:122,225-230`; `menus.js:220,617-625,642`; `input.js:152` |
| `P.orientation(lock)` | `'landscape'|null` → bool | race-time orientation | `screen.orientation.lock/unlock` | `app.js:244` (+ callers `405,434,436,472`; `online.js:260,334,405`); `menus.js:646` |
| `P.keepAwake(on)` | bool → void | screen stays on | `navigator.wakeLock` | `app.js:303-305` (+ add off in `_finishRace`, `backToTracks`) |
| `P.haptic(kind)` | `'tap'|'press'|'impact-light'|'impact-heavy'` → void | touch haptics | `navigator.vibrate(ms)` | `touch.js:14,74,79,103`; `input.js:349` |
| `P.rumble(pad, strong, weak, ms)` / `P.stopRumble(pad?)` | → bool handled | controller rumble | `vibrationActuator.playEffect` | `input.js:311-350` |
| `P.share({title,text,url,file})` | → `'shared'|'cancelled'|'copied'|'unavailable'` | system share sheet | `navigator.share` → clipboard | `share.js:223-246`; `menus.js:447-458`; `online.js:618-625` |
| `P.copyText(text)` | → bool | clipboard | `clipboard.writeText` → `execCommand` | same |
| `P.saveImage(blob, name)` | → `'saved'|'failed'` | save card to Photos/gallery/file | `<a download>` | `share.js:241-245` |
| `P.scanCode()` | → string or null | native QR scanner | getUserMedia + jsQR worker | `online.js:86-89,529-540,634-636` |
| `P.onLink(fn)` | `fn(url)` | deep link arrived | `launchQueue.setConsumer` | `app.js:64-73,95-102`; `menus.js:214-222`; `main.js:58`; new `parseGameLink` |
| `P.onBack(fn)` | `fn() → handled` | system Back | none (Escape already maps) | `app.js:120-130`; `menus.js:92-98,244` |
| `P.quit()` | → void | leave the game | absent | new main-menu button (`menus.js:257`) |
| `P.on('pause'|'resume')` | events | app background/foreground, window blur, overlay | `visibilitychange` | `app.js:53,56,63,78`; `input.js:155-161`; `tally.js:84-85` |
| `P.on('insets')` | `{t,r,b,l}` | safe area / TV overscan | `env()` | sets `--safe-*` (`main.css:13-16`) |
| `P.storage.get/set/remove(key)` | sync get, async set | native-backed save | `localStorage` | `save.js:86,89,109,110`; `tally.js:43-44` (visitor key) |
| `P.textInput({title,value,maxLength})` | → string or null | on-screen keyboard for controllers | absent (use the `<input>`) | `online.js:566-580` |
| `P.reload()`, `P.bootFailed()`, `P.goLive()` | → void | reload live; fall back to bundle; leave bundle for live | `location.reload()`; show boot-fail; n/a | `index.html:71,113`; `app.js:341,365`; `online.js:204`; `conn.js:112` |
| `P.openExternal(url)` | → void | open outside the app | `window.open` | none today (future legal pages) |
| `P.track` context | – | analytics fields `app`, `app_version`, `bundled`, `browser:'app'`, `standalone:true` | – | `app.js:83-93`; `tally.js:47-61` |

## Game files that would change
- New: `src/platform/platform.js` (+ add to `offline-shell.js` SHELL list since `app.js`/`input.js` would import it statically),
  maybe `src/platform/links.js` (`parseGameLink`).
- `index.html` (SW skip when bundled; `BKBoot.fail` → `bootFailed`).
- `src/main.js` (ignore bare `?track=` in apps; route cold-start link).
- `src/game/app.js` (fullscreen, orientation, keepAwake, lifecycle, links, back, analytics context, motion grant).
- `src/core/input.js` (rumble, haptic for touch hits, F11 fullscreen action).
- `src/core/save.js` (storage seam), `src/core/tally.js` (visitor key, device/formFactor).
- `src/ui/install.js` (native = installed), `src/ui/menus.js` (fullscreen row, Options rows by capability, title wording,
  join header, how-to chips, Share visibility, Quit button, gamepad-scrollable Records/How to play), `src/ui/online.js`
  (share link, scan, QR big on TV, name text input, Rich List scrollable), `src/ui/share.js` (share/copy/save),
  `src/ui/touch.js` (`buzz`, `isTouchDevice`, `handheldWord`), `src/audio/audio.js` (skip silent element, autoplay).
- Possibly `src/render/gfx.js` (quality hint; context-lost reload).
- Server/ops (not client, listed for the lead): `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`
  (nginx `ops/nginx/billionaire-kart.conf` or server static), optional `Analytics/Queries.cs` labels.
- `sw.js`, `offline-shell.js` content, `src/net/*` (beyond the `hello` build string), `src/race/*`: no change.

## Open questions
1. Apple TV: drop it, or do an AirPlay/external-display mode from the iPad/iPhone app? (Challenge 1.)
2. iOS live-first vs the store's 2.5.2/4.2 reading in the earlier report: does the lead accept that risk? (Challenge 2.)
3. iOS audio session: `.playback` (ignores the silent switch, stops the player's music) or `.ambient` (respects it)? Today's
   web code chooses playback.
4. Should "Share" on desktop apps copy the link (today) or open the OS share UI where it exists (macOS, Windows share)?
5. Should the save adopt a web save found in the WebView's localStorage on first launch (same origin), and how to merge if the
   player later plays on the web on the same device (separate storage, no merge possible without accounts)?
6. Track deep link: start the race right away (racer = last used) or open Quick Race on that track?
7. Is a quit button wanted on macOS (Cmd+Q exists)?
8. TV: is a gamepad required to race (Play's TV policy lets a game declare `android.hardware.gamepad`)? With only a remote,
   arrows steer and Enter fires items, but there is no drift key.

## Risks
- Mapping web Gamepad indices to native controllers for rumble is unreliable; a wrong mapping rumbles the wrong player.
- Android WebView lifecycle: if the shell forgets `onPause()/onResume()`, `visibilitychange` may never fire and the race,
  audio, and timers keep running in the background [inferred].
- `ontouchstart` in Chromium on TV/Deck makes the game think it has a touch screen (overlay, assists, wording) unless the
  platform seam overrides it [inferred; test on hardware or an Android TV emulator].
- Synchronous save read at boot means the shell's document-start injection is load-bearing; a shell that injects late
  starts every launch with an empty save (and would then overwrite the real one on the first `write()`). The module must refuse
  to write to the native store until it has received the snapshot.
- WebGL context loss after backgrounding is unhandled in the game.
- Cookie identity (`bk_player`) lives only in the WebView's cookie store; clearing app data loses the online player, and the
  native store cannot back it up because it is HttpOnly.
- Gamepad press is not a user activation: without the autoplay setting, a TV/Deck player hears nothing.
- Deep links that load `/t/<id>/` unmodified would trap the player in the dev race loop (F7).
