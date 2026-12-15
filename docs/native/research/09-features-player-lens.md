# 09 — App-only features, seen from the player's evening

Author: research agent, 14 Dec 2026. Read-only on the repo. Worktree read: `/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps` (branch `claude/native-apps`).
Legend: **[V]** verified in code, SDK, or a fetched source this session. **[I]** inference or general platform knowledge not re-checked. Effort: S < 1 day, M 1–3 days, L 1–2 weeks, XL > 2 weeks. "Account" = needs a store or vendor account that does not exist yet (Play Console, Steamworks); "Apple" = needs only the existing Apple developer account / App Store Connect.

## 0. How the game is played today (the facts the walk-through rests on)

- [V] One save in `localStorage` key `billionaire-kart-v2` (settings, trophies, bests, stats), ghosts under separate keys `…:ghost:<track>:<cc>` (`src/core/save.js:2`, `:108-110`). Ghost JSON can be up to 4000 samples × 4 numbers (`src/core/ghost.js:6`), i.e. tens of KB each.
- [V] Online identity = HttpOnly `bk_player` cookie, 400 days (`docs/online-protocol.md`, HTTP table). Rich List valuation hangs off it. A web player's trophies and valuation live in that browser only.
- [V] Online is **one human per device**: `flow = { mode: 'online', players: 1 }` (`src/ui/online.js:324`, `:706`). No split-screen online.
- [V] Local split-screen: up to 4 pads (`src/core/input.js:187` caps at 4), shared keyboard for 2. A touch-only device cannot pick 2–4 players: "Connect controllers to race together on one screen." (`src/ui/menus.js:309-311`). No phones-as-controllers.
- [V] Rumble: Gamepad `vibrationActuator.playEffect('dual-rumble')` (`src/core/input.js:339`); phone buzz: `navigator.vibrate` (`src/ui/touch.js:14`, `input.js:349`). On iOS neither exists (WebKit bug 263022; no Vibration API) — iPhone/iPad players get no haptics or rumble at all today.
- [V] Races on touch need landscape; portrait pauses with "Turn your phone sideways" unless Options → Pause in portrait is off (`src/game/app.js:234-247`, `menus.js:470`). Landscape lock only works where `screen.orientation.lock` exists (Android fullscreen) (`app.js:244`).
- [V] Assists exist: Steering assist, Automatic accelerate, Tilt to steer, Flick to trick (`menus.js:646-647`, `input.js:353-420`).
- [V] Sound deliberately overrides the iPhone silent switch: `navigator.audioSession.type = 'playback'` or a looping silent `<audio>` (`src/audio/audio.js:117-131`). Audio suspends when hidden (`app.js:53`).
- [V] Race pauses when the page is hidden (`app.js:56`); Screen Wake Lock while racing (`app.js:304`).
- [V] Room links: `?room=CODE`; on iPhone a link always opens Safari, so a three-way handoff (cookie, localStorage, `POST /api/handoff` keyed by IP + coarse UA device) lets the Home Screen PWA claim the room (`src/ui/install.js:1-24`, `:53-104`; `server/src/BillionaireKart.Server/Web/RoomHandoff.cs:53-97`). Android PWA uses `launchQueue` (`app.js:66-73`).
- [V] Room card shows code + QR (`online.js:627-641`); join screen has a 20-letter on-screen keypad and a QR scanner via `getUserMedia` + jsQR worker (`online.js:470-560`) — already TV/controller-friendly. The private-room name is a real `<input type=text>` (`online.js:568`) — needs an on-screen keyboard on Deck/TV.
- [V] Share: `/s/<id>` link whose preview is a 1200×630 poster card; opening it is a challenge (same track, cc, target time) (`src/ui/share.js:1-12`, `:223-246`; `src/ui/challenge.js`). The challenge carries a time, not the ghost.
- [V] Server holds a disconnected member's seat 120 s (`SeatHoldSeconds`), hands their kart to an AI owner after 2 s silence; a client more than 2 s behind fast-forwards (protocol "Clock", "Race").
- [V] Total publishable payload ≈ 32 MB (assets 25 MB, of which audio 13 MB; vendor 3.4 MB; src 3 MB) — `du` this session. Bundling is cheap.

## 1. Challenges to the working decisions

1. **Apple TV cannot run decision 3 (Swift + WKWebView).** [V] The tvOS 27 SDK in this Xcode has no `WebKit.framework` (checked `AppleTVOS.sdk/System/Library/Frameworks`: present are `GameController`, `GameKit`, `GroupActivities`, `CoreHaptics`, `ReplayKit`, `JavaScriptCore` — JSC has no DOM, no canvas, no WebGL). Historical confirmation: [Apple TV: A World Without WebKit](https://medium.com/bpxl-craft/apple-tv-a-world-without-webkit-5c428a64a6dd); [Apple forum 705776](https://developer.apple.com/forums/thread/705776); the only workaround uses private `UIWebView` and is rejected ([FakeWebKit](https://github.com/undeaDD/FakeWebKit)). So "Apple TV app" means either a native rewrite (excluded by decision 1) or **putting the game on the TV from an iPhone/iPad/Mac** (AirPlay / USB-C HDMI external-display scene, see §2.5). Recommend dropping a tvOS target and saying so to the owner.
2. **Live-first + a native bridge on iOS collides with App Review text.** [V] Guideline 2.5.2: apps "may not download, install, or execute code which introduces or changes features or functionality of the app". 4.7 allows "HTML5 and JavaScript mini apps and mini games" not embedded in the binary, but 4.7.2: "Your app may not extend or expose native platform APIs or technologies to the software without prior permission from Apple." ([App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)). A shell that loads remote JS and exposes Game Center / haptics / ReplayKit to it is exactly what 4.7.2 names. The earlier repo report reached the same conclusion ("rule out an app that loads the live website", `reports/Native app and Steam port feasibility.md` §"The game already runs…"). Two three.js games approved were bundled. Mitigations, best first: (a) on iOS, run the **bundled** copy by default and use the live origin only for `/api`, `/ws`, `/s/` over HTTPS (needs the server to accept the app's origin — decision 2 tries to avoid this); (b) keep live-first but expose only the bridge to pages whose build SHA matches the shipped build (weak argument to a reviewer); (c) ask Apple (4.7.2 "prior permission"). This is the highest-impact risk to every iOS feature below. Android and Steam have no equivalent rule [I].
3. **One save across bundled and live is not enough: the player's *existing* web save and cookie do not reach the app.** [V/I] A native WKWebView / Android WebView has its own cookie jar and storage, separate from Safari/Chrome [I, general platform knowledge]; the iOS 17.2 cookie copy applies only to Add-to-Home-Screen (`install.js:10-11`). A web player who installs the app sees no trophies, no records, and a new Rich List handle with zero valuation. Needs a "bring my progress" transfer (§2.7, rank 3). Decision 2 should name it.
4. **Live-first must fail fast on a commute.** [I] Loading the live page on a train in a tunnel can hang for the OS's network timeout (tens of seconds) before the bundled fallback. The shell needs a hard budget (≈2–3 s to first byte, or `NWPathMonitor` / `ConnectivityManager` says offline → bundled at once) and must never switch origin mid-session. Also, on iOS service workers only run in WKWebView with App-Bound Domains (`WKAppBoundDomains`) [I], so live-first on cellular may re-download media the bundle already has.
5. **The existing deferred room handoff will not match on Android.** [V code / I UA] `DeviceOf` keys Android as `Android <ver> <model>` from the UA (`RoomHandoff.cs:74-86`, regex `:95-96`). Chrome sends the reduced UA (`Android 10; K`) while Android WebView sends the real version and model [I], so a link opened in Chrome cannot be claimed by the app by device key. On Android use App Links (installed) and the Play Install Referrer (fresh install) instead. On iOS the key should still match if WKWebView's UA carries the same `iPhone OS x_y` as Safari — verify on iOS 26/27, where Safari froze its OS token [I].

## 2. The evenings

Each row: what changes for the player · platforms · how (API) · effort · account.

### 2.1 Couch night: four friends, one TV, mixed controllers and phones

Today: two pads + a keyboard can do 3–4 players; anyone with only a phone watches. Controllers all look alike; nobody knows who is P3. On an iPad/iPhone driving the TV, pads never rumble.

| # | Friction or delight | Platforms | How | Effort | Account |
|---|---|---|---|---|---|
| C1 | **Phones as controllers.** Two friends with no pad open the app (or the web page), see "Living room" and tap Join; their phone becomes a pad with steering, pedal, item, and buzz on hits. Fills the 4 seats with any mix. | Host: Electron (PC/Mac/Deck), Android TV, iPad/iPhone on a TV. Controllers: iOS/Android apps (and web, without haptics or discovery). | Host advertises on Wi-Fi: Electron `bonjour-service`/mDNS + a local WebSocket (Node `ws`) or WebRTC DataChannel; iOS `NWListener`/`NWBrowser` (Bonjour, needs `NSLocalNetworkUsageDescription` + `NSBonjourServices`); Android `NsdManager`. Web fallback: pair through the existing server (room-like 4-letter code) with WebRTC for the inputs. Game side: a new input device kind `remote0..3` feeding `Input.states` like `_pad()`; the controller page reuses `TouchControls`. | L (2 wks incl. latency tuning) | none |
| C2 | **Each pad glows its player's colour and shows its number.** P1 red, P2 blue… matches the split-screen frame colours (`PLAYER_COLORS`). | iOS/iPadOS/macOS shells; Steam (Steam Input) | `GCController.playerIndex`, `GCController.light` (`GCDeviceLight`, DualSense/DualShock); Steam `ISteamInput::SetLEDColor`. Electron outside Steam: none practical (WebHID output reports per model) — skip. | S–M | none / Steam: Account |
| C3 | **Rumble on iPhone/iPad-hosted couch games.** | iOS/iPadOS | `GCController.haptics.createEngine(withLocality:)` → `CHHapticEngine` per pad, mapped from the web pad index (match by connect order + `vendorName`). Bridge: `rumble(player, strong, weak, ms)` replacing `vibrationActuator` when present. | M | none |
| C4 | **DualSense triggers push back** (stiff throttle off-road, a click on each mini-turbo tier). | iOS/macOS (GameController), Steam (Steam Input trigger effects) | `GCDualSenseAdaptiveTrigger.setModeFeedbackWithStartPosition…`; Steam Input `SetDualSenseTriggerEffect`. | M | none / Account |
| C5 | Controller **Home/Guide button** opens a pause, not the OS. | iOS/macOS | `GCControllerButtonInput` for `buttonHome` + `GCController.shouldMonitorBackgroundEvents`/`GCEventInteraction`… [I: exact iOS 26 behaviour of Home opening the Games overlay unverified] | S | none |
| C6 | No browser chrome stealing shared-keyboard keys (`/` quick-find in Firefox, Ctrl/Cmd combos, F11 banners), true fullscreen with no "Press Esc to exit" toast. | Electron | `BrowserWindow({fullscreen:true})`, `before-input-event` to swallow accelerators. | S | none |
| C7 | Online couch for friends far away: they appear as local pads in this split-screen. | Steam | Remote Play Together (flag in Steamworks; [Steam Remote Play docs](https://partner.steamgames.com/doc/features/remoteplay)). Needs C-pad testing with Steam Input duplicates (earlier report). | S code, M testing | Account |

### 2.2 One person, phone, commute: one hand, no sound, patchy signal

Today on iPhone: no vibration at all, so with the sound off the race is silent and numb; home-indicator and edge swipes fight the thumbs; on Android the back gesture eats left-thumb steering near the edge; tilting the phone rotates the menus; the page reloads over a dead connection.

| # | Friction or delight | Platforms | How | Effort | Account |
|---|---|---|---|---|---|
| P1 | **Feel the race with the sound off.** Distinct haptics for: countdown ticks and GO, rocket-start window, drift tier up (blue/orange/purple = rising sharpness), boost release, item roulette landing, hit taken, coin, lap, final lap, finish place. | iOS (Core Haptics, the web has nothing); Android (richer than `navigator.vibrate`) | iOS `CHHapticEngine` with AHAP-style patterns, `UIImpactFeedbackGenerator` fallback; Android `VibrationEffect.Composition` primitives (`PRIMITIVE_TICK`, `CLICK`, `THUD`, API 30+), `Vibrator.areAllPrimitivesSupported`. Bridge: `haptic(kind, intensity)` named events, not raw patterns, so each OS tunes its own. Game side hooks already exist where `buzz()`/`rumble()` are called. | M (incl. tuning on devices) | none |
| P2 | **Thumbs can't throw you out of a race.** Edge swipes need a second swipe during a race; home bar fades. | iOS; Android | iOS `preferredScreenEdgesDeferringSystemGestures = .all`, `prefersHomeIndicatorAutoHidden` on the hosting VC, toggled by the bridge per race. Android immersive sticky (`WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`) + `View.setSystemGestureExclusionRects` (200 dp cap lifted while sticky-immersive: [Android gesture nav](https://developer.android.com/guide/navigation/gesturenav)). | S | none |
| P3 | **Sideways stays sideways** during a race even lying on a bed; menus still turn. | iOS (web cannot lock); Android (already partly) | `UIWindowScene.requestGeometryUpdate(.iOS(interfaceOrientations: .landscape))` + `supportedInterfaceOrientations`; Android `setRequestedOrientation(SENSOR_LANDSCAPE)`. Bridge `orientation('race'|'any')`. | S | none |
| P4 | **Pause the instant attention leaves** (notification shade, Control Center, an incoming call banner) — the web only learns on full hide. | iOS, Android | `UIApplication.willResignActiveNotification` / `sceneWillResignActive`; Android `onPause`/`onWindowFocusChanged(false)`; bridge event `lifecycle: inactive`. Online: just shows the pause panel (race cannot stop). | S | none |
| P5 | **Respect the silent switch, or keep my podcast** — option "Game sound: always / follow silent switch / keep my music". | iOS | `AVAudioSession` `.ambient` (+ `.mixWithOthers`) vs `.playback`. [I] Safari's `navigator.audioSession.type='ambient'` exists, so this is not strictly app-only; the app makes it reliable and lets music from another app keep playing with game SFX on top. | S | none |
| P6 | **Opens instantly with no signal; online button says why it's off.** | all | Bundled boot with a hard live-load budget (§1.4); `NWPathMonitor` / `ConnectivityManager.NetworkCallback` → bridge `network: online|offline|expensive` so the hub shows "No connection" before trying and live media is not fetched on `expensive`/`constrained` paths. | S–M | none |
| P7 | **Battery/heat:** game drops a quality tier before the phone throttles. | iOS, Android | `ProcessInfo.thermalState` + `.thermalStateDidChangeNotification`, `isLowPowerModeEnabled`; Android `PowerManager.getThermalHeadroom()`/`addThermalStatusListener`. Feeds the existing `gfx.onStruggle` path (`app.js:35`). | S | none |
| P8 | One-hand portrait racing (Mario Kart Tour launched portrait-only for one-handed play, swipe-to-steer, no accelerate button: [MacRumors](https://www.macrumors.com/2020/07/20/mario-kart-tour-landscape/), [Mario Wiki](https://mariowiki.com/Mario_Kart_Tour)). | all incl. web | Game feature, not app-only: portrait camera + one-thumb scheme using existing autoGo + smartSteer. Listed because it is the commute's biggest friction. | L | none |

### 2.3 Friends in different cities tonight: phones, a Steam Deck, a PC, the web

Cross-play itself works today (one protocol, one server). The friction is getting everyone into room BCDF: the link opens a browser on every platform; the Deck player has to type a code with a controller; the PC app player gets a browser tab, not the app.

| # | Friction or delight | Platforms | How | Effort | Account |
|---|---|---|---|---|---|
| F1 | **Room links open the app, in the room.** | iOS, Android, macOS/Windows/Linux | iOS Universal Links (`applinks` in `apple-app-site-association` on the game origin, `components` matching `/` with `?room=`, `/s/*`, `/t/*`, excluding `/api/*`, `/admin/*`); Android App Links (`autoVerify` intent filter + `/.well-known/assetlinks.json`; query matching needs API 35 dynamic app links, else claim the whole path) [I]; desktop: web page offers "Open in the app" via a custom scheme registered with Electron `app.setAsDefaultProtocolClient` (link stays https so the web player is unaffected). | M | none (AASA/assetlinks are files on our server) |
| F2 | **Steam friends see "Join Game".** Deck player presses Join on the friends list and lands in BCDF. | Steam | `ISteamFriends::SetRichPresence("connect", "+room BCDF")`, `steam_display` for "Racing in Mars Colony, lap 2"; join arrives as launch arg or `GameRichPresenceJoinRequested_t` ([ISteamFriends](https://partner.steamgames.com/doc/api/ISteamFriends)). No Steam networking. | M | Account |
| F3 | **Game Center party code = our room code.** "Join my race" from the Games app / Messages on iPhone, iPad, Mac. | iOS 26+, macOS 26+ | `GKGameActivity.start(definition:partyCode:)`, `partyURL`, `validPartyCodeAlphabet`, `isValidPartyCode` ([GKGameActivity](https://developer.apple.com/documentation/gamekit/gkgameactivity)). Activity definition in App Store Connect. Must check that our 20 consonants fit `validPartyCodeAlphabet` [unverified]. Our server stays the match host; GameKit only routes people. | M–L | Apple |
| F4 | **Tell me when my friend's room opens / I'm being waited for.** | iOS, Android | APNs token auth (.p8) sent straight from the .NET server (no vendor); Android FCM needs a Firebase project [I]. Requires a "friends" concept we do not have; cheapest version: the host's phone gets "3 of 5 are in. Racing in 0:20" — see F5. | L | Apple / Google (Firebase) |
| F5 | **Leave to send the link without losing the lobby.** Host switches to Messages; a Live Activity shows the room code and who has joined, tap to return. | iOS | ActivityKit Live Activity updated by APNs push (`pushType: .token`) from the server on each `room` change. Server stays authoritative. | L | Apple |
| F6 | **SharePlay: already on FaceTime → "Race together"** puts everyone on the call in one room. | iOS, iPadOS, macOS, tvOS(no game) | `GroupActivities` (`GroupActivity` + `GroupSession`, message the room code over `GroupSessionMessenger`). | M–L | none |
| F7 | Typing a name on a Deck/TV. | Steam Deck, Android TV | Steam `ISteamUtils::ShowFloatingGamepadTextInput` when the name field takes focus (Deck Verified requires an on-screen keyboard: [Steam Deck recommendations](https://partner.steamgames.com/doc/steamdeck/recommendations)); Android TV IME already appears for WebView inputs [I]. | S | Account (Deck) |
| F8 | Online race survives alt-tab on PC: Chrome stops `requestAnimationFrame` in a hidden tab, the device falls >2 s behind and fast-forwards. | Electron | `webPreferences.backgroundThrottling: false`. | S | none |

### 2.4 Family iPad with a controller propped on a table

| # | Friction or delight | Platforms | How | Effort | Account |
|---|---|---|---|---|---|
| I1 | **Rumble** (C3) and **player lights** (C2). | iPadOS | GameController + Core Haptics | M | none |
| I2 | **Game Mode**: lower controller latency, CPU/GPU priority — Apple: Game Mode "doubles the Bluetooth sampling rate" ([Apple Support 105118](https://support.apple.com/105118)). | iOS/iPadOS 18+, macOS 14+ | `GCSupportsGameMode`/`LSSupportsGameMode` + `LSApplicationCategoryType = public.app-category.racing-games`. [I] Whether it prioritises WKWebView's separate WebContent/GPU processes is unknown. | S | none |
| I3 | No address bar, no tab gestures, no accidental back-swipe while a kid holds the pad; stays awake. | iPadOS | Shell + P2/P4. | S | none |
| I4 | **Plug into the TV with USB-C** and the race fills the TV at its own resolution (not mirrored with bars); the iPad screen shows standings or the touch pedal. | iPadOS | External display scene: `UIWindowSceneSessionRoleExternalDisplayNonInteractive` (or extended display windows), move the game WKWebView to the external window, show a status page on the iPad [I: WebGL at full rate in a second scene unverified, earlier note gap]. | L | none |
| I5 | Kids safety by construction: no free text in public rooms already (`online-protocol.md` "name"); app age rating handles the rest. | all | none | — | — |

### 2.5 Apple TV or Android TV in the living room

| # | Friction or delight | Platforms | How | Effort | Account |
|---|---|---|---|---|---|
| T1 | **Apple TV: no native app possible with a web view** (§1.1). Best substitute: iPhone/iPad/Mac **AirPlay** to the Apple TV using the same external-display scene as I4, phones as pads (C1). [I] AirPlay screen-mirroring latency is noticeable for racing; measure before promising. | iOS/iPadOS/macOS → Apple TV | `AVRoutePickerView` (picks media routes only, earlier note), external display scene. | L | none |
| T2 | **Android TV / Google TV app**: launcher tile, D-pad menus (menus are already spatial-focus and gamepad-driven; join keypad and QR card exist). | Android TV | `<uses-feature android:name="android.software.leanback" android:required="false"/>`, `android.hardware.touchscreen required=false`, `android.hardware.gamepad` declared, `LEANBACK_LAUNCHER` intent, 320×180 banner. Remote keys reach WebView as arrow/Enter `keydown` [I]. Performance on TV SoCs (Google TV Streamer class) unmeasured; quality auto-drop exists. | M | Account to publish |
| T3 | Remote-only play mode (no pad): D-pad steers, OK = item, auto-accelerate + steering assist. | Android TV (and Siri Remote if ever native) | Game-side input mapping; bridge only reports "remote, no gamepad". | M | none |
| T4 | Mac mini / PC on the TV: Electron in fullscreen + Steam Big Picture already covers this. | Electron/Steam | — | — | — |

### 2.6 Steam Deck on a plane, no network

| # | Friction or delight | Platforms | How | Effort | Account |
|---|---|---|---|---|---|
| D1 | **Everything single-player works offline from launch** (bundled; live-load budget §1.4). Online button hidden with a reason. | Electron/Deck | bundled folder from `tools/build-site.mjs`; `net.isOnline()` + bridge `network`. | S | none |
| D2 | **Sleep mid-race, wake, carry on**: the race is paused, not wrecked by a 3-hour `dt`. | Electron/Deck | `powerMonitor.on('suspend'|'resume')` → bridge `lifecycle`; the loop already clamps `dt` (`app.js:93`). Online: reconnect is existing `Conn` behaviour. | S | none |
| D3 | **Records and trophies follow me** Deck → PC (Steam Cloud) and land when I'm back online. | Steam | Mirror the save JSON (and ghosts) to a file in `app.getPath('userData')`, Steam Auto-Cloud on that path [I]. Must be the same native-backed store decision 2 needs anyway. | S–M | Account |
| D4 | Battery: 30/40 fps cap option. | Deck | Deck's own frame limiter does it; game option optional. | — | — |
| D5 | Controller glyphs right: Deck pad under Steam Input reports as an Xbox-style pad, so `padFamily` shows A/B/X/Y [I]; verify. | Deck | test | S | none |
| D6 | Achievements unlock offline and sync later. | Steam | `ISteamUserStats` achievements via steamworks binding; Steam queues offline [I]. | M | Account |

### 2.7 A room link in a group chat: with the app, and without

| # | Friction or delight | Platforms | How | Effort | Account |
|---|---|---|---|---|---|
| L1 | **Has the app:** tap → app opens in the room (F1). Today's handoff screens ("Open the app", "I already have the app", `install.js:240-260`) become unnecessary in the shells and should not show there. | iOS, Android, desktop | F1; bridge `capabilities.deepLinks` tells the web side not to show the sheet. | (F1) | none |
| L2 | **No app:** the web game plays the room right now (keep this — it is the instant path; Play Instant is gone: [Android Authority](https://androidauthority.com/google-killing-android-instant-apps-3567211)). The get-the-app sheet points to the store instead of Add to Home Screen. | iOS Safari, Android Chrome | iOS Smart App Banner `<meta name="apple-itunes-app" content="app-id=…, app-argument=…?room=BCDF">`; Android Play URL with `&referrer=room%3DBCDF`. | S | Apple / Account |
| L3 | **Installs from the link and still lands in the room** (deferred deep link). | iOS, Android | iOS: existing `/api/handoff` device key may already match WKWebView (verify UA, §1.5). Android: Play Install Referrer API (`InstallReferrerClient`) carries `room=` through the store. | S / M | – / Account |
| L4 | **Bring my progress** from the browser into the app (trophies, records, ghosts, Rich List player). Without it the first app launch looks like a wipe. | all shells ↔ web | Server-side transfer code, like the room handoff: web "Move my progress" shows a 4-letter code + QR; app scans/types it; server passes the save blob and re-issues `bk_player` for the same player id. Also serves Deck ↔ phone. | M | none |

### 2.8 Showing off a win afterwards

Today: a poster link (`/s/<id>`), preview = challenge; opening it races the same track against a time.

| # | Friction or delight | Platforms | How | Effort | Account |
|---|---|---|---|---|---|
| S1 | **"Save the last 15 seconds"** on the results screen: the actual photo-finish as a video, to Photos or the share sheet. | iOS/iPadOS | ReplayKit rolling clips: `RPScreenRecorder.startClipBuffering`, `exportClip(to:duration:)` (max 15 s, iOS 15+; [WWDC21 10101](https://developer.apple.com/videos/play/wwdc2021/10101/), [exportClip](https://developer.apple.com/documentation/replaykit/rpscreenrecorder/exportclip(to:duration:completionhandler:))). Permission prompt on first start. [I] Must confirm WKWebView's GPU-process content is captured. | M | none |
| S2 | **Steam remembers the moment**: timeline markers on finish, big hits, last-lap overtakes, so Steam's game recording can clip them. | Steam | `ISteamTimeline::SetTimelineGameMode`, `AddTimelineEvent` (clip priority Featured) ([Timeline](https://partner.steamgames.com/doc/features/timeline)); needs the Steam overlay enabled — the fragile part in Electron. | M | Account |
| S3 | Android clip: system recording needs a MediaProjection consent each time [I]; use the web route (`canvas.captureStream()` + `MediaRecorder` ring buffer) on every platform as the fallback — not app-only. | Android, web | MediaRecorder | L | none |
| S4 | **Share card + link together** to Photos/Messages (the web shares only the URL so it unfurls, `share.js:226-227`). | iOS, Android | `UIActivityViewController` with URL + image item; Android `Intent.ACTION_SEND` with `EXTRA_STREAM` + text. | S | none |
| S5 | **Friends get beaten-score nudges for free**: per-track Time Trial leaderboards → Games-app Challenges; cup trophies → achievements. | iOS/macOS; Android; Steam | GameKit `GKLeaderboard.submitScore`, `GKAchievement.report`; Play Games Services v2 (needs Play Console); Steam leaderboards/achievements. Score = time in ms at a cc ("lower is better"). | M each | Apple / Account / Account |
| S6 | **Race my actual ghost**, not just my time, from the share link — all platforms incl. web; increases cross-play pull. | all | Upload the ghost JSON with the share (`share.js:199-217`) and load it in `challenge.js`. Not app-only. | M | none |

## 3. How well-liked games handle these moments (web research)

- Phones as controllers, code or QR to join, big buttons and gyro to make up for no tactile feedback; latency complaints, better on Android than iPhone per press coverage — AirConsole ([GameDeveloper](https://www.gamedeveloper.com/design/airconsole-using-smartphones-as-controllers), [TechCrunch](https://techcrunch.com/2015/10/23/airconsole/amp/), [developer notes](https://developers.airconsole.com/smartphones-as-controllers)). Lesson: a phone controller must buzz (P1 haptics) and should go over the LAN, not the internet.
- Mobile kart racing designed for one hand: portrait at launch, swipe steering, auto-accelerate, Smart Steering, gyro option; landscape added a year later ([MacRumors](https://www.macrumors.com/2020/07/20/mario-kart-tour-landscape/), [Mario Wiki](https://mariowiki.com/Mario_Kart_Tour), [Kotaku on assists](https://kotaku.com/mario-kart-world-smart-steering-auto-acceleration-work-1851784842)).
- Steam: Remote Play Together turns local split-screen into online play with one copy ([Steamworks Remote Play](https://partner.steamgames.com/doc/features/remoteplay)); Timeline/Game Recording markers ([Timeline](https://partner.steamgames.com/doc/features/timeline), [ISteamTimeline](https://partner.steamgames.com/doc/api/ISteamTimeline)).
- Apple: Games app challenges built on leaderboards; activities and party codes deep-link into matches ([Apple Newsroom](https://www.apple.com/newsroom/2025/06/introducing-the-apple-games-app-a-personalized-home-for-games/), [GKGameActivity](https://developer.apple.com/documentation/gamekit/gkgameactivity), [party codes](https://developer.apple.com/documentation/gamekit/letting-players-join-matches-using-party-codes)); forum reports of iOS 26 activity handler bugs ([forum 797876](https://developer.apple.com/forums/thread/797876)).
- Prior research for the native-feature API landscape: `/Users/roger/Repos/Billionaire-Kart/research_notes/Native app and Steam port feasibility/native_features_and_middle_paths.md`.

## 4. Ranked top 15 (player value per effort, all platforms)

1. **P1 Haptics on phones** (iOS Core Haptics, Android Composition) — every touch race, every evening; the web has none on iPhone. M, no account.
2. **F1 + L1 Room/share links open the app in the room** (Universal Links, App Links, desktop scheme). M, no account.
3. **L4 Bring my progress** (transfer code; also Deck ↔ phone). Without it the app launch reads as data loss. M, no account.
4. **P2 + P3 + P4 Thumbs can't leave the race** (deferred edge gestures, home bar, immersive, landscape lock, pause on resign-active). S together, no account.
5. **C3 Controller rumble on iPhone/iPad/Mac** via GameController. M, no account.
6. **P6/D1/D2 Instant offline boot with a hard live budget, network state, sleep/wake** — the commute and the plane. S–M, no account.
7. **C1 Phones as controllers on the Wi-Fi** (host: Electron, Android TV, iPad-on-TV). Unlocks the four-friend couch with two pads. L, no account.
8. **C2 Pad lights in player colours + player number.** S–M, no account (Steam variant needs Steamworks).
9. **S5 Game Center leaderboards/achievements → Games-app challenges** (Apple account exists). M.
10. **F2 + D3 + D6 Steam Join Game, Cloud, achievements** — prepare now, ship when Steamworks exists. M, Account.
11. **S1 Save the last 15 seconds** (ReplayKit). M, no account; verify capture.
12. **I2 Game Mode + P5 audio session choice** — minutes of plist and a setting. S.
13. **I4/T1 Game on the TV from an iPad/iPhone** (external-display scene), the only Apple TV story. L, uncertain.
14. **T2 Android TV build** (leanback, banner, D-pad). M; publish needs Play Console.
15. **F3 Game Center party codes mapped to room codes** (+ F6 SharePlay as a stretch). M–L, Apple.

Not app-only but surfaced by the walk-through and worth doing for everyone: S6 ghost in share links; "rooms on your network" in the online hub (server sees same public IP); one-hand portrait mode (P8); C7 testing.

## 5. Sounds good, skip

- **Native tvOS app** — no WebKit on tvOS (§1.1); would be the rewrite decision 1 rejects.
- **Voice or text chat** — moderation, report and block duties (4.7.1), mic permissions; friends already use Discord/FaceTime. The game's no-free-text design is an asset.
- **Home Screen widgets, App Intents/Siri, Spotlight** — a session game; nobody checks a kart widget. Earlier research agrees.
- **iMessage app extension / sticker pack** — the `/s/` poster unfurl already does the job in every chat app.
- **Push friend invites with a friends list** (F4 full version) — needs accounts and a social graph the game deliberately lacks; share links + Steam/Game Center invites cover it.
- **App Clip** — web-view App Clip review outcome unknown; the website already is the instant version.
- **120 Hz** — WKWebView capped at 60 fps (WebKit bug 294338, earlier note); do not promise it.
- **Discord Rich Presence** — needs a Discord developer application (an account) and adds a second presence system next to Steam's; revisit only if players ask.
- **Steam Workshop tracks** — weeks of work plus moderation for a feature nobody has asked for.
- **WebHID light bars in Electron outside Steam** — per-controller report formats for a cosmetic.
- **Native Android rumble before testing** — Android WebView may already pass `vibrationActuator` through; test first.

## Open questions

1. Will the owner accept no Apple TV app, with AirPlay/USB-C from iPad/iPhone/Mac as the living-room answer?
2. iOS: bundled-by-default (App Review safe) vs live-first (cross-play by construction)? If live-first, is asking Apple under 4.7.2 acceptable, or should the bridge refuse to run on pages that do not match the shipped build?
3. Does WKWebView on iOS 27 send the same `iPhone OS x_y` token as Safari 26/27 (decides whether `/api/handoff` works for deferred links)?
4. Do our 20 room-code consonants fit `GKGameActivity.validPartyCodeAlphabet`, and can a party code route to a non-GKMatch server?
5. Does ReplayKit clip buffering capture WebGL drawn in a WKWebView?
6. Phones-as-controllers latency budget over LAN WebSocket vs WebRTC on a busy home Wi-Fi: is ~30–60 ms acceptable for steering? (Measure only when a brief asks.)
7. Is the game OK to ask for Local Network permission on iOS (C1) — a system prompt at first discovery?
8. Should "Game sound: follow silent switch" become the iOS app default, reversing the web's deliberate `playback` choice (`audio.js:117-125`)?

## Risks

- **App Review (iOS):** 2.5.2 + 4.7.2 against live-loaded code with native bridges (§1.2); 4.2 if the reviewer sees a website. Every iOS feature above is exposed to this.
- **Identity split:** native web views do not share cookies/storage with the browsers; without L4 the first app launch loses trophies and Rich List standing — likely the top review complaint.
- **Android deferred link via `/api/handoff` will silently fail** (UA mismatch, §1.5); do not rely on it.
- **Steam overlay in Electron** is fragile; Timeline (S2) depends on it.
- **Steam Input can duplicate a pad** and steal a split-screen seat (earlier report); test four pads with Steam Input on and off before C7/Deck Verified.
- **AirPlay latency** may make T1 unpleasant for racing; USB-C (I4) is the safer path.
- **Android TV GPU performance** unmeasured; a TV listing that stutters is worse than none.
- **Haptics overload:** too many buzzes numb the player and drain battery; ship few, named events, with an Options switch that describes the real device ("Vibration" on phones, "Rumble" for pads).
- **Wording:** every new label (e.g. "Save the last 15 seconds", "Move my progress", "Living room") is a proposal, not approved copy; the owner reviews player-facing strings.
