# 10 — Apple TV, and every other platform beyond phones and desktop

Author: research agent, 14 Dec 2026. Read-only phase; nothing built. Code paths are in the integration worktree
`/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps` (branch `claude/native-apps`, level with main).
Tags: **[V-local]** = I checked it on this Mac (SDK, simulator runtime, repo). **[V-web]** = read on a primary or named
source (URL given). **[Inf]** = my inference. **[Unv]** = claim I could not confirm.

---------------------------------------------------------------------------------------------------------------------

## 0. Bottom line

- **Apple TV cannot be shipped through the App Store as a web-view shell in 2026.** tvOS 27 still has no public web view.
  But WebKit *is* present in the tvOS runtime, and at least two 2026 open-source projects load `WKWebView` at run time
  with `dlopen` and talk to it with a JSON message bridge on real Apple TV 4K hardware (sideload only). So the owner
  can have the real game on his own Apple TV, and on the tvOS simulator, from the same Swift shell code. Tell him
  plainly: this build can never be submitted (guideline 2.5.1, public APIs only).
- **The public, shippable route to the TV is the iPhone/iPad app**: AirPlay or HDMI to a TV, with the race drawn
  full-screen on the TV through the new iOS 27 scene-accessory API and the phone as the controller or with Bluetooth
  pads paired to the phone. That is a real app-only feature for the iOS app and needs no tvOS binary.
- Every public tvOS route (JavaScriptCore plus a WebGL binding, React Native tvOS plus expo-gl or react-native-wgpu, a
  native or engine rewrite, cloud streaming) costs months, splits the code base, and/or adds a standing fee. None is
  worth it now. Steam Link on Apple TV (Valve's free tvOS app) gives Apple TV owners the Steam build for free later.
- **Beyond Apple TV, build now:** Android TV / Google TV (same Kotlin shell, a few manifest lines plus a Back-key
  mapping). **Prepare (code ready, waits on an account):** Amazon Fire TV (Fire OS, same APK), ChromeOS and Google
  Play Games on PC (come with the Play listing), Mac App Store via the iPad app, Microsoft Store, itch.io, Discord
  Activity, Telegram Mini App. **Later:** Epic, Vision Pro, Android Automotive, Meta Quest, LG webOS, Samsung Tizen,
  Vega OS Fire TV, Linux ARM / Pi, cloud services. **Skip:** PlayStation, Switch, Xbox store app, GOG (low odds),
  Tesla, WeChat/LINE/YouTube Playables/Facebook Instant/iMessage.

---------------------------------------------------------------------------------------------------------------------

## 1. Apple TV (tvOS 26 and 27)

### 1.1 What is on this Mac [V-local]

- Xcode 27.1 (27A9275). SDKs: `appletvos27.0`, `appletvsimulator27.0`. Simulator runtime: tvOS 27.0 (24J360) only.
  No tvOS 26 runtime and no visionOS runtime are installed. Host is Apple Silicon (arm64), 64 GB.
- **tvOS SDK has no WebKit.** `AppleTVOS27.0.sdk/System/Library/Frameworks/WebKit.framework` does not exist; no
  `SafariServices` either. So `import WebKit` does not compile for tvOS.
- **tvOS SDK has public `JavaScriptCore.framework`** (headers `JSContext.h`, `JSValue.h`, `JSTypedArray.h`, …),
  `Metal`, `MetalKit`, `GameController`, `GameKit`, `GroupActivities`, `SceneKit`, `SpriteKit`, `RealityKit`,
  `TVMLKit`, `TVUIKit`, `AVKit`, `AuthenticationServices`, and **`OpenGLES.framework` + `GLKit`** (still shipped,
  marked `OPENGLES_DEPRECATED(ios(2.0, 12.0), tvos(9.0, 12.0))` in `EAGL.h:46`).
- **tvOS SDK ships `BrowserEngineKit.framework` but every class is marked unavailable on tvOS**, e.g.
  `BEWebContentProcess.h:30` `API_UNAVAILABLE(watchos, tvos, visionos)`, `BECapability.h:76`
  `BEProcessCapability API_UNAVAILABLE(watchos, tvos, visionos)`, `BEExtensionProcess.h:12-13`. So no third-party
  browser engine route on tvOS either (Igalia says the same, §1.3).
- **The tvOS 27 simulator runtime contains a full WebKit.** Under
  `…/tvOS 27.0.simruntime/Contents/Resources/RuntimeRoot/System/Library/`:
  - `Frameworks/WebKit.framework` (Info.plist `CFBundleVersion 8625.1.29.13.2`, `DTSDKName appletvsimulator27.0.internal`)
    with `XPCServices/com.apple.WebKit.GPU.xpc`, `com.apple.WebKit.Networking.xpc`, `com.apple.WebKit.WebContent.xpc`,
    `…WebContent.CaptivePortal.xpc`, `…WebContent.EnhancedSecurity.xpc`.
  - `Frameworks/JavaScriptCore.framework`; `PrivateFrameworks/WebCore.framework`, `WebGPU.framework`,
    `WebKitLegacy.framework`, `WebInspector.framework`.
  - The shared cache map (`Caches/com.apple.dyld/dyld_sim_shared_cache_arm64.map`) lists
    `/System/Library/Frameworks/WebKit.framework/WebKit` (line 3005) and `…/WebKitLegacy` (9705).
  - String counts in the shared cache files (`grep -a -c`): `WKWebView` 17+6, `WKWebViewConfiguration` 5+2,
    `WKUserContentController` 4+3, `WKScriptMessageHandler` 1+1, `WKWebsiteDataStore` 6+2, `UIWebView` 9+4,
    `GameControllerGamepadProvider` 0+4, `GCEventInteraction` 2+2, `WebGL2RenderingContext` 0+8, `WebGPU` 9+24.
    `_setAllowGamepadsInput` 0. These are strings, not proof that the classes work; see probe in §1.7.
  - The WebKit on tvOS exists for Apple's own use (captive-portal sign-in has its own WebContent XPC). [Inf]
- I did **not** build a probe app (this phase is read-only). Nothing above proves WebGL2, Gamepad, or JIT work in a
  tvOS WKWebView.

### 1.2 Private WKWebView at run time: what is known [V-web]

- Recent working precedents (sideload only):
  - AIOStreams for Apple TV — "tvOS ships WebKit but leaves it out of the SDK, so `AIOWebView.m` loads it with `dlopen`
    and calls it through the Objective-C runtime"; requires tvOS 18+, builds with Xcode 27, mentions tvOS 26 and
    27.1/27.2, performance figures on Apple TV 4K (A15). Bridge: user script at document start defines a JS object;
    page→app via `webkit.messageHandlers.<name>.postMessage` with JSON; app→page via `evaluateJavaScript`. Known
    problems it reports: **the WebContent process is killed under memory pressure** (they cut artwork, mounted cards,
    and CSS effects), Top Shelf can make updates hang. "Uses private tvOS APIs, so it can't go on the App Store; the
    IPA is sideloaded." — https://github.com/cachesleuth/AIOStreamsTVOS
  - tvOSBrowser-Swift — `BrowserWebKitRuntimeShim` "dynamically loads `WebKit.framework`, instantiates `WKWebView`",
    uses `WKUserScript`, `WKContentRuleListStore`, swizzles `UIApplication.sendEvent:` for remote input; tvOS 16+;
    "intended for personal sideloading via Xcode and cannot be distributed on the App Store."
    — https://github.com/Leo9481/tvOSBrowser-Swift
  - Older: tvOSBrowser forks use private `UIWebView` via `NSClassFromString(@"UIWebView")`
    (https://github.com/jvanakker/tvOSBrowser); FakeWebKit wraps the private UIWebView and warns of rejection
    (https://github.com/undeaDD/FakeWebKit). UIWebView (WebKitLegacy) has no WebGL2-class GPU process; do not use it.
- The loading recipe (what the shell would do; [Inf] from the above, standard Objective-C runtime use):
  `dlopen("/System/Library/Frameworks/WebKit.framework/WebKit", RTLD_NOW)`, then `NSClassFromString("WKWebView")`,
  `"WKWebViewConfiguration"`, `"WKUserContentController"`, `"WKUserScript"`; call `initWithFrame:configuration:`,
  `loadRequest:`, `loadFileURL:allowingReadAccessToURL:`, `evaluateJavaScript:completionHandler:`,
  `addScriptMessageHandler:name:` through a hand-written `@protocol`/`@interface` header declaring the iOS signatures
  (same ABI as iOS WebKit 8625). The Swift Apple shell can share almost all of its bridge code with iOS if the tvOS
  target talks to WebKit through such a header instead of `import WebKit`.
- What works inside it — status:
  | Feature | Evidence | Status |
  |---|---|---|
  | JS + JSON bridge (`WKScriptMessageHandler`, `evaluateJavaScript`) | AIOStreams | works [V-web] |
  | WebGL2 | `WebGL2RenderingContext` string, GPU XPC present | **unknown**, probe |
  | Web Audio | not mentioned anywhere | unknown, probe |
  | Gamepad API | `GameControllerGamepadProvider` + `GCEventInteraction` strings present; on visionOS 2.4 third-party WKWebViews *lost* controller input because they cannot call private `_setAllowGamepadsInput:` (https://bugs.webkit.org/show_bug.cgi?id=279538, comment 2025-04-06) | **unknown, at risk** |
  | Siri Remote | not delivered as DOM key events by default; projects swizzle `sendEvent:` or map presses themselves | needs shell mapping |
  | JIT | Igalia: no JIT for third-party engines on tvOS; WKWebView's WebContent is Apple's own XPC process, which on iOS has JIT [Inf] | unknown, probe |
  | Memory | WebContent jetsam reported by AIOStreams | **real risk** for a 3D game |
- **Siri Remote mapping the game needs** [V-local]: menus are already a keyboard/pad spatial-focus system
  (`src/ui/menus.js:2`, `focus()` at 137, directional search at 154–175); the menu key map is
  `MENU_KEYS = { ArrowUp…, Enter: 'confirm', Escape: 'back', … }` at `src/core/input.js:108`, listened at
  `input.js:131`. So the shell only has to turn remote presses (`UIPress.PressType.upArrow/…/select/menu/playPause`,
  or `GCController.microGamepad`) into `KeyboardEvent`s for ArrowUp/Down/Left/Right, Enter, Escape, and KeyP, or
  into bridge `input` messages. Driving with a remote is a different matter: the 2nd-gen Siri Remote has a clickpad
  and no analog stick; the game needs a gamepad or a dedicated "remote" control scheme (steer with the pad edge,
  auto-gas). Pads come from `navigator.getGamepads()` (`input.js:187, 205, 261, 276`); if tvOS WKWebView exposes no
  gamepads, the shell would forward `GCExtendedGamepad` state per frame over the bridge, and `input.js` would need a
  bridge-backed pad source (a `platform.pads()` capability).
- **App Review**: 2.5.1 "Apps may only use public APIs and must run on the currently shipping OS."
  — https://developer.apple.com/app-store/review/guidelines/ . No report found of a dlopen'd-WebKit tvOS app being
  approved; every precedent says sideload only. Do not try to get one through review (or through TestFlight, which
  still uploads to App Store Connect under the Program License Agreement). [V-web for the quotes; the rest Inf]
- **How the owner gets it**: Xcode → paired Apple TV over the network (Devices and Simulators), signed with his paid
  team's development profile; the profile and install last about a year with a paid account (AIOStreams: "A free
  Apple ID signature lasts 7 days; a paid developer account lasts a year"). And the tvOS 27 simulator on this Mac.

### 1.3 Public routes that could ship, honestly costed

Size of what would have to move [V-local]: 109 JS files, 45,258 lines under `src/`. 33 files / ~21,800 lines touch
`document.`/`createElement`/`querySelector`. `src/ui/*.js` is 3,424 lines; `styles/*.css` 1,452 lines. 24 files draw
procedural textures with Canvas 2D (`getContext('2d')`, e.g. `src/render/textures.js:7`, many `src/tracks/*.js` and
`src/models/props-*.js`). 13 files use GLSL `ShaderMaterial`/`onBeforeCompile` (`src/render/gfx.js`, `sky.js`,
`particles.js`, `kartbatch.js`, `splitgeometry.js`, `cloudcard.js`, `src/track/trackmesh.js`, several tracks). The
renderer is `THREE.WebGLRenderer` (`src/render/gfx.js:156`), three.js r187 (`vendor/three`). Audio is Web Audio in
`src/audio/audio.js`. Online is `WebSocket` + `fetch` (`src/net/conn.js`). Saves are `localStorage` (`src/core/save.js:2,86,109`).

**(a) JavaScriptCore + a WebGL binding (Ejecta-style).** Public: `JSContext` is in the tvOS SDK [V-local]. Needed:
a WebGL2 implementation over OpenGL ES 3.0 (present but deprecated on tvOS 27) or over Metal via an embedded ANGLE
(tvOS support of ANGLE [Unv]); a Canvas 2D implementation for the 24 texture files (e.g. Skia); Web Audio over
`AVAudioEngine`; WebSocket over `URLSessionWebSocketTask`; `fetch`; storage; Gamepad over `GameController`; and the
whole menu/HUD/split-screen overlay layer rebuilt natively (no DOM). JavaScriptCore inside a third-party app runs
**without JIT**; one benchmark author measured a 7.5x slowdown with `--useJIT=false`
(https://dev.to/alastaircoote/to-jsc-or-not-to-jsc-running-javascript-on-ios-in-2020-44ba ; Apple forum
https://developer.apple.com/forums/thread/746159). The per-frame JS (physics, AI, three.js scene graph for up to 4
views) is then the risk. Estimate [Inf]: 3–6 months to parity for one developer, then every UI change done twice;
60 fps on A15 not assured. **Not recommended.**

**(b) React Native for tvOS + expo-gl or react-native-wgpu.** Apple TV support lives in the `react-native-tvos` fork
(https://www.npmjs.com/package/@suen/react-native-tvos). expo-gl's platforms are "Android, iOS, Web" — no tvOS
(https://docs.expo.dev/versions/v57.0.0/sdk/gl-view/). react-native-wgpu lists iOS/Android/web, needs RN 0.81+ and the
new architecture (https://www.pkgstats.com/pkg:react-native-wgpu); its Dawn backend on tvOS was reported unsupported
(https://www.html5gamedevs.com/topic/58526-technologies-stack-to-run-pixi-on-tvos/) [old, Unv for 2026]. three.js runs
on react-native-wgpu "out of the box" from r168 with a Metro tweak (https://docsearch.algolia.com/mcp/docs/repo/wcandillon/react-native-webgpu),
but only through `WebGPURenderer`, so the 13 GLSL files become TSL rewrites. Hermes on tvOS is also JIT-less.
Everything in (a) about DOM, Canvas 2D, Web Audio still applies, plus React, Metro, a bundler (against the house
rules), and unproven tvOS graphics bindings. Estimate [Inf]: (a) plus 1–2 months, with a real chance the graphics
binding does not exist for tvOS at all. **Not recommended.**

**(c) Native rewrite (Swift/Metal/RealityKit) or engine port (Unity has tvOS; Godot has no official tvOS export [Unv]).**
Earlier research put a port at ~88% rewritten code ("Native app and Steam port feasibility" report). It also has to
reimplement the online protocol (`docs/online-protocol.md`, `src/net/codec.js`) and keep physics in step with the web
build, or cross-play breaks. Estimate [Inf]: 4–9 months plus permanent double maintenance. **Not now.**

**(d) Cloud streaming into a tvOS app.** 4.7 allows "streaming games". But it needs GPU servers (a standing monthly
cost the owner refuses), a WebRTC stack on tvOS (no public one [Inf]), and adds input latency to a racing game.
**Skip.** The free version of this already exists: once the game is on Steam, Valve's **Steam Link** tvOS app streams it from
the player's PC to Apple TV (https://apps.apple.com/us/app/-/id1246969117 ; needs a PC on the same LAN, 5 GHz or wired).

**(e) Blink for tvOS (Igalia).** Upstreamed into Chromium as of May 2026; `content_shell` runs on the simulator and
real Apple TV; single-process; no JIT, no BrowserEngineKit; Wasm interpreted; no claims about WebGL or App Store
(https://blogs.igalia.com/gyuyoung/?p=1031 , https://blogs.igalia.com/gyuyoung/?p=1019). Embedding Chromium in an app
is public-API-only in principle, so it is the one future route that could be both shippable and run the unchanged
game. Today it is an experimental `content_shell`, not an embeddable library, and V8 without JIT. **Watch, don't build.**

**(f) TVMLKit.** JavaScript + template UI only; no canvas. Not a game route (earlier research notes, `precedents_and_rewrite_question.md:196`).

### 1.4 The route through iPhone and iPad (public, shippable)

- **AirPlay mirroring** works with zero code in Safari and in the app: the TV shows the phone's screen, touch
  controls and all. Latency: no measured figure found; a developer thread on lag has no fix
  (https://developer.apple.com/forums/thread/6421). [V-web]
- **Full-screen game on the TV, phone as controller (iOS 27 API).** Apple's doc "Presenting content on a connected
  display" (https://developer.apple.com/tutorials/data/documentation/uikit/presenting-content-on-a-connected-display.md)
  shows exactly this case ("a game might show its content on a connected display and show game controls on the
  built-in screen"). Exact API:
  `let accessory = UISceneAccessory.externalNonInteractive(sceneConfiguration: configuration)`;
  `displayRegistration = registerSceneAccessory(accessory)` on the main view controller; the system then calls
  `scene(_:willConnectTo:options:)` on the accessory's `delegateClass` with role
  `UISceneSession.Role.windowExternalDisplayNonInteractive`; observe `UISceneAccessoryRegistration.isAvailable`,
  toggle `isEnabled`, end with `unregisterSceneAccessory(_:)`; `sceneDidDisconnect(_:)` on unplug; screen mode via
  `UIScreen.availableModes`. **"Beginning in iOS 27, your app receives a scene with [that] role only after it
  registers a scene accessory."** One forum thread reports trouble on iOS 27 (https://developer.apple.com/forums/thread/836437).
  Works over AirPlay to an Apple TV *or* a USB-C/HDMI cable. iPad with Stage Manager can instead put interactive
  windows on the display (`windowApplication`).
- Shell design [Inf]: one WKWebView (one game instance). When the accessory scene connects, move the WKWebView into
  the external window (full-screen, landscape, TV resolution); the phone window shows a native "playing on TV" screen:
  either a touch pad that sends `input` messages over the bridge (a virtual pad for player 1) or just Pause/Leave.
  Bluetooth controllers paired to the phone keep working through the Gamepad API, so 1–4 player split-screen on the
  living-room TV from one iPhone is the headline. Bridge capability: `display.external` with events
  `connected {width,height,refresh}` / `disconnected`; the game picks TV layout and hides touch controls on the TV.
- Unverified, must probe: WKWebView frame rate and `requestAnimationFrame` cadence when hosted in an external scene
  (display link of the external screen vs. the phone's 60 Hz cap, WebKit bug 294338 per earlier research); thermal
  load of rendering 1080p+ on a phone; AirPlay encode latency. **Testable on this Mac**: the iOS Simulator's
  I/O → External Displays menu simulates a connected display [Inf: standard Simulator feature, not re-checked].
- Mac to Apple TV: macOS can use an Apple TV as an AirPlay display; the Electron build full-screen there needs no code. [Inf]

### 1.5 tvOS rules for a native game (if a public tvOS app is ever built)

- 2.4.3: "People should be able to use your Apple TV app without the need for hardware inputs beyond the Siri remote
  or third-party game controllers… If you require a game controller, make sure you clearly explain that in your
  metadata." — https://developer.apple.com/app-store/review/guidelines/ . Since 2016 a game may require an MFi
  controller (https://macrumors.com/2016/06/14/apple-drops-siri-remote-game-controller-demand). The Menu/Back button
  must navigate back and leave the app from the top level (long-standing tvOS HIG convention [Unv here]).
- **Storage**: tvOS gives an app ~500 KB of guaranteed local storage via `NSUserDefaults`; everything else is
  purgeable; use iCloud for more (archived App Programming Guide for tvOS,
  https://developer.apple.com/library/archive/documentation/General/Conceptual/AppleTV_PG/ ; a newer quote says warn at
  512 KB, terminate at 1 MB — forum https://developer.apple.com/forums/thread/16967). Consequence for decision 2: on
  tvOS, WKWebView's `localStorage`, service-worker cache, and even the `bk_player` cookie can vanish. The main save
  (`billionaire-kart-v2`, one JSON key, `src/core/save.js:2`) belongs in `NSUserDefaults` or
  `NSUbiquitousKeyValueStore`; ghosts (one key per track and class, `save.js:108-110`) are purgeable cache; the
  `bk_player` cookie should be mirrored by the shell into the Keychain and restored into `WKHTTPCookieStore` at
  launch, or the player loses rating and handle. [Inf from the cited limits]
- **iCloud key-value store across Apple apps** is a free app-only feature: the iPhone, iPad, Mac (Catalyst/iPad) and
  tvOS apps of one team can share one `NSUbiquitousKeyValueStore` identifier, so the save follows the player across
  his Apple devices. (KVS: 1 MB total [Inf from Apple docs, not re-checked].)

### 1.6 Recommendation for Apple TV

- **Build now:** the iOS/iPadOS external-display "Play on TV" mode (§1.4) in the iPhone/iPad shell — public API,
  shippable, a genuine app-only feature, and it uses the game's existing split-screen and pad support.
- **Build now, personal only:** a `tvOS` target in the same XcodeGen project ("BK TV (Sideload)"), sharing the Apple
  shell's Swift sources, that loads WKWebView through `dlopen` and a private header, maps Siri Remote presses to the
  menu keys, and runs live-first with the bundled fallback. Never archived for App Store Connect; keep it out of any
  CI upload lane. First do the 1-hour probe below; drop the target if WebGL2 or memory fails.
- **Prepare:** nothing shippable for tvOS. Keep the bridge contract free of WebKit-specific types so a future Blink
  embed (or a public Apple web view, should Apple ever add one) can host the same web game.
- **Tell the owner:** a real App Store Apple TV app is not possible without a rewrite or an engine port (months);
  Apple TV owners can play via iPhone/iPad "Play on TV", AirPlay from a Mac, or Steam Link once on Steam.

### 1.7 Probe to run before building the tvOS sideload target (needs heavy slots)

tvOS 27 simulator `BK Native tvOS probe` + (owner's) Apple TV: a ~150-line app that `dlopen`s WebKit, makes a
WKWebView, loads a local page that reports `canvas.getContext('webgl2')` + `MAX_TEXTURE_SIZE` + renderer string,
`navigator.getGamepads` existence and pads seen with a controller connected, `new AudioContext().state` after a
press, `navigator.gpu`, a tight JS loop timing (JIT or not), `performance.memory` absence, `serviceWorker` presence;
then loads the bundled game and the live site and records fps and memory. Simulator results do not prove the device
(the simulator GPU is the Mac's).

---------------------------------------------------------------------------------------------------------------------

## 2. Survey of other platforms

Format: what it needs · account and fee · try on this Mac? · **verdict**.

**Android TV and Google TV.** Same Kotlin `android.webkit.WebView` shell. Manifest: `<uses-feature
android:name="android.software.leanback" android:required="false"/>`, `android.hardware.touchscreen required="false"`,
`android.hardware.gamepad` (required="false" only if fully playable with the remote), a `LEANBACK_LAUNCHER` intent
filter, a 320×180 banner with text, appear in the Games row (TV-LG). Missing entries mean "the app won't be considered
a TV app" (https://developer.android.com/docs/quality-guidelines/tv-app-quality ,
https://developer.android.com/training/tv/publishing/checklist). The TV rules forbid launching a browser (TV-WB), so a
TWA is out (earlier research). D-pad keys reach the page as Arrow/Enter key events [Inf, standard WebView behavior];
the shell must map `KEYCODE_BACK` to Escape (game's `back`, `input.js:108`) and leave the app only from the title.
Target API: Android TV may target API 34 per Play's target-SDK page (earlier research). Weak TV GPUs (Chromecast with
Google TV class) may need the lowest quality preset [Inf]. Account: Google Play, $25 once, not created yet.
Mac: yes, Android TV / Google TV arm64 emulator images (needs `sdkmanager`, which the owner has authorized for
Android; not installed yet — `~/Library/Android/sdk` absent). **Build now** (in the Android shell, second launcher
entry, same APK/AAB).

**Amazon Fire TV and Amazon Appstore.** Fire OS devices take the same APK (Chromium-based system WebView; no Google
Play services needed — the shell uses none). The Appstore left non-Amazon Android devices on 20 Aug 2025 but remains on
Fire TV and Fire tablets (earlier research). New devices run **Vega OS** (first: Fire TV Stick 4K Select, Sept 2025),
which does not run APKs; web apps there use **Vega WebView** in a React Native app, bridge via
`window.ReactNativeWebView.postMessage` (string only) and `injectJavaScript`, HTTPS-only by default, D-pad spatial
nav on by default, Back needs `allowSystemKeyEvents` (https://developer.amazon.com/docs/vega/2.0/develop-your-app-with-webview ,
https://developer.amazon.com/apps-and-games/blogs/2025/09/announcing-vega-os). Amazon says Fire OS continues.
WebGL support on Vega WebView not documented [Unv]. Account: Amazon developer, free [Inf]. Mac: Fire OS no (Android TV
emulator approximates); Vega has a virtual device [Unv]. **Prepare** (Fire OS: same APK, submit when the account
exists); **later** for Vega OS.

**ChromeOS.** Android apps from Play run on ChromeOS; the installed PWA already works there. Needs: keyboard/mouse
and resizable-window handling in the Android shell (the game already supports keyboard and mouse). No extra account.
Mac: no ChromeOS device/emulator worth using. **Prepare** (free with the Play release; test on a Chromebook later).

**Google Play Games on PC.** Since March 2025 Google makes mobile games available on PC by default with opt-out
(https://android-developers.googleblog.com/2025/03/making-google-play-best-place-to-grow-pc-games.html). Full
certification needs an x86-64 ABI for every native library (https://developer.android.com/games/playgames/pc-compatibility).
A Kotlin + system-WebView shell has **no native libraries**, so it is ABI-neutral [Inf] — the main blocker does not
apply. Needs mouse/keyboard play and no touch-only screens. Account: same Play account. Mac: no (Windows-only
developer emulator [Unv]). **Prepare** (comes with Play; decide opt-in vs opt-out once Steam/Electron exists, to avoid
two weaker PC versions).

**Mac through "Designed for iPad".** The iPad app runs on Apple-silicon Macs unless opted out; WKWebView works there.
It is the cheapest Mac App Store presence (same Apple account, no extra fee, Xcode destination "My Mac (Designed for
iPad)" runs it on this Mac). Weaker than Electron: iPad window chrome, the 60 fps WKWebView cap. **Prepare** (test it
on this Mac; decide whether the Mac App Store entry is the iPad app, a Mac Catalyst build of the Swift shell, or
nothing — Electron covers direct download and Steam).

**Mac App Store.** Options: (1) iPad app / Mac Catalyst (above); (2) Electron "mas" build (sandboxed, separate signing
and entitlements, Electron's private-API history with MAS review [Unv]). Account: existing Apple account. Mac: yes.
**Prepare** via Catalyst/iPad; not an Electron MAS build.

**Apple Vision Pro compatibility.** iPad apps run on Vision Pro by default, with an App Store Connect availability
checkbox; iOS 26 added a flag telling an iPad game it runs on visionOS; visionOS 26 raised memory limits and added
spatial controllers (WWDC25 guide https://developer.apple.com/wwdc25/guides/visionos/ ; https://developer.apple.com/videos/play/wwdc2026/287/).
**Risk:** on visionOS 2.4, controller input stopped reaching third-party WKWebViews (private `_setAllowGamepadsInput:`)
(https://bugs.webkit.org/show_bug.cgi?id=279538). Without pads the game is pinch-on-touch-controls, a poor fit.
Mac: needs the visionOS simulator runtime (not installed; an Xcode platform download). **Later**: untick Vision Pro
availability at first submission unless tested with a controller.

**Microsoft Store.** Free registration for individuals since Sept 2025 (https://blogs.windows.com/windowsdeveloper/2025/09/10/free-developer-registration-for-individual-developers-on-microsoft-store/);
accepts PWAs (PWABuilder) and packaged desktop apps (MSIX of the Electron build). The Store's PWA route would keep the
game on its real origin (like a TWA) [Inf]. Account: Microsoft Partner Center, free, owner must sign up. Mac: build
yes, test no (needs Windows). **Prepare** (MSIX target in the Electron build; submit when the account exists).

**itch.io.** Free account; hosts HTML5 uploads (reported 1,000-file / 500 MB zip limits; ~605 files fits — earlier
research) and downloadable builds (pushed with `butler`, needs an API key). The HTML5 upload runs in an iframe on an
itch.zone origin: the `bk_player` cookie (HttpOnly, Secure, **SameSite=Lax**, `docs/online-protocol.md:52`) is not sent
cross-site, and the server refuses foreign `Origin`s (`server/src/BillionaireKart.Server/Program.cs:118`,
`Web/Players.cs:45-52`, config `Kart:AllowedOrigins`); the uploaded copy also goes stale after two protocol bumps
(server accepts current and previous, `docs/online-protocol.md:22,60`). So an itch HTML5 upload is offline-only unless
the server changes. **Prepare**: an itch page with the Electron downloads plus a "Play in browser" link to the live
site; no HTML5 upload.

**Epic Games Store.** Self-publishing; multiplayer games must have crossplay across PC stores — we have it by
construction; EOS is optional (https://www.pcgamer.com/games/third-person-shooter/amidst-upset-over-space-marine-2-automatically-installing-epic-online-services-epic-says-pc-crossplay-is-a-requirement-for-all-multiplayer-games-on-its-store/).
Fee: $100 per title per third-party guides [Unv]; legal/tax onboarding; reported 4-week pre-launch review. Electron
builds acceptable [Unv]. Mac: build yes. **Later** (after Steam, same Electron build).

**GOG.** Curated; indie submission form, many rejections, slow replies; supports Windows/macOS/Linux builds
(https://docs.gog.com/quality-assurance/ , GOG forum threads). No Electron-specific rules found. **Skip for now**
(apply after Steam if the game has traction).

**Xbox (Edge browser or store app).** Edge on Xbox Series is Chromium; WebGL and the Gamepad API work, but the
browser grabs some buttons (Start/Select unreliable; "Game Controls" vs "Browsing Controls" modes)
(https://docs.webrcade.com/platforms/xbox/). The live site may already be playable there [Unv for this game]. A store
app means ID@Xbox / UWP on Xbox, where WebView2 is not available to UWP apps [Unv]. Account: ID@Xbox (application).
Mac: no. **Skip** the store app; **prepare** only by making sure Start/Back are not required in menus (pause also on
another button) — the owner can test the live site on an Xbox if he has one.

**PlayStation and Switch.** Closed developer programs with devkits; no web runtime for third-party games (PS5 ships
WebKit internally only — earlier research `precedents_and_rewrite_question.md:133`). HTML5 games reach consoles only
through porting houses that rewrite the runtime. **Skip.**

**Samsung Tizen and LG webOS smart TVs.** Both run web apps natively (Tizen `.wgt` with `config.xml`, registered in TV
Seller Office; LG IPK via LG Seller Lounge, which accepts individuals; LG QA needs a UX scenario document and
self-checklist) (https://developer.samsung.com/tv-seller-office/guides/applications/registering-application.html ,
https://webostv.developer.lge.com/distribute/app-approval-process , https://webostv.developer.lge.com/distribute/app-ecosystem).
Samsung documents the standard Gamepad API on TVs (https://developer.samsung.com/tv/develop/guides/user-interaction/gamepad).
A hosted app can point at the live origin, so cross-play is free [Inf]. Risks: weak TV GPUs for three.js, WebGL
flicker reports on Samsung (https://forum.developer.samsung.com/t/creating-games-for-samsung-tvs/21437), Samsung's
seller membership may require a business [Unv]. Mac: Tizen/webOS emulators are x86 VMs, not usable on Apple silicon
[Unv]; the webOS TV simulator is a desktop Chromium, not representative. **Later** (LG first, it accepts individuals).

**Meta Quest browser.** Quest Browser is Chromium; the live site can be played on a 2D panel today with a Bluetooth
pad [Unv]. Horizon Store now accepts **2D PWAs** packaged with Bubblewrap as a TWA (packaging guide updated
22 Jul 2026, https://developers.meta.com/horizon/documentation/web/pwa-packaging/ ;
https://developers.meta.com/horizon/documentation/web/pwa-submit-app/); Digital Asset Links needed; VRC
performance rule Quest.Performance.3 (startup time). TWA keeps the real origin → cross-play free. Account: Meta
developer (verification). Mac: no. **Later** (cheap once the Android/TWA tooling exists; a WebXR mode is a separate feature).

**Tesla and other in-car browsers.** Tesla's browser is Chromium-based and parked-only; no third-party app store.
Nothing to build. **Skip** (the website is the version). **Android Automotive / Android Auto games** went GA in
Sept 2026: parked-only, `android:appCategory="game"`, `android.hardware.type.automotive`, reviewed against car quality
rules, testable on the AAOS emulator (https://android-developers.googleblog.com/2026/09/bring-android-game-to-car-screen.html ,
https://developer.android.com/training/cars/parked/games). System WebView availability on AAOS head units [Unv].
**Later** (a manifest track of the same Android shell).

**Raspberry Pi and Linux handhelds.** x86 handhelds (Steam Deck, Legion Go, ROG Ally) are covered by the Electron
Windows/Linux builds. Pi 5: Chromium/Electron arm64 with WebGL2 over the V3D GLES 3.1 driver; frame rate for this game
unknown [Unv]. ARM retro handhelds (ROCKNIX etc.) lack a modern Chromium. Electron can emit `linux-arm64` cheaply.
Mac: no (no Linux VM set up). **Later** (add the arm64 Linux target only if someone asks).

**Cloud gaming services.** GeForce NOW onboards games already on Steam/Epic by publisher request; Xbox Cloud needs
Xbox publishing; running our own costs standing GPU fees. **Later/skip** (GeForce NOW after Steam, at no cost to us [Unv]).

**Discord Activities.** Web app in an iframe inside Discord desktop, web, iOS, and Android, using the Embedded App
SDK (`@discord/embedded-app-sdk`, npm) (https://docs.discord.com/developers/developer-tools/embedded-app-sdk ,
https://docs.discord.com/developers/activities/overview). All traffic goes through Discord's proxy at
`{clientId}.discordsays.com` with URL mappings set in the Developer Portal; CSP blocks anything unmapped; **WebSockets
work; WebRTC does not; cookies only if set for the discordsays.com domain with `SameSite=None; Partitioned`**
(https://docs.discord.com/developers/activities/development-guides/networking). What we would need: a Discord
application (free, owner's account); vendored SDK module loaded only when the page is inside Discord (`frame_id`
query param); URL mapping `/` → live origin so the game runs live code (cross-play intact); server changes —
`bk_player` must be `SameSite=None; Secure; Partitioned` for that context (or a Discord-OAuth-derived identity via
`authorize` → server token exchange with the client secret), and the discordsays origin added to `Kart:AllowedOrigins`;
map the Activity instance (`instanceId`, `getActivityInstanceConnectedParticipants`) to a room code so everyone in the
voice channel lands in one room. Earlier research: Krunker's player base "more than doubled" on Discord. Mac: yes
(Discord desktop + a dev URL mapping to a tunnel) once an account exists. **Prepare** — the best "other platform"
for a party game; needs owner sign-up and a small server change, so it waits.

**Messaging-app mini games.** *Telegram Mini Apps*: a bot (BotFather) opens the live URL in Telegram's in-app web
view; the page is top-level on our origin on mobile/desktop clients, so cookie and WebSocket work unchanged [Inf];
full-screen landscape and motion/orientation APIs exist (Bot API changelog; https://core.telegram.org/bots/webapps ,
https://telegram.org/blog/fullscreen-miniapps-and-more); gamepad support undocumented. Free; needs a Telegram account.
**Prepare (low cost, later priority).** *WeChat mini games* need a mainland entity and their own runtime — **skip**.
*LINE MINI App* is regional and business-only — **skip**. *YouTube Playables* is application-only and hosts a frozen
bundle without our online server [Unv] — **skip**. *Facebook Instant Games* hosts a frozen bundle, SDK required, online
cross-origin — **skip**. *iMessage* games are native extensions with tight memory — **skip**.

Summary table:

| Platform | Verdict | Account/fee | Try on this Mac |
|---|---|---|---|
| Apple TV App Store app | cannot ship without rewrite | Apple (have) | — |
| Apple TV sideload (private WKWebView) | build now, personal only, after probe | Apple (have) | yes, tvOS 27 sim |
| iPhone/iPad "Play on TV" | build now | Apple (have) | yes, Simulator external display |
| Android TV / Google TV | build now | Play $25 (not yet) | yes, after TV emulator image |
| Fire TV (Fire OS) | prepare | Amazon, free [Inf] | approx. via Android TV emulator |
| Fire TV (Vega OS) | later | Amazon | [Unv] |
| ChromeOS | prepare (free with Play) | Play | no |
| Play Games on PC | prepare (default-on) | Play | no |
| Mac via iPad/Catalyst | prepare | Apple (have) | yes |
| Vision Pro | later (opt out first) | Apple (have) | needs visionOS runtime |
| Microsoft Store | prepare | free, sign-up | build only |
| itch.io | prepare (downloads + link) | free, sign-up | n/a |
| Epic | later | ~$100 [Unv] | build only |
| GOG | skip for now | curated | — |
| Xbox | skip store; web may work | ID@Xbox | no |
| PlayStation / Switch | skip | closed programs | no |
| LG webOS / Samsung Tizen | later | LG free individual / Samsung [Unv] | no |
| Meta Quest | later | Meta dev | no |
| Tesla / cars | skip / later (AAOS) | Play | AAOS emulator |
| Pi / ARM Linux | later | none | no |
| Cloud services | later/skip | — | no |
| Discord Activity | prepare | Discord dev, free | yes once account |
| Telegram Mini App | prepare (low priority) | Telegram, free | yes once account |
| WeChat/LINE/Playables/FB Instant/iMessage | skip | — | — |

---------------------------------------------------------------------------------------------------------------------

## 3. Challenges to the working decisions

1. **Decisions 2 and 5 vs. App Review 4.7.2 / 2.5.2 (iOS, iPadOS, Mac-via-iPad).** 4.7 lets apps offer "HTML5 and
   JavaScript mini apps and mini games… not embedded in the binary", but 4.7.2 says "Your app may not extend or expose
   native platform APIs or technologies to the software without prior permission from Apple", and 2.5.2 forbids
   downloading code "which introduces or changes features or functionality of the app"
   (https://developer.apple.com/app-store/review/guidelines/). A live-first app whose live-loaded JS calls native
   haptics, Game Center, and rumble through a bridge fits that wording uncomfortably. This does not overturn the
   decision (the live code is the developer's own game, and a bundled identical copy ships in the binary), but the
   iOS submission should (a) keep the bundled copy a complete, reviewable game, (b) expose the bridge only to the
   app's own origin and the bundled copy, and (c) say so in the review notes. The iOS researcher should weigh this.
2. **Decision 2 on tvOS (and as a general caution):** "one save across both, held in a native-backed store" is right,
   but tvOS gives only ~500 KB of guaranteed local storage; WebKit's own storage (localStorage, the service-worker
   cache, the `bk_player` cookie) is purgeable. The native store on tvOS must be `NSUserDefaults`/iCloud KVS for the
   main save, Keychain for the identity cookie, and ghosts must be treated as disposable. The bridge's storage
   capability should not promise unlimited size.
3. **Decision 4 is fine, but "inert in a normal browser" should allow non-shell hosts.** Discord Activities and
   Telegram Mini Apps are hosts that are not our shells yet offer capabilities (participants, share, haptics in
   Telegram). Design `src/platform/` so a host adapter can be a shell bridge *or* a vendor SDK detected at run time.
4. **"No server authentication changes" holds only for the shells.** Discord (and any iframe host such as itch) needs
   `SameSite=None; Partitioned` cookies or a token, plus `Kart:AllowedOrigins` entries. Not needed now; flag it so
   nobody promises Discord "with no server changes".

---------------------------------------------------------------------------------------------------------------------

## Open questions

1. Does a dlopen'd WKWebView on tvOS 27 give WebGL2, Web Audio, Gamepad API, and JIT? (Probe §1.7; simulator first,
   then the owner's Apple TV — which model? A15 Apple TV 4K vs. A12 changes the memory answer.)
2. Does the owner have an Apple TV and controllers to test "Play on TV" over AirPlay, or a USB-C/HDMI adapter?
3. Racing with only a TV remote (Siri Remote, Android TV remote): add a remote control scheme (auto-gas), or declare a
   gamepad required (allowed on Android TV with `android.hardware.gamepad required="true"`, and on tvOS with metadata)?
4. Does the WKWebView in an external-display scene render at the external display's rate, and how hot does the phone
   get at 1080p/4K?
5. Mac App Store: iPad-on-Mac, Mac Catalyst, or skip in favor of Electron direct download + Steam?
6. Play Games on PC and Vision Pro: opt in or out at first release?
7. Is a Discord Activity wanted enough to justify the cookie/identity server change and a Discord developer account?

## Risks

- **tvOS private route breaks without notice** on any tvOS update (class names, process entitlements), and is
  sideload-only forever. Keep it isolated in its own target; never let it block the iOS build.
- **WebContent jetsam on Apple TV** (reported by AIOStreams) may make the 3D game unusable there even if WebGL2 works.
- **Gamepad input in non-Safari WebKit is gated on some Apple platforms** (visionOS precedent); if tvOS gates it, the
  shell must forward controllers over the bridge, which touches `src/core/input.js`.
- **iOS 27 scene-accessory regression reports** (forum 836437) — verify early on a real device.
- **TV hardware is weak** (Chromecast-class Android TV, smart TVs): the game may need a TV quality preset.
- **Frozen copies** (itch HTML5, Instant Games, Playables, console ports) drift past the server's protocol window and
  break online; only live-loading hosts keep cross-play by construction.
- **Store sprawl**: each extra store is an account, a listing, content ratings, and a review queue for one owner. Only
  Android TV belongs in the first wave.
