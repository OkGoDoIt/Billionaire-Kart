# 05 — Native Apple features worth bridging (iPhone, iPad, and what it means for Apple TV)

Scope: what a hand-written Swift + WKWebView shell can add for a party kart racer, with exact APIs, entitlements,
account needs, simulator testability, Swift size, and bridge commands/events. Written 14 Dec 2026 against the
worktree `/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps` (branch `claude/native-apps`).
READ-ONLY research; nothing in the repo was changed.

Legend: **[V]** verified this session (Apple doc JSON, WebKit source, or the repo); **[S]** from a cited secondary
source (forum, article); **[I]** my inference / general platform knowledge, not re-verified.

Apple doc pages were read through the JSON endpoint `https://developer.apple.com/tutorials/data/documentation/<path>.json`
(the HTML pages are JS-rendered). Raw copies are in `/private/tmp/claude-501/s/885284667265/scratchpad/native/out/appledocs/`.

---

## 0. Headline findings (read these first)

1. **Apple TV cannot run the shell.** tvOS has no WebKit / WKWebView, unchanged since 2015; no 2026 change found.
   [S] https://medium.com/bpxl-craft/apple-tv-a-world-without-webkit-5c428a64a6dd ,
   https://developer.apple.com/forums/thread/849373 , https://developer.apple.com/forums/thread/705776 .
   Under decisions 1 and 3 a tvOS app is impossible. The realistic "Apple TV" story is the iPhone/iPad app putting
   the game on the TV over AirPlay (section 9). See "Challenges".
2. **iOS WebKit still has no gamepad rumble, and it is a compile-time platform switch, not a bug.**
   `defaultGamepadVibrationActuatorEnabled()` returns true only under `HAVE(WIDE_GAMECONTROLLER_SUPPORT)`, which is
   defined only for `PLATFORM(MAC)` [V] (WebKit main: `Source/WebKit/Shared/WebPreferencesDefaultValues.cpp` ~L260,
   `Source/WTF/wtf/PlatformHave.h` ~L626). Safari 27 / 27.1 / 27.2 release notes mention nothing about gamepad haptics
   [V]. So on iPhone/iPad `navigator.getGamepads()[i].vibrationActuator` is absent and `src/core/input.js:339-347`
   silently does nothing. Native `GCController.haptics` is the only route. On macOS WKWebView it already works.
3. **Two web permission prompts disappear with zero bridge work.** `WKUIDelegate`
   `webView(_:requestDeviceOrientationAndMotionPermissionFor:initiatedByFrame:decisionHandler:)` (iOS 15+) and
   `webView(_:requestMediaCapturePermissionFor:initiatedByFrame:type:decisionHandler:)` (iOS 15+) let the shell answer
   `.grant` for our own origin [V]. `DeviceMotionEvent.requestPermission()` (`src/core/input.js:356,380-383`) then
   resolves `granted` with no WebKit prompt, and the jsQR camera scanner (`src/ui/online.js:87,521`) only meets the
   one-time OS camera prompt (needs `NSCameraUsageDescription`). Native CoreMotion and native QR are optional extras,
   not requirements.
4. **iOS 27 changed external displays**: an app gets a `windowExternalDisplayNonInteractive` scene only after it
   registers a `UISceneAccessory.externalNonInteractive(sceneConfiguration:)` via
   `UIViewController.registerSceneAccessory(_:)` (iOS/iPadOS 27.0+) [V]
   (https://developer.apple.com/documentation/uikit/presenting-content-on-a-connected-display). Apple's own article
   names our exact use: "a game might show its content on a connected display and show game controls on the
   built-in screen."
5. **Game Center can be built and tested before any App Store Connect record** using Xcode 26+'s GameKit bundle
   (local configuration file) and Game Progress Manager, with Debug Mode on in the scheme [V/S]
   (https://developer.apple.com/documentation/gamekit/rewarding-players-with-achievements ,
   https://developer.apple.com/videos/play/wwdc2025/214 , forum https://developer.apple.com/forums/thread/799209).
   Shipping it needs the app record + "enable app version for Game Center" in ASC
   (https://developer.apple.com/help/app-store-connect/configure-game-center/overview-of-game-center) [V].
   No new GameKit features for iOS 27 were found; WWDC26 had essentially no games content [S]
   (https://www.pocketgamer.biz/6-key-takeaways-from-wwdc26-ai-and-child-safety-but-where-are-the-games/ ,
   https://developer.apple.com/games/whats-new/ — lists GPTK 4, MetalFX, MetricKit, nothing GameKit). The iOS 26
   additions (Games app, challenges, activities, party codes) are the newest layer.
6. **iCloud key-value storage is 1 MB / 1024 keys**, not 64 KB (the older research note in
   `research_notes/.../native_features_and_middle_paths.md` L169 is outdated) [V]. Main save fits easily; ghosts do not
   all fit (section 7).
7. **iPad has no Core Haptics** ("Some devices don't support haptic feedback, including iPad, iPod touch, and Apple
   Vision Pro") [V] (https://developer.apple.com/documentation/corehaptics/preparing-your-app-to-play-haptics). On iPad,
   controller rumble is the only haptic channel.
8. **Watch for a motion permission:** `CMMotionManager.authorizationStatus` (class property) appears in the docs as
   introduced in **iOS 27.2** [V] (doc JSON for `coremotion/cmmotionmanager/authorizationstatus`). Nothing documents a
   prompt yet; ship `NSMotionUsageDescription` defensively if native CoreMotion is used [I].

---

## 1. What the game already does on the web (the hooks a bridge plugs into) [V]

| Hook | File:line | Native relevance |
|---|---|---|
| Controller rumble per player, `rumble(player, strong, weak, ms)` via `vibrationActuator.playEffect('dual-rumble')`; touch `navigator.vibrate` when strong > 0.5 | `src/core/input.js:334-350`, `_endPulse` 310-327 | Both are no-ops on iOS. Route to bridge. |
| Rumble call sites: hit/tumble, miniTurbo tier, wall (speed-scaled), hard landing, boost, bump, driftTier | `src/game/session.js:175-181` | Same events drive phone haptics. |
| Touch UI buzz | `src/ui/touch.js:14` (`navigator.vibrate`) | No-op on iOS; route to `UISelectionFeedbackGenerator`/Core Haptics. |
| Pad naming family from `Gamepad.id` (PS shapes vs Xbox letters; Switch Pro treated as Xbox letters) | `src/core/input.js:40-42` (`padFamily`), `src/ui/menus.js:28-29,735` | WebKit's id is `"<GCController.vendorName> Extended Gamepad"` [V] (WebKit `GameControllerGamepad.mm` L86), so `dualsense` regex already matches. Native `productCategory` adds Nintendo. |
| Tilt / flick-to-trick permission | `src/core/input.js:353-392` | Auto-grant via WKUIDelegate (finding 3). |
| QR scanner with getUserMedia + jsQR worker | `src/ui/online.js:87-89,521`, `src/ui/qr-worker.js` | Auto-grant media capture; optional native scanner. |
| Room link format `/?room=CODE` | `src/ui/online.js:44` | Universal link path. Codes use `BCDFGHJKLMNPQRSTVWXZ` (`server/.../Rooms/Model.cs:55`). |
| Share result: `/s/<id>`, track `/t/<id>/`, card is a 1200×630 JPEG canvas | `src/ui/share.js:1-30,171-240`; `src/ui/menus.js:451` | Native share sheet with URL + image; Save to Photos. |
| Wake lock | `src/game/app.js:304` (`navigator.wakeLock`) | `UIApplication.isIdleTimerDisabled`. |
| Fullscreen / landscape lock (`screen.orientation.lock`, not supported on iOS) | `src/game/app.js:225-244`; option row hidden when `!document.fullscreenEnabled` `src/ui/menus.js:642` | Native orientation lock per screen; hide home indicator. |
| Room handoff from browser to installed PWA, `POST /api/app`, `launchQueue`, `app.openRoomLink(room)` | `src/game/app.js:66-79`, `src/ui/install.js`, `docs/online-protocol.md` HTTP table | `openRoomLink` is the entry point for universal links / SharePlay / Game Center activities. Install prompts must stay hidden inside the app. |
| Save: one localStorage key `billionaire-kart-v2` (settings, last, trophies, best, stats, drivingGuide, online.name) + ghosts under `billionaire-kart-v2:ghost:<track>:<cc>` | `src/core/save.js:1-111`; `cleanSave()` sanitizes any input | Native-backed store and iCloud sync; `cleanSave` makes merging safe. |
| Ghost = up to 4000 samples × 4 numbers, 2-3 decimals | `src/core/ghost.js:5-6,16` | ~28 chars/sample → ~40-50 KB per typical 3-lap ghost, up to ~110 KB [I, arithmetic]. |

---

## 2. Ranked list (player value ÷ effort)

Effort = Swift lines in the shell (not counting web side) and days including tuning. "Acct" = needs the paid
Developer Program team (owner has it). "ASC" = needs an App Store Connect app record or configuration.
"Sim" = testable in Simulator.

| # | Feature | Player gets | Swift | Acct / ASC | Sim |
|---|---|---|---|---|---|
| 1 | Auto-grant motion + camera permission | Tilt and flick-to-trick and QR scan with no web prompt | ~15 | no / no | yes (camera: no camera in sim) |
| 2 | Hide home indicator, defer edge gestures, lock landscape in races, status bar hidden | No accidental home swipes while steering with thumbs; races stay on their side | ~40 | no / no | yes |
| 3 | Keep screen awake | Screen never dims on a controller-only or tilt race | ~5 | no / no | n/a |
| 4 | Core Haptics on phone touch play | Feel hits, boosts, drift tiers, landings, countdown; the web can't do this on iPhone | ~150-200 | no / no | **no** (plumbing only) |
| 5 | Controller rumble (GCController.haptics) | Rumble on DualSense/DualShock 4/Xbox pads on iPhone and iPad | ~150 | no / no | partly (needs a real pad; haptics need device) |
| 6 | Universal links | Room links, QR codes scanned by the Camera app, `/s/` challenge links and `/t/` track links open the app in the right room/race | ~40 + AASA file on the server | yes / no | yes (`xcrun simctl openurl`) |
| 7 | Game Mode | Lower controller and AirPods latency (Bluetooth sampling doubled), CPU/GPU priority | 0 (Info.plist) | no / no | no |
| 8 | Game Center: auth, access point, achievements, Time Trial leaderboards | Achievements, friends' times, iOS 26 Games app presence, challenges built on leaderboards | ~250 + GameKit config bundle | yes / local testing no; shipping yes | partly (sign-in needs an Apple Account in the sim) |
| 9 | iCloud save sync (KV store) + identity backup in iCloud Keychain | Same trophies/records on iPhone and iPad; same Rich List player after reinstall or on a new device | ~120 | yes / no | partly |
| 10 | Native share sheet + Save to Photos | Share the result card image and link reliably; save poster to Photos | ~80 | no / no | yes |
| 11 | Thermal / Low Power signal | Game lowers quality before the phone throttles | ~30 | no / no | yes (Simulate thermal state in Xcode device conditions on device; sim [I]) |
| 12 | External display / AirPlay "TV mode" | Phone or iPad puts a 16:9 full-res game on the TV, phone shows a pause/menu pad; 4-player split screen with pads | ~250-400 | no / no | partly (Simulator > I/O > External Displays [I]) |
| 13 | Home Screen quick actions | Long-press icon: Quick Race, Time Trial, Join a room, Rejoin <CODE> | ~40 | no / no | yes |
| 14 | ReplayKit 15-second highlight clip | "Save the last 15 seconds" after a great finish | ~150 | no / no | **no** (device) |
| 15 | SharePlay / GroupActivities | Everyone on a FaceTime call lands in one online room | ~120-150 | yes (capability) / no | **no** (two devices + FaceTime) |
| 16 | Game Center activities / party codes (iOS 26) | "Play together" from the Games app joins a room | ~100 on top of #8 | yes / yes to ship | partly |
| 17 | Native QR scanner (VisionKit DataScannerViewController) | Faster, system-styled scanning | ~120 | no / no | no |
| 18 | Native CoreMotion | Only if WebKit motion events prove too slow/noisy | ~100 | no / no | no |
| — | Local notifications | No real use found (all social events are server-side); skip | — | — | — |

Recommended first wave: 1, 2, 3, 4, 5, 6, 7 (all no-ASC, ~1 week total), then 8 and 9, then 10-13.
14-18 are prototypes to try once the rest ships.

---

## 3. Core Haptics (phone touch play) and UIFeedbackGenerator

**Player gets:** the same impacts controller players already feel (`session.js:175-181`), on the phone in their hands.
The web has no vibration on iOS at all (`navigator.vibrate` is undefined in WebKit on iOS [I]).

**APIs [V]** (https://developer.apple.com/documentation/corehaptics/chhapticengine):
- Capability: `CHHapticEngine.capabilitiesForHardware().supportsHaptics` (iOS 13+). False on iPad, iPod touch,
  Vision Pro [V], and in Simulator [I].
- `CHHapticEngine()`; set `resetHandler` and `stoppedHandler` **before** `start()` [V article "Preparing your app to play
  haptics"]. `playsHapticsOnly = true` so the engine never touches the audio session Web Audio uses [property V,
  rationale I]. `isAutoShutdownEnabled` (default false; if true, engine stops after ~2 min idle) [V].
- `CHHapticEngine.StoppedReason`: `audioSessionInterrupt`, `applicationSuspended`, `engineDestroyed`,
  `gameControllerDisconnect`, `idleTimeout`, `notifyWhenFinished`, `systemError` [V]. Stopping is normal (call,
  backgrounding, Siri); restart with `start()` before the next play. `resetHandler` fires after the haptic server
  recovers: restart, recreate all players [V].
- Events: `CHHapticEvent(eventType: .hapticTransient, parameters: [intensity, sharpness], relativeTime:)` for taps;
  `.hapticContinuous` with `duration:` for rumbles (a continuous event is capped at 30 s [I]).
  Parameters `CHHapticEvent.ParameterID.hapticIntensity` / `.hapticSharpness` (0-1).
- Shaping over time: `CHHapticParameterCurve(parameterID: .hapticIntensityControl, controlPoints:, relativeTime:)`
  interpolates linearly; a curve applies to all events in a pattern [V]. Live changes:
  `CHHapticDynamicParameter` sent with `player.sendParameters(_:atTime:)` on a `CHHapticAdvancedPatternPlayer`
  (`engine.makeAdvancedPlayer(with:)`), which also loops [V topic list].
- Playback: `engine.makePlayer(with: pattern).start(atTime: CHHapticTimeImmediate)`; or AHAP files via
  `engine.playPattern(from: URL)` [V topic list].
- Simple UI ticks: `UISelectionFeedbackGenerator` (menu move), `UIImpactFeedbackGenerator(style:)` (confirm/back),
  `UINotificationFeedbackGenerator` (win/lose) — iOS 10+; `prepare()` to cut latency [V]. iOS 17.5+ also has
  `init(view:)` [V topic].

**Mapping from the existing rumble calls [I]:** `strong` → intensity of a low-sharpness continuous event (≈0.2-0.3
sharpness, "thud"), `weak` → a high-sharpness transient at t=0 (≈0.7-0.9, "snap"), `ms` → continuous duration with an
intensity curve decaying to 0. WebKit's own Mac implementation maps dual-rumble to left-handle/right-handle engines
(`Source/WebCore/platform/gamepad/cocoa/GameControllerHapticEngines.mm`) — the same strong/weak split.
Drift: optional continuous low "engine" buzz whose intensity follows drift charge via an advanced looping player +
`sendParameters` throttled to ≤20 Hz. Countdown: transients on 3-2-1, a heavier one on GO.

**Entitlements:** none. **Account:** no. **Simulator:** no haptics; test the bridge plumbing by logging, feel on an
iPhone. **Swift:** ~150-200 (engine lifecycle, pattern cache per (strong,weak,ms) bucket, rate limit).
**Off switch:** honor the system "System Haptics" setting automatically [I]; add an in-game "Vibration" toggle only if
the game exposes one for controllers already (it does not today).

**Bridge:**
- cap `haptics: { touch: true }` (false on iPad).
- cmd `haptics.pulse { strong:0..1, weak:0..1, ms:int }` — same signature as `Input.rumble`, so `input.js` routes
  `dev==='any' && touch.active` to it instead of `navigator.vibrate`.
- cmd `haptics.ui { kind: 'move'|'confirm'|'back'|'success'|'fail' }`.
- optional cmd `haptics.level { id:'drift', value:0..1 }` (start/modulate/stop a looping continuous pattern).
- Fire-and-forget, no reply. Shell drops calls while app inactive.

---

## 4. Controller rumble (GCController.haptics) and controller identity/glyphs

**Player gets:** rumble on iPhone/iPad with real pads, matching desktop Chrome/Edge and macOS Safari.

**APIs [V]:**
- `GCController.haptics: GCDeviceHaptics?` (iOS/tvOS 14+, macOS 11+); nil if no haptics [V].
- `GCDeviceHaptics.supportedLocalities` and `createEngine(withLocality:) -> CHHapticEngine?`; the returned engine's
  `supportsHaptics` describes the **device, not the controller** — use `supportedLocalities` to decide [V].
- `GCHapticsLocality`: `.default`, `.all`, `.handles`, `.leftHandle`, `.rightHandle`, `.triggers`, `.leftTrigger`,
  `.rightTrigger` [V]. Dual rumble = one engine on `.leftHandle` (strong) + one on `.rightHandle` (weak), exactly what
  WebKit does on Mac [V, GameControllerHapticEngines.mm]. `GCHapticDurationInfinite` exists for open-ended events [V].
- Engines stop with reason `gameControllerDisconnect` [V]. Observe `GCControllerDidConnect` /
  `GCControllerDidDisconnect` notifications; create engines lazily on first rumble.
- Supported pads: WWDC20 names DualShock 4, Xbox Wireless, Xbox Elite [S]
  (https://developer.apple.com/videos/play/wwdc2020/10614/); DualSense has `GCDualSenseGamepad` (iOS 14.5+) with
  trigger localities [I]. Switch Pro / Joy-Con: unknown — decide at runtime from `supportedLocalities` [I].
- Identity: `GCDevice.vendorName`, `GCDevice.productCategory` (iOS 13+) [V]. Documented category constants:
  `GCProductCategoryDualSense` ("DualSense"), `…DualShock4`, `…XboxOne`, `…MFi`, `…ArcadeStick`, `…HID`, Siri Remote
  variants, `…Keyboard`, `…Mouse`, spatial ones [V]. Nintendo strings ("Switch Pro Controller", "Nintendo Switch
  Joy-Con (L/R)") exist at runtime since iOS 16 but are not in that constants page [I].
  `physicalInputProfile.buttons[name].sfSymbolsName` gives the system glyph name per button [I].

**Index mapping (the fiddly part) [I]:** WebKit numbers `navigator.getGamepads()` in connection order, lowest free slot.
The shell keeps its own slot table with the same rule and reports `{index, vendorName, category, rumble}` per pad.
The web side cross-checks `gamepad.id.startsWith(vendorName)`; on mismatch it falls back to matching by vendorName
order. Verify with two pads connected and reconnected in different orders.

**Glyph fix it enables:** `padFamily` (`input.js:42`) shows Xbox letters for Switch pads although Nintendo A/B/X/Y are
in mirrored positions. With `category` the web can add a third family. (Web change, flagged for the owner.)

**Entitlements:** none. Note: if the shell ever reads `GCController` input itself, never set
`GCSupportsControllerUserInteraction`-style ownership that would starve WebKit [I]. WebKit's Gamepad API in WKWebView
can miss pads if the web view is not first responder during load (https://bugs.webkit.org/show_bug.cgi?id=269292) [S]:
make the web view first responder on appear.
**Simulator:** a Mac-connected pad shows up in Simulator (earlier session saw gamepads there [S, research notes]);
rumble needs a device [I]. **Swift:** ~150.

**Bridge:**
- cap `padRumble: true`, `padInfo: true`.
- event `pads.changed { pads: [{ index, vendorName, category, rumble:bool, triggers:bool }] }` (sent at ready and on
  connect/disconnect).
- cmd `pad.rumble { index, strong, weak, ms }`; `ms:0` stops (same semantics as WebKit/Chrome `playEffect`).
- cmd `pad.stop { index? }`.
- `input.js` uses the bridge only when `vibrationActuator` is missing — so macOS WKWebView and every browser keep
  their current path.

---

## 5. Game Center (GameKit)

**Player gets:** achievements, Time Trial leaderboards vs friends, the Game Center access point, and presence in the
preinstalled Games app (iOS/iPadOS/macOS 26) including friend **challenges**, which Apple builds on leaderboards
(https://www.apple.com/newsroom/2025/06/introducing-the-apple-games-app-a-personalized-home-for-games/) [S]. This is
also the strongest single "more than a website" item for App Review 4.2 (see earlier research note).

**Authentication [I, long-standing API]:** set `GKLocalPlayer.local.authenticateHandler = { vc, error in … }` once at
launch; present `vc` if non-nil; `GKLocalPlayer.local.isAuthenticated` afterwards. If the player cancels, Game Center
stays off for the app until they sign in through Settings; the game must work unchanged without it. Do it at launch
over the title screen, never mid-race.

**Access point [V]:** `GKAccessPoint.shared` (iOS 14+): `location` (corner), `showHighlights`, `isActive`,
`isPresentingGameCenter`, `isFocused` (controller focus), `trigger(state:)`, `trigger(achievementID:)`,
`trigger(leaderboardID:playerScope:timeScope:)`, and iOS 26 additions `trigger(challengeDefinitionID:)`,
`trigger(gameActivity:)`, `triggerForChallenges`, `triggerForFriending`, `triggerForPlayTogether` [V topic list].
Show it on the title/main menu only; `isActive = false` in races, lobby countdowns, and results (it covers a HUD
corner).

**Achievements [V/I]:** `GKAchievement(identifier:)`, `percentComplete`, `showsCompletionBanner`,
`GKAchievement.report([…])`. ASC limits: ≤100 points each, ≤1000 points total, ID ≤100 chars, permanent, 1024×1024
image per achievement and localization [V] (https://developer.apple.com/help/app-store-connect/reference/game-center/achievements).
Candidates from data the save already holds (`save.js` trophies/best/stats): a trophy per cup per class (3 cups × 4
classes), gold-all-cups at 150cc and 200cc, races 10/100, wins 1/25, hits given 100, coins collected 1000, a purple
mini-turbo, a rocket start, first online race, beat your own ghost. Keep under ~40 achievements / 1000 pts.

**Leaderboards [V/I]:** `GKLeaderboard.submitScore(_:context:player:leaderboardIDs:)` (iOS 14+). Types: classic,
recurring (reset on a schedule), combined, attached [V] (ASC reference). Score is int64; formats include elapsed time;
sort Low→High; submission "Best Score" [V]. Proposal: one classic Low→High elapsed-time board per track per engine
class = 12 × 4 = 48, grouped into leaderboard sets per cup; optionally one weekly recurring board per cup at 150cc.
Submit integer milliseconds or centiseconds depending on what elapsed-time precisions ASC offers (open question).

**iOS 26 Games app layer [V]:** `GKChallengeDefinition` (iOS 26; `leaderboard`, `durationOptions`, `isRepeatable`,
`hasActiveChallenges`) and `GKGameActivityDefinition` / `GKGameActivity` (iOS 26; `start(definition:partyCode:)`,
`partyCode`, `partyURL`, `validPartyCodeAlphabet`, `isValidPartyCode(_:)`, `setScore(on:to:)`,
`setProgress(on:to:)`, `fallbackURL`, `playerRange`, `supportsPartyCode`). Deep-link handling:
`GKGameActivityListener.player(_:wantsToPlay:completionHandler:)` [V]. Activities can attach achievements,
leaderboards, and challenges; a challenge supports up to 16 players [V]
(https://developer.apple.com/documentation/gamekit/creating-activities-for-your-game). Challenges come almost free
once Time Trial leaderboards exist; they echo the game's own "Beat my time" share link (`share.js:69-77`).

**Configuration and testing [V/S]:** Xcode 26+: add a GameKit bundle (local Game Center configuration) to the project,
define achievements/leaderboards/challenges/activities there, enable Debug Mode (scheme → Options), test with Game
Progress Manager, later sync to ASC. Known 2025 bugs: Manage Game Progress not showing leaderboards / not working on
macOS (forums 799705, 801192) [S]; capability enabled only for Debug config (forum thread cited in search) [S].
Shipping needs: ASC app record with matching bundle ID, "enable app version for Game Center", components added to the
version before review [V]. Pre-release items are visible to the tester's Game Center friends [V].
**Entitlement:** `com.apple.developer.game-center` (Game Center capability) — needs the paid team's provisioning [I].
**Simulator:** Game Center sign-in works in Simulator with a real Apple Account [I]; agents must not sign in
(RULES.md) — the owner does it. **Swift:** ~250 for auth + access point + achievements + scores; +~100 for
activities/party codes.

**Design rule (cross-platform):** the web side owns one table of achievement and leaderboard ids
(`src/platform/…`, ids identical across Game Center, Play Games, Steam) and sends *what happened*; shells map 1:1.
Unlock logic lives once, in JS. Don't let Swift, Kotlin, and Electron each re-derive achievements.

**Bridge:**
- cap `gameServices: { kind:'gamecenter', achievements:true, leaderboards:true, challenges:bool, activities:bool }`.
- event `services.player { signedIn:bool, alias? }` (no IDs to the web; it doesn't need them).
- cmd `achievement.set { id, percent:0..100 }` (idempotent; shell caches to avoid re-reporting).
- cmd `score.submit { board, value:int, context?:int }`.
- cmd `services.show { view:'dashboard'|'achievements'|'leaderboard'|'challenges', board? }` (for a menu button).
- cmd `services.accessPoint { visible:bool }` — or derive it from the generic `app.state` event (section 15).
- event `link.open { url, source:'gamecenter' }` for activities (reuse the deep-link event).

---

## 6. Universal links

**Player gets:** tapping a room link in Messages, scanning a room QR code with the Camera app, or opening a `/s/<id>`
challenge or `/t/<id>/` track link opens the app straight into that room or race. Today `install.js` / `/api/handoff`
emulates this for the PWA; the app makes it direct.

**Association file [V]** (https://developer.apple.com/documentation/bundleresources/applinks): served at
`https://<live origin>/.well-known/apple-app-site-association`, JSON, HTTPS, no redirects [I for transport details;
Apple's CDN fetches it, TN3155 https://developer.apple.com/documentation/technotes/tn3155-debugging-universal-links].
`components` match path `/`, query `?` (a dictionary of query-item name → pattern), fragment `#`, `exclude`,
`comment`; wildcards `*`, `?`, `?*` (one or more); first match wins; don't mix with the legacy `paths` format [V].
Sketch:

```json
{ "applinks": { "details": [ { "appIDs": ["<TEAMID>.<bundle id>"], "components": [
  { "/": "/api/*", "exclude": true },
  { "/": "/admin*", "exclude": true },
  { "/": "/", "?": { "room": "?*" } },
  { "/": "/s/*" },
  { "/": "/t/*" }
] } ] } }
```

Serving it is a server/ops change (static file or a `MapGet` in `server/src/BillionaireKart.Server/Program.cs`, or
the host's nginx config under `ops/`), with `Content-Type: application/json`. It needs the Team ID. Production deploy
is the lead's call.

**Entitlement:** `com.apple.developer.associated-domains` = `["applinks:<host>"]`; add `?mode=developer` to bypass the
CDN while testing (developer mode on device; Simulator allows it [I]). Paid team needed for the entitlement [I].

**How the URL reaches the app [I, standard API]:** UIKit scenes: cold start in
`scene(_:willConnectTo:options:)` → `connectionOptions.userActivities` (type `NSUserActivityTypeBrowsingWeb`,
`webpageURL`); warm in `scene(_:continue:)`. SwiftUI: `.onContinueUserActivity(NSUserActivityTypeBrowsingWeb)` or
`.onOpenURL`. Shell behavior: cold start → load that URL as the first page (the web already parses `?room=` at boot,
`main.js:24`, `online.js:24`); warm → send `link.open`; if the web lacks the `link.open` handler (older web) or is
mid-reload, navigate the web view to the URL. When the live site is unreachable and the bundled copy is running,
translate the path/query onto the bundled origin.

Caveats [I]: universal links don't fire for a link to the same domain tapped inside Safari on that domain, nor for
typed URLs; long-press "Open in Billionaire…" is the user override. Inside the app, same-origin links keep navigating
in the web view (no `openURL` loop).

**Simulator:** yes — `xcrun simctl openurl <device> "https://<host>/?room=BCDF"` once the AASA is reachable (or a
local test host with developer mode). **Swift:** ~40.

**Bridge:** event `link.open { url, source:'universal'|'shortcut'|'shareplay'|'gamecenter' }`; web handler parses and
calls `app.openRoomLink(code)` (`app.js:66-77`) or the challenge/track routes. Cap `deepLinks: true` also tells
`install.js` to suppress all install/handoff prompts.

---

## 7. iCloud key-value storage (save sync) and identity backup

**Player gets:** trophies, best times, unlocked progress, and settings that make sense to share appear on their other
iPhone/iPad (and a future Mac Catalyst build); a reinstall restores them.

**API [V]** (https://developer.apple.com/documentation/foundation/nsubiquitouskeyvaluestore):
`NSUbiquitousKeyValueStore.default`; `set(_:forKey:)` / `data(forKey:)` / `string(forKey:)`; `synchronize()`;
`didChangeExternallyNotification` with `NSUbiquitousKeyValueStoreChangeReasonKey` ∈ {`ServerChange`,
`InitialSyncChange`, `QuotaViolationChange`, `AccountChange`} and `NSUbiquitousKeyValueStoreChangedKeysKey`.
Limits: ≤1024 keys, ≤1 MB total, ≤1 MB per value, key ≤128 UTF-16 chars; an over-quota write fails and posts the
notification with QuotaViolation [V]. Stored unencrypted — nothing sensitive [V]. Doc says the app "must distribute
through the App Store or Mac App Store" and request `com.apple.developer.ubiquity-kvstore-identifier` [V]; development
builds signed by the team work in practice [I]. Without an Apple Account changes stay local and reconcile on sign-in [V].

**Fit:** the main save JSON (settings + last + 12 trophies + ≤48 best entries + stats + drivingGuide) is a few KB
[I]. Ghosts (40-110 KB each, up to 48) can exceed 1 MB → sync only the main save; keep ghosts local, or later put them
in CloudKit private DB / iCloud Drive container (more Swift, CloudKit entitlement).

**Conflict handling:** KV is last-writer-wins per key [I]. Do a semantic merge in JS, where the schema lives:
`best` = per key min of race and lap (keep racer of the winning race), `trophies` = better rank then higher points,
`stats` = per-counter max (lossy but never goes backwards), `online.name` = latest, `settings` = per-device except a
short shared list, `last` and `drivingGuide` = local only. Run through `cleanSave()` (`save.js:66`) after merging.
Write back after merge; debounce writes (≥2 s) to stay well under iCloud throttling [I].

**Identity backup (strongly recommended):** the online identity is the HttpOnly `bk_player` cookie
(`docs/online-protocol.md`, HTTP table). In a WKWebView it lives in `WKWebsiteDataStore.default()` and is lost on
reinstall. The shell can read it with `WKHTTPCookieStore.getAllCookies` / Safari 27's `cookies(for:)` [V, WebKit
blog https://webkit.org/blog/17967/news-from-wwdc26-webkit-in-saf], store it in the Keychain with
`kSecAttrSynchronizable = true` (iCloud Keychain), and `setCookie` it back before first load when the store is empty.
Same player on iPhone and iPad, Rich List rank survives reinstall, no server change. Treat it as a bearer secret:
Keychain only, never KV store, never logs. [I for the approach]

**Simulator:** KV store syncs only with a signed-in account; behavior in Simulator is limited [I]. **Swift:** ~80 (KV)
+ ~40 (cookie ↔ Keychain).

**Bridge:**
- cap `store: { native:true, cloud:'icloud-kv'|null }`.
- cmd `store.get { key }` → reply `{ value: string|null }`; cmd `store.set { key, value }`; cmd `store.remove { key }`
  (the native-backed store that decision 2 needs anyway; keys = the existing localStorage keys).
- cmd `cloud.put { key:'save', value }` / event `cloud.changed { key, value, reason:'server'|'initial'|'account'|'quota' }`.
- No web command for identity backup; it is shell-internal.

---

## 8. Share sheet and Save to Photos

**Player gets:** "Share" on results sends the link with the poster image attached (and later a video clip); "Save" puts
the poster in Photos.

**Why native:** `navigator.share` exists in WKWebView since iOS 14 [S] (https://bugs.webkit.org/show_bug.cgi?id=198606
comment), but file sharing (Level 2) support has been uneven and is unverified for 27 [S]; Safari's "must be inside a
tap" rule is why `share.js:7-10` has a two-step dance. A native sheet has no user-activation rule and always takes
files. Android WebView has no `navigator.share` at all [S] (Capacitor discussion), so the same bridge command serves
every shell.

**APIs [V/I]:** `UIActivityViewController(activityItems: [URL, UIImage], applicationActivities: nil)`; on iPad set
`popoverPresentationController.sourceView/sourceRect` (shell passes a rect from the web) [I]. The sheet's built-in "Save
Image" uses add-only Photos access. Direct save: `PHPhotoLibrary.requestAuthorization(for: .addOnly)` (iOS 14+) [V]
then `PHPhotoLibrary.shared().performChanges { PHAssetCreationRequest.forAsset().addResource(with: .photo, data:, options:) }`
[I]. Info.plist `NSPhotoLibraryAddUsageDescription` is required [V].
**Account:** no. **Simulator:** yes. **Swift:** ~80.

**Bridge:**
- cap `share: { files:true }`, `photos: { save:true }`.
- cmd `share.open { url?, text?, title?, image?: base64 JPEG | blob-url-fetched, anchor?: {x,y,w,h} }` → reply
  `{ result:'shared'|'cancelled' }` (matches `sharePrepared` return values in `share.js:220-240`).
- cmd `photos.save { image: base64 JPEG }` → reply `{ result:'saved'|'denied'|'failed' }`.
- Size: a 1200×630 JPEG at q0.84 is ~100-200 KB → base64 over `postMessage` is fine [I].

---

## 9. External display and AirPlay ("TV mode") — and the honest answer for Apple TV

**Plain mirroring works today with zero code** [V doc: "the system mirrors your app's primary display"]. On iPhone the
19.5:9 game is letterboxed on a 16:9 TV and compressed over AirPlay.

**Dedicated TV output [V]** (https://developer.apple.com/documentation/uikit/presenting-content-on-a-connected-display):
- Scene role `UISceneSession.Role.windowExternalDisplayNonInteractive` presents a **full-screen non-interactive**
  window on a cable or AirPlay display.
- **iOS 27+:** you receive that scene only after registering `UISceneAccessory.externalNonInteractive(sceneConfiguration:)`
  with `registerSceneAccessory(_:)` on the presenting view controller; keep the returned `UISceneAccessoryRegistration`
  (`isEnabled`, `isAvailable`, `unregisterSceneAccessory(_:)`). Before 27 the system connected it automatically and
  apps checked the role in `application(_:configurationForConnecting:options:)`. Ship both paths (min target < 27).
- Use the scene's `screen` contextually; `windowScene(_:didUpdate:…)` when it moves; `sceneDidDisconnect(_:)` when
  the TV goes away.

**Can one WKWebView render on the TV while the phone shows native controls? [I — needs a prototype]** A `WKWebView` is
a `UIView`; it can be removed from the phone window and added to the external scene's window. The page then sees a
resize to the TV's size and `gfx.js:130-131` re-sizes. Unknowns to test first:
1. Does WebKit keep delivering Gamepad API input when the web view sits in a non-interactive window and is not
   first responder (bug 269292 says first-responder state matters)? If not, the shell must read `GCController` and
   forward input (`input.pad` events) — a much larger change to `input.js`.
2. WebGL frame rate and AirPlay latency at 1080p/4K; dynamic resolution should cope.
3. Touch: the phone shows a native screen (Pause, Menu, "Playing on TV", and optionally a native steering pad sending
   `input.touch` state at 60 Hz). Simplest viable product: **TV mode only when at least one controller is connected**;
   phone shows Pause/Resume/Return-to-phone. Menus are already fully controller-navigable.
- Player value is high for couch play (4-player split screen on a TV from one iPad) and it is the only way to get
  "Apple TV" under the current decisions. **Swift:** ~250 minimal, ~400 with a native touch pad.
  **Simulator:** Simulator offers external displays (I/O menu) [I]; AirPlay needs devices.

**Bridge:**
- cap `externalDisplay: true`.
- event `display.changed { external: { available:bool, width, height } | null }`.
- cmd `display.use { target:'external'|'device' }` (web offers a "Play on TV" item only when available; shell does the
  move).
- (only if Gamepad API fails off-screen) event `input.pad { index, buttons:[…], axes:[…] }` per frame — avoid if possible.

**Apple TV native app:** not possible with a web view (section 0.1). Alternatives, all outside decision 1: a native
renderer (rewrite); JavaScriptCore exists on tvOS but has no DOM/WebGL [I]; Igalia's experimental Blink-on-tvOS is not
shippable [S] (https://blogs.igalia.com/gyuyoung/?p=1031). A Mac can also AirPlay the Electron/Catalyst build to an
Apple TV.

---

## 10. ReplayKit highlight clips

**Player gets:** "Save clip" on the results screen keeps the last 15 seconds (the finish) to share.

**APIs [V]:** `RPScreenRecorder.shared()`; `startClipBuffering()` (iOS 15+, tvOS 15.2+), `stopClipBuffering()`,
`exportClip(to: URL, duration: TimeInterval)` — duration is capped at the elapsed time or 15 s, whichever is shorter
[S, docs via search; WWDC21 10101 https://developer.apple.com/videos/play/wwdc2021/10101]. `isAvailable`; only one app
records at a time; cannot record `AVPlayer` video [V].
**Permission:** `startClipBuffering` shows the system "allow screen recording" alert; reports conflict on how often it
re-asks (after 8 minutes vs every launch vs every time on iOS 18.5/26) [S] (https://developer.apple.com/forums/thread/688138).
So only start buffering after the player opts in once (an Options toggle "Save highlight clips"), never by surprise
at race start.
**Does it capture WebGL in WKWebView?** Unverified. View snapshots (`takeSnapshot`, `drawViewHierarchy`) are black for
WebGL [S] (https://bugs.webkit.org/show_bug.cgi?id=198107, https://developer.apple.com/forums/thread/82368), but
ReplayKit records the composited app output, so it should include it [I]. One report of **silent audio** recording a
WKWebView app [S] (search result, forum 125221 area) — Web Audio runs in WebKit's processes. Must prototype on a
device before promising this. The clip will include the DOM HUD and touch controls (can't be excluded) [I].
**Simulator:** no [I]. **Swift:** ~150 including share of the .mp4.
**Cross-platform alternative to evaluate first [I]:** a web-side recorder (`canvas.captureStream()` + Web Audio
`MediaStreamAudioDestinationNode` + `MediaRecorder`) would work in every shell, but WebKit has had black-frame bugs
for WebGL `captureStream` (https://bugs.webkit.org/show_bug.cgi?id=230613) [S].

**Bridge:** cap `clips: { maxSeconds:15 }`; cmd `clips.arm { on:bool }` (start/stop buffering) → reply
`{ state:'armed'|'denied'|'unavailable' }`; cmd `clips.save { seconds }` → reply `{ result:'saved'|'failed', share:bool }`
(the shell then offers its own share sheet / Save Video).

---

## 11. SharePlay / GroupActivities

**Player gets:** on a FaceTime call, one person taps "Race together"; everyone's app opens into the same online room.

**APIs [V]:** framework `GroupActivities` (iOS 15+); define `struct RoomActivity: GroupActivity { let code: String;
var metadata: GroupActivityMetadata { … type = .generic, title … } }`; start with `activate()` when
`GroupStateObserver().isEligibleForGroupSession`; receive with `for await session in RoomActivity.sessions() {
session.join(); open room session.activity.code }`. No `GroupSessionMessenger` needed — the race server already
syncs everything. Sharing UI without a call: `GroupActivitySharingController` [V topic list]. E2E encrypted, Apple
doesn't learn the app [V].
**Entitlement:** `com.apple.developer.group-session` (Group Activities capability) [V]; paid team [I].
**Testing:** needs two physical devices with different Apple Accounts on FaceTime; not in Simulator [I].
**Swift:** ~120-150. **Value:** moderate; room links in Messages already cover most of it. Do after the basics.
**Bridge:** cap `shareplay: true`; event `shareplay.state { eligible:bool }`; cmd `shareplay.start { code, title }`;
incoming joins arrive as `link.open { url:'…/?room=CODE', source:'shareplay' }`.

---

## 12. Small native wins

**Home indicator / edge gestures / status bar / orientation [I, UIKit standard]:**
`prefersHomeIndicatorAutoHidden = true`, `preferredScreenEdgesDeferringSystemGestures = .all` (first swipe from an edge
only shows the grabber, so a thumb slide doesn't leave the race), `prefersStatusBarHidden = true`;
`supportedInterfaceOrientations` + `UIWindowScene.requestGeometryUpdate(.iOS(interfaceOrientations: .landscape))`
(iOS 16+) when a race starts, `.all` in menus (the web's `screen.orientation.lock` in `app.js:244` is unsupported on
iOS). Bridge: cmd `screen.orientation { lock:'landscape'|'any' }`, or derived from `app.state`. ~40 lines. Simulator yes.

**Keep awake [V]:** `UIApplication.shared.isIdleTimerDisabled = true` while racing or in an online lobby; "games" are
the documented legitimate use; reset when not needed [V]. Bridge: cmd `screen.keepAwake { on }` (mirror of
`app.js:304`), or derived from `app.state`. ~5 lines.

**Game Mode [V]:** Info.plist `LSSupportsGameMode = YES` (iOS/iPadOS 18.6+, macOS 26+) and/or `GCSupportsGameMode`
(iOS 18+), plus `LSApplicationCategoryType = public.app-category.racing-games` [I for the category string]. Effect per
Apple Support: CPU/GPU priority, fewer background tasks, **doubled Bluetooth sampling rate → lower latency for
wireless controllers and AirPods**; turns on in full screen, player can turn it off [V] (https://support.apple.com/105118).
Some developers report it not engaging [S]. No bridge. Device only.

**Home Screen quick actions [I]:** static `UIApplicationShortcutItems` in Info.plist (Quick Race, Time Trial, Join a
room) + dynamic `UIApplication.shared.shortcutItems` ("Rejoin <CODE>" for the last room, cleared when it closes);
handle in `windowScene(_:performActionFor:completionHandler:)` and cold-start `connectionOptions.shortcutItem`.
Bridge: event `link.open { url:'…/?go=quick|trial|join', source:'shortcut' }` (reuse one deep-link path; the web needs a
small router for `go=`). Cmd `shortcuts.set { recentRoom?:code }`. ~40 lines. Simulator yes (long-press icon).
New player-facing strings needed: "Quick Race", "Time Trial", "Join a Room", "Rejoin <CODE>" — owner to approve.

**Motion without prompt [V]:** implement the WKUIDelegate motion method → `decisionHandler(.grant)` when
`origin.host` is our live host or the bundled scheme. The game's "iOS flick card" (`settings.motionAsked`,
`save.js:4`) can then be skipped: announce cap `motion: { prompt:false }`.
Native CoreMotion (`CMMotionManager.startDeviceMotionUpdates(using:to:withHandler:)` or polling `deviceMotion` —
Apple recommends polling for games [V]) is only worth it if WebKit's `devicemotion` rate or latency proves poor;
it would add `motion.start {hz}` / event `motion { rotationRate, gravity }` at 60 Hz over the bridge — avoid.

**Camera / QR [V]:** grant `requestMediaCapturePermission` for our origin; add `NSCameraUsageDescription`. Optional
native scanner: `DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])])` (iOS 16+,
`isSupported`/`isAvailable` gates, A12+ [I]), still needs the camera prompt [V]; not in Simulator. Also note the system
Camera app already scans room QR codes and, with universal links, opens the app — the in-game scanner matters less.
Bridge (only if built): cmd `qr.scan {}` → reply `{ text|null }`.

**Thermal and Low Power [I]:** `ProcessInfo.processInfo.thermalState` (+ `thermalStateDidChangeNotification`) and
`isLowPowerModeEnabled` (+ `NSProcessInfoPowerStateDidChange`). Event `device.power { thermal:'nominal'|'fair'|'serious'|'critical', lowPower:bool }`;
the game's quality "auto" (`save.js` quality) steps down before iOS throttles the GPU. ~30 lines.

**Audio session [I]:** Safari 17+ exposes `navigator.audioSession.type = 'ambient'` to the page, so respecting the
silent switch and mixing with the player's music can be done in web code; WKWebView may manage the session itself, so
avoid also setting `AVAudioSession` category in Swift unless testing shows WebKit ignores the page setting.

**Local notifications:** no real use. Everything social (room opened, beaten time, weekly Rich List) is decided on the
server and would need push + server changes, which decision 2 rules out for now. Skip.

---

## 13. Other app-only things players of a party racer would notice (brief)

- **120 Hz:** not reachable; WKWebView `requestAnimationFrame` stays capped at 60 Hz even with
  `CADisableMinimumFrameDurationOnPhone` [S, earlier research: WebKit bug 294338, forum 773222]. Don't promise it.
- **Offline single-player from the bundle** (decision 2) is itself the biggest app-only feature on iPhone.
- **Mac via the same Swift shell:** an iPad app runs on Apple-silicon Macs ("Designed for iPad") or as Mac Catalyst,
  getting Game Center, iCloud sync with the iPhone, and AirPlay to Apple TV with no Electron [I]. Worth a look next to
  the Electron plan (see Challenges).
- **App Intents / Spotlight / Siri "Start a Time Trial":** cheap but low value; iOS 27's agentic Siri may raise it
  later [S, PocketGamer WWDC26 piece]. Skip for now.
- **Live Activities / widgets / App Clips:** low value for a session game, or review risk (App Clip that is a web view).
  Skip.
- **iPad hardware keyboard and trackpad** already reach the page as DOM events [I].
- **GCVirtualController** (native on-screen pad) is unnecessary; the web touch controls exist.

---

## 14. Entitlements, Info.plist keys, and account needs at a glance

| Item | Key / entitlement | Paid team | ASC record |
|---|---|---|---|
| Game Center | `com.apple.developer.game-center` | yes | no for local GameKit-bundle testing; yes to ship |
| Universal links | `com.apple.developer.associated-domains` (`applinks:<host>`) + AASA on server | yes | no |
| iCloud KV | `com.apple.developer.ubiquity-kvstore-identifier` | yes | no |
| iCloud Keychain (cookie backup) | Keychain access group (default) | yes [I] | no |
| SharePlay | `com.apple.developer.group-session` | yes | no |
| Game Mode | `LSSupportsGameMode`, `GCSupportsGameMode`, `LSApplicationCategoryType` | no | no |
| Photos add-only | `NSPhotoLibraryAddUsageDescription` | no | no |
| Camera (QR) | `NSCameraUsageDescription` | no | no |
| Motion (native, future-proofing) | `NSMotionUsageDescription` | no | no |
| Quick actions | `UIApplicationShortcutItems` | no | no |
| External display (≤ iOS 26 path) | scene manifest entry for the external role | no | no |

Usage-description strings are player-facing (shown in system prompts) and need the owner's wording.

---

## 15. Bridge summary (all Apple-shell commands and events)

Conventions (consistent with decision 4): JSON messages `{ type, id?, ...args }`; replies `{ id, ok, ...result }`;
shell announces `{ type:'ready', v:1, platform:'ios'|'ipados', caps:{…} }`; unknown commands get `{ ok:false,
error:'unsupported' }`; web feature-detects by caps, never by platform name.

One generic web → shell event is worth adding because many features key off it:
**`app.state { screen:'title'|'menu'|'lobby'|'race'|'results'|'paused', mode?, online:bool, players:int }`.**
The shell derives keep-awake, orientation lock, access-point visibility, clip buffering, haptics engine warm-up — and
the Steam shell can derive Rich Presence from the same event.

| Direction | Name | Args / result |
|---|---|---|
| shell→web | `ready` | `{ v, platform, caps }` |
| web→shell | `app.state` | see above |
| web→shell | `haptics.pulse` | `{ strong, weak, ms }` |
| web→shell | `haptics.ui` | `{ kind }` |
| web→shell | `haptics.level` | `{ id, value }` (optional) |
| shell→web | `pads.changed` | `{ pads:[{ index, vendorName, category, rumble, triggers }] }` |
| web→shell | `pad.rumble` / `pad.stop` | `{ index, strong, weak, ms }` / `{ index? }` |
| shell→web | `services.player` | `{ signedIn, alias? }` |
| web→shell | `achievement.set` | `{ id, percent }` |
| web→shell | `score.submit` | `{ board, value, context? }` |
| web→shell | `services.show` | `{ view, board? }` |
| shell→web | `link.open` | `{ url, source }` |
| web→shell | `store.get` / `store.set` / `store.remove` | `{ key[, value] }` → `{ value }` |
| web→shell | `cloud.put` | `{ key, value }` |
| shell→web | `cloud.changed` | `{ key, value, reason }` |
| web→shell | `share.open` | `{ url?, text?, title?, image?, anchor? }` → `{ result }` |
| web→shell | `photos.save` | `{ image }` → `{ result }` |
| shell→web | `display.changed` | `{ external }` |
| web→shell | `display.use` | `{ target }` |
| web→shell | `clips.arm` / `clips.save` | `{ on }` → `{ state }` / `{ seconds }` → `{ result }` |
| shell→web | `shareplay.state` | `{ eligible }` |
| web→shell | `shareplay.start` | `{ code, title }` |
| web→shell | `shortcuts.set` | `{ recentRoom? }` |
| web→shell | `screen.keepAwake` / `screen.orientation` | `{ on }` / `{ lock }` (if not derived from `app.state`) |
| shell→web | `device.power` | `{ thermal, lowPower }` |
| web→shell | `qr.scan` | `{}` → `{ text }` (only if native scanner built) |

---

## Challenges to the working decisions

1. **Decision 3 vs Apple TV (strong, verified):** tvOS has no WKWebView/WebKit, so "Swift with WKWebView for Apple
   platforms" cannot produce an Apple TV app, and decision 1 (no rewrite) rules out the alternatives. Recommend
   dropping a tvOS target and shipping "TV mode" over AirPlay from iPhone/iPad (section 9), stating it plainly to the
   owner.
2. **Decision 2, service worker "stays same-origin" (moderate, secondary sources):** in WKWebView, service workers
   register only for domains listed in `WKAppBoundDomains` with `limitsNavigationsToAppBoundDomains = true`, which then
   blocks non-listed domains in that web view; a WebKit maintainer cited a max of 3 service workers per web view
   (https://developer.apple.com/forums/thread/781744, https://bugs.webkit.org/show_bug.cgi?id=227531). The shell must
   configure app-bound domains (live host + bundled scheme handling) or accept no SW in the app (the bundle then plays
   the offline role). Another agent likely owns this; flagging because it changes the shell config.
3. **Decision 3, Electron for macOS (weak, inference):** the Swift iOS shell can also run on Apple-silicon Macs
   (Designed for iPad / Catalyst) and would bring Game Center, iCloud save sync with the iPhone, and Mac App Store for
   little extra code. Electron is still needed for Steam (Windows/Linux/Deck and Steam on Mac). Worth a deliberate
   choice rather than a default; not a reason to drop Electron.
4. Decisions 4 and 5 hold up well: every Apple feature here fits additive, capability-based JSON messages; the one
   addition I'd make to the contract is the generic `app.state` event.

---

## Open questions

1. Does WebKit's Gamepad API keep reporting pads when the WKWebView is in a non-interactive external-display window?
   (Decides whether TV mode is ~250 lines or a native input path.)
2. Does ReplayKit capture WebGL frames **and Web Audio** from a WKWebView on iOS 27? How often does
   `startClipBuffering` prompt on 27?
3. Do WebKit's and the shell's gamepad indexes always agree across disconnect/reconnect? (Test with two pads.)
4. What elapsed-time precision does ASC offer for leaderboards (hundredths vs thousandths), given the game shows
   `1:57.650`?
5. Does `GKLocalPlayer` authenticate in a dev build with only a local GameKit bundle and no ASC record, in Simulator?
   (Forum "not recognized by Game Center" reports exist: https://developer.apple.com/forums/thread/698731.)
6. Can our room codes double as GameKit party codes (`validPartyCodeAlphabet`, length)? If not, use activity
   `properties` / `fallbackURL` to carry the room link.
7. Which strings does the owner want for quick actions, the Photos/camera/motion usage descriptions, and a
   "Play on TV" item?
8. Does the web page's `navigator.audioSession.type = 'ambient'` take effect inside WKWebView?
9. Will Apple add a prompt behind `CMMotionManager.authorizationStatus` (27.2), and does it also gate WebKit's
   `devicemotion`?
10. Do Switch Pro / Joy-Con report haptic localities on iOS 27?

## Risks

- **App Review 4.2** for a live-site-first app: the evidence is anecdotal; the bundle, Game Center, haptics, rumble,
  universal links, and TV mode are the mitigation. Live-site loading is the pattern reviewers reject most often
  (earlier research: Lemmy PWA account; forum 704430).
- **Cookie backup in iCloud Keychain** moves a bearer token across devices; acceptable for a guest identity, but it
  means one Apple Account = one Rich List player on all its devices (two siblings sharing an iPad share a player).
- **Haptics overuse / battery**: rate-limit pulses (e.g., ≤15/s), keep the engine stopped when not racing, honor
  backgrounding; iPad silently has none.
- **Game Center prompt at launch** can annoy; failure or cancel must leave the game unchanged.
- **iOS 27 scene-accessory change** means older external-display sample code silently stops working on 27; need both
  code paths while supporting iOS 26.
- **Game Center pre-release visibility**: unreleased achievements and scores are visible to testers' friends (ASC doc).
- **SharePlay and ReplayKit** cannot be tested in Simulator; they need devices and, for SharePlay, two Apple Accounts —
  agents cannot sign in (RULES.md), so the owner must run those tests.
- **AASA on production** is a server deploy; a wrong file silently disables links until Apple's CDN refetches.
- **WebKit bug 269292** (pads not detected if the web view isn't first responder during load) can make controllers look
  broken on first launch; the shell must manage first responder.

## Sources (main)

- Apple doc JSON (verified): GCDeviceHaptics, GCHapticsLocality, GCController.haptics, GCDevice/productCategory and
  product-category-constants, CHHapticEngine (+ StoppedReason, isAutoShutdownEnabled, capabilitiesForHardware,
  CHHapticParameterCurve, CHHapticDynamicParameter), Preparing your app to play haptics, UIFeedbackGenerator,
  NSUbiquitousKeyValueStore, RPScreenRecorder (+ startClipBuffering, exportClip), GKAccessPoint, GKGameActivity,
  GKGameActivityDefinition, GKChallengeDefinition, GKGameActivityListener, Creating activities for your game,
  GroupActivities, com.apple.developer.group-session, applinks components, Presenting content on a connected display,
  UISceneAccessory, LSSupportsGameMode, GCSupportsGameMode, DataScannerViewController, CMMotionManager (+ authorizationStatus),
  NSMotionUsageDescription, NSPhotoLibraryAddUsageDescription, PHPhotoLibrary.requestAuthorization(for:), PHAccessLevel,
  UIApplication.isIdleTimerDisabled, WKUIDelegate permission methods, Safari 27 / 27.1 / 27.2 release notes.
- WebKit source (main): `Source/WebCore/platform/gamepad/cocoa/GameControllerGamepad.mm`,
  `GameControllerHapticEngines.mm`, `Source/WebKit/Shared/WebPreferencesDefaultValues.cpp`,
  `Source/WTF/wtf/PlatformHave.h`, `Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml`.
- ASC help: overview of Game Center, testing Game Center, achievements reference, leaderboards reference.
- Apple Support 105118 (Game Mode). WebKit blog WWDC26 (https://webkit.org/blog/17967/news-from-wwdc26-webkit-in-saf).
- Forums / bugs cited inline.
