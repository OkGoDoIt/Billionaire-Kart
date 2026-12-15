# 04 Apple shell: iPhone and iPad (Swift, WKWebView, XcodeGen) and App Review

Author: design-phase research agent, 14 Dec 2026. Read-only phase; nothing built.
Legend: **[V-local]** verified on this Mac (SDK headers, tools, repo code). **[V-web]** verified on a fetched primary
or first-hand page (URL given). **[I]** inference or background knowledge, not verified here.

---

## 0. Summary for the lead

1. The shell is about 600 to 900 lines of Swift: a scene delegate, one view controller hosting one `WKWebView`, a
   `WKURLSchemeHandler` for the bundled copy, a navigation delegate that fails over, one `WKScriptMessageHandlerWithReply`
   bridge, and a few native services (haptics, controller rumble, share, keep-awake, orientation, save store, Game Center).
2. Live-first works technically with **no server change**: the page's origin is the real https origin, so the
   `bk_player` cookie, `/api`, `/ws`, and `Kart:AllowedOrigins` (`server/src/BillionaireKart.Server/Program.cs:118`,
   `Web/Players.cs:45,215`) behave exactly as in Safari. [V-local: code read]
3. The bundled copy must live at a **second origin** (`bkapp://game/`) because WKWebView cannot intercept `https`
   (WebKit throws if you register a handler for a scheme it handles; `WKWebViewConfiguration.h:212-227`) [V-local].
   An https page also cannot pull resources from a custom scheme (mixed content, [Apple forum 725916](https://developer.apple.com/forums/thread/725916)) [V-web].
   So "one save across both" needs the native save store, and it must be **injected synchronously at document start**,
   because `src/moved.js` and `src/core/save.js:86` read `localStorage` synchronously at boot (see section 4).
4. **tvOS has no WebKit at all**: the tvOS 27 SDK on this Mac contains `JavaScriptCore.framework`, `GameController`,
   `GameKit`, `CoreHaptics`, but no `WebKit.framework` (the iOS SDK has it). [V-local:
   `ls .../AppleTVOS.sdk/System/Library/Frameworks`]. A tvOS target cannot share this shell. See Challenges.
5. No public API lifts the 60 fps WKWebView cap in the iOS 27.1 SDK (no frame-rate property in any WebKit header) [V-local];
   WebKit bug 294338 is still NEW, last touched 2026-11-24 [V-web](https://bugs.webkit.org/show_bug.cgi?id=294338).
6. Building with the iOS 27 SDK: UIScene lifecycle is mandatory or the app will not launch
   ([TN3187](https://developer.apple.com/documentation/technotes/tn3187-migrating-to-the-uikit-scene-based-life-cycle)),
   a launch screen key is mandatory for upload (ITMS-90870,
   [TN3208](https://developer.apple.com/documentation/technotes/tn3208-preparing-your-apps-launch-screen-to-meet-app-store-requirements)),
   and `UIRequiresFullScreen` no longer stops resizing on iPhone or iPad
   ([TN3192](https://developer.apple.com/documentation/technotes/tn3192-migrating-your-app-from-the-deprecated-uirequiresfullscreen-key)) [V-web].
   A race cannot be forced to landscape full screen on iPad; `prefersInterfaceOrientationLocked` (iOS 26+) is a request.
7. App Review: live-first carries a real, extra 4.2 / 2.5.2 / 4.7 risk over bundle-only. My honest estimate (excluding the
   content/trademark risk that dominates, see the feasibility report): first-submission rejection on these guidelines
   about 25 to 40% live-first versus 15 to 25% bundle-only. Keep a costed Plan B (section 7.5).

---

## 1. Environment on this Mac [V-local]

- `xcodebuild -version`: Xcode 27.1 (27A9275). `xcodegen --version`: 2.46.0. XcodeGen changelog 2.45.1: "Added built in
  `.icon` folder support for IconComposer #1600"; 2.44.0: synchronized folders (`/opt/homebrew/opt/xcodegen/CHANGELOG.md:37,69`).
- Simulator runtimes: iOS 26.5, 27.0, 27.1; tvOS 27.0. Device types include iPhone 18 Pro / Pro Max, **iPhone Duo**
  (`com.apple.CoreSimulator.SimDeviceType.iPhone-Duo`), iPad Pro 13-inch (M5), iPad mini (A17 Pro), Apple TV 4K (3rd gen).
- Signing: one valid Apple Development identity in the keychain; Xcode prefs list team `R73F7TNT65`, teamType Individual;
  15 profiles under `~/Library/Developer/Xcode/UserData/Provisioning Profiles`. So `-allowProvisioningUpdates` with
  `DEVELOPMENT_TEAM=R73F7TNT65` should work for device builds without a new account.
- `xcrun devicectl list devices`: two paired physical iPhones (iPhone18,3 and iPhone19,4), both "unavailable" (not
  connected) at the time of checking. Several simulators named "Kart … QA" exist; per RULES they belong to others.

## 2. The game code the shell touches (paths and lines) [V-local]

| Concern | Where | Shell consequence |
|---|---|---|
| Fullscreen request on first tap | `src/game/app.js:225-229` (`requestFullscreen?.({navigationUI:'hide'})?.catch`) | Keep `WKPreferences.isElementFullscreenEnabled = false` (header default NO, `WKPreferences.h:79-82`). With it off the call is a no-op through optional chaining. The Capacitor crash in `WKFullScreenWindowController` is consistent with Capacitor turning that preference on [I]. Platform module should still skip it when the shell is present. |
| Orientation lock | `src/game/app.js:244` `screen.orientation.lock` | No-op in WKWebView [I]; replace with bridge `orientation.lock`. |
| Wake lock | `src/game/app.js:304` `navigator.wakeLock` | Unreliable in WKWebView (see 3.5); bridge `keepAwake` -> `UIApplication.shared.isIdleTimerDisabled`. |
| Audio session | `src/audio/audio.js:118-129` sets `navigator.audioSession.type='playback'` | Works from the page; native AVAudioSession is largely ignored by WebKit (3.6). |
| Rumble | `src/core/input.js:318-349` `vibrationActuator.playEffect`, `navigator.vibrate` | Neither works on iOS (WebKit bug 263022 NEW). Bridge `rumble` and `haptic`. |
| Tilt | `src/core/input.js:355-383` `DeviceOrientationEvent/DeviceMotionEvent.requestPermission` | WKUIDelegate permission method (3.7). |
| QR camera | `src/ui/online.js:87,521-525` (needs `isSecureContext`), worker `src/ui/qr-worker.js` | Works on live https origin with camera delegate; hidden on bundle (custom scheme not secure). |
| Share | `src/ui/share.js:226-238`, `src/ui/online.js:619`, `src/ui/menus.js:451` | `navigator.share` exists but is buggy on repeat calls (3.8); bridge `share`. |
| Install prompt / standalone | `src/ui/install.js:116-155`, `navigator.standalone`, display-mode | Must report "installed" in the app or the "Get the app / Play in the browser" prompt shows (seen in the earlier experiment). That copy would also be a 4.2 tell. |
| Online gate | `src/core/tally.js:13` `SERVER_HOSTS`, `src/game/app.js:341` | Live origin passes; `bkapp://game` fails, so Online is hidden on the bundle (intended). |
| Service worker | `index.html:127-134` | Registers only if `'serviceWorker' in navigator`; in WKWebView without app-bound domains it is absent [I, consistent with 3.1], so no change needed. |
| Saves | `src/core/save.js:2,86,89,109-110` key `billionaire-kart-v2` and `…:ghost:<track>:<cc>`; `src/core/tally.js:43-44`; `src/ui/install.js:41-98`; `src/moved.js:21-57` | Two origins = two `localStorage`s. See section 4. |
| Bundle contents | `tools/build-site.mjs:12-13` FILES index.html, sw.js, offline-shell.js, manifest.webmanifest; DIRS src, styles, assets, t, vendor/three/build, vendor/three/addons, vendor/uqr, vendor/jsqr | Extensions shipped: js 239, webp 215, mp3 81, png 20, jpg 14, html 13, css 7, woff2 2, json 1 (+ .webmanifest). About 31 MB. |
| Import map | `index.html:36-38` relative `./vendor/three/...` | Resolves against `bkapp://game/`; the Capacitor experiment ran the same map from `capacitor://localhost` on iOS 27 sim (prior notes, local_experiments §3) [V-web-equivalent: first-hand prior run]. |
| Icons | `assets/icons/` largest is 512 px, no alpha | App Store needs a 1024 px master (or an Icon Composer `.icon`). New art needed. |
| Universal links | nginx only serves `/.well-known/acme-challenge/` (`ops/nginx/billionaire-kart.conf:10`); `build-site.mjs` does not publish `.well-known` | An `apple-app-site-association` file needs a publish path (site change, not auth change). |

## 3. WKWebView facts for this game (iOS/iPadOS 26 and 27)

### 3.1 Service workers and App-Bound Domains
- `WKAppBoundDomains` (Info.plist array, max 10). Once the key exists, for non-listed domains "JavaScript injection,
  custom style sheets, cookie manipulation, and message handler use is denied" in all WKWebViews; with
  `limitsNavigationsToAppBoundDomains = YES` the restricted APIs (`evaluateJavaScript`, `addUserScript`,
  `window.webkit.messageHandlers`, cookie store set/get) are restored for listed domains and navigation elsewhere fails
  ("App-bound domain failure"). "local files, data URLs, and HTML strings are always treated as app bound domains". The
  check is top-frame only. [V-web: [WebKit blog, 2020-06-26](https://webkit.org/blog/10882/app-bound-domains/)]
- Service workers in WKWebView need both the key and the flag ("iOS blocks service workers in WKWebView by default")
  [V-web: [Masilotti, 2025-10-20](https://newsletter.masilotti.com/p/offline-mode-for-hotwire-native-apps)].
  Hotwire users saw "Ignoring user script injection for non app-bound domain" until a clean setup; it then worked
  [V-web: [hotwire-native-ios #188](https://github.com/hotwired/hotwire-native-ios/issues/188)]. So user scripts and
  message handlers do work in app-bound mode on listed domains.
- Custom schemes: [WebKit bug 213889](https://bugs.webkit.org/show_bug.cgi?id=213889) (FIXED r263874, 2020-07-02)
  "Custom URL schemes should be treated as app-bound"; the patch parses `WKAppBoundDomains` entries ending in `:` as
  schemes, sharing the 10 slots [V-web, details partly inferred]. So list `bkapp:` too if app-bound mode is used.
- **Recommendation:** do NOT turn on app-bound mode in v1. Reasons: the bundle already gives offline play; the
  WKWebView HTTP disk cache in the default data store already speeds repeat launches [I]; app-bound mode adds a
  failure class (every non-listed navigation fails, Hotwire "won't stick" reports) and a second offline copy that can
  drift from the bundle. Without it, `navigator.serviceWorker` is absent [I] and `index.html:127` skips registration.
  Revisit only if live loads are measurably slow. If enabled: list the live host, `localhost` for dev, and `bkapp:`.

### 3.2 Cookies and storage
- Use `WKWebsiteDataStore.default()` (persistent). `bk_player` is HttpOnly, SameSite=Lax, 400 days
  (`docs/online-protocol.md`, HTTP table) and first-party to the top-level page, so it persists like Safari's. The
  app's store is separate from Safari's (so `/api/handoff` stays relevant until universal links ship).
- Script-writable storage (localStorage) is subject to ITP rules; WebKit says Home Screen web apps have their own
  7-day counter, and Ionic reported WKWebView apps have no counter at all [V-web, pre-2025, via prior notes]. Not
  documented for 2026. The native save store removes the dependence.
- **App-only feature, no server change:** mirror `bk_player` into the Keychain via `httpCookieStore.getAllCookies` and
  restore with `setCookie` before the first load, so the player's handle and valuation survive app deletion/reinstall
  [I; APIs `WKHTTPCookieStore.h`; note `setCookies:` batch API is iOS 26+, `getCookiesForURL:` iOS 27+, V-local].
- iOS 26 added `WKWebView.fetchData(of:)/restoreData(_:)` and `WKWebsiteDataStore.fetchData/restoreData`
  (`WKWebView.h:704-716`, `WKWebsiteDataStore.h:96-102`) [V-local]; could back up web storage natively, but a plain
  JSON save store is simpler and works on iOS 17.

### 3.3 Gamepad API
- Safari is WKWebView-based, so the Gamepad API is present [V-web: [bug 205448](https://bugs.webkit.org/show_bug.cgi?id=205448) WORKSFORME].
  Pitfall: pads not detected unless the WKWebView is first responder at the right point during load
  [V-web: [bug 269292](https://bugs.webkit.org/show_bug.cgi?id=269292), FIXED, version unknown]. Call
  `webView.becomeFirstResponder()` after `didFinish` and on scene activation. Same for hardware keyboard events [I].
- Safari 26.1 fixed B button causing page to lose gamepad focus on iOS 26 (prior notes, Safari 26.1 release notes).
- `vibrationActuator` does not work on iOS/iPadOS/visionOS: [WebKit bug 263022](https://bugs.webkit.org/show_bug.cgi?id=263022)
  NEW, last modified 2025-02-28 [V-web]. Rumble via `GCController.haptics?.createEngine(withLocality: .default)` and
  Core Haptics. Mapping risk: web pad index vs `GCController.controllers()` order is not guaranteed equal; pass the web
  pad's `id` and index and match by vendor/product name plus connection order [I]; test with 2+ pads.

### 3.4 Fullscreen API
- `elementFullscreenEnabled` default NO (`WKPreferences.h:79-82`); `WKWebView.fullscreenState` documents that entering
  element fullscreen moves the WKWebView into a separate fullscreen window and leaves a placeholder (`WKWebView.h:634-642`)
  [V-local]. That reparenting is where the earlier Capacitor run crashed (`WKFullScreenWindowController _enterFullScreen`,
  UIKit hierarchy check, SIGABRT; prior notes §3). Leave it off; the shell is already full screen.

### 3.5 Screen Wake Lock
- Wake lock was broken in Home Screen web apps until Safari 18.4; the WebKit change routed it through a UI delegate
  because `idleTimerDisabled` "doesn't work in view controllers" and falls back to `UIApplication` if the client lacks
  the delegate (WebKit commit, 2023-04, via search summary of [bug 254545](https://bugs.webkit.org/show_bug.cgi?id=254545)).
  Whether a third-party WKWebView gets it is unconfirmed [I]. Shell sets `UIApplication.shared.isIdleTimerDisabled`
  through the bridge (on in races and menus while active; off in background).

### 3.6 Web Audio, silent switch, the player's own music
- Native `AVAudioSession` category set by the app is ignored by WKWebView audio; Web Audio is "ambient" (mixes, obeys
  the silent switch) [V-web, old: [WebKit bug 167788](https://bugs.webkit.org/show_bug.cgi?id=167788), forums 24464, 85256].
  The page-side `navigator.audioSession.type` (iOS 17+, W3C Audio Session draft) is the lever, and the game already sets
  `'playback'` (`src/audio/audio.js:123`) [V-local].
- Letting music keep playing: native can read `AVAudioSession.sharedInstance().isOtherAudioPlaying` and
  `secondaryAudioShouldBeSilencedHint` (plus `silenceSecondaryAudioHintNotification`) and tell the page; the game then
  uses `navigator.audioSession.type = 'ambient'` and mutes its music bus but keeps effects. Whether `'ambient'` in a
  WKWebView truly mixes with Music must be tested on a device [I]. Expose as an Options switch ("Keep my music playing")
  defaulting to on when other audio is playing at launch [I].
- Audio still needs a user gesture to start; `mediaTypesRequiringUserActionForPlayback = []` and
  `allowsInlineMediaPlayback = true` remove the media-element gate for the silent `<audio>` trick [I].

### 3.7 Permissions: camera and motion
- `WKUIDelegate webView(_:requestMediaCapturePermissionFor:initiatedByFrame:type:decisionHandler:)` iOS 15
  (`WKUIDelegate.h:165`) and `webView(_:requestDeviceOrientationAndMotionPermissionFor:initiatedByFrame:decisionHandler:)`
  iOS 15 (`WKUIDelegate.h:172`) [V-local]. Return `.grant` only when `origin` is ours and `frame.isMainFrame`, else
  `.deny`; this skips WebKit's own per-site prompt. The system camera prompt still appears and needs
  `NSCameraUsageDescription`. Add `NSMotionUsageDescription` too (harmless if unused) [I].
- getUserMedia needs a secure context; a custom scheme is treated as insecure in most reports
  ([Apple forum 725916](https://developer.apple.com/forums/thread/725916), [bug 204558](https://bugs.webkit.org/show_bug.cgi?id=204558))
  [V-web, mixed]. The game already gates the scanner on `isSecureContext` (`src/ui/online.js:87`).
- Better app-only answer to "scan a room code": universal links (the iPhone Camera app opens the app straight into
  the room), so in-game scanning matters less.
- iOS 27 adds a geolocation permission delegate (`WKUIDelegate.h:302`) [V-local]; not needed.

### 3.8 navigator.share
- Present in WKWebView since iOS 14 with reports that a second call throws a permission error until reload
  ([bug 216913 and forum reports](https://bugs.webkit.org/show_bug.cgi?id=216913)) [V-web, 2019-2022]. Use a bridge
  `share` backed by `UIActivityViewController`. On iPad it **must** set `popoverPresentationController.sourceView/
  sourceRect` or UIKit throws [I, long-standing UIKit rule]. Pass the share card image as base64 or a file URL.

### 3.9 Frame rate
- No public frame-rate API in iOS 27.1 WebKit headers (grep for frameRate/refresh found only macOS `NSRefreshController`)
  [V-local]. [Bug 294338](https://bugs.webkit.org/show_bug.cgi?id=294338): NEW; `CADisableMinimumFrameDurationOnPhone`
  "not working for WKWebView" (comment 2); 120 Hz only by disabling internal pref
  `PreferPageRenderingUpdatesNear60FPSEnabled`, a private API (comment 17) [V-web]. 2.5.1: "Apps may only use public
  APIs" [V-web]. Accept 60 fps.

### 3.10 Memory and process termination
- No documented WebContent/GPU memory limits [I]. Handle `webViewWebContentProcessDidTerminate(_:)`
  (`WKNavigationDelegate.h:167`) by reloading the current origin (or the bundle if offline) and telling the page it
  recovered (it will boot from the save). The GPU process can die silently leaving a black canvas; a shipped three.js
  game polls `isContextLost()` and watches draw counts, then reloads with a 3-per-10-minutes cap ([RAXXO, DEV](https://dev.to/raxxostudios/shipping-a-threejs-game-to-the-ios-app-store-31e1), via prior notes).
  Forward `UIApplication.didReceiveMemoryWarningNotification` to the page so it can drop a quality tier.

### 3.11 Debugging
- `isInspectable` iOS 16.4+, default NO (`WKWebView.h:688-691`) [V-local]. Set `#if DEBUG webView.isInspectable = true`.
  Safari > Develop > Simulator/device then inspects the page.

### 3.12 Other WebKit 26/27 additions worth knowing [V-local, header grep]
- iOS 26: `obscuredContentInsets`, `fetchData/restoreData`, `shouldGoToBackForwardListItem:willUseInstantBack:`,
  `WKHTTPCookieStore setCookies:`. iOS 26.4: `WKWebpagePreferences.securityRestrictionMode`.
- iOS 27: `WKContentWorldConfiguration`, `WKJSHandle`, `WKDOMNodeSnapshot`, `-[WKWebView loadURL:]`,
  `WKUserContentController addBuffer:name:contentWorld:` (pass bytes to a world without string-encoding; could carry the
  save blob, iOS 27 only), `WKNavigationAction.mainFrameNavigation`.
- An iOS 26 beta crash on custom-scheme pages with scripts was fixed in 26.0 beta 5
  ([forum 795083](https://developer.apple.com/forums/thread/795083)) [V-web summary].

## 4. The bundled copy: scheme handler, failover, one save

### 4.1 WKURLSchemeHandler
- Scheme `bkapp`, origin `bkapp://game` (needs a host so relative URLs and the import map resolve hierarchically).
  Check `WKWebView.handlesURLScheme("bkapp") == false` (registering a WebKit-handled scheme throws, `WKWebViewConfiguration.h:212-227`) [V-local].
- Serve from `Bundle.main.url(forResource: "Game", withExtension: nil)` (a folder reference holding the output of
  `node tools/build-site.mjs <dir>`). Normalize the path, reject `..`, default `/` -> `index.html`.
- Respond with `HTTPURLResponse(url:statusCode:httpVersion:"HTTP/1.1",headerFields:)` (not plain `URLResponse`) so
  status and headers exist: `Content-Type`, `Content-Length`, `Cache-Control: no-cache`, `Accept-Ranges: bytes`.
  Missing file -> 404 response (the game checks `r.ok`, `src/audio/audio.js:173`), not `didFailWithError`.
- MIME map (strict for module scripts, which must have a JavaScript MIME type): `.html` text/html; `.js`/`.mjs`
  text/javascript; `.css` text/css; `.json` application/json; `.webmanifest` application/manifest+json; `.webp`
  image/webp; `.png` image/png; `.jpg` image/jpeg; `.mp3` audio/mpeg; `.wav` audio/wav; `.woff2` font/woff2;
  `.svg` image/svg+xml; `.txt` text/plain; else application/octet-stream. Add `; charset=utf-8` to text types.
- Range: the game loads audio with `fetch` + `decodeAudioData` (`src/audio/audio.js:173,636`), so it sends no Range;
  only media elements do. Implement `bytes=a-b` / `a-` / `-n` -> 206 with `Content-Range: bytes a-b/total` anyway
  (20 lines) [I].
- Threading and stop: keep a set of live tasks; `webView(_:stop:)` removes the task; never call `didReceive`/`didFinish`
  on a stopped task (WebKit raises an exception) [I, widely reported]. Read files off-main, call task methods on main.
- Service worker on `bkapp:` will not run (not secure / not app-bound) and is not needed.
- `qr-worker.js` via `new Worker` on a custom scheme is unverified; irrelevant because scanning is hidden there.

### 4.2 Failover from live to bundle
Launch:
1. `NWPathMonitor` says `.unsatisfied` -> load bundle immediately (no spinner, no error page).
2. Else `load(URLRequest(url: live, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 10))` and start a commit
   timer (about 6 s; tunable constant). If `didCommit` has not fired, `stopLoading()` and load the bundle.
3. `didFailProvisionalNavigation`/`didFail` with `NSURLErrorDomain` -1009 notConnected, -1001 timedOut, -1003
   cannotFindHost, -1004 cannotConnectToHost, -1005 connectionLost, -1006 DNS, -1200 secureConnectionFailed, -1020
   dataNotAllowed -> bundle. Ignore `NSURLErrorCancelled` (-999).
4. `decidePolicyFor navigationResponse`: main-frame HTTP status >= 500 or a non-HTML content type -> cancel, bundle.
5. Boot failure after commit: the page's boot loader already has `BKBoot.fail()` (`index.html:124`); the platform module
   reports `boot.failed` over the bridge -> bundle.
6. Keep the native launch screen / a matching native splash view over the web view until the page sends `ready`, so
   there is never a white flash or browser error page (also the 4.2 tells reviewers look for). Set
   `webView.isOpaque = false` and background `#0b1026` (the manifest's background colour).
Mid-session:
- Losing the network on the live origin: stay; the game already handles online loss. Never swap origins mid-race.
- On the bundle, when the player chooses Online (or on next foreground at a menu with network back), the page asks
  `nav.goLive`; the shell loads the live origin. Next cold launch always tries live first.
- Version skew: the bundle ages while main deploys many times a day. It only runs offline single-player, but the save it
  reads may have been written by newer live code. `save.js` must tolerate unknown fields and newer versions (check
  before shipping) [I].
- External links: `decidePolicyFor navigationAction` allows main-frame navigation only to the live origin and
  `bkapp://game`; anything else (and `target=_blank`, via `createWebViewWith`) opens with `UIApplication.shared.open`.

### 4.3 One save across live and bundle (native-backed)
- Store: a JSON file in Application Support (`<container>/Library/Application Support/save.json`), atomic writes,
  excluded from nothing (it should back up to iCloud device backup). Files avoid the UserDefaults required-reason entry.
- Keys to mirror: `billionaire-kart-v2`, `billionaire-kart-v2:*` (ghosts), and the few tally/install keys the platform
  module chooses (not the install-prompt keys; in the app they are meaningless).
- Load path (synchronous): before each `load`, rebuild the user scripts: one `WKUserScript(source:
  "window.__bkSave = <json>; …hydrate localStorage when newer…", injectionTime: .atDocumentStart, forMainFrameOnly: true,
  in: .page)`. It runs before `src/moved.js` (first script in `index.html:13`) and the save read. Hydrate per key by a
  last-written stamp so a newer local value (written while the bridge was unavailable) is not clobbered.
- Write path: the platform module wraps `Storage.prototype.setItem/removeItem` for mirrored keys (or hooks `save.write`)
  and posts debounced `save.put {key,value,stamp}`, plus a flush on `pagehide`/`visibilitychange`. Native also asks for
  a flush on `sceneWillResignActive` via `callAsyncJavaScript` [I].
- iOS 27 `addBuffer(_:name:contentWorld:)` could replace the string-embedded JSON later; not needed.
- Optional app-only feature: sync the main save (not ghosts; size) through `NSUbiquitousKeyValueStore` (1 MB total)
  so iPhone and iPad share progress [I]; needs the iCloud KV entitlement (no new account).

## 5. The bridge on iOS

- Handler: `config.userContentController.addScriptMessageHandler(handler, contentWorld: .page, name: "bk")` with
  `WKScriptMessageHandlerWithReply` (iOS 14, `WKUserContentController.h:99`, `WKScriptMessageHandlerWithReply.h:91`):
  `window.webkit.messageHandlers.bk.postMessage(msg)` returns a Promise resolved with the reply or rejected with the
  error string [V-local, header comment].
- Guard every message: `message.frameInfo.isMainFrame` and `message.frameInfo.securityOrigin` in an allow-list
  {`https` + live host + 443, `bkapp` + `game`, and in Debug `http://localhost:<port>`}; reject otherwise. Validate the
  JSON shape (`{v, id, type, data}`) and cap sizes [I].
- Announcement: a document-start user script in `.page`, main frame only, which defines a frozen
  `window.__bkNative = {shell:'ios', version, caps:[…]}` **only if** `location.origin` is ours (user scripts are injected
  on every main-frame document regardless of origin). The web module in `src/platform/` keys off this; absent in a
  browser.
- Native -> page events: `webView.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('bk-native',{detail:e}))",
  arguments: ["e": payload], in: nil, in: .page)` (iOS 14+) avoids string escaping [I].
- Content worlds: keep the handler in `.page` because the game's own modules call it. A private `WKContentWorld.world(name:)`
  would hide it from the page, which is the opposite of what we need. iOS 27 `WKContentWorldConfiguration` adds nothing
  needed here [V-local header read].
- If app-bound mode were enabled, the handler and user scripts work only on listed domains (3.1).
- Capabilities to announce on iOS (proposal): `save`, `haptics`, `rumble`, `share`, `keepAwake`, `orientation`,
  `audioMix`, `gameCenter`, `deepLink`, `nav.goLive`, `memoryWarning`, `appInfo` (build, OS, device class), `review`
  (SKStoreReviewController request at a good moment), `openExternal`.

## 6. Project mechanics

### 6.1 Layout and XcodeGen (sketch, unbuilt)
```
apps/apple/project.yml
apps/apple/Shared/         Swift shared by future Apple targets (bridge, save store, scheme handler)
apps/apple/iOS/            SceneDelegate, GameViewController, Info.plist, PrivacyInfo.xcprivacy, AppIcon.icon
apps/apple/build/          gitignored: Game/ (build-site output), DerivedData/
```
```yaml
name: BillionaireKart
options:
  bundleIdPrefix: <reverse-DNS of the game's domain>
  deploymentTarget: { iOS: "17.0" }
  createIntermediateGroups: true
settings:
  base:
    DEVELOPMENT_TEAM: R73F7TNT65
    CODE_SIGN_STYLE: Automatic
    SWIFT_VERSION: "6.0"
    MARKETING_VERSION: "1.0"
    CURRENT_PROJECT_VERSION: "1"
targets:
  BillionaireKart-iOS:
    type: application
    platform: iOS
    deploymentTarget: "17.0"
    sources:
      - Shared
      - iOS
      - path: build/Game          # folder reference, copied as-is
        type: folder
        buildPhase: resources
    preBuildScripts:
      - name: Assemble game
        script: node "$SRCROOT/../../tools/build-site.mjs" "$SRCROOT/build/Game"
        basedOnDependencyAnalysis: false
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: <bundle id>
        TARGETED_DEVICE_FAMILY: "1,2"
        INFOPLIST_FILE: iOS/Info.plist
        ASSETCATALOG_COMPILER_APPICON_NAME: AppIcon
        ENABLE_USER_SCRIPT_SANDBOXING: NO   # pre-build script writes outside derived files
    entitlements:
      path: iOS/BillionaireKart.entitlements
      properties:
        com.apple.developer.associated-domains: ["applinks:<live host>"]
        com.apple.developer.game-center: true
```
- XcodeGen 2.45.1+ handles an Icon Composer `.icon` folder [V-local changelog]. Alternatively an asset catalog AppIcon
  with one 1024x1024 PNG without alpha [V-web forum reports, Icon Composer guide via search].
- Game Center and Associated Domains capabilities must also exist on the App ID; automatic signing with
  `-allowProvisioningUpdates` adds them for an existing team [I].
- tvOS: do not add a tvOS target that shares this shell (no WebKit on tvOS 27, section 0.4).

### 6.2 Commands (wrap each in `heavy.mjs` per RULES)
```
xcodegen generate --spec apps/apple/project.yml
xcrun simctl create "BK Native iPhone" com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro com.apple.CoreSimulator.SimRuntime.iOS-27-1
xcrun simctl create "BK Native iPad"   com.apple.CoreSimulator.SimDeviceType.iPad-Pro-13-inch-M5-12GB com.apple.CoreSimulator.SimRuntime.iOS-27-1
xcodebuild -project apps/apple/BillionaireKart.xcodeproj -scheme BillionaireKart-iOS -configuration Debug \
  -destination "platform=iOS Simulator,id=$UDID" -derivedDataPath apps/apple/build/DerivedData build
xcrun simctl boot $UDID && xcrun simctl install $UDID apps/apple/build/DerivedData/Build/Products/Debug-iphonesimulator/BillionaireKart-iOS.app
xcrun simctl launch --console-pty $UDID <bundle id>
xcrun simctl io $UDID screenshot shot.png ; xcrun simctl shutdown $UDID
# device
xcodebuild ... -destination "generic/platform=iOS" -allowProvisioningUpdates DEVELOPMENT_TEAM=R73F7TNT65 build
xcrun devicectl device install app --device <UDID> <path>.app
xcrun devicectl device process launch --device <UDID> <bundle id>
```
- Offline test: the simulator shares the Mac's network; test the bundle path with a Debug-only launch argument
  (`-BKForceBundle YES`) and a Debug-only live URL override (`-BKLiveURL http://localhost:<assigned port>`), which also
  serves the local online server for cross-play tests (no production rooms, per RULES) [I].

### 6.3 Minimum iOS: 17.0 (recommendation)
- Needs: WebGL2 (iOS 15), import maps (Safari 16.4), `navigator.audioSession` (17), `requestGeometryUpdate` (16),
  permission delegates (15), `isInspectable` (16.4) [V-local headers for the native APIs; I for web features].
- Guard iOS 26 APIs (`prefersInterfaceOrientationLocked`, `obscuredContentInsets`) with `#available`.
- Apple's floor is "target iOS 13 or later" since 9 Sep 2026 (prior notes); 17 costs few players by late 2026 [I].
  Consider 18.0 if `GCSupportsGameMode` behaviour or testing breadth argues for it.

### 6.4 Info.plist and manifests
- Scene manifest: `UIApplicationSceneManifest` with `UIApplicationSupportsMultipleScenes = NO` and one
  `UIWindowSceneSessionRoleApplication` config naming `SceneDelegate` (mandatory with the iOS 27 SDK, TN3187).
- Launch screen: `UILaunchScreen` dict with `UIColorName` (a `LaunchBackground` colour `#0b1026`) and optional
  `UIImageName` (logo). Required (ITMS-90870, TN3208).
- Orientations: iPhone `UISupportedInterfaceOrientations` = portrait, landscape left, landscape right (menus work
  upright, `README.md` Controls). iPad `UISupportedInterfaceOrientations~ipad` = all four (TN3192 prerequisite for
  resizable scenes). Do **not** set `UIRequiresFullScreen`.
- `UIStatusBarHidden = YES`, `UIViewControllerBasedStatusBarAppearance = YES`; VC returns `prefersStatusBarHidden = true`.
- `ITSAppUsesNonExemptEncryption = NO` (HTTPS/WSS through the OS only) [I, standard practice].
- `LSApplicationCategoryType = public.app-category.racing-games`; `LSSupportsGameMode = YES` (iOS 26+) and
  `GCSupportsGameMode = YES` (iOS 18+); Game Mode turns on when launched full screen; App Review rejects non-games that
  set it [V-web: [forum 782343](https://developer.apple.com/forums/thread/782343), [WWDC25 209](https://developer.apple.com/videos/play/wwdc2025/209)].
- `NSCameraUsageDescription`, `NSMotionUsageDescription` (player-facing strings; mark for owner review).
- `GCSupportedGameControllers` with `ExtendedGamepad` and `UIApplicationSupportsIndirectInputEvents = YES` [I].
- Privacy manifest `PrivacyInfo.xcprivacy`: `NSPrivacyTracking = false`, no tracking domains;
  `NSPrivacyAccessedAPITypes` only for what the Swift code uses: UserDefaults -> `CA92.1`; file timestamps -> `C617.1`;
  `ProcessInfo.systemUptime`/`mach_absolute_time` -> `35F9.1`; disk space -> `E174.1` [I for the reason codes; policy
  [V-web](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api):
  uploads without reasons are not accepted since 1 May 2024]. Avoid them in the shell where easy.
  `NSPrivacyCollectedDataTypes` and the App Store privacy label must also cover what the **web content** collects
  (guest ID cookie = identifier for app functionality; first-party analytics in `src/core/tally.js`) [I].

### 6.5 Orientation, windowing, chrome
- iPadOS 26/27 with the iOS 27 SDK: apps are resizable on iPad (and iPhone Duo inner screen); "Starting in iOS 27 and
  iPadOS 27, `UIRequiresFullScreen` no longer opts your app out of resizing on either platform"; the system resizes
  discretely. To lock during a race: override `prefersInterfaceOrientationLocked` and call
  `setNeedsUpdateOfPrefersInterfaceOrientationLocked()`; "The system does not guarantee that the
  `prefersInterfaceOrientationLocked` preference will be honored." A driving game is Apple's own example. [V-web TN3192]
  UIKit availability: iOS 26+, unavailable on visionOS/tvOS (`UIViewController.h:738-758`) [V-local].
- Unity reports for SDK 27: "Apple has not announced any exemption for games"; on iPhone Duo "There is no way to opt
  out of side by side functionality" and the inside screen behaves like an iPad (4:3) [V-web:
  [Unity, 2026-09-30](https://discussions.unity.com/t/info-ipados-27-sdk-27-adaptability-changes-iphone-duo-updates/1737980)].
  Forum report: iPadOS 26.x ignores `supportedInterfaceOrientations` when the device rotation lock is off
  ([forum 811216](https://developer.apple.com/forums/thread/811216)).
- So: the game must render at any window size and aspect (it already resizes, `src/render/gfx.js:130`) and keep its
  portrait "turn your phone" pause (`src/game/app.js:231-249`). On iPhone, during a touch race: `supportedInterface
  Orientations` -> `.landscape`, `setNeedsUpdateOfSupportedInterfaceOrientations()`, `windowScene.requestGeometryUpdate(
  .iOS(interfaceOrientations: .landscape))` (iOS 16), plus `prefersInterfaceOrientationLocked = true` on 26+. On iPad,
  send only the lock preference; never assume full screen. Observe `windowScene(_:didUpdateEffectiveGeometry:)` and
  `isInteractivelyResizing` (iOS 26) to avoid re-rendering mid-drag [V-local headers].
- Home indicator: `prefersHomeIndicatorAutoHidden = true` during races; `preferredScreenEdgesDeferringSystemGestures =
  .all` during touch races so the first swipe from an edge only reveals the indicator; call
  `setNeedsUpdateOfHomeIndicatorAutoHidden()` / `setNeedsUpdateOfScreenEdgesDeferringSystemGestures()` on change
  (iOS 11, `UIViewController.h:673,687`) [V-local]. Bridge `chrome {racing: bool}`.
- WKWebView chrome-killers: `scrollView.isScrollEnabled = false`, `bounces = false`, `contentInsetAdjustmentBehavior =
  .never`, `allowsLinkPreview = false`, `allowsBackForwardNavigationGestures = false`, `dataDetectorTypes = []`,
  `preferences.isTextInteractionEnabled = false` (iOS 14.5) only if menus have no text fields [I].

### 6.6 "Designed for iPad" on Mac and visionOS
- iPad apps are offered on Apple silicon Macs and visionOS unless opted out in App Store Connect [I]. WKWebView exists on
  both. Recommendation: opt **out** of Mac (Electron is the Mac product; two Mac listings confuse) and opt out of
  visionOS until tested; nothing in the shell needs to change to allow them later. `prefersInterfaceOrientationLocked`
  is unavailable on visionOS (header) [V-local]; guard it.

## 7. App Review

### 7.1 Text as it reads today [V-web, live page; the full page was truncated in fetch, these sections were read whole]
- **2.5.2:** "Apps should be self-contained in their bundles, and may not read or write data outside the designated
  container area, nor may they download, install, or execute code which introduces or changes features or functionality
  of the app, including other apps. …"
- **2.5.6:** "Apps that browse the web must use the appropriate WebKit framework and WebKit JavaScript. …" (we do).
- **4.2:** "Your app should include features, content, and UI that elevate it beyond a repackaged website. If your app is
  not particularly useful, unique, or "app-like," it doesn't belong on the App Store. …"; 4.2.2 "…web clippings…";
  4.2.3(ii) disclose and prompt before a required first-launch download.
- **4.7:** "Apps may offer certain software that is not embedded in the binary, specifically HTML5 and JavaScript mini
  apps and mini games, … You are responsible for all such software …"; **4.7.2:** "Your app may not extend or expose
  native platform APIs or technologies to the software without prior permission from Apple."
- **Developer Program License Agreement 3.3.1(B)** (fetched today): "an Application may not download or install
  executable code. Interpreted code may be downloaded to an Application but only so long as such code: (a) does not
  change the primary purpose of the Application by providing features or functionality that are inconsistent with the
  intended and advertised purpose of the Application (b) does not bypass signing, sandbox, or other security features of
  the OS; and (c) for Applications distributed on the App Store, does not create a store or storefront for other
  Applications." 3.3.1(C): no new features "through distribution mechanisms other than the App Store" without approval.
  3.3.1(E): an iOS app must work the same in iPad compatibility mode. [V-web, DPLA page]

### 7.2 What the evidence says
- The DPLA expressly allows downloaded interpreted code (our JS run by WebKit) if it keeps the app's purpose. 2.5.2's
  "introduces or changes features" is the reviewer's hook; enforcement in 2026 targeted app builders that run code
  generated after review (Replit, Vibecode, reported March 2026, via [appsubmitter](https://www.appsubmitter.io/blog/webview-app-rejected-guideline-2-5-2/)) [V-web secondary].
- Live-first first-party web apps do get approved: Hotwire Native (remote server-rendered HTML in WKWebView) apps pass
  "after a few back-and-forths", with 4.2 the recurring rejection, fixed by adding native UI and features
  ([Masilotti, 2023-08-14](https://masilotti.com/turbo-native-app-store-tips)) [V-web]. Developers report repeated 4.2
  rejections even with native features listed ([forum 835821](https://developer.apple.com/forums/thread/835821),
  [825080](https://developer.apple.com/forums/thread/825080)) [V-web titles via search]. A June 2026 thread asking how
  4.2 is judged for WebView apps got no Apple reply (prior notes, forum 829592).
- 4.7 rejection on record: "offering HTML5 games appears to be the primary purpose of your app" (2019,
  [forum 117933](https://developer.apple.com/forums/thread/117933)); that was a third-party game catalog. No Apple staff
  answered. [V-web]
- Bundled three.js/Capacitor games approved quickly (RAXXO 17 days; cpcai one metadata round) (prior notes) [V-web via notes].
- I found **no** first-hand report of a game whose own web code loads live with a bundled fallback, approved or rejected.
  The vendor "hybrid" pattern ("Remote URL online, bundled files as offline fallback") is described as a product option,
  not as review evidence ([appsubmitter](https://www.appsubmitter.io/blog/webview-app-rejected-guideline-2-5-2/)).

### 7.3 Risk estimate (guideline risk only; content/trademark risk is separate and larger, 60 to 85% per the feasibility report)
- Bundle-only, with native features: 15 to 25% first-submission rejection under 4.2. Near zero 2.5.2.
- Live-first + bundled fallback, disclosed, same native features: 25 to 40% first submission (4.2 more likely because
  the reviewer can find the identical public website; 2.5.2 and 4.7/4.7.2 become citeable because the bridge exposes
  native APIs to code not in the binary). After approval: low but non-zero chance an update review or a complaint
  triggers a 2.5.2 objection, since the web code changes daily without review. These numbers are judgement, not data.

### 7.4 What lowers the risk
1. The app works fully in airplane mode from first launch (bundle), with no spinner, no error page, no white flash.
2. Nothing in the app says "website": hide the install prompt, "Play in the browser", web links, canonical-URL shares
   that open Safari (shares should be universal links that open the app). The platform module enforces this.
3. Native features visible in the first minute: Game Center access point and achievements, haptics on touch, controller
   rumble, universal-link room invites, native share sheet, Game Mode. Two or three done well beat many half-done.
4. Review notes that state plainly: the app ships a full copy of the game; when online it loads the same first-party
   game from our server so iPhone, Android, PC, and web players race on one version; the native bridge answers only our
   own origins. Do not hide the behaviour (2.3.1 hidden-features risk).
5. The live code at review time equals the bundled code (submit from a commit that is live; pause risky deploys for the
   review window).
6. Bridge restricted to our origins and main frame (4.7.2 argument: this is not third-party software).
7. No purchases or sign-in on the web side.

### 7.5 Plan B if Apple rejects live-first
- Ship the same binary with a build setting that starts bundle-first (no code fork). The cost is on the server and web
  side: online play from `bkapp://game` is cross-origin, so it needs `bkapp://game` in `Kart:AllowedOrigins`, a server
  base URL in the client (about ten call sites listed in prior notes §1), and a guest token sent in a header and the
  WebSocket handshake instead of the SameSite=Lax cookie (prior notes §1, iOS notes §3). Keep this costed now.

## Challenges to the working decisions

1. **Decision 2 (live first) on iOS is weaker than on other stores.** The earlier research concluded that 4.2 plus 2.5.2
   "rule out an app that loads the live website" (feasibility report line 60). My reading: not ruled out (DPLA 3.3.1(B)
   allows downloaded interpreted code; Hotwire-style apps are approved), but it adds roughly 10 to 15 points of
   first-submission risk and an ongoing post-approval risk, and 4.7.2 gives a reviewer a clean reason to object to a
   native bridge serving non-binary code. Keep live-first, but treat Plan B (7.5) as a required, costed fallback, not an
   afterthought, and submit to Apple last as the feasibility report advised.
2. **Apple TV cannot be a WKWebView shell.** Verified on this Mac: the tvOS 27 SDK has no WebKit.framework. "A tvOS
   target sharing sources" can share the bridge-free Swift (save store, Game Center, controller code) but not the game.
   Real options: (a) skip Apple TV; (b) AirPlay: the iPhone/iPad app drives the TV through screen mirroring (works
   today with no code) or an external-display scene (TN3187 mentions `windowExternalDisplayNonInteractive` scenes) where
   the TV shows the race and the phone shows controls, which needs a second render target in the page and is a large
   project; (c) a native renderer port (out of scope). Recommend (a) plus documenting (b) as the TV story.
3. **One save via a native store must be synchronous at document start**, not an async bridge call, because the game
   reads `localStorage` synchronously before any module runs. This is a design constraint on decision 2/4, not a reversal.
4. **Service workers in the app: recommend leaving them off on iOS** (no app-bound domains), contrary to the implied
   "service worker stays same-origin" in decision 2. It costs nothing (registration is skipped automatically) and avoids
   app-bound-mode failure modes and a third copy of the game.

## Open questions
- Does `navigator.audioSession.type = 'ambient'` in a WKWebView mix with Music and other apps on iOS 26/27? (device test)
- Does `navigator.wakeLock` work in a plain WKWebView on iOS 26/27, or only in Safari / Home Screen apps? (device test;
  the bridge makes it moot)
- Gamepad index to `GCController` mapping for rumble with 2 to 4 pads (device test).
- Is `bkapp://game` a secure context in iOS 27 (reports conflict)? Matters only for `crypto.randomUUID` (handled,
  `src/core/tally.js:35`) and scanning (hidden).
- Do `new Worker()` and module workers load through a WKURLSchemeHandler on iOS 27? (only the QR worker; low stakes)
- Bundle id and display name (store-safe title is a content decision in the feasibility report).
- Should iPhone menus allow portrait in the app (as on the web) or be landscape-only? Landscape-only menus on iPhone are
  simpler but iOS 27 resizing on iPhone Duo makes "any size" mandatory anyway.
- iCloud key-value save sync: wanted? (entitlement only, no account)
- Where to publish `apple-app-site-association` (a site path outside `build-site.mjs`'s list, or a server route).

## Risks
- Review risk of live-first (section 7). Mitigation: 7.4; fallback: 7.5.
- The live site is deployed many times a day; a bad deploy breaks every iPhone app instantly (and during App Review).
  The boot-failure failover (4.2 step 5) helps only for hard failures.
- Version skew between bundle and live saves (4.2). Needs forward-tolerant save parsing.
- iPadOS 27 / iPhone Duo resizing: Game must handle arbitrary aspect ratios and windowed portrait during races; Apple
  may not honour the orientation lock.
- 60 fps cap on ProMotion devices; no public fix.
- Silent GPU-process kills (black screen) on memory pressure; needs the page-side watchdog.
- The iOS 27 SDK will likely become mandatory around April 2027 (Unity's expectation) [V-web secondary]; we are already on it.
- Privacy label must describe web-side data collection; a mismatch is a rejection reason.
- Earlier simulator logs showed `'WEBP' … initImage failed err=-50` noise in WKWebView; check on device.
- The fetched App Review page was truncated after section 3.2.2 in one read; 2.3.1 and 3.3.x wording were not re-read
  today.
