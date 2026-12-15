# 08 — What an installed app can do that the web game cannot, platform by platform

Author: research agent, 14 Dec 2026. Read-only pass over the worktree `/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps` (branch `claude/native-apps`), plus the earlier note `research_notes/Native app and Steam port feasibility/native_features_and_middle_paths.md` (called "the earlier note" below), plus about ten web lookups and SDK inspection on this Mac.

Legend. **V** = verified this session (code read, SDK inspected, or first-party doc fetched). **I** = inference or general platform knowledge, not re-verified. Effort: S (≤2 days), M (3–7 days), L (weeks). "Mac-testable" = can be checked on this Mac with simulators or emulators.

---

## 0. What the game already does (so we do not propose it again)

All **V** by reading code.

| Area | What exists | Where |
|---|---|---|
| Controller rumble | `vibrationActuator.playEffect('dual-rumble')` per pad, per player; cleared on blur, hide, pagehide | `src/core/input.js:158-161`, `:309-350` |
| Rumble events | hit, mini-turbo, wall, big landing, boost, bump, drift tier | `src/game/session.js:175-181` |
| Phone vibration | `navigator.vibrate` on pedal, brake, item (Android only; iOS has no web vibration) | `src/ui/touch.js:14`, `:74`, `:79`, `:103`; `input.js:349` |
| Tilt steering, flick to trick | `DeviceOrientationEvent` / `DeviceMotionEvent` with iOS permission prompt | `input.js:353-410` |
| Share card | 1200×630 poster drawn on canvas, `/s/<id>` link with server-held preview; `navigator.share` then clipboard fallback | `src/ui/share.js:1-12`, `:226-238` |
| Challenge links | `/?c=<id>` opens "Beat 1:57.650 on …" and races it, verdict after | `src/ui/challenge.js` |
| Track links | `/t/<id>/` static page with its own card | `share.js:27-28`, `menus.js:451` |
| Room invites | 4-letter room code, `/?room=CODE` link, QR card, QR scanning with the camera | `src/ui/online.js:34`, `:85-89`, `:468-534`, `:619-620` |
| Installed-PWA plumbing | install button and guide, standalone detection, `launchQueue` for room links, room-code handoff from Safari to the Home Screen game, `/api/app` "installed" ping | `src/ui/install.js`, `src/game/app.js:63-79`, `docs/online-protocol.md` (HTTP table) |
| Screen | `requestFullscreen`, Screen Wake Lock while racing | `app.js:224-229`, `app.js:302-305` |
| Audio | Web Audio with `latencyHint:'interactive'`; asks for the **playback** session (`navigator.audioSession.type='playback'`, silent-element trick on old iOS) so the silent switch does not mute it — a deliberate choice | `src/audio/audio.js:89-90`, `:117-130` |
| Background | audio suspends and a local race pauses when hidden; online catches up by fast-forward | `app.js:53-56`, `docs/online-protocol.md` "Clock" |
| Frame pacing | fixed 60 Hz simulation (`STEP = 1/60`) with render interpolation (`view.update(dt, acc/STEP)`), so a 90/120 Hz display *does* look smoother if the host lets rAF run fast | `src/game/session.js:29`, `:228-250` |
| Quality | tiers low…ultra + dynamic resolution; phones get medium/low by heuristics | `src/render/gfx.js:21-30` |
| Save | one `localStorage` key `billionaire-kart-v2` (settings, last picks, trophies, bests, stats, driving guide, online name) plus one key per Time Trial ghost (`…:ghost:<track>:<cc>`) | `src/core/save.js` |
| Ghost size | up to 4000 samples × 4 numbers; a 2-minute lap set at 0.1 s ≈ 1200 samples ≈ 30–40 KB of JSON (**I**, estimate); 12 tracks × 4 classes = up to 48 ghosts ≈ 1.5–2 MB worst case | `src/core/ghost.js:1-6` |
| Online identity | guest `bk_player` HttpOnly cookie (400 days), handle = two numbers, valuation on the Rich List | `docs/online-protocol.md` HTTP |
| Hosting | nginx, not Caddy, fronts the server; nothing under `/.well-known/` except ACME | `ops/nginx/billionaire-kart.conf:10` |

Consequences for the app work:
- Rumble already works wherever the engine exposes `vibrationActuator` (Chromium desktop, Electron, Safari macOS). It does **not** on iOS/iPadOS in any version through 27.2 (caniuse "Gamepad haptic feedback": Safari iOS 3.2–27.2 unsupported, Safari macOS 16.4–27.x supported — https://caniuse.com/wf-gamepad-haptics, **V**). So native rumble is an iOS/iPadOS (and probably Android WebView) gap, not a desktop one.
- `navigator.share` is not implemented in Android WebView (Chromium bug 765923; Chromium's launch notes say Web Share is not enabled in WebView — summarised from search results, **V-secondary**). Today the Android app would silently fall to "copy link" on every share button. The bridge must supply share on Android.
- The PWA install UI (`install.js`, "Get the app" in `menus.js:258-292`) must be hidden inside every shell; it would be absurd there.
- QR scanning uses `getUserMedia` (`online.js:85-89`): inside the shells it needs `NSCameraUsageDescription` + `WKUIDelegate.webView(_:requestMediaCapturePermissionFor:…)` (iOS 15+) and on Android `CAMERA` permission + `WebChromeClient.onPermissionRequest`. Without this, "Scan a QR code" silently fails. Not a new feature; a parity item.

---

## 1. Platform by platform: every capability that could matter

Columns: player gain · API / service · account or approval · effort · Mac-testable.

### 1.1 iPhone and iPad (Swift + WKWebView)

| # | Idea | What the player gets | API / service | Account / approval | Effort | Mac-testable |
|---|---|---|---|---|---|---|
| A1 | **Controller rumble** | Hits, boosts, walls felt in the hands, as on every console racer. Safari cannot. | `GCController.haptics` → `CHHapticEngine` per controller (`createEngine(withLocality: .default)`); bridge `rumble(player, strong, weak, ms)` mirrors the existing `Input.rumble` signature | none | M (mapping web pad index ↔ `GCController` is the fiddly part) | Partly: Simulator passes Mac-connected controllers through but has no haptics; needs a real device + pad |
| A2 | **Touch haptics** | A thump on hits and a tick on drift tiers / boost on the phone itself. Web iOS has none. | `CHHapticEngine` (transient/continuous events, intensity+sharpness), or `UIImpactFeedbackGenerator` for ticks | none | S | No (Simulator has no Taptic Engine); real iPhone only |
| A3 | **Player number lights** | The PS/Xbox-style player LEDs match the split-screen pane (P1…P4) | `GCController.playerIndex` (`.index1`…`.index4`); `GCDeviceLight.color` on DualSense/DualShock lightbar = player colour | none | S (once A1's mapping exists) | Real pad only |
| A4 | **No accidental home swipes** | A thumb sliding to the bottom or top edge mid-race does not leave the game or pull Control Center on the first swipe | `preferredScreenEdgesDeferringSystemGestures = .all`, `prefersHomeIndicatorAutoHidden`, `prefersStatusBarHidden` | none | S (minutes) | Yes (Simulator shows the deferred indicator) |
| A5 | **Orientation held during a race** | Tilt-steering no longer rotates the screen mid-corner; menus still turn freely | `UIWindowScene.requestGeometryUpdate(.iOS(interfaceOrientations: .landscape))` + `setNeedsUpdateOfSupportedInterfaceOrientations()` on a bridge call `orientation.lock('landscape'|'any')` from race start/end | none | S | Yes |
| A6 | **Screen stays on** | Controller play on iPad never dims mid-race (no touches) | `UIApplication.shared.isIdleTimerDisabled` via bridge `keepAwake(on)` (the game already calls `_wake` at the right moments, `app.js:302`) | none | S | Yes (behaviour), dim timing needs device |
| A7 | **Your own music over the game** | Start Spotify/Music, then the game: your music keeps playing, the game's music steps aside, sound effects stay | `AVAudioSession` `.playback` + `.mixWithOthers`; read `secondaryAudioShouldBeSilencedHint` and observe `silenceSecondaryAudioHintNotification`; bridge event `otherAudio(on)` → game mutes its music bus only | none | S | Partly (Simulator audio is Mac audio; the hint needs a device) |
| A8 | **Sound and music start on the title screen** | No "tap to start sound" | `WKWebViewConfiguration.mediaTypesRequiringUserActionForPlayback = []` (applies to media elements; Web Audio `resume()` without gesture in WKWebView is **I**, test) | none | S | Yes |
| A9 | **Game Mode** | Lower controller and AirPods latency, background work throttled | Info.plist `LSSupportsGameMode` (iOS 26+), `GCSupportsGameMode` (18+), `LSApplicationCategoryType = public.app-category.racing-games` (earlier note, Apple forum 764575) | none | S (minutes) | No (device only; not guaranteed to engage) |
| A10 | **Room links open the app** | Tapping `/?room=BCDF`, a challenge `/s/<id>`, or `/t/<id>/` in Messages opens the app in that room or race | Universal links: `applinks:` entitlement + `/.well-known/apple-app-site-association` on the game's origin (nginx), routed through the bridge as `openUrl(url)` into the existing `openRoomLink` / `?c=` handling (`app.js:94-99`) | Apple dev account (have) + server file | S–M | Partly: `xcrun simctl openurl` exercises routing; AASA fetch through Apple's CDN needs a device or the `?mode=developer` associated-domain flag |
| A11 | **Game Center leaderboards for Time Trial** | Per-track best times next to friends', in the Games app | GameKit `GKLeaderboard.submitScore(_:context:player:leaderboardIDs:)`; config in a `.gamekit` file in Xcode, testable locally with Xcode's Game Progress Manager (https://developer.apple.com/documentation/gamekit/creating-activities-for-your-game, **V**) | Apple dev account + App Store Connect app record to go live | M | Yes for local config via Game Progress Manager; live sandbox needs device + ASC record |
| A12 | **Game Center challenges (Games app)** | "Beat my time on Mars Colony" sent to friends from the Games app, with a deadline — the same idea as our share challenge, inside Apple's preinstalled app | Leaderboard-based challenges (iOS 26+), configured per leaderboard (doc above; up to 16 players per challenge) | as A11 | S after A11 | As A11 |
| A13 | **Game Center achievements** | Trophies for cups at each class, first win, first purple mini-turbo, etc. | `GKAchievement.report` | as A11 | S–M (choose a short, honest list) | As A11 |
| A14 | **Game Activities with party codes → our rooms** | "Race with friends" from the Games app or the Game Overlay drops friends into the same private room | `GKGameActivityListener.player(_:wantsToPlay:)`, `GKGameActivity.start(definition:partyCode:)`, `.partyCode`, `isValidPartyCode(_:)`; party codes "with either GameKit multiplayer … or any alternative multiplayer solution"; fallback URL `{startActivityURL}?a={activityId}&c={partyCode}` (doc above, **V**) | as A11 | M | Game Progress Manager can open activity deep links locally (**V** doc) |
| A15 | **iCloud save sync** | Trophies, bests, and settings follow the player between iPhone, iPad, and (Apple) Mac | `NSUbiquitousKeyValueStore`: 1 MB total, 1024 keys, 1 MB per value, keys ≤128 UTF-16 chars; requires App Store/TestFlight distribution + `ubiquity-kvstore-identifier` entitlement; available iOS, macOS, tvOS, visionOS (https://developer.apple.com/documentation/foundation/nsubiquitouskeyvaluestore, **V**). The earlier note's "64 KB" is out of date. Ghosts (up to ~2 MB) do not fit → keep ghosts local or put them in CloudKit private DB later | Apple dev account (have) | M (merge rule: best of each record, never "last writer wins" for bests/trophies) | Weak: Simulator can sign into iCloud but KVS sync is slow/flaky; needs two devices |
| A16 | **SharePlay "Race together"** | On a FaceTime call, one tap puts everyone in the same private room | GroupActivities: `GroupActivity` carrying only the room code; `GroupSession`; no media sync needed | Apple dev account; GroupActivities entitlement is self-serve (**I**) | M | No: needs two real devices on FaceTime |
| A17 | **Play on the TV (external display / AirPlay)** | iPhone or iPad drives a TV at 16:9, controllers paired to the phone, the phone shows a simple "racing on TV" screen | Move the single WKWebView into a `UIWindowScene` with role `.windowExternalDisplayNonInteractive` when one connects; AirPlay to Apple TV then shows full-frame app content instead of a mirrored letterbox (**I**, the Real Racing 2-era pattern) | none | M | Yes: Simulator → I/O → External Displays (**I**; exists in current Simulator) ; AirPlay latency needs a real Apple TV |
| A18 | **Clips: "save the last 30 s"** | Keep a highlight of the last lap to send | `RPScreenRecorder.startClipBuffering` / `exportClip(to:duration:)` (iOS 15+) | none | M | No (ReplayKit is unreliable in Simulator); whether it captures WKWebView WebGL is **I**, test on device |
| A19 | **Share the card image + link natively** | Share sheet with the poster image *and* the link, Save to Photos included | `UIActivityViewController` with a file URL + URL; whether WKWebView's `navigator.share` already works with `files` is **I** — the bridge makes it certain | none | S | Yes |
| A20 | **Thermal and Low Power awareness** | Less heat on long sessions; the game drops a quality tier before iOS throttles | `ProcessInfo.thermalState` + `thermalStateDidChangeNotification`, `isLowPowerModeEnabled` → bridge event → `gfx` quality | none | S | No (device) |
| A21 | **Web content crash recovery** | If iOS kills the web process (memory), the app reloads to the title instead of a white screen | `webViewWebContentProcessDidTerminate(_:)` → reload | none | S | Partly |
| A22 | **App Shortcuts / Home Screen quick actions** ("Time Trial", "Join a room") | One less tap | `UIApplicationShortcutItem` / App Intents | none | S | Yes |
| A23 | **Widgets, Live Activities** | Rich List rank on the Home Screen; lobby countdown on the Lock Screen | WidgetKit / ActivityKit extensions | none | M | Yes |
| A24 | **Push notifications** | "Your challenge was beaten" | APNs + server sender | Apple dev account | M–L (server work, opt-in UI) | Partly (Simulator accepts `.apns` drops) |
| A25 | **iMessage app / App Clip** | Send a challenge bubble; join a room without install | Messages extension; App Clip ≤100 MB digital invocation | none / review risk | M | Yes |
| A26 | **120 Hz** | Smoother on ProMotion | Not reachable: WKWebView rAF capped at 60 (WebKit bug 294338, earlier note; report says still open Nov 2026) | — | — | — |

iPad-specific notes (**I**): keyboard and trackpad reach the web view as DOM events already; Stage Manager/resizable windows are free (the game already handles resize); an iPad with an external display uses A17.

visionOS and Apple-silicon Mac: an iPhone/iPad app can be offered unchanged on visionOS ("compatible app") and on Apple-silicon Macs ("Designed for iPad") by leaving the App Store Connect availability boxes ticked — zero code (**I**). The visionOS SDK (`XROS.platform`) is installed but **no visionOS simulator runtime is** (`xcrun simctl list runtimes`, **V**), so that one is not Mac-testable today without a platform download.

### 1.2 Apple TV (tvOS)

**V**: the tvOS 27 SDK on this Mac (`AppleTVOS.sdk/System/Library/Frameworks`) has **no `WebKit.framework`**. It has `JavaScriptCore`, `GameController`, `GameKit`, `GroupActivities`, `DeviceDiscoveryUI`, `RealityKit`, `SceneKit`, `Metal`, `TVMLKit`. Its `BrowserEngineKit` is present only as accessibility types; its Swift interface marks the engine APIs `@available(tvOS, unavailable)`. This matches the 2015-onward state (Apple forum 849373; the feasibility report's §"native-engine port").

So a thin WKWebView shell **cannot exist on tvOS**. The real options:

| # | Option | Player gets | Effort | Verdict |
|---|---|---|---|---|
| T1 | **No tvOS app; "Play on TV" from iPhone/iPad/Mac via AirPlay** (A17) | The race full-frame on the TV, up to 4 controllers paired to the phone or iPad | M (A17) | **Build (tier 1b)** |
| T2 | tvOS app that runs `src/race` + `src/track` in JavaScriptCore (they have no rendering, per README "How it is built") and re-renders with RealityKit/Metal, menus and HUD rebuilt in SwiftUI | A real Apple TV game | L (renderer + all UI; the report estimated ~88% of code rewritten for a native port). JSC on tvOS runs without JIT for third-party apps (**I**) | **Skip** for this effort |
| T3 | tvOS app that receives a video stream from a phone (`Network.framework`, `DeviceDiscoveryUI`) | Same as T1 with more latency and more code | M–L | **Skip**: AirPlay already does it |

### 1.3 Android phones and tablets (Kotlin + android.webkit.WebView)

| # | Idea | Player gets | API / service | Account | Effort | Mac-testable |
|---|---|---|---|---|---|---|
| D1 | **Share sheet that works** | Every share button (results, track, room invite) opens the Android share sheet with the card image and link, instead of silently copying | `Intent.ACTION_SEND` (image via `FileProvider` content URI + `EXTRA_TEXT` link), `Intent.createChooser`; bridge `share({text,url,image})` | none | S | Yes (emulator) |
| D2 | **Room/challenge links open the app** | As A10 | Android App Links: intent filter `autoVerify="true"` on `/`, `/s/`, `/t/` + `/.well-known/assetlinks.json` with the signing cert SHA-256; now with the upload/debug key, add the Play App Signing key later | none now; Play Console later for the Play key | S | Yes: `adb shell pm verify-app-links --re-verify`, `adb shell am start -d <url>` |
| D3 | **Controller rumble** | As A1 | First test whether WebView's `vibrationActuator` works (unknown, earlier note); else native `InputDevice.getVibratorManager()` (API 31) + `CombinedVibration` | none | S test / M native | No (emulator has no rumble pad); real device + pad |
| D4 | **Player lights** | As A3 | `InputDevice.getLightsManager()` (API 31), `Light.LIGHT_TYPE_PLAYER_ID`, RGB lightbar | none | S after D3 | Real pad only |
| D5 | **Richer phone haptics** | Crisper ticks than `navigator.vibrate`'s on/off buzz | `VibrationEffect.startComposition()` primitives (`PRIMITIVE_CLICK`, `THUD`, `LOW_TICK`), `Vibrator.areAllPrimitivesSupported`; `navigator.vibrate` in WebView needs the `VIBRATE` permission at minimum (**I**) | none | S | No (emulator) |
| D6 | **Immersive full screen without edge accidents** | No status/nav bars; edge swipes need two tries | `WindowInsetsControllerCompat.hide(systemBars())` + `BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`; `View.setSystemGestureExclusionRects` (≤200 dp of each vertical edge) under the steering thumb | none | S | Yes |
| D7 | **Orientation held during a race** | As A5 | `Activity.requestedOrientation = SCREEN_ORIENTATION_SENSOR_LANDSCAPE` / `UNSPECIFIED` via bridge | none | S | Yes |
| D8 | **Screen stays on** | As A6 | `FLAG_KEEP_SCREEN_ON` | none | S | Yes |
| D9 | **Marked as a game** | Game Dashboard (record, FPS, Do Not Disturb), OEM game boosters, Game Mode | Manifest `android:appCategory="game"`, `<meta-data android:name="android.game_mode_config">`; `GameManager.getGameMode()` (API 31) → quality | none | S | Partly |
| D10 | **High refresh rate** | 90/120 Hz on phones that have it (the renderer interpolates, so it shows) | Check whether WebView rAF already runs >60; if not, `Window.attributes.preferredDisplayModeId` / `Surface.setFrameRate` (**I**: whether WebView honours it) | none | S test | No (emulator refresh is host-bound) |
| D11 | **Save survives a new phone** | Reinstall or new phone restores trophies and bests | Auto Backup: on by default, 25 MB per app, includes `getFilesDir()` and `getDir()` folders, nightly when idle on Wi-Fi; test with `adb shell bmgr` (https://developer.android.com/identity/data/autobackup, **V**). Store the native-backed save as a file in `filesDir` and it is covered. Android 16 QPR2 adds `<cross-platform-transfer platform="ios">` for Android→iPhone moves (same doc, **V**) | none | S | Yes (`bmgr backupnow`/`restore` on emulator) |
| D12 | **Thermal awareness** | As A20 | `PowerManager.getThermalHeadroom()`, `addThermalStatusListener`; ADPF `PerformanceHintManager` (**I**) | none | S | No |
| D13 | **Own music over the game** | As A7 | Audio focus `AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK` / no focus for music; `AudioManager.isMusicActive()` | none | S | Partly |
| D14 | **Play Games Services v2** | Achievements, Time Trial leaderboards, cloud saves (Drive `drive.appdata`) on Android, ChromeOS, and Google Play Games on PC | PGS v2 SDK | **Play Console ($25)** | M | Partly (emulator with Play image + test account) |
| D15 | **Play Install Referrer / Instant** | — | Play Instant shut down Dec 2025 (earlier note) | — | — | — |
| D16 | **Widgets, shortcuts, notifications** | As A22–A24 | AppWidget, `ShortcutManager`, FCM | FCM needs Firebase project (free account) | M | Yes |
| D17 | **Clips** | As A18 | `MediaProjection` asks consent every session (Android 14+) — clumsy; Game Dashboard records for free once D9 is set | none | M | — |

Tablets and Chromebooks: resizable activity, keyboard and mouse reach the WebView as DOM events (**I**). Nothing extra.

### 1.4 Android TV / Google TV

**I** unless noted. Android TV devices ship Android System WebView, so the same APK can run with a `LEANBACK_LAUNCHER` intent, a 320×180 banner, and `<uses-feature android:name="android.software.leanback" android:required="false"/>` and `android.hardware.touchscreen required=false`.

| # | Idea | Player gets | Notes | Account | Effort | Mac-testable |
|---|---|---|---|---|---|---|
| G1 | Same APK on Android/Google TV | Couch split-screen for 4 on the TV with Bluetooth pads, plus online | Menus are already D-pad/gamepad driven; TV remote Back must map to the game's back (`onBackPressed` → bridge `key('back')`); racing needs a gamepad — a remote-only player can play with auto-accelerate (setting `autoGo` exists, `save.js` DEFAULTS) and D-pad steering, poorly | Distribution needs Play Console + TV quality review | M | Yes with an Android TV emulator image (not installed; RULES forbid `sdkmanager` installs without a brief) |
| G2 | Performance on TV SoCs | — | Cheap sticks (Mali-G31 class) likely need Low quality; real risk | — | — | No |

### 1.5 Windows (Electron)

| # | Idea | Player gets | API | Account | Effort | Mac-testable |
|---|---|---|---|---|---|---|
| W1 | Starts full screen, cursor hidden while racing, a Quit button in the menu | Feels like a PC game, not a browser tab | `BrowserWindow({fullscreen})`, bridge `quit()`, `setCursor`/CSS | none | S | Yes (Mac build of the same code) |
| W2 | Impulse-trigger rumble on Xbox pads | Triggers buzz on throttle/boost | `playEffect('trigger-rumble', {leftTrigger, rightTrigger})` — Chromium extension shipped for Xbox One-compatible pads on Windows 10+ (blink-dev intent; news reports say Chrome 126; current status **I**). Same code helps Chrome/Edge web players, so it is a **web** feature, not app-only | none | S | No (Windows + Xbox pad) |
| W3 | Keeps stepping when unfocused | An alt-tab during an online race does not stall the sim | `webPreferences.backgroundThrottling: false` | none | S | Yes |
| W4 | Room links open the app | As A10 | `app.setAsDefaultProtocolClient('<scheme>')` + `second-instance` event; the web page shows "Open in the app" when `/api/app` says installed (logic exists) | none | S | Yes |
| W5 | Discord Rich Presence with a "Join" button | Friends see "Racing on Mars Colony, lap 2/3" and can join the room | Local Discord IPC; buttons carry the room link | **free Discord developer app** (account) | S | Yes (Discord desktop on Mac) |
| W6 | DualSense lightbar / player LEDs / adaptive triggers on PC | As A3 | WebHID output reports in Electron (`session.setDevicePermissionHandler`), community-documented report format (**I**) | none | M | Partly (Mac + DualSense) |
| W7 | Clips | — | Xbox Game Bar records any full-screen app for free (Win+Alt+G) | none | 0 | — |
| W8 | Microsoft Store listing | Discovery, auto-updates | MSIX of the Electron app; free individual registration (report) | **Partner Center account** | S | — |

### 1.6 macOS

Decision 3 says Electron. Electron on Mac gives W1, W3, W4 and uncapped refresh (ProMotion 120 Hz, since Chromium's rAF follows the display — **I**), and rumble where Chromium supports the pad. Things only a Swift/WKWebView Mac target gets: Game Center (A11–A14), iCloud KVS (A15) shared with the iPhone and iPad saves, `GCController` haptics/lights/adaptive triggers, Universal Purchase with the iOS app, Mac App Store. WKWebView on macOS is also reported capped at 60 Hz (Tauri reports, earlier note), so it costs ProMotion smoothness. See Challenges.

Mac-only niceties for either shell: `LSApplicationCategoryType = public.app-category.racing-games` so macOS Game Mode engages in full screen (**I** for Electron), menu bar with Quit/Full Screen.

### 1.7 Linux / Steam Deck (Electron)

| # | Idea | Player gets | API | Account | Effort | Mac-testable |
|---|---|---|---|---|---|---|
| S1 | Deck-ready input and glyphs | Controller works at first launch, Xbox/Deck glyphs | Steam Input default config (gamepad template); game already shows pad glyphs by family (`menus.js:328`) | Steamworks ($100) to ship a config | M | No |
| S2 | Text entry | Typing a private-room name with the Deck | `ISteamUtils::ShowFloatingGamepadTextInput` via the binding; note the handle itself is a picker already (`online.js:448`), only the room name is free text | Steamworks | S | No |
| S3 | Achievements, Steam Cloud, Rich Presence + "Join Game" with room code in `connect` | As in the earlier note | steamworks.js or steamworks-ffi-node | Steamworks | S–M each | No |
| S4 | **Steam Timeline markers** | Steam's background recording shows "Lap 3", "Hit by Subpoena", "Won Mars Colony" on the timeline; players clip and share from Steam | `ISteamTimeline::SetTimelineTooltip`, `AddInstantaneousTimelineEvent`, `StartGamePhase`/`EndGamePhase`, `AddGamePhaseTag`, `SetTimelineGameMode` (https://partner.steamgames.com/doc/api/ISteamTimeline, **V**; must check the chosen JS binding exposes it) | Steamworks | S | No |
| S5 | Remote Play Together | Online couch play from a single copy: friends join the host's split-screen | Steam feature flag; game's 4-pad split-screen already does the work | Steamworks | ~0 code + testing | No |
| S6 | Gyro steering on Deck/DualSense | Tilt the controller to steer, flick to trick — the phone mechanics, on pads | `ISteamInput` motion data (Steam); `GCController.motion` (Apple); none in the Gamepad API | Steamworks for Steam path | M | Apple path partly (Mac + DualSense) |
| S7 | Deck performance profile | Stable 60 at 1280×800 | pick quality from the shell (`steamDeck` capability → medium), suspend/resume reconnect (exists online) | none | S | No |

### 1.8 Other platforms worth a line

| Platform | Verdict | Why |
|---|---|---|
| visionOS (as compatible iPad app) | Tick the box, test later | Zero code; simulator runtime not installed (**V**) |
| Mac via "Designed for iPad" | Tick the box if no Swift Mac target | Zero code; gives Game Center/iCloud to Mac App Store users |
| ChromeOS | Covered | The Android APK and the web PWA both run |
| Discord Activities | Tier 2 / later | Real audience (report: Krunker doubled), runs the same web client, but needs a Discord app, its Embedded App SDK, and the room server reachable through Discord's proxy origin; cookie identity behaves differently inside the proxied iframe (**I**) |
| Meta Quest, smart-TV browsers | Skip | The web game already runs where there is a browser; no store gain |
| Consoles (Xbox, PlayStation, Switch) | Skip | No JIT, no web view; a port (report) |

---

## 2. Cross-cutting findings that change what gets built

1. **Live-first means a web player who installs the app starts from zero.** **V** by construction: WKWebView's `WKWebsiteDataStore.default()` and Android WebView's storage are separate from Safari's and Chrome's, so the app sees no `billionaire-kart-v2` save, no ghosts, and no `bk_player` cookie → new handle, valuation reset to the starting figure. The PWA path avoided this on iOS 17.2+ because Home Screen web apps copy Safari's cookies (`docs/online-protocol.md`, HTTP section). A native app gets no such copy. Options: (a) a one-time "bring my progress" handoff modelled on the existing room-code handoff (`/api/handoff`): the browser posts its save and the server lets the app claim it, and optionally moves the player id; (b) on iOS, `ASWebAuthenticationSession` (non-ephemeral) runs in Safari's data store and could read Safari's localStorage and hand it back through a callback URL — (**I**) it shows a "wants to use … to Sign In" system alert, which is the wrong words for this; (c) Android Custom Tabs share Chrome's storage and could do the same via an App Link redirect (**I**). (a) is the clean one but touches player identity on the server; see Challenges.
2. **The share button is broken in the Android WebView without the bridge** (D1). This is the share card, the room invite, and the track link — the game's whole growth loop.
3. **Apple TV cannot be a shell.** No WebKit in the tvOS SDK (**V**). The Apple TV answer is AirPlay from iPhone/iPad/Mac (A17), or nothing.
4. **Game Center fits the game unusually well.** The game already has per-track, per-class Time Trial bests and a share-a-challenge loop (`challenge.js`). Game Center leaderboards → iOS 26 Games-app challenges are the same loop inside Apple's preinstalled app, and Activities' party codes "work with … any alternative multiplayer solution" — i.e. our room codes (**V**, Apple doc). Two conflicts to design around: the activity fallback URL appends `?a=<activity>&c=<partyCode>` and **`?c=` is already our challenge parameter** (`challenge.js:1-3`) → give the activity its own start URL path (e.g. `/gc/`), never `/`; and whether a 4-consonant room code passes `GKGameActivity.isValidPartyCode(_:)` is unknown (Apple's example is `"2345-CFGH"`) → test on device; if not, map codes.
5. **Leaderboards on store services are platform islands.** Game Center lists only Apple players, Play Games only Android, Steam only Steam. The Rich List (own server) stays the one cross-platform board. Store boards are a mirror for Time Trial only; never a second rating.
6. **Rumble is only missing on iOS/iPadOS (and maybe Android WebView).** Desktop shells inherit it from Chromium. Build A1 first, test D3 before writing Kotlin.
7. **Frame rate:** iOS app = 60 Hz forever (WKWebView), Android = test, Electron = native refresh. The game interpolates rendering (`session.js:250`), so where the host allows >60 the player sees it.
8. **Audio:** the game deliberately chose the `playback` session. The app can do strictly better with `.mixWithOthers` + the secondary-audio hint (A7): the player's own music wins, the game's sound effects remain. The web cannot see other apps' audio.

---

## 3. Ranking

### Tier 1 — build now (high value, no store account, mostly Mac-testable)

1. **Shell parity items** (not features, but players notice their absence): hide PWA install UI; camera permission for QR join; web-content crash reload (A21); edge-gesture deferral + immersive (A4, D6); orientation hold in races (A5, D7); keep-awake (A6, D8); Quit + full screen on desktop (W1); background throttling off (W3). All S. Mac-testable except Deck.
2. **Android share sheet** (D1). S. Without it the growth loop is broken on Android.
3. **Links open the app** (A10, D2, W4): AASA + assetlinks served by nginx for `/?room=`, `/s/*`, `/t/*`, `/?c=`; exclude `/admin*` and `/api/*`. S–M. Mac-testable with `simctl openurl` and `adb am start`.
4. **iOS/iPadOS controller rumble + player lights** (A1, A3). M. The single strongest "the app is better than Safari" item for couch play.
5. **Touch haptics on iPhone** (A2) and richer Android haptics (D5). S. Every phone race.
6. **Own music over the game** (A7, D13). S.
7. **Game Mode / game category flags** (A9, D9, Mac plist). Minutes.
8. **Game Center: Time Trial leaderboards → Games-app challenges, a short achievement list** (A11–A13). M. Owner's Apple account exists; local testing with Game Progress Manager; going live needs an App Store Connect app record (owner step).
9. **One save per player across Apple devices** (A15, main save only, best-of merge) and **Android Auto Backup** of the native save file (D11). M / S.
10. **Bring my progress from the browser** (§2.1), at least for the local save (no identity move). M. Every existing web player who installs meets this on first launch.

### Tier 1b — build now, but only provable on real devices

11. **Play on the TV** from iPhone/iPad (A17 = the Apple TV story). M. External-display scene is Mac-testable; AirPlay latency is not.
12. **SharePlay "Race together"** (A16). M. Two devices on FaceTime.
13. **Game Activities with party codes → rooms** (A14). M, after A11.
14. **Thermal / low-power quality step-down** (A20, D12) and the **Android high-refresh check** (D10). S each.
15. **Android controller rumble** (D3): test WebView first, native only if it fails. S/M.

### Tier 2 — prepare behind the bridge; needs a store or service account

| Item | Account |
|---|---|
| Steam: achievements, Cloud, Rich Presence + Join (room code), Timeline markers (S4), Remote Play Together (S5), Deck input config + floating keyboard (S1, S2) | Steamworks ($100) |
| Play Games Services v2: achievements, leaderboards, saved games (D14) | Play Console ($25) |
| Play App Signing cert in assetlinks; Android TV listing (G1) | Play Console |
| Microsoft Store MSIX (W8) | Partner Center (free individual) |
| Discord Rich Presence with Join (W5); Discord Activity | Discord developer app (free account) |
| Smart App Banner on the web (`<meta name="apple-itunes-app">`) and `related_applications` + `getInstalledRelatedApps()` so the site's "Get the app" points to the stores | App Store / Play listings |
| Gyro steering on controllers (S6) — Apple path needs no account; Steam path does | Steamworks for Deck |

Bridge capabilities to reserve now so Tier 2 is additive: `achievements.unlock(id)`, `leaderboard.submit(board, ms)`, `presence.set({state, details, roomCode})`, `presence.onJoin(roomCode)`, `timeline.event(kind, label)`, `cloud.get/put`, `textInput.request(...)`, `overlay.open(target)`. Each a no-op when the capability is absent.

### Later (no account needed, lower value or higher risk)

- Highlight clip "save the last 30 s" (A18): ReplayKit capture of WebGL unverified; encoding cost on phones during races. Desktop and Steam already have free system recording (W7, S4).
- DualSense adaptive triggers / lightbar on PC (W6) and Apple (`GCDualSenseAdaptiveTrigger`).
- Gyro steering on controllers (S6, Apple path).
- Android TV (G1) if TV-SoC performance holds.

### Skip, with reasons

| Skip | Reason |
|---|---|
| tvOS app (T2, T3) | No WebKit on tvOS (**V**); a renderer + UI port; AirPlay (A17) covers the TV |
| Widgets, Live Activities (A23) | A session-based racer has nothing worth glancing at; lobbies last seconds |
| Push notifications (A24) | No event a player would thank us for yet (no friends list, no async turns); revisit only if "your challenge was beaten" becomes a real server event |
| Home Screen quick actions / App Shortcuts / Siri (A22) | One tap saved on a title screen that is already one tap from a race; no evidence players use them for games |
| iMessage app / App Clip (A25) | The `/s/` link already unfurls as the card in Messages; the web game *is* the instant version; App Clip review risk for a web-view clip |
| Phone-as-controller for TV/desktop | Not app-only (a web feature over our own socket), adds 30–80 ms input latency to a racer |
| 120 Hz on iPhone | Not reachable in WKWebView; do not promise it |
| Native menus around a web race | Doubles the UI; earlier note path (2) |
| Play Instant | Shut down Dec 2025 |
| In-app purchases / tip jar | Out of scope for features; a business decision |

---

## Challenges to the working decisions

1. **Decision 3, Apple TV.** "Swift with WKWebView for Apple platforms" cannot include tvOS: the tvOS 27 SDK on this Mac has no `WebKit.framework`, and `BrowserEngineKit`'s engine APIs are `@available(tvOS, unavailable)` (**V**). Recommendation: drop a tvOS target; deliver "Apple TV" as AirPlay/external-display play from iPhone, iPad, and Mac (A17). A tvOS app is a port.
2. **Decision 3, macOS via Electron only.** Electron on Mac cannot use Game Center, iCloud KVS (shared saves with the player's iPhone/iPad), `GCController` haptics/lights, Universal Purchase, or the Mac App Store without native add-ons and App Store provisioning. A macOS destination of the same XcodeGen/Swift shell gets all of these for little code, at the cost of the 60 Hz WKWebView cap (earlier note, Tauri reports, **I** for 2026). Suggest: Electron for Windows, Linux/Deck, and the Steam Mac depot; keep the option of a Swift Mac target (or simply leave "Designed for iPad" on for Apple-silicon Macs) for App Store users. Decide when the Mac App Store matters.
3. **Decision 2, "no server authentication changes".** Live-first keeps cross-play, but it breaks continuity: every current web player who installs the app gets a fresh save and a fresh `bk_player` identity, so their Rich List valuation resets (§2.1). Moving the save needs only a small handoff route; moving the identity needs the server to re-issue the cookie for an existing player id on proof from the other browser. That is a (small) auth change. Recommend accepting it, scoped like the existing `/api/handoff` (one-time code, short expiry, same-device or typed code).
4. **Decision 2, "one save … in a native-backed store".** Fine for the main save. Ghosts are up to ~2 MB in total (estimate from `ghost.js`), which exceeds iCloud KVS's 1 MB (**V**); keep ghosts device-local (or CloudKit later) and sync only the main save. Any cloud merge must be best-of per record, not last-writer-wins, or a fresh device can wipe trophies.

---

## Open questions

1. Does a 4-letter consonant room code pass `GKGameActivity.isValidPartyCode(_:)`? (Apple's example: `"2345-CFGH"`.) Test on device before designing A14.
2. Does WKWebView on iOS 27 expose `navigator.share` with `files`, and the Screen Wake Lock API? If yes, A19 and A6 are free on iOS; the bridge versions are still needed on Android.
3. Does Android System WebView (2026) honour `vibrationActuator` for Bluetooth pads, and run rAF above 60 Hz on 120 Hz phones?
4. Does ReplayKit clip buffering capture WKWebView WebGL content?
5. AirPlay to Apple TV with a non-mirrored external scene: measured latency for a racer? Acceptable only if it is well under ~100 ms.
6. Is the owner willing to move a player's online identity from browser to app (Challenge 3), or only the local save?
7. Which Time Trial class(es) get Game Center leaderboards: all four (48 boards) or 150cc only (12)? 48 boards clutter the Games app.
8. Does Game Center work from a Developer-ID-signed (non-App-Store) Mac app? Relevant only if a Swift Mac target ships outside the Mac App Store.
9. Which Steam JS binding exposes `ISteamTimeline` and `ShowFloatingGamepadTextInput` (check before choosing).
10. Universal-link scope: claim only `/?room=`, `/s/*`, `/t/*`, `/?c=` (and the Game Center start path), or the whole site minus `/admin` and `/api`? Claiming `/` means any game link a player with the app taps opens the app, which is probably what they want.

## Risks

- **Pad index mapping (A1/A3/D3/D4):** native `GCController`/`InputDevice` order may not match the web Gamepad index; wrong mapping rumbles the wrong player's pad in 4-player split-screen. Match by connection order plus vendor/product, and expose a test in the controller screen.
- **Two observers of one controller:** WebKit's Gamepad API and a native `GCController` observer must coexist without one stealing input (earlier note gap); WebKit bug 269292 says Gamepad can fail if the WKWebView is not first responder at load.
- **iCloud merge:** a naive last-writer-wins on `billionaire-kart-v2` can erase trophies when a fresh device syncs first.
- **Universal links on the same origin the app loads:** navigation inside the app's own web view must not bounce to Safari or re-enter the app; claim paths carefully and exclude `/admin*` and `/api/*`.
- **Activity fallback URL collides with `?c=`** (challenge parameter) if pointed at `/`.
- **Game Mode, high refresh, thermal hints** are best-effort; some never engage (Apple forum reports in the earlier note). Do not build UI around them.
- **Store services skew features by platform** (Game Center challenges only for Apple players). Keep all gameplay and the Rich List identical across platforms; store features add, never gate.
- **App Review 4.2:** live-first loading of a website is the pattern reviewers reject most; the bundled fallback, Game Center, haptics, rumble, and links that open the app are the case for approval (earlier note). Live-first should not be visible as "a website" (no browser chrome, no install prompts, no "open in Safari").
- **Android TV performance** on cheap SoCs may make the game unplayable at any tier.
- **Account steps the owner must do** (not agents): App Store Connect app record (Game Center go-live, iCloud container, TestFlight), Steamworks, Play Console, Partner Center, Discord developer app.

## Sources used this session

- caniuse, Gamepad haptic feedback: https://caniuse.com/wf-gamepad-haptics
- Apple, NSUbiquitousKeyValueStore: https://developer.apple.com/documentation/foundation/nsubiquitouskeyvaluestore
- Apple, Creating activities for your game: https://developer.apple.com/documentation/gamekit/creating-activities-for-your-game
- Apple, Letting players join matches using party codes: https://developer.apple.com/documentation/gamekit/letting-players-join-matches-using-party-codes
- Android, Auto Backup: https://developer.android.com/identity/data/autobackup
- Steamworks, ISteamTimeline: https://partner.steamgames.com/doc/api/ISteamTimeline
- Chromium, trigger-rumble intent: https://groups.google.com/a/chromium.org/g/blink-dev/c/ncvmDRl0AzM ; MDN playEffect: https://developer.mozilla.org/en-US/docs/Web/API/GamepadHapticActuator/playEffect
- Android WebView Web Share absence (secondary): https://www.b4x.com/android/forum/threads/web-share-api-not-support-in-webview.149006 ; Capacitor discussion https://github-redirect.dependabot.com/ionic-team/capacitor/discussions/3213
- tvOS without web views: https://developer.apple.com/forums/thread/849373 ; https://medium.com/bpxl-craft/5c428a64a6dd
- Local: `xcrun simctl list runtimes`; `ls …/AppleTVOS.sdk/System/Library/Frameworks`; `…/BrowserEngineKit.framework/Modules/*.swiftinterface`
