# 20 · Native apps architecture (the specification every builder works from)

Status: design of record for the native-apps effort, written 14 Dec 2026 from notes 01 to 10 in this folder and a re-read of
the code in `/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps` (branch `claude/native-apps`, level with
main at `be27f63`), revised the same day against the two adversarial reviews (`21-review-security-store.md`,
`21-review-feasibility.md`; outcome per finding in "Review record" at the end). Line numbers are from that commit and
will drift; the named function is the anchor.

Marks: **[V]** verified in code, on this Mac, or in a cited first-party source (by me or by the cited note). **[I]**
inference that a builder must confirm; every [I] that a package depends on is repeated under "Risks". All names in
this document (commands, events, fields, files) are exact; use them as written.

Contents: 1 Decisions · 2 Repository layout · 3 Bridge contract · 4 Web platform layer · 5 Loading, fallback, save,
identity, links, service worker · 6 Haptics and rumble · 7 Achievements, leaderboards, status · 8 Feature matrix ·
9 Apple TV and other platforms · 10 Per-shell build notes · 11 Local test recipe · 12 Work packages · Open questions ·
13 Risks and real-hardware checks · Review record.

---------------------------------------------------------------------------------------------------------------------

## 1. Decisions

| # | Decision (as it now stands) | Status | One line of reasoning |
|---|---|---|---|
| D1 | No rewrite. Thin native shells host the same web game. | Confirmed | Every platform except Apple TV has a web view that runs the game; the race sim stays one codebase, so cross-play stays exact. |
| D2a | Android and Electron start **live**: they load the game from the live origin, so app players run exactly the web code. iOS reads its start mode from the Info.plist key `BKStartMode`; the **first iOS submission uses `bundled`** (D2e) unless the A1 throttled-network cold-launch measurement (13, "iOS launch") shows live reaching the title in under 2 s. Online play runs live code on every shell, always. | **Changed for iOS** | Cross-play needs live code online: karts are owner-simulated and the server's version guard covers only the wire format (`Wire.Proto = MinProto = 1`, `server/.../Rooms/Model.cs:56-58`; `ONLINE_PROTO = 1`, `src/game/app.js:22`) [V]. For single-player on iOS the bundle is faster (no service worker, code served `Cache-Control: no-cache`, ~110 module revalidations per cold launch: `ops/nginx/billionaire-kart.conf:36,41`) and reads better in review, at no cost to cross-play. |
| D2b | A full copy of the game (the `tools/build-site.mjs` folder, stamped) ships inside every app and runs on its **own origin** when the live site cannot be reached. | Amended: one design on every shell | iOS cannot serve the bundle on the live origin; one separate-origin design everywhere is simpler than an Android/Electron same-origin variant and keeps the live service worker from caching older bundled files. |
| D2c | Live or bundled is decided by an **explicit probe** (`GET <liveOrigin>/version.txt`, 3 s) before loading, plus load-failure triggers after. | Amended (added) | The live service worker answers an offline navigation with cached `index.html` (`sw.js` navigate fallback), so load events alone cannot detect "offline" [V note 07]. |
| D2d | One save across live and bundled, held in a native string store that is injected **synchronously at document start** and mirrored by the web layer. | Amended (mechanism fixed) | `Save` reads `localStorage` synchronously in `App`'s constructor (`src/core/save.js:84-88`, `src/game/app.js:31`), so an async bridge read is too late. |
| D2e | Bundled-first is a supported start mode: offline modes run from the bundle, and choosing Online loads the live origin. | Added (built from day one) | Same live/bundled machinery, no server change. It answers a **4.2** objection and launch speed only: going online still runs live code with the bridge, so it does not answer 2.5.2 or 4.7.2. Changing `BKStartMode` is a new binary and a new review (it is in Info.plist on purpose; a remote switch would be hidden behaviour, 2.3.1). |
| D2h | **Plan B, costed and not built:** the bundle stays the app even online and talks to the server across origins: `bkapp://game` added to `Kart:AllowedOrigins`; a server base URL in the client for every `/api` and `/ws` call site; a guest token sent in a header and in the WebSocket handshake next to the `bk_player` cookie (the SameSite=Lax cookie is not sent cross-site). | Added | The only answer to a 2.5.2 / 4.7.2 rejection (note 04 §7.5). Cost: one server change touching identity (lead decision), about ten client call sites, and a bundle that must match the live physics and track list, so the app would need an update with every gameplay deploy. Built only after such a rejection. |
| D2f | The service worker is an optimisation, never relied on. Left as is on the live origin in Android and Electron; absent in WKWebView (no App-Bound Domains); never registered on the bundled origin. | Amended | WKWebView runs service workers only with `WKAppBoundDomains` + `limitsNavigationsToAppBoundDomains`, which also restricts user scripts and message handlers [V notes 02, 04]. |
| D2g | `cleanSave` must carry unknown data through untouched (unknown top-level sections, unknown settings keys, unknown fields inside every known section and its entries, unknown numeric `stats` keys), and that change ships to the web **before** any shell bundles a copy. New per-player records that must survive merges are stored as numeric `stats` keys, which every shipped `better()` merges by max. | Amended (precondition) | An older bundled copy writing the shared save would otherwise delete newer data: `cleanSave` (`src/core/save.js:65-78`) rebuilds `stats` from `DEFAULTS.stats` keys only and `online` as `{name}` [V]; `better()` (`src/moved.js:65-83`) merges only `best`, `trophies`, and numeric `stats` [V]. |
| D3a | iPhone and iPad: Swift + WKWebView, project generated by XcodeGen. | Confirmed | |
| D3b | Android phones, tablets, Android TV / Google TV, ChromeOS: Kotlin + `android.webkit.WebView`, one APK/AAB. | Confirmed | TV forbids a TWA (TV-WB) [V note 06]; one shell covers all Android forms. |
| D3c | Windows, macOS, Linux / Steam Deck: Electron. The renderer sandbox is never turned off while live content loads: if it cannot start under the Steam Linux runtime, the Deck build runs the bundle only (no live origin, so no Online) or the Windows build under Proton is shipped instead. | Confirmed, amended | Mac App Store presence, if wanted later, comes from the iPad app on Apple-silicon Macs, not an Electron `mas` build. Remote code in an unsandboxed renderer is not acceptable. |
| D3d | **Apple TV: no App Store tvOS app.** The shippable TV route is "Play on TV" inside the iPhone/iPad app (iOS 27 `UISceneAccessory.externalNonInteractive`). A sideload-only tvOS target is built only if a one-hour probe passes, and is never uploaded. | Amended | The tvOS 27 SDK has no `WebKit.framework`, and `BrowserEngineKit` is unavailable on tvOS [V on this Mac, notes 01, 04, 08, 09, 10]. |
| D4 | One bridge contract: JSON messages, capability-based, additive. The web side lives in `src/platform/`, deployed with the site, inert in a browser. | Confirmed, sharpened | Section 3 fixes the exact names. One generic `app.state` message feeds status, presence, and access-point placement. |
| D5 | App-only features go through the bridge. Controller rumble goes native on iOS and Android; desktop keeps the Gamepad API's own rumble. **Carve-out: privacy permissions (camera, motion) are never granted silently to page code**: camera goes through the platform's own prompt (iOS) or is granted only while the player is on the scan screen (Android, Electron); motion is granted only after the player answered the game's own flick card (3.6.9). | Amended | iOS WebKit never builds `vibrationActuator` (Mac only, compile-time) [V note 05]; Android WebView support is unproven [V note 06]; Chromium desktop already rumbles [V note 07]. Apple 4.7.3: no sharing of "privacy permissions to any individual software offered in your app without explicit user consent in each instance" [V, guidelines fetched 14 Dec]. |
| D6 | Each app starts as a new guest player. Moving browser progress into the app uses the existing `#moved=` save format through a `bkart://` link, and the app asks the player to confirm before anything is merged; moving the online identity needs a small server route and waits for the lead's decision. | Added | Native web views do not share storage or cookies with Safari or Chrome [V by construction, notes 08, 09]. Any app or page can fire a `bkart://` link, so an import must never be silent in the app. |
| D7 | Store prerequisites are part of the build: a privacy and support page on the site, and a "delete my online data" control with its server route (package L1, wording for owner approval). Leaderboard scores come only from races finished in this session while signed in (no backfill from the save). | Added | Both stores require a privacy policy URL and a support URL; Apple 5.1.1(v) requires deletion where accounts are created, and guest handles appear publicly on the Rich List. Backfill would let one crafted link post fake scores under a player's Game Center identity. |

### Challenges to the working decisions

1. **Decision 3 cannot cover Apple TV** (strong, verified on this Mac): no `WebKit.framework` in
   `AppleTVOS.sdk/System/Library/Frameworks`, and `BrowserEngineKit` classes are `API_UNAVAILABLE(tvos)`. JavaScriptCore
   alone has no DOM, WebGL, Web Audio, or WebSocket. A public tvOS app is a renderer and UI port (3 to 9 months, note 10
   §1.3). Amended as D3d.
2. **Decision 2 on iOS: live-first is not the right first submission** (changed, D2a). Guidelines 2.5.2 (downloaded code
   that changes features), 4.7.2 (exposing native APIs to software not in the binary), and 4.7.3 (privacy permissions
   shared without per-instance consent) fit a live-loaded game with a native bridge uncomfortably. Not ruled out: the
   Developer Program License Agreement 3.3.1(B) allows downloaded interpreted code that keeps the app's purpose, and
   live-first web apps do pass review (note 04 §7). Estimate 25-40% first-submission rejection live-first versus 15-25%
   bundled for these rules alone (note 04, judgement). On iOS the bundle is also faster to launch. So iOS submits
   bundled-first (D2e) unless the A1 measurement says live is under 2 s; Online is live on every shell. D2e answers
   4.2 and launch speed; only D2h (costed, unbuilt) answers 2.5.2 / 4.7.2. 4.7.3 is answered by D5's carve-out.
   Android and Electron stay live-first (the service worker makes repeat launches fast; Play allows JavaScript in a
   web view).
3. **Decision 2's "service worker stays same-origin"** does not hold on iOS (D2f), and the service worker defeats
   load-error detection on Android and Electron (D2c).
4. **Decision 2's "one save" has a version-skew hole** (D2g): fix `cleanSave` first, including fields nested inside
   known sections, and make the native store refuse stale writes (compare-and-set, 3.6.1).
5. **Decision 2 leaves existing web players behind** (D6): the app is a fresh guest. The local save can move with no
   server change; the Rich List identity cannot.
6. **Decision 5 is incomplete for pads**: pad rumble on iOS must be native, which makes "which web pad is which native
   pad" a contract problem (solved in 3.6.11 by a `pads.changed` table matched in JS).
7. **Decision 5 must not cover privacy permissions** (D5 carve-out, Apple 4.7.3).
8. **Decision 2 makes the live origin the trust root of every app**: a bad or compromised deploy to main reaches every
   installed app with the bridge. Hardening: a Content-Security-Policy on the live origin (package S1, 5.8), side-effect
   commands rate-limited and https-only (3.4), no silent permissions (D5), confirm before imports (D6), no leaderboard
   backfill (D7).
9. **The largest App Store risk is content, not code**, and live-first removes the feasibility report's cheapest
   mitigation (a store-safe content variant). Real logo pins, the Apple Park track, and real people (guidelines 5.2.1,
   4.1(c), 5.2.5, 1.1.1; the feasibility report rates the first Apple submission 60-85% likely rejected on these,
   `reports/Native app and Steam port feasibility.md:64-87`). This is an owner decision before the first submission
   (Open questions 1). The contract reserves the capability `content.storeSafe` (3.6.15) so the web could, if the owner
   chooses, show store-safe art when a shell announces it without branching on `store`.
10. Rejected challenge: note 06 proposed serving the bundle on the live origin on Android. Rejected for uniformity (D2b).

---------------------------------------------------------------------------------------------------------------------

## 2. Repository layout

```
apps/
  apple/                       Swift shell (iPhone, iPad; later the tvOS probe)
    project.yml                XcodeGen spec (committed); BillionaireKart.xcodeproj is generated, gitignored
    Shared/                    platform-neutral Swift: BridgeHost, SaveStore, BundleSchemeHandler, LoadController,
                               LinkRouter, Haptics, Pads, Services (Game Center)
    iOS/                       SceneDelegate, GameViewController, TVSceneDelegate, Info.plist,
                               BillionaireKart.entitlements, PrivacyInfo.xcprivacy, Assets.xcassets (AppIcon,
                               LaunchBackground), BillionaireKart.gamekit (Game Center local config)
    TVProbe/                   only if the probe in 9.3 passes; sideload-only target, never archived for ASC
    .gitignore                 build/, *.xcodeproj/, DerivedData/, *.xcuserstate
    build/                     generated: Game/ (stamped site), DerivedData/
  android/                     Kotlin shell (phone, tablet, TV, ChromeOS)
    settings.gradle.kts, build.gradle.kts, gradle.properties, gradlew, gradlew.bat, gradle/wrapper/* (committed)
    app/build.gradle.kts, app/proguard-rules.pro
    app/src/main/AndroidManifest.xml
    app/src/main/kotlin/com/okgodoit/billionairekart/   MainActivity, Shell (load controller), Bridge, SaveStore,
                               SiteAssets (PathHandler), Haptics, Pads, Links, Share
    app/src/main/res/          mipmap icons, drawable/banner.png (320x180), xml/file_paths.xml,
                               xml/data_extraction_rules.xml, xml/backup_rules.xml, xml/network_security_config.xml
                               (debug source set only), values/themes.xml
      (one build flavour in v1; P2 splits `play` and `plain` flavours when Play Games Services work starts)
    .gitignore                 .gradle/, build/, local.properties, *.jks, *.keystore, app/src/main/assets/site/
  desktop/                     Electron shell (Windows, macOS, Linux, Steam Deck)
    package.json, package-lock.json   own dependencies; the game's root package.json is untouched
    main.js, preload.js, load.js (live/bundled), store.js, window.js, links.js, smoke.js, update.js (update notice),
    steam.js (prepared)
    scripts/package.mjs        @electron/packager driver (per-OS folders + zips), scripts/icons.mjs (.ico/.icns)
    .gitignore                 node_modules/, out/, game/
  shared/
    probe.html                 bridge test page: exercises every capability through src/platform/bridge.js;
                               served by the local dev server at /apps/shared/probe.html (not published); opened in a
                               debug shell with the start-path override (10.x, 11)
    icon-1024.png              app icon master (after the owner picks a design)
src/platform/                  the web side of the bridge (section 4); published with the site
src/content/achievements.js    achievement and leaderboard content (section 7); published
privacy/index.html             privacy and support page (package L1; wording for owner approval); published
app-version.json               latest desktop version and download page for the update notice (10.3); published
.well-known/                   apple-app-site-association, assetlinks.json (published; section 5.6)
tools/build-site.mjs           gains --stamp (builds from committed content, writes version.txt and bundle.json),
                               'privacy' and '.well-known' in DIRS, 'app-version.json' in FILES, and a hard
                               exclusion of assets/bliss.jpg
tools/platform-check.mjs       Playwright check of src/platform/ against a fake shell (joins `npm test`, not test:race)
.github/workflows/apps.yml     builds and smoke-tests the shells; never gates the site deploy
```

- **Bundled copy:** every shell build runs `node tools/build-site.mjs <dir> --stamp` (iOS: XcodeGen pre-build script into
  `apps/apple/build/Game`; Android: Gradle `Exec` task into `app/build/generated/site-assets/site`, added as an assets
  source dir; Electron: `scripts/package.mjs` into `apps/desktop/game`, shipped as an `extraResource` outside ASAR).
  `--stamp` copies from `git archive HEAD` extracted to a temporary folder (exactly as `ops/deploy.sh:52` does), never
  from the working tree, so ignored files and uncommitted edits never ship and the stamp is honest; it writes
  `version.txt` (the `git rev-parse HEAD` SHA, same format `ops/deploy.sh:54` writes on the server) and `bundle.json`
  `{"sha":"<40 hex>","builtAt":"<ISO time>","contract":1}`. In every mode, stamped or not, the copy filter drops
  `assets/bliss.jpg` (the owner's private photo is gitignored but present in working trees). Nothing generated is
  committed. Build scripts started by Xcode or Android Studio first run `export PATH="/opt/homebrew/bin:$PATH"` (their
  PATH has no Homebrew `node`).
- **Committed:** sources, `project.yml`, Gradle wrapper, `package.json`/lock of `apps/desktop`, `.well-known/*`, icon master.
- **Generated, gitignored:** `.xcodeproj`, DerivedData, Gradle `build/`, Electron `out/` and `game/`, the stamped site,
  `/version.txt` at the repo root (add `/version.txt` to the root `.gitignore`; the local recipe writes one).
- Bundle id / package / app id: proposed `com.okgodoit.billionairekart` everywhere (owner to confirm; permanent on Play).
  Electron `productName` "Billionaire Kart" (sets the userData folder; never change it). Custom URL scheme `bkart`.

---------------------------------------------------------------------------------------------------------------------

## 3. THE BRIDGE CONTRACT (version 1)

### 3.1 Announcement: `window.BKShell`

Every shell makes `window.BKShell` exist **before any page script runs**, and only when `location.origin` is an allowed
origin (3.4). A normal browser has no `BKShell`; the web layer is then inert.

| Shell | How BKShell gets there |
|---|---|
| iOS | `WKUserScript(source:, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page)`; the script checks `location.origin` against the allow-list baked into its text before defining anything. Rebuilt (`removeAllUserScripts` + add) before every load the shell starts, after each native store write (debounced 1 s), and right after `launchUrl` has been delivered (so it is `null` from then on). A load the page starts itself (`location.reload()` at `app.js:365`, `conn.js:112`, `online.js:204`, `index.html:71`) therefore gets the current snapshot. |
| Android | `WebViewCompat.addDocumentStartJavaScript(webView, script, allowedOriginRules)` (androidx.webkit `DOCUMENT_START_SCRIPT`); the returned `ScriptHandler` is removed and re-added at the same moments as on iOS. The script's first line returns unless `window === window.top` (the API injects into every frame whose origin matches, not only the main frame). `WebViewCompat.addWebMessageListener(webView, "BKNative", allowedOriginRules, listener)` provides the transport object the script wraps. Origin rules are exact strings, never `*`. |
| Electron | Sandboxed preload: checks `location.origin` and `window === window.top`; gets the snapshot with `ipcRenderer.sendSync('bk:boot')` (main validates the sender frame and origin exactly as for `bk:msg`, 3.4, and answers `null` otherwise); `contextBridge.exposeInMainWorld('BKShell', {...})`. The preload asks on every page load, so the snapshot is always current. |

Shape (all fields required unless marked optional):

```js
window.BKShell = {
  v: 1,                          // contract major version the shell speaks
  platform: 'ios' | 'android' | 'desktop',
  os: 'ios' | 'ipados' | 'android' | 'windows' | 'macos' | 'linux',
  form: 'phone' | 'tablet' | 'tv' | 'desktop' | 'handheld',   // handheld = Steam Deck and similar
  store: 'appstore' | 'play' | 'amazon' | 'steam' | 'direct' | 'dev',
  shellVersion: '1.0.0',         // marketing version of the app
  shellBuild: '42',              // build number
  caps: ['store', 'live', ...],  // capability strings, section 3.6; order irrelevant
  mode: 'live' | 'bundled',      // which copy this page is: computed by the injected script from location.origin
                                 // (the shell's bundled origin → 'bundled', else 'live'), never baked in
  liveOrigin: 'https://billionaire-kart.okgodoit.com',   // debug builds: e.g. 'http://localhost:5210'
  liveAvailable: false,          // bundled pages: the shell's latest probe answer at injection time; later changes
                                 // arrive as app.liveAvailable (3.6.2). Always false on a live page.
  bundledBuild: '<40-hex sha>',  // from the bundle's version.txt
  launchUrl: null | '<https URL on liveOrigin>',   // a deep link that started this load (section 5.6); delivered once
  save: { '<key>': { v: '<string>', at: <ms epoch> } },   // native store snapshot (3.6.1); {} if empty
  units: null | 'metric' | 'ussystem' | 'uksystem',   // optional; only a measurement system the player chose in the system's settings
  insets: { t: 0, r: 0, b: 0, l: 0 },   // optional; CSS px; Android/TV only
  post(msg) {},                  // function: send one JSON string to the shell
  listen(fn) {},                 // function: fn(jsonString) for every message from the shell; buffered until first call
};
```

- `form` rules: iOS: `UIDevice.userInterfaceIdiom` phone/pad. Android: TV if `UiModeManager.currentModeType ==
  UI_MODE_TYPE_TELEVISION` or `FEATURE_LEANBACK`; desktop if `org.chromium.arc` or `com.google.android.play.feature.HPE_EXPERIENCE`;
  tablet if smallest width ≥ 600dp; else phone. Electron: `handheld` if env `SteamDeck=1`, or on Linux when
  `/sys/devices/virtual/dmi/id/board_vendor` (trimmed) is `Valve`; else `desktop`.
- `post` and `listen` are the only functions. They are transport wrappers each shell's document-start script (or
  preload) defines; the page never touches `webkit.messageHandlers`, `BKNative`, or `ipcRenderer` directly.
- The shell delivers inbound strings by calling an internal hook its own script installed (iOS:
  `callAsyncJavaScript("window.__bkIn(m)", arguments:["m": string], in: nil, in: .page)`; Android:
  `replyProxy.postMessage(string)` arriving at `BKNative.onmessage`; Electron: `webContents.send('bk:msg', string)`).
  The hook forwards to the `listen` callback, or queues (max 256 messages) until `listen` is called.

Transport per shell:

| Shell | page → shell | shell → page |
|---|---|---|
| iOS | `webkit.messageHandlers.bk.postMessage(string)` on a `WKScriptMessageHandlerWithReply` added with `addScriptMessageHandler(_:contentWorld:.page,name:"bk")`. For a request (has `id`), the handler returns the reply string through the reply handler, and the wrapper hands it to the `listen` path. For a notice it calls `replyHandler(nil, nil)` at once (every message must be answered). | `callAsyncJavaScript` as above. |
| Android | `BKNative.postMessage(string)` (`addWebMessageListener`; never `addJavascriptInterface`). Replies and events through the `JavaScriptReplyProxy` saved from the most recent main-frame message (`replyProxy.postMessage(string)`). Events before the first page message wait in a native queue (max 256) until `app.hello` arrives. | same proxy |
| Electron | `ipcRenderer.send('bk:msg', string)`; main validates sender (3.4). | `webContents.send('bk:msg', string)`; preload forwards to `listen`. |

### 3.2 Messages

All messages are one JSON object serialised to a string, ≤ 64 KB, except: `store.set` ≤ 2.5 MB, `share.open` /
`media.saveImage` ≤ 4 MB. Oversize → error `invalid` (requests) or dropped (notices).

```
request  (page → shell):  {"v":1,"id":17,"cmd":"share.open","args":{...}}
notice   (page → shell):  {"v":1,"cmd":"haptic.play","args":{...}}            // no id: fire and forget, no reply
reply    (shell → page):  {"v":1,"re":17,"ok":true,"value":{...}}
error    (shell → page):  {"v":1,"re":17,"ok":false,"error":{"code":"unsupported","message":"…"}}
event    (shell → page):  {"v":1,"ev":"app.pause","data":{...}}
```

- `id`: positive integer, unique per page load, from the web layer's counter.
- `args`, `value`, `data`: objects (never null; `{}` when empty).
- Error codes (closed list): `unsupported` (unknown cmd or missing cap), `invalid` (bad args, oversize, bad origin),
  `denied` (user or OS refused), `cancelled` (user dismissed), `unavailable` (cap present but not right now: no
  network, no signed-in player, no display), `failed` (anything else). `message` is free text for logs, never shown.
- The web layer times out a request after 10 s (60 s for `share.open`, `media.saveImage`, `services.show`,
  `ui.textInput`) and resolves it as `{ok:false, error:{code:'failed', message:'timeout'}}`.
- A notice the shell cannot handle is dropped silently. A request it cannot handle gets `unsupported`.

### 3.3 Versioning rules (both directions)

1. `v` is the contract major version. Version 1 grows only by addition: new commands, events, capability strings, and
   new optional fields. Existing names and field meanings never change.
2. Receivers ignore unknown fields, unknown events (page), and answer unknown commands `unsupported` (shell).
3. The page never sends a command whose capability is absent from `BKShell.caps`, except the core commands (3.6.0),
   which every v1 shell accepts.
4. The page decides from `caps` and `form`, never from `platform`/`os` (those are for analytics and wording only).
5. A behaviour change needs a **new name** (`haptic.play2`) or a new capability string; the old one stays until no
   shell build in stores uses it.
6. A future `v: 2` shell also accepts `v: 1` messages for as long as live web code may send them. The web layer accepts
   any `BKShell.v >= 1` and uses only v1 messages until it is taught more.
7. Ordering constraint: the web layer (`src/platform/`) and D2g ship to production before any shell build is
   distributed, so the live page a shell loads always speaks v1. An old bundled copy only meets newer shells, which
   keep v1.

### 3.4 Security rules

- **Allowed origins** (exact string match on `scheme://host[:port]`): the release live origin
  `https://billionaire-kart.okgodoit.com`; the shell's bundled origin (iOS `bkapp://game`, Android
  `https://appassets.androidplatform.net`, Electron `bkapp://game`); in **debug builds only**, the configured debug live
  origin, which must match `^http://localhost:\d{2,5}$` (this effort uses `http://localhost:5210` and
  `http://localhost:5212`). "Debug build" means: iOS Debug configuration (`#if DEBUG`); Android `BuildConfig.DEBUG`;
  Electron `app.isPackaged === false`. A release or packaged build ignores every override (launch argument, Gradle
  property, environment variable, command-line switch) listed in 10.x.
- **Main frame only.** iOS: `message.frameInfo.isMainFrame` and `frameInfo.securityOrigin` in the list. Android: the
  listener's `isMainFrame` and `sourceOrigin` in the list. Electron: `event.senderFrame === win.webContents.mainFrame` and
  the frame URL's origin in the list. Anything else: drop, log once.
- `BKShell` is defined only for allowed origins (the document-start code checks `location.origin` first).
- **Navigation lock:** the web view's main frame may navigate only to allowed origins. Any other `https:` URL (and any
  `window.open`/`target=_blank` to an `https:` URL) opens in the system browser (phones, desktop) or is dropped (TV).
  **Every other scheme is dropped** on every shell (`http:` outside the debug origin, `tel:`, `sms:`, `mailto:`,
  `itms-apps:`, `market:`, `intent:`, `javascript:`, `data:`, `blob:` top-level, `file:`, `content:`, custom schemes);
  Android never calls `Intent.parseUri`. Paths `/admin`, `/admin/*` on the live origin open in the system browser.
  A live page navigating the main frame to the bundled origin (or the reverse) is allowed; `mode` follows the origin
  (3.1). No file:// or content:// access (Android `allowFileAccess=false`, `allowContentAccess=false`; Electron
  `GrantFileProtocolExtraPrivileges` fuse off).
- **Argument validation in the shell:** every command validates types and ranges; `store.*` accepts only keys matching
  `^billionaire-kart-v2(:[A-Za-z0-9._:-]{1,120})?$`, at most 64 keys and 20 MB in total (a write that would exceed
  either is dropped and logged); `app.openExternal` accepts only `https:` URLs; `haptic.play` and `pad.rumble` are
  rate-limited to 30 per second each (excess dropped); the side-effect commands `app.openExternal`, `share.open`, and
  `media.saveImage` are accepted only while the app is in the foreground and at most one per 2 s in total (excess
  answered `denied`).
- **Privacy permissions** (D5 carve-out): camera and motion follow 3.6.9 on every shell; geolocation, microphone,
  notifications, MIDI, and every other web permission are denied.
- No bridge command loads arbitrary URLs into the web view, evaluates script, reads files, or returns cookies.
- Electron: `contextIsolation: true`, `sandbox: true` always while live content can load (no `--no-sandbox`; D3c),
  `nodeIntegration: false`, fuses per 10.3, every IPC channel (`bk:boot`, `bk:msg`) validates its sender frame and
  origin. The [Snap](snap.md) keeps these renderer preferences and replaces Chromium's process sandbox with
  strict Snap confinement for the shipped game. Android: never `addJavascriptInterface` (Play's Device and Network Abuse policy names it [V note 06]).
- The live origin sends a Content-Security-Policy (5.8).

### 3.5 Lifecycle of a page load (who sends what, in order)

1. Shell injects `BKShell` (with `save`, `launchUrl`, `liveAvailable`; `mode` computed from the origin) and loads the
   page.
2. A one-line inline script, the **first element of `<head>`** in `index.html` (before `src/moved.js` and the
   stylesheets), posts `app.boot {step:0}`. `BKBoot.fail()` posts `app.bootFailed {reason}`. No other step is posted.
3. `src/platform/platform.js` posts `app.hello` when it is first imported.
4. `BKBoot.done()` itself posts `app.ready` (one edit in `index.html`, covering the three `boot.done()` calls in
   `src/main.js:57,88,94`).
5. The shell answers `app.hello` with nothing; it may start sending events after it.

### 3.6 Commands and events by capability

Notation: **cmd** = page → shell (R = request with reply, N = notice); **ev** = shell → page. "Shells" lists which v1
builds announce the capability. "Absent" = what the web does without it (the web default, which is today's code path).

#### 3.6.0 Core (no capability string; every v1 shell)

| Kind | Name | Args / data | Result | Notes |
|---|---|---|---|---|
| cmd N | `app.hello` | `{contract:1, web:'', mode:'live'\|'bundled'}` | — | Proves the page is ours. Sent synchronously on import; `web` is `""` in v1 (the shell already knows `bundledBuild`; the field is reserved for a later SHA). |
| cmd N | `app.boot` | `{step:0}` | — | From the first `<head>` script (3.5). Proves the response is our page. |
| cmd N | `app.bootFailed` | `{reason:'silence'\|'module'}` | — | From `BKBoot.fail()` (`silence` from the 20 s watch, `module` from the `main.js` `onerror`). Shell switches to bundled if the page is live and not yet ready (5.2). |
| cmd N | `app.ready` | `{}` | — | Title drawn, from `BKBoot.done()`. |
| cmd N | `app.state` | `{screen, mode?, scanning?, room?:{joinable, code?}}` (7.3) | — | Sent on every screen change and at race start and end. |
| cmd N | `app.setBackHandling` | `{on:bool}` | — | `on` = the game has a use for system Back now (anything but the title). Sent with every `app.state`. Android uses it; others ignore. |
| ev | `app.pause` | `{reason:'background'\|'inactive'\|'blur'\|'overlay'\|'suspend'}` | — | iOS: `sceneWillResignActive` (inactive), background; Android: `onPause` (inactive), `onStop` (background); Electron: window `blur`, `powerMonitor` `suspend`. The web pauses a local race on **every** reason (the same guard as `visibilitychange`, `app.js:56`). |
| ev | `app.resume` | `{reason}` | — | The matching return. The web resumes audio only; a paused race stays paused until the player resumes it. |
| ev | `app.back` | `{}` | — | System Back (Android, Android TV remote) while `setBackHandling` is on. Never produced by a game controller button (10.2). |

#### 3.6.1 `store` — the save (all shells)

| Kind | Name | Args / data | Result |
|---|---|---|---|
| cmd N | `store.set` | `{key, value:string, at:ms, base:ms}` | — (a refused write answers with the event below) |
| ev | `store.changed` | `{key, value:string, at:ms, source:'conflict'\|'cloud'}` | `conflict`: every v1 shell; `cloud`: only with cap `store.cloud` |

- **Compare-and-set.** `base` is the stamp the writer last saw for that key (`bk-store-at[key]`, 5.4), or `0` when it
  believes the key is absent. The shell writes only if `base` equals its stored `at`, or `base` is `0` and the key is
  absent. Otherwise it drops the write and sends `store.changed {key, value, at, source:'conflict'}` with its own
  stored value; the web merges (5.4 step 3) and writes again with `base` = that `at`. Writes are applied in arrival
  order, so a page's own consecutive writes always chain (each carries the previous write's `at` as `base`).
- Shell storage: one file per key, content `{"at":<ms>,"v":"<string>"}`, file name = key with `:` replaced by `~` plus
  `.json`, written as temp file → fsync → rename (iOS `Data.write(options: .atomic)`; Android `AtomicFile`; Node
  `fs.writeFileSync(tmp, data, {flush: true})` then `renameSync`). An unparseable file counts as absent. Folders: iOS
  `Application Support/save/`; Android `filesDir/save/` (covered by Auto Backup, 10.2); Electron Windows
  `%APPDATA%\Billionaire Kart\save\`, macOS `~/Library/Application Support/Billionaire Kart/save/`, Linux
  `${XDG_DATA_HOME:-~/.local/share}/billionaire-kart/save/` (not Electron's `~/.config` userData: Steam Auto-Cloud has
  no root for it [V note 07]); Steam flavour appends `/<SteamID64>/`. Caps: 64 keys, 20 MB in total (3.4).
- Snapshot: every stored key goes into `BKShell.save` at document start (ghosts included; worst case a few MB).
- No delete in v1: nothing in the game removes a save key today (no `removeItem` on save keys) [V]. Before any erase or
  ghost-delete feature ships, tombstones are added as a new command name (`store.set` with `v:null` is **not** allowed
  in v1; the reserved name is `store.delete {key, at, base}` writing `{"at":<ms>,"v":null}`, and reconcile treats a
  tombstone newer than the other side as a delete).
- Absent (browser, or a shell without `store`): `localStorage` only, exactly as today.
- `store.cloud` (iOS iCloud KVS, later): the shell pushes `billionaire-kart-v2` (main save only, never ghosts) to
  `NSUbiquitousKeyValueStore` on each accepted `store.set`, debounced 2 s, and sends `store.changed {source:'cloud'}`
  for external changes. The web merges (5.4) and writes back only when the canonical form differs (5.4).

#### 3.6.2 `live` — live and bundled switching (all shells)

| Kind | Name | Args / data | Result |
|---|---|---|---|
| ev | `app.liveAvailable` | `{available:bool}` | Sent only to a bundled page, on change. The starting value is `BKShell.liveAvailable`. |
| cmd N | `nav.goLive` | `{then:'title'\|'online'}` | Shell probes, then loads `liveOrigin/` (+ `?go=online` when `then` is `online`); on probe failure sends `app.liveAvailable {available:false}`. Only sent from title/main menu. |

A live page that fails before `app.ready` uses `app.bootFailed` (3.6.0); there is no separate fall-back command.
Absent: today's behaviour (bundled copy shows no Online; no switching).

#### 3.6.3 `links` — deep links in (all shells)

| Kind | Name | Data |
|---|---|---|
| ev | `link.open` | `{url:'<https URL on liveOrigin>', source:'universal'\|'applink'\|'scheme'\|'steam'\|'gamecenter'\|'shortcut'}` |

- Shells translate every inbound form to an https URL on `liveOrigin` before sending: universal link / App Link URL as
  is; `bkart://open/<path>?<query>#<fragment>` → `<liveOrigin>/<path>?<query>#<fragment>`; Steam connect string
  `+bkroom XXXX` → `<liveOrigin>/?room=XXXX`; Electron argv: only one element starting with `bkart://`, and `--room=`
  only when the value matches the room regex (5.6); everything else in argv is ignored.
- Cold start: the link goes into `BKShell.launchUrl` and the shell loads `/` (never the link's own path; see 5.6).
- Absent: `launchQueue` handling in `app.js` as today.

#### 3.6.4 `openExternal` (iOS, Android phone/tablet, desktop; not TV)

`cmd R app.openExternal {url:'https://…'}` → `{}`. Opens the system browser (Android: Custom Tab). Absent:
`window.open(url, '_blank', 'noopener')`.

#### 3.6.5 `share`, `saveImage`

| Cap | Kind | Name | Args | Result | Shells |
|---|---|---|---|---|---|
| `share` | cmd R | `share.open` | `{title?, text?, url?, image?:{mime:'image/jpeg', base64, name}, anchor?:{x,y,w,h}}` (anchor in CSS px, for the iPad popover) | `{result:'shared'\|'cancelled'}` | iOS (`UIActivityViewController`), Android phone/tablet (`ACTION_SEND` + `FileProvider`, chooser callback) |
| `saveImage` | cmd R | `media.saveImage` | `{mime, base64, name}` | `{result:'saved'}` or error `denied` | iOS (Photos add-only), Android API 29+ (MediaStore, `Pictures/Billionaire Kart`) |

Desktop announces neither: Electron's default download handling shows a save dialog for `<a download>`, and
`navigator.clipboard.writeText` works with the permission handler (10.3) [I; E1 verifies both, and adds the
`saveImage` cap with `dialog.showSaveDialog` only if the download does nothing]. Clipboard everywhere uses
`navigator.clipboard.writeText` as today; D1 verifies it in Android WebView, and if it fails the reserved cap
`clipboard` (`clipboard.write {text}` → `{result:'copied'}`) is added then.
Absent: `navigator.share` → `navigator.clipboard.writeText` → `<a download>` as today (`src/ui/share.js:220-247`).
No share on TV: the Share buttons are hidden there (`form === 'tv'`).

#### 3.6.6 `quit` (desktop)

`cmd N app.quit {}`. Shell flushes the save files, shuts Steam down if loaded, quits. Absent: no Quit button.

#### 3.6.7 `window` (desktop)

| Cap | Kind | Name | Args / data | Result |
|---|---|---|---|---|
| `window` | cmd R | `window.get` | `{}` | `{mode:'windowed'\|'fullscreen'}` |
| `window` | cmd N | `window.setMode` | `{mode:'windowed'\|'fullscreen'}` | — |
| `window` | ev | `window.changed` | `{mode}` (after F11, Alt+Enter, the green button, or `setMode`) | — |

Needed because a natively started fullscreen (F11, the macOS green button) is invisible to the Fullscreen API.
Absent: today's Fullscreen API row (`document.fullscreenEnabled`). On iOS, Android, TV, and Deck (`form` handheld)
nothing here is announced and the Full screen row is hidden. No display picker in v1 (a player moves the window first).

#### 3.6.8 `orientation`, `chrome`, `keepAwake`, `insets` (phones, tablets, TV)

| Cap | Kind | Name | Args / data | Shells |
|---|---|---|---|---|
| `orientation` | cmd N | `screen.orientation` | `{lock:'landscape'\|'any'}` | iOS iPhone (`requestGeometryUpdate` + `supportedInterfaceOrientations`; iPad sends only `prefersInterfaceOrientationLocked`), Android phone/tablet (`SCREEN_ORIENTATION_SENSOR_LANDSCAPE`/`UNSPECIFIED`; not TV/ChromeOS/multi-window) |
| `orientation.lock` | (flag) | — | — | Announced alongside `orientation` only where the lock is really held: iPhone, Android phone/tablet outside multi-window. Not iPad. |
| `chrome` | cmd N | `screen.chrome` | `{racing:bool}` | iOS (home indicator auto-hidden, `preferredScreenEdgesDeferringSystemGestures = .all` while racing), Android (sticky immersive always; while racing also `setSystemGestureExclusionRects` on the left and right 200 dp strips) |
| `keepAwake` | cmd N | `screen.keepAwake` | `{on:bool}` | iOS (`isIdleTimerDisabled`), Android (`FLAG_KEEP_SCREEN_ON`), desktop (`powerSaveBlocker 'prevent-display-sleep'`) |
| `insets` | ev | `screen.insets` | `{t,r,b,l}` CSS px | Android phone/tablet (cutout + bars), TV (5% overscan: 48 dp sides, 27 dp top/bottom) |

Absent: `screen.orientation.lock` / `navigator.wakeLock` / `env(safe-area-inset-*)` as today.

#### 3.6.9 `motionGranted` (iOS) and camera on every shell

`motionGranted` is a flag. The iOS shell answers `requestDeviceOrientationAndMotionPermissionFor` with `.grant` only
for an allowed origin in the main frame **and** when the stored main save (its native file) has
`settings.motionAsked === true && settings.flickTrick === true`, that is, after the player answered the game's own
flick card; otherwise `.prompt` (WebKit's own prompt). The web keeps today's flow unchanged: ask at boot, re-ask on the
first tap (`app.js:182-189`); with the grant the first-tap ask is silent. The web uses `motionGranted` only to word the
flick card without the permission step. A1 verifies in `BK Native iPhone` that motion starts on a second launch
[I: WebKit rejects `requestPermission()` without a user gesture before consulting the delegate, and caches a grant
only per data-store session]. Android announces `motionGranted` too (no permission exists there). Absent: today's
prompt flow.

Camera (QR scan on `onlineJoin`), every shell:
- The player explicitly chooses Scan. The join screen sends `app.state.scanning` when switching between the camera
  and the keypad. Android and Electron accept older game copies that report only the screen.
- iOS lets the system ask for camera authorization once. The WebKit delegate grants the separate page decision
  only for camera-only capture in the foreground, for the main frame of the bundled origin while the join screen
  reports an active scan. A system permission sheet can temporarily make the app inactive.
- A scan releases its stream on backgrounding, cancellation, or leaving the screen. Only an outstanding scan can
  restart on return. A muted, ended, or stalled stream gets one recovery attempt, then the keypad returns.
  Run `node tools/qr-check.mjs` for the real decoder with synthetic camera input. On a signed-in iPhone also
  check a first grant, denial and Settings, a warm return, a relaunch, and opening a leaderboard before scanning.
- Android: `onPermissionRequest` grants `RESOURCE_VIDEO_CAPTURE` only when the origin is allowed, the request is from
  the main frame's origin, the runtime `CAMERA` permission is held (requested at that moment if not), and the last
  `app.state.screen` is `onlineJoin`; anything else is denied.
- Electron: `setPermissionRequestHandler` and `setPermissionCheckHandler` allow `media` (video only) under the same
  `onlineJoin` rule; macOS also `systemPreferences.askForMediaAccess('camera')`.
- Optional `cameraAccess` on iOS, non-TV Android, and Electron on macOS and Windows. On the join keypad,
  `camera.status {}` returns `{state}` (granted, prompt, denied, restricted, or unknown) without requesting
  access. Only a denial offers `camera.openSettings {}`, a foreground, rate-limited request that rechecks the
  denial and opens the app's settings or the system camera pane. The caller cannot choose a URL. Returning
  refreshes help only. Scanning requires another press. Older shells and browsers give manual directions.
- [QR alternatives after a refusal](qr-fallbacks.md) are optional on the foreground join keypad.
  Capability `qrPhoto` accepts `qr.photo {}` on iOS and non-TV Android. Play can also advertise `qrSystem`
  and return `scanner: true` from `camera.status` when `qr.scan {}` can use Google's scanner. Both requests
  return `{text}`, `{cancelled: true}`, or `{reason: "missing" | "multiple" | "unreadable" | "unavailable"}`.
  The app never passes a file path, URI, or image through this bridge. A picker never sets `app.state.scanning`.
- Review notes state the 4.7.3 position: the game is the app's own first-party content; camera and motion are never
  given to it without the player's own answer.

#### 3.6.10 `haptics` — device haptics by named effect (iPhone; Android with a vibrator)

`cmd N haptic.play {fx:'<name>', k:0..1}` with names and parameters in section 6. Unknown `fx` is ignored.
`cmd N haptic.stop {}`. Not announced on iPad (`CHHapticEngine.capabilitiesForHardware().supportsHaptics` false),
TV, desktop, or an Android device whose `Vibrator.hasVibrator()` is false. Absent: `navigator.vibrate(ms)` with today's
durations where it exists, else nothing.

#### 3.6.11 `padRumble` — controllers (iOS, Android)

| Cap | Kind | Name | Args / data |
|---|---|---|---|
| `padRumble` | ev | `pads.changed` | `{pads:[{slot:0..3, name, vendor:'054c'\|null, product:'0ce6'\|null, rumble:bool, family:'xb'\|'ps'\|'nin'\|'other'}]}`, sent after `app.hello` and on every connect/disconnect |
| `padRumble` | cmd N | `pad.rumble` | `{slot, strong:0..1, weak:0..1, ms:0..5000}`; `ms:0` stops that pad |
| `padRumble` | cmd N | `pad.stop` | `{slot?}` (no slot = all) |

Player lights are not in v1 (reserved: cap `padLights`, `pad.light {slot, player, color}`).

- `slot` = the shell's own numbering, assigned in connection order, lowest free number first (the rule WebKit and
  Chromium use for `Gamepad.index`). iOS: `GCController` with `haptics` → two `CHHapticEngine`s on `.leftHandle`
  (strong) and `.rightHandle` (weak), else one on `.default`. Android: `InputDevice.getVibratorManager()` (API 31+),
  first vibrator strong, second weak.
- Matching (once, in JS, `src/platform/haptics.js`): a web `Gamepad` (index *i*, id *s*) maps to the native pad with
  `slot === i` when `s.toLowerCase()` contains `name.toLowerCase()` or `vendor`/`product`; otherwise to the only native
  pad whose name matches; otherwise, when exactly one pad is connected on both sides, to that one; otherwise unmapped
  (no rumble for that pad, never the wrong one).
- The web uses `pad.rumble` for a pad when `padRumble` is announced; otherwise `vibrationActuator` as today.
  Desktop does not announce `padRumble` in v1.
- Stop rules (`tools/rumble-check.mjs`): the web sends `pad.stop` when an effect is over, and on pause, blur, dispose, and
  `pagehide`; the shell also stops all pads itself on background and on disconnect.

#### 3.6.12 `services` — game services (Game Center now; Steam and Play Games prepared)

| Kind | Name | Args / data | Result |
|---|---|---|---|
| cmd R | `services.status` | `{}` | `{kind:'gamecenter'\|'steam'\|'playgames', signedIn:bool, alias?:string}` |
| ev | `services.changed` | `{signedIn, alias?}` | |
| cmd N | `achievement.unlock` | `{id}` (web id, section 7) | Idempotent; shell keeps a reported-set |
| cmd N | `achievement.progress` | `{id, percent:0..100}` | Only for ids marked `progress` in 7.1 |
| cmd N | `leaderboard.submit` | `{board, value:int}` (board id and unit in 7.1) | Only for a race finished in this page session (7.1); every finish counts, and a shell keeps the best only when its service does not ([amendment 69](amendments.md)) |
| cmd R | `services.show` | `{view:'dashboard'\|'achievements'\|'leaderboard', board?}` | `{}` or `unavailable` |
| cmd N | `services.signIn` | `{}` | Play Games only (`services.signin` cap string below) |

Sub-capability strings (announced alongside `services`): `services.achievements`, `services.leaderboards`,
`services.presence` (Steam, prepared: shell turns `app.state` into Rich Presence; P1 adds the richer status fields of
7.3 at that time), `services.signin`. The shell maps web ids to
platform ids (7.1). `app.state.room.joinable` lets the Steam shell set `connect`; joins come back as `link.open`
(source `steam`). Absent: nothing is sent; the game is unchanged.

#### 3.6.13 `textInput` (Steam Deck; prepared)

`cmd R ui.textInput {title, value, maxLength, rect:{x,y,w,h}}` → `{}`. Steam shows its floating keyboard over the focused
`<input>` (`ShowFloatingGamepadTextInput`, single line); typing reaches the input as key events. Absent: the plain
`<input>` (Android TV opens its own IME).

#### 3.6.14 `externalDisplay` — Play on TV (iOS, Android)

| Kind | Name | Args / data |
|---|---|---|
| ev | `display.changed` | `{external:{w, h, hz}\|null, using:'device'\|'external', failed?:true, link?, by?, ms?, why?, steps?}` |
| cmd N | `display.use` | `{target:'external'\|'device'}` |
| cmd N | `display.controls` | With `display.controller` only. `{mode:'menu'\|'race'\|'idle', intro, gasLeft, handling, item, racer, language, p, rank, uses, gold, roll, count, tier, say?, desc?, rolls?}` |
| ev | `display.input` | With `display.controller` only. `{action}` for menus or `{steer, pastStop, gas, brake, fire, lifted, home}` for both thumbs together |

The app moves the running game’s web view onto the other screen (iPhone and iPad 9.2, Android 9.2.1). With `display.automatic` the app initiates the move as soon as the foreground game and display are ready. The guide does not need to be open. A confirmed TV transfer closes setup. A device request opts out until disconnection or an explicit external request. Older shells retain their manual choices. `external` with `using: 'device'` can also mean that the app does not take the screen by itself, as with Google Cast on Android. The page offers it either way.

**How it went (`link`, `by`, `ms`, `why`, `steps`).** For the statistics and the problem reports ([analytics.md](../analytics.md)), and never for what the page does. All are optional: an app from before them (iOS build 3090, Android 3100) leaves them out, and so does an app that cannot tell. They hold codes and numbers only. The name of a TV, a Wi-Fi network, or an adapter never leaves the app: a person gave it.

| Field | In which message | Values |
|---|---|---|
| `link` | Any, while a TV is there | `cable`, `airplay` (iOS), `miracast`, `cast` (Android), `other` |
| `by` | The game has just arrived on the TV, or an attempt failed | `auto`, `player`: who began the attempt |
| `ms` | The same | Whole milliseconds since the attempt began |
| `why` | An attempt failed (`failed`) | See below |
| `why` | The game has just come back to the device | See below |
| `steps` | With `failed`, and with `why: 'lost'` or `'closed'` | Up to 20 of `[milliseconds before now, code]`, the oldest first, since the last message that had any |

All but `link` belong to one message. They are not repeated with a later one, and a new page, which hears the state after its `app.hello`, does not get them.

| `why` | With `failed` | iOS | Android |
|---|---|---|---|
| `no_scene` | yes | No scene for the TV 5 s after the app asked for one | The window did not come up in time |
| `no_window` | yes | – | The system refused the window |
| `no_move` | yes | The game could not be put there | The same |
| `gone` | yes | The TV went away meanwhile | The same |
| `not_ready` | yes | There was no TV to move to, or the player asked for it and left the app before it was there. An attempt that began by itself is then called off without a word, as on Android | There was no TV, or the page was not up |
| `controller` | yes | The controller page on the phone failed, so the game came back | The same, or it never came up and the game had not left yet |
| `play_here` | | **Play here** on the controller | The same |
| `game` | | `display.use {target:'device'}` | The same |
| `lost` | | The TV's scene ended while the app was on the screen, Control Center over it or not | The TV went away |
| `closed` | | – | The system closed the TV's window while the TV was connected and the app in front, as after a change of size before Android 12 |
| `background` | | The TV's scene ended while the app was off the screen (iOS 27 ends it then; before, the game stays on the TV until the phone is locked, for example) | The app left the screen, or the phone was locked |
| `page_ended` | | – (the page is loaded again on the TV) | The page's process ended |

The game can come back without a `why`: then the app does not know.

`steps` are `found`, `gone`, and `resized` (the TV), `asked` and `auto` (an attempt begins), `ready` (the controller page is up), `opening` and `open` (the scene or window on the TV), `moved` and `home` (the game), `front` and `behind` (the app), `timeout`, `refused` (Android), `controller` (it failed), and `page_ended`. The same step twice in a row is one.

Two things about iOS:

- **`link` is read off the sound.** No public API says how a display is connected. `AVAudioSession.currentRoute` needs no permission, and only the type of its outputs is looked at: AirPlay is `airplay`, HDMI and DisplayPort are `cable`, and a media device extension (iOS 27) is `other`. Headphones, the phone's own speaker, a USB dock, and a monitor without speakers say nothing about the TV, and `link` is left out. The sound can follow the picture late, so a later message may have a `link` that the first one had not.
- **On iOS 27 an app that leaves the screen loses the TV's scene, and then hears that there is no display.** `external` is `null` until it is back, with the TV connected all along. At the moment the scene ends, `isAvailable` is still true, unplugged or not, so the app goes by where the phone's own scene is. A TV that the system takes for something else while the game is in front counts as `lost`.

#### 3.6.15 Reserved names (not in v1 builds; do not reuse for anything else)

`power` → `device.power {thermal:'nominal'|'fair'|'serious'|'critical', lowPower:bool}`; `gameMode` →
`app.gameMode {mode:'standard'|'performance'|'battery'}`; `clips` → `clips.arm`, `clips.save`; `shareplay` →
`shareplay.start`; `qrScan` → `qr.scan`; `audioMix` → `audio.otherPlaying {on}`; `review` → `app.askReview`;
`gpu` → `app.gpuFallback`; `padInput` → `pad.state`; `padLights` → `pad.light`; `displays` → `window.displays`,
`window.useDisplay`; `clipboard` → `clipboard.write`; `store.delete` (tombstones, 3.6.1); `content.storeSafe` (a flag:
the web shows store-safe art and names; only if the owner decides a store variant is needed, Challenges 9).

---------------------------------------------------------------------------------------------------------------------

## 4. The web platform layer (`src/platform/`)

### 4.1 Modules

All are plain ES modules, statically imported where listed, and **added to `offline-shell.js` SHELL** (RULES). None
imports anything from `src/ui/` or `src/game/` (no cycles). **W2 creates every file in this table** (as stubs with the
listed exports and web-default bodies where a later package fills them in), registers all of them in
`offline-shell.js`, and wires the instances the game holds (`app.haptics = new Haptics(app)`, `app.services = new
Services(app)`), so later packages only fill function bodies and never edit `offline-shell.js` or the `App`
constructor for these.

| File | Exports | Imported by | Bodies by |
|---|---|---|---|
| `src/platform/bridge.js` | `shell` (the `BKShell` object or `null`), `request(cmd, args, {timeout})` → Promise, `notify(cmd, args)`, `on(ev, fn)` → off, `has(cap)` | platform.js, probe.html | W2 |
| `src/platform/platform.js` | default export `P` (4.2) | everything below and the game seams | W2 |
| `src/platform/store.js` | `reconcile(save)`, `mirrorSet(key, value)`, `onRemoteSave(fn)`, `importMoved(save, packed)` → `{ok, records, trophies, races}` | `src/core/save.js`, links.js | W2 (importMoved: W3) |
| `src/platform/device.js` | `formFactor()`, `hasKeyboard()`, `hasTouchScreen()`, `primaryInput()`, `handheldWord()` | touch.js, menus.js, online.js, tally.js, input.js | W2 |
| `src/platform/links.js` | `parseGameLink(url)`, `routeLink(app, link)` | app.js, main.js | W3 |
| `src/platform/haptics.js` | `Haptics` class (`kart(p, e, kart)`, `race(e)`, `ui(kind)`), `canVibrate(input)`, `padRumble(index, id, strong, weak, ms)` | session.js, input.js, touch.js, menus.js | W5 |
| `src/platform/services.js` | `Services` class (`raceDone(...)`, `cupDone(...)`, `onlineDone(...)`, `bootCheck(save)`) | app.js, session.js, online.js, menus.js | W6 |
| `src/platform/achievements.js` | `CHECKS` (id → checker functions) | services.js | W6 |
| `src/content/achievements.js` | `ACHIEVEMENTS`, `LEADERBOARD_CC`, `boardId(trackId)`, `TRIAL_FLOOR_MS` (data, 7.1) | achievements.js, services.js | W6 |
| `src/ui/bring.js` | `installBring(menus, app)` registers screen `bringProgress` (4.7) | app.js | W3 |

W2 also emits the minimal `app.state` and `app.setBackHandling` (3.6.0, 7.3) from `Menus._doMount` (`menus.js:111`,
next to `track('screen')`) and at race start and end, and applies the `screen.insets` event (4.3). These are the
hooks the shells rely on (back to live only on `title`/`main`, Android Back, Game Center's sign-in screen, the camera
rule).

### 4.2 Public API (`P`, as the game calls it)

```js
P.native            // bool: BKShell present and v >= 1
P.mode              // 'live' | 'bundled' | 'web'
P.platform, P.os    // from BKShell, or 'web' / today's installContext().platform
P.form              // BKShell.form, or web guess: 'phone'|'tablet' (coarse pointer, by short side 600) | 'desktop'
P.version           // shellVersion or null
P.liveOrigin        // BKShell.liveOrigin or location.origin
P.has(cap)          // capability check; always false in a browser
P.on(name, fn)      // game-level events: 'pause', 'resume', 'back', 'link', 'liveAvailable', 'insets',
                    // 'window', 'display', 'pads', 'services', 'saveChanged'
P.hello()           // posts app.hello (called once by platform.js on import)
P.state(s)          // posts app.state when it differs from the last one sent (7.3); called by Menus._doMount and
                    // race start/end (W2), richer fields by W6
P.backHandling(on)  // app.setBackHandling; called next to every P.state with on = (screen !== 'title')
P.fullscreen = { supported, isOn(), set(on) }      // web: Fullscreen API; native: window cap or unsupported
P.orientation(lock)  // 'landscape' | 'any' → bool honoured; web: screen.orientation.lock/unlock
P.chrome(racing)     // screen.chrome when cap; web: nothing
P.keepAwake(on)      // screen.keepAwake when cap; web: navigator.wakeLock
P.share({title, text, url, image}) → 'shared'|'cancelled'|'copied'|'unavailable'   // web: today's chain
P.saveImage(blob, name) → 'saved'|'failed'|'denied'   // saveImage cap, else <a download>
P.openExternal(url)                    // openExternal cap, else window.open(url,'_blank','noopener'); no caller in v1
P.quit()                               // only when P.has('quit')
P.window = { get(), setMode(m) }       // only with the window cap
P.goLive(then)                         // nav.goLive
P.liveAvailable                         // bool, bundled pages only: BKShell.liveAvailable, then app.liveAvailable
P.textInput(opts) → Promise            // only with textInput cap
P.display = { external, using, handset, touchAvailable, use(target, gamepad) }  // externalDisplay cap
P.services                             // Services instance (null-safe no-ops without the cap)
P.context()                            // analytics extras for _describeVisit (4.5)
```

Web defaults: with no `BKShell`, `P.native === false`, `P.has()` is false for every string, `P.on` never fires
anything new, and each method runs exactly the code it replaced. `npm run test:race`, `tools/save-check.mjs`,
`tools/boot-check.mjs`, `tools/sw-check.mjs` must pass unchanged.

### 4.3 Seams in existing files (exact)

| File : place | Change | Package |
|---|---|---|
| `src/core/save.js` `cleanSave` (`:65-78`), `cleanSettings` (`:37-46`), `cleanLast`, `cleanBest`, `cleanTrophy`, `cleanLesson` | Pass unknown data through unchanged, with caps: unknown top-level sections (≤ 16, key ≤ 40 chars, each ≤ 64 KB as JSON); unknown settings keys (boolean, finite number, or string ≤ 200); inside every known object (`settings`, `last`, `online`, each `best[k]`, `trophies[k]`, `drivingGuide[d][l]`) the cleaned known fields are laid over the raw object's unknown fields (each unknown field ≤ 4 KB as JSON, ≤ 32 per object); unknown `stats` keys whose value is a finite number > 0 (≤ 512 keys, key ≤ 120 chars) are kept via `count()`. | W1 |
| `src/moved.js` | Expose the merge: `window.BKSaveMerge = { better, unpack }` (same functions, no behaviour change). | W1 |
| `src/core/save.js` `Save.constructor` (`:84-88`) | Call `reconcile(this)` from `src/platform/store.js` before the `localStorage.getItem(KEY)` read. | W2 |
| `src/core/save.js` `write()` (`:89`), `setGhost()` (`:110`) | After a successful `localStorage.setItem`, call `mirrorSet(key, json)`. | W2 |
| `index.html` `<head>` | First element: `<script>window.BKShell&&BKShell.post('{"v":1,"cmd":"app.boot","args":{"step":0}}')</script>`. | W2 |
| `index.html` `BKBoot` (`:80-122`) | `fail(reason)` posts `app.bootFailed {reason}` (`'silence'` from the 20 s watch, `'module'` from the `main.js` `onerror` at `:124`); `done()` posts `app.ready`. Both via `window.BKShell?.post(...)`. | W2 |
| `index.html` service worker block (`:126-135`) | Skip registration when `window.BKShell?.mode === 'bundled'` (add to the `local` test). | W2 |
| `src/core/tally.js` (`:43-44`, `describe()` `:47-61`) | `device` uses `P.form` when native; visitor key stays per origin (bundled never posts; `tally.js:64` host check). | W2 |
| `src/ui/install.js` `installContext()` (`:126`), `installOffer()` (`:153`), `autoInstall()` (`:273`), `installButton()`, `installPanel()` | When `P.native`: `standalone: true, app: P.os`; `installOffer()`, `installButton()`, `installPanel()` return null; `autoInstall()` does nothing. `announceApp()`/`takeRoom()` keep running (live origin only). Its own `localStorage` keys (`install.js:41-84`) and the tally queue stay per origin and are not mirrored. | W2 |
| `src/game/app.js` `_describeVisit()` (`:83-93`); constructor | Merge `P.context()` (4.5). Construct `this.haptics` and `this.services` (stubs, 4.1). | W2 |
| `src/ui/menus.js` `_doMount` (`:111`) | After `track('screen')`: `P.state({screen: spec.name})` and `P.backHandling(spec.name !== 'title')`. Race start/end (`app.js` where the session is created and disposed): `P.state({screen:'race'})` / the next menu's mount. | W2 |
| `src/platform/platform.js` | `P.on('insets', i => …)` sets `--safe-t`, `--safe-r`, `--safe-b`, `--safe-l` inline on `document.documentElement` (`styles/main.css:13-16` defines them from `env(safe-area-inset-*)`; per-pane overrides in `hud.js:28-31` inherit). Initial value from `BKShell.insets`. | W2 |
| `src/main.js` (`:58`) | When `P.native` and the query has `track`, `r`, or `fly` without `auto=1`: remove those parameters with `history.replaceState` and continue to the normal title (only `/t/<id>/` forwarders can bring them; the smoke query always has `auto=1`). Route `BKShell.launchUrl` with `routeLink` after the title exists. | W3 |
| `src/game/app.js` `fullscreen()` (`:225-230`), `onMenu` `'fullscreen'` (`:122`) | Use `P.fullscreen`. | W3 |
| `src/game/app.js` `_lockLandscape()` (`:244`) | `P.orientation(on ? 'landscape' : 'any')` and `P.chrome(on)`. Callers unchanged (`app.js:405,434,436,472`, `online.js:260,334,405`). | W3 |
| `src/game/app.js` `_wake()` (`:303-305`) | `P.keepAwake(on)`; add `_wake(false)` in `_finishRace` and `backToTracks` (`:435`). | W3 |
| `src/game/app.js` constructor (visibility, `launchQueue`, claim) | `P.on('pause')` (every reason) → same guard as the `visibilitychange` pause (`:56`) plus `audio.suspend()` and `input.stopRumble()`; `P.on('resume')` → `audio.resumeIfAllowed()` only; `P.on('back')` → `this.onMenu('back','kb')`; `P.on('link')` → `routeLink`. Keep `launchQueue` for the web. | W3 |
| `src/game/app.js` `checkOnline()` (`:337-363`), `goOnline()` (`:364-369`) | `onlineState` keeps meaning "this origin's server answers" (bundled stays `'down'`, so Share never uses the bundled origin: `menus.js:186`, `share.js:194,204,211`). New field `app.liveReachable` = `P.mode === 'bundled' && P.liveAvailable`, updated on `P.on('liveAvailable')`, which then calls `this.onOnlineState?.(this.onlineState)` to redraw. `goOnline()` on a bundled page calls `P.goLive('online')`. | W3 |
| `src/ui/menus.js` `drawOnline` (`:272-276`) | Show the Online button when `state` is `ok`/`old` **or** `A.liveReachable` (one condition; W3 may edit this line). | W3 |
| `src/game/app.js` `openRoomLink()` (`:97-102`) | Mid-race: keep the room and apply it at the next results/menu screen instead of dropping it (`app.pendingLink`). | W3 |
| `src/ui/bring.js` (new, registered like `online.js:82-83`) | Screen `bringProgress` (D6, 5.5). | W3 |
| `src/game/app.js` `_finishRace` (`:447`), `gpNext` (`:499`) | `this.services.raceDone(...)`, `this.services.cupDone(...)`. | W6 |
| `src/core/input.js` `rumble()` (`:334-350`), `stopRumble`, `_endPulse` | Per target pad: if `P.has('padRumble')` use `padRumble(index, id, …)` from haptics.js, else today's actuator. Touch branch (`:349`): skip `navigator.vibrate` when `P.has('haptics')` (the named effect is sent by `Haptics`). | W5 |
| `src/core/input.js` keydown (`:131-149`), `MENU_KEYS` (`:108`) | When `e.code === ''`, map `e.key` `ArrowUp/Down/Left/Right`, `Enter`, `Escape` to the same menu actions (harmless on the web; some TV remotes send no scan code). When `P.native` and `hasKeyboard()` is false, skip the `onJoinKey` call (`:148`): keyboard devices drive menus but never join (a TV remote's Enter is in `kb2`, `keyboard.js:8`). | W5 |
| `src/game/session.js` `_onEvent` (`:152-212`) | One line at the top: `this.app.haptics?.kart/race(...)`. Rumble calls unchanged. | W5 |
| `src/ui/touch.js` `buzz()` (`:14`), `isTouchDevice()` (`:159`), `handheldWord()` (`:158`) | `buzz(ms)` → `haptics.ui('tap')` when `P.has('haptics')`, else today's. `isTouchDevice()`/`handheldWord()` delegate to `device.js` when `P.native`. | W5 |
| `src/core/save.js` `DEFAULTS.settings` | Add `rumble: true`. | W5 |
| `src/ui/menus.js` Records (`:942-960`), How to play (`:868-924`), results tables (`:565-578`); `online.js` Rich List (`:863-895`) | Gamepad/D-pad scrolling: rows focusable (`data-f data-nohover`) or `scrollBy` at list ends in `Menus._move`. A plain game fix, also good on the web. | W4a |
| `src/ui/menus.js` title (`:213-227`), join header (`:334`), How to play chips (`:892-896`), keyboard rows (`:879`), players `touchOnly` (`:309`) | Words from `primaryInput()` (4.4); keyboard text only when `hasKeyboard()`; touch chip when `hasTouchScreen()`; fullscreen on tap only when `P.fullscreen.supported`. | W4a |
| `src/ui/menus.js` `s_main()` row (`:257`) | Append `this.btn('Quit', () => P.quit(), {cls:'small'})` when `P.has('quit')`. | W4b |
| `src/ui/menus.js` `s_options()` (`:601-646`) | Full screen row when `P.fullscreen.supported`; Install row hidden when native (via installButton); Keyboard row when `hasKeyboard()`; Pause in portrait hidden only when `P.has('orientation.lock')`; Vibration row when `canVibrate()`; "Play on TV" row (9.2). | W4b |
| `src/ui/menus.js` `shareButton` (`:183-207`), Share track (`:447-458`) | `P.share` / `P.saveImage`; hide on `form === 'tv'`. | W4b |
| `src/ui/share.js` `sharePrepared()` (`:220-247`) | `P.share({title, text, url, image})` with the card JPEG as base64 when `share` cap; `P.saveImage` for the no-server path. | W4b |
| `src/ui/online.js` room "Share link" (`:618-625`), QR (`:627-641`), scan (`:86-89`, `:493-540`), name input (`:566-580`) | `P.share`; hide Share link on TV and show the QR large; camera check unchanged (the shell's rule in 3.6.9 allows it on `onlineJoin`); name input calls `P.textInput` when the cap exists and the field was activated by a controller; on `form === 'tv'` the name row is a button that focuses the input only on confirm (D-pad focus passing over it never opens the IME). | W4b |
| `styles/main.css` | `html.cursor-idle, html.cursor-idle * { cursor: none !important; }`; class toggled by device.js after 2.5 s without `pointermove` while racing or when the last input was a pad, only when `P.form` is desktop/handheld and native. | W4b |

### 4.4 Words and labels per device (`src/platform/device.js`)

- `hasKeyboard()`: browser → today's rule (always true for the rows that show keys); native `desktop` → true;
  `phone`/`tablet`/`handheld` → true only after a physical `keydown` this session; `tv` → false.
- `hasTouchScreen()`: browser → today's `isTouchDevice()`; native `phone`/`tablet` → true; `desktop`/`handheld` →
  true only after a real `touchstart`; `tv` → false. This stops the touch overlay and steering assist on Android TV
  and Steam Deck.
- `primaryInput()`: `'touch'` if `hasTouchScreen()` and the last input was touch (or nothing yet on a phone/tablet);
  `'pad'` if the last input was a pad, or form is `tv`/`handheld`; else `'keyboard'`. The title uses the existing
  strings: touch → "Tap to start" / "Tap to join room X"; otherwise "Press any button" / "Press any button to join room X".
- `handheldWord()`: native phone → "phone", tablet → "tablet"; browser → today's rule.
- Button names stay `BUTTON_NAMES_XB/PS` by `padFamily()`; when `pads.changed` says `family:'nin'` for the matching pad,
  the face-button names use Nintendo positions (B/A swapped as printed). Shell `family` beats the id regex.
- No new wording is invented for these; only selection changes.

### 4.5 Analytics context (`P.context()`)

`{ standalone: true, browser: 'app', app: P.os, app_form: P.form, app_store: BKShell.store, app_version:
shellVersion, bundled: P.mode === 'bundled' }`, stored in the visit's JSON context (no migration). Shells append to the
user agent, never replace it: ` BillionaireKart/<shellVersion> (<os>; <form>)` (iOS
`applicationNameForUserAgent`; Android `userAgentString = default + token`; Electron `app.userAgentFallback` +
`webContents.setUserAgent`). The token must not match `Tally.cs:32`'s automated-UA regex; `RoomHandoff.DeviceOf`
keeps parsing the OS part.

### 4.6 Quit and desktop options (existing components only)

- Main menu: the small-button `.row` gains "Quit" last (`this.btn('Quit', …, {cls:'small'})`), only with cap `quit`
  (Windows, macOS, Linux, Deck). On macOS Cmd+Q also works.
- Options: "Full screen" keeps its existing `On/Off` row, driven by `P.fullscreen` and `window.changed`; F11 and
  Alt+Enter are handled by the shell (`before-input-event`) and reported back.
- Strings for owner review: "Quit", "Vibration" (values "On" / "Off").

### 4.7 Bring my progress: the confirm screen (`src/ui/bring.js`, screen `bringProgress`)

- Opened by `routeLink` for a `moved` link, on the title or any menu (held mid-race like other links). Params:
  `{packed}`. Before showing, `importMoved` is run in check-only mode: unpack with `BKSaveMerge.unpack`, all-or-nothing
  validation exactly as `src/moved.js:42-52` (only `billionaire-kart-v2` and `billionaire-kart-v2:*` keys, each a JSON
  object string). A damaged link shows nothing and is dropped.
- Layout from existing components (`header`, a `.row` of two `big` buttons). Heading "Bring in your progress?"; one
  line "{records} records, {trophies} trophies, and {races} races from your browser." (counts from the incoming main
  save: `best` entries with a `race`, `trophies` entries, `stats.races`; Oxford comma kept when a count is zero).
  Buttons "Bring it in" (default focus) and "Not now". DRAFT strings for owner review.
- "Bring it in": `importMoved(app.save, packed)` merges into the **in-memory** save, `app.save.data =
  cleanSave(BKSaveMerge.better(<copy of app.save.data>, theirs))`, then `app.save.write()` (which mirrors to the native
  store); ghost keys are written only where none exists (`localStorage` + `mirrorSet`), as `moved.js` does. Then the
  previous screen is redrawn. It never writes `localStorage` behind the in-memory save.
- On the web, `#moved=` keeps working exactly as today in `src/moved.js` (silent, before `Save` reads; unchanged).

---------------------------------------------------------------------------------------------------------------------

## 5. Loading, fallback, save mirroring, identity, deep links, service worker

### 5.1 Origins

| Shell | Live | Bundled | Mechanism |
|---|---|---|---|
| iOS | `https://billionaire-kart.okgodoit.com` | `bkapp://game` | `WKURLSchemeHandler` for scheme `bkapp`, root = app bundle folder `Game` |
| Android | same | `https://appassets.androidplatform.net` | `WebViewAssetLoader` with our own `PathHandler` at `/` |
| Electron | same | `bkapp://game` | `protocol.registerSchemesAsPrivileged` (`standard, secure, supportFetchAPI, stream, codeCache`; no service workers) + `protocol.handle` |

The bundled origin is not in `SERVER_HOSTS` (`src/core/tally.js:13`), so the bundled copy already has no Online button,
no tally, and no handoff calls with zero code (`app.js:341`, `menus.js:271-275`, `install.js:49-51`) [V]. It never talks
to the server; the Origin check and the SameSite=Lax cookie would block it anyway.

Scheme handler and `PathHandler` rules (iOS and Android): `/` and any path ending `/` serve `index.html` of that folder;
reject `..`; missing file → HTTP 404 response (not an error); `HTTPURLResponse` / `WebResourceResponse` with status,
`Content-Type`, `Content-Length`, `Cache-Control: no-cache`; MIME table: html `text/html; charset=utf-8`, js/mjs
`text/javascript; charset=utf-8`, css `text/css; charset=utf-8`, json `application/json`, webmanifest
`application/manifest+json`, webp, png, jpg/jpeg, svg `image/svg+xml`, mp3 `audio/mpeg`, ogg `audio/ogg`, wav,
woff2 `font/woff2`, txt `text/plain; charset=utf-8`, else `application/octet-stream`. Honour `Range: bytes=` with 206.
iOS: never call `didReceive`/`didFinish` on a stopped task. Android: the `PathHandler` at `/` answers every path
(404 for missing), so no request on the shared `appassets.androidplatform.net` host ever reaches the network.

**Secure context of `bkapp://game` on iOS is unverified** (note 04: reports conflict). It is A1's first check, before
any other A1 work: in `BK Native iPhone`, on `bkapp://game` read `isSecureContext`, `navigator.getGamepads()` with a
Mac-connected pad (or the Simulator's virtual controller), and `DeviceMotionEvent.requestPermission`. If any is
missing, A1 records it in its report and the lead decides before the other shells copy the design. There is no
secure-origin alternative for the bundle in WKWebView (`setURLSchemeHandler` refuses `https`), so a missing gamepad or
motion API on `bkapp://` means the offline bundle lacks that input, and that weighs against bundled-first on iOS
(D2a).

### 5.2 Launch: live or bundled (every shell, never loops)

```
START (cold launch, or reload after a WebContent/renderer crash)
 1. Read config: liveOrigin, startMode ('live'; iOS Info.plist BKStartMode, 'bundled' for the first submission
    per D2a), debug overrides (10.x; debug builds only, 3.4). Debug start path set → load it on the live origin with
    the watchdog in 4b-4d off (probe page, 11). If startMode == 'bundled' and launchUrl is not a room,
    challenge, or ?go=online link → BUNDLED.
 2. OS says no network (NWPathMonitor .unsatisfied / ConnectivityManager no validated network / net.isOnline() false)
    → BUNDLED.
 3. Probe: GET <liveOrigin>/version.txt, Cache-Control: no-store, timeout 3 s.
    OK only if HTTP 200 and body trimmed matches /^[0-9a-f]{7,40}$/ (rejects captive portals). Else → BUNDLED.
 4. Load <liveOrigin>/ (mode 'live'). Keep the native splash (#0b1026) only until the main frame commits; from then
    the web's own boot screen (index.html:64-72: progress lights, faces, "The game didn't load.") is visible.
    a. Main-frame provisional failure (iOS didFailProvisionalNavigation / NSURLError other than -999;
       Android onReceivedError isForMainFrame or onReceivedHttpError 5xx on the main frame;
       Electron did-fail-load isMainFrame) → BUNDLED.
    b. Not committed within 8 s → stop, BUNDLED.
    c. Committed, but no app.boot {step:0} within 5 s of commit → BUNDLED (wrong page). The message comes from the
       first element of <head>, so it does not wait for stylesheets or scripts.
    d. app.bootFailed before app.ready → BUNDLED. (BKBoot's own rule: 20 s with no progress → fail('silence'). There
       is no total-duration cap: a slow first download that keeps making progress is never thrown away.)
    e. app.ready → LIVE.
 5. BUNDLED: load <bundledOrigin>/ (mode 'bundled'). BUNDLED is final for this launch attempt; set liveFailedAt = now.
```

- After `app.ready`, a live page is never swapped for the bundle automatically. Losing the network mid-session is the
  game's business (online already handles it). The only exception: WebContent/renderer process death (iOS
  `webViewWebContentProcessDidTerminate`, Android `onRenderProcessGone` returning true with a fresh WebView, Electron
  `render-process-gone`) restarts at START.
- A load the page starts itself (`location.reload()`, the `/t/<id>/` forwarders, `src/moved.js` `location.replace`)
  is not watched by 4a-4d; the injected script makes `BKShell` current for it (3.1).
- Back to live from BUNDLED (never mid-race; only when the last `app.state.screen` is `title` or `main`):
  1. Triggers: app returns to foreground after ≥ 60 s away; OS network becomes satisfied; Electron every 60 s and on
     `powerMonitor` resume. Each runs the probe; backoff 1, 5, 15 min after a failed probe.
  2. Probe OK → event `app.liveAvailable {available:true}` (and `BKShell.liveAvailable` for later loads). The web
     shows the Online button through `app.liveReachable` (4.3); `onlineState` stays `'down'` on the bundled origin, so
     Share keeps its no-server path. Nothing reloads by itself.
  3. The player chooses Online → `nav.goLive {then:'online'}` → shell loads `<liveOrigin>/?go=online`; `links.js`
     opens the online hub after the title. `then:'title'` loads `/`.
  4. Next cold launch always starts at step 1.
- D2e bundled-first mode (iOS `BKStartMode = bundled`): identical, except step 1 picks BUNDLED for every launch that is
  not a room, challenge (`/?c=<id>`, `/s/<id>`), or `?go=online` link, and the shell runs the probe once right after the bundled page's `app.ready` so
  Online appears without waiting for a trigger; Online always goes through `nav.goLive`.
- iOS launch measurement (A1 brief asks for it; decides `BKStartMode` for the first submission, D2a): `BK Native
  iPhone`, the Mac's network throttled to the Network Link Conditioner "3G" profile (only if that tool is already
  installed), cold launch after terminating the app, live mode against the production origin (public page only, as
  RULES allow), five runs; report the median from launch to `app.ready` for live and for bundled, with the machine
  quiet. Live under 2 s → `live`. Not measured, or 2 s or more → `bundled`.

### 5.3 What each shell must configure for this

| | iOS | Android | Electron |
|---|---|---|---|
| Data store / session | `WKWebsiteDataStore.default()` | default; `domStorageEnabled = true`; `CookieManager.flush()` in `onStop` | `session.defaultSession` (persistent) |
| Network state | `NWPathMonitor` | `ConnectivityManager.NetworkCallback`; also call `webView.setNetworkAvailable(bool)` | `net.isOnline()`, `powerMonitor` |
| Autoplay | `mediaTypesRequiringUserActionForPlayback = []`, `allowsInlineMediaPlayback = true` | `mediaPlaybackRequiresUserGesture = false` | `autoplayPolicy: 'no-user-gesture-required'` |
| Fullscreen API | `isElementFullscreenEnabled` stays NO (the earlier Capacitor crash path) | no `onShowCustomView` | permission `fullscreen` allowed; web uses `window` cap |
| Crash | `webViewWebContentProcessDidTerminate` → START | `onRenderProcessGone` → new WebView → START; `setRendererPriorityPolicy(IMPORTANT, true)` | `render-process-gone` → START (no automatic GPU fallback in v1; reserved `gpu`) |
| Lifecycle to page | WebKit fires `visibilitychange` itself; shell sends `app.pause/resume` | `webView.onPause()/onResume()` from `onStop/onStart` (not `pauseTimers`); `app.pause {inactive}` from `onPause` | `blur`/`focus`, `minimize`, `suspend`/`resume` |
| Inspector | `isInspectable = true` in Debug | `setWebContentsDebuggingEnabled(BuildConfig.DEBUG)` | `--remote-debugging-port` only when `!app.isPackaged`; a packaged app that finds `remote-debugging-port` or `inspect` in `process.argv` or `app.commandLine` exits at once |

### 5.4 Save mirroring (`src/platform/store.js`)

Mirrored keys: `billionaire-kart-v2` and every `billionaire-kart-v2:<…>` (ghosts today; nothing else). Local stamps live
in `localStorage['bk-store-at']` = `{ "<key>": <ms> }` (that key is not mirrored).

Mirrored keys must match the v1 key pattern (3.4); the web never mirrors any other key unless a later capability says
the shell accepts it.

Boot, `reconcile(save)` (synchronous, inside `new Save()`, before the read), only when `P.has('store')`:
1. For every key in the union of `BKShell.save` keys and local mirrored keys: `L` = local value + stamp, `N` = snapshot
   value + stamp.
2. `L.v === N.v` → nothing. Only `N` → write it to localStorage with stamp `N.at`. Only `L` → `store.set {key, value:L,
   at:Date.now(), base:0}` (written only if the native side really has no such key; otherwise the shell answers
   `store.changed {source:'conflict'}` and step 3 runs on that).
3. Both, different, main save: parse both (unparseable side counts as absent); `newer` = the higher stamp (tie: native),
   `merged = cleanSave(BKSaveMerge.better(newer, older))` (settings, `last`, `drivingGuide`, `online`, unknown sections
   from `newer`; best times min, trophies better rank then points, every numeric `stats` key max, from both; unlocks
   and racer counts are numeric `stats` keys, 7.1, so they are never lost). Write `merged` to localStorage and
   `store.set` with `at = Date.now()`, `base = N.at`.
4. Both, different, ghost: keep the one with the smaller `time`; tie → newer stamp; `store.set` with `base = N.at`.
5. Any localStorage failure: continue with what was read; the game's own `cleanSave` defends the result.

Writes: `Save.write()` and `setGhost()` write localStorage first (unchanged), then `mirrorSet(key, json)`: `at =
Date.now()`, `base = bk-store-at[key] || 0`, stamp `at` into `bk-store-at`, `notify('store.set', {key, value, at,
base})`. Order is preserved on all transports [I, note 02], so consecutive writes chain. A failed native write is
repaired at the next boot (step 3, which merges; it never overwrites).

`store.changed` with `source:'conflict'` (any time): for the main save, merge **into the in-memory save** so the next
`Save.write()` cannot drop it: `BKSaveMerge.better(save.data, N)` (it mutates its first argument: adds N's better
times, trophies, and higher stats, keeps the running game's settings and `last`), then copy any top-level section
present in `N` and absent in `save.data`, then set `bk-store-at[key] = N.at` and `save.write()` (which mirrors with
`base = N.at`). `store.js` holds the
`Save` instance (`reconcile(save)` is called with it from the constructor). For a ghost key: keep the smaller `time`
and write it with `base = N.at`. Nothing reloads and no screen changes.

Equality and cloud: whenever the web compares two main saves (step 2, conflicts, cloud) it compares the canonical form
`JSON.stringify` of `cleanSave(x)` with object keys sorted, so key order never causes a write. Cloud (later,
`store.cloud`): `store.changed {source:'cloud'}` → the same merge as step 3 → write back only when the canonical form
of the merge differs from the canonical form of the cloud value; this stops two devices from rewriting each other.

### 5.5 Identity

- The `bk_player` cookie lives in each shell's persistent cookie store on the live origin and works unchanged (cookie,
  `/api`, `/ws`, `Kart:AllowedOrigins` behave as in a browser) [V code, notes 02, 04]. No server change.
- Each app is a new guest player. Existing `announceApp()`/`takeRoom()` keep working inside the app on the live origin
  (backup path for room links that opened in a browser) [V note 02]; on Android the device key may not match between
  Chrome's reduced UA and WebView's full UA [I note 09], so App Links are the primary path there.
- **Bring my progress (save only, no server change):** the web page in a browser offers a link
  `bkart://open/#moved=<packed>` (format and 48 000-char limit exactly as `src/moved.js` builds it; ghosts dropped if
  too large). The shell turns it into `link.open` / `launchUrl` with the fragment; `routeLink` opens the confirm screen
  `bringProgress` (4.7), and only "Bring it in" merges, into the in-memory save. The app side is built now (W3,
  shells' scheme registration); the web-side entry point waits until the store listings exist (the "Get the app"
  sheet's "I already have the app" path), because Safari shows an error for an unhandled scheme.
- Identity transfer (Rich List player) needs a server route that re-issues the cookie on proof from the other browser:
  not built; lead decision (Open questions).
- Optional, iOS (later): back up `bk_player` from `WKHTTPCookieStore` into the Keychain and restore it before the first
  load when the store is empty; survives reinstall. Electron Steam flavour may do the same into the save folder. Both are
  bearer tokens leaving the cookie jar: lead decision.

### 5.6 Deep links

URL forms the game reads today [V note 01 F6]: `/?room=XXXX` (4 of `BCDFGHJKLMNPQRSTVWXZ`), `/?c=<10-16 alnum>`,
`/s/<id>` (server redirects humans to `/?c=<id>`), `/t/<id>/` (opens the driver picker via `/play?race=` in a browser. Explicit development options can still request the `/?track=` race loop).

`parseGameLink(url)` (links.js) returns one of:
`{room:'BCDF'}` (`?room=` matching `ROOM_RE`), `{challenge:'<id>'}` (`?c=` or `/s/<id>`), `{track:'<id>'}` (`/t/<id>/`
with `TRACK_BY_ID[id]`, `_lab` refused), `{go:'online'}`, `{moved:'<packed>'}` (fragment `#moved=`), or `null`.
Only the live origin's host (or the debug origin) is accepted.

`routeLink(app, link)`:
- `room` → `app.openRoomLink(code)` (title: waits for the tap as today; menus: opens the room; mid-race: held in
  `app.pendingLink` until results). Bundled page: show the existing "Can’t reach the online server" line instead.
- `challenge` → set `?c=` with `history.replaceState` and redraw the title (existing challenge flow); held mid-race.
- `track` → Quick Race on that track: `flow = {mode:'vs', players:1, devices:['any']}`, `save.data.last.track = id`, open
  racer select. Held mid-race.
- `go:'online'` → `app.goOnline()` once the title is up.
- `moved` → open `bringProgress` (4.7); held mid-race. Nothing is written before the player confirms.

Shell side:
- iOS: Associated Domains `applinks:billionaire-kart.okgodoit.com`; cold start from
  `connectionOptions.userActivities` / `urlContexts`, warm from `scene(_:continue:)` / `scene(_:openURLContexts:)`;
  `CFBundleURLTypes` scheme `bkart`.
- Android: intent filter `autoVerify="true"`, https, host, `path="/"`, `pathPrefix="/s/"`, `pathPrefix="/t/"`; a second
  filter for scheme `bkart`; `launchMode="singleTask"`; warm via `onNewIntent`.
- Electron: `app.setAsDefaultProtocolClient('bkart')`, `requestSingleInstanceLock`, `second-instance` argv, macOS
  `open-url` (registered before `ready`), `CFBundleURLTypes` via packager `protocols`; argv `--room=XXXX`; Steam
  `+bkroom XXXX` (prepared).
- Cold: `BKShell.launchUrl = <https URL>`; the shell loads `/` and the page routes after the title. Warm: `link.open`.
- Association files (repo `.well-known/`, published by `build-site.mjs`):

```json
// .well-known/apple-app-site-association
{ "applinks": { "details": [ { "appIDs": ["R73F7TNT65.com.okgodoit.billionairekart"], "components": [
  { "/": "/api/*", "exclude": true }, { "/": "/admin*", "exclude": true }, { "/": "/s/*.jpg", "exclude": true },
  { "/": "/assets/*", "exclude": true }, { "/": "/src/*", "exclude": true }, { "/": "/vendor/*", "exclude": true },
  { "/": "/", "?": { "room": "?*" } }, { "/": "/", "?": { "c": "?*" } }, { "/": "/s/*" }, { "/": "/t/*" } ] } ] } }
```
```json
// .well-known/assetlinks.json
[{ "relation": ["delegate_permission/common.handle_all_urls"],
   "target": { "namespace": "android_app", "package_name": "com.okgodoit.billionairekart",
               "sha256_cert_fingerprints": ["<Play App Signing SHA-256, added when the Play account exists>"] } }]
```
  Only release or Play App Signing fingerprints are ever published; never the debug keystore's (its password is public,
  so any APK signed with it could claim the domain). Until a release fingerprint exists, S1 does **not** publish
  `assetlinks.json` at all. Local App Link tests use `adb shell pm set-app-links --package com.okgodoit.billionairekart
  2 billionaire-kart.okgodoit.com` (state 2 = approved) and `pm verify-app-links` [I: syntax on API 36].
  Team ID `R73F7TNT65` is the owner's Individual team from Xcode's preferences [V]. (The "6LB9F8GFYZ" in the
  signing identity's name is the certificate's user id, not a team id.) nginx needs, inside the 443 server before
  `location /`: `location = /.well-known/apple-app-site-association { default_type application/json; try_files $uri
  =404; }`; applying it needs `ops/deploy.sh --setup` (lead/owner step). Play and Amazon signing fingerprints are added
  (and `assetlinks.json` first published) when those accounts exist.

### 5.7 Service worker per shell

| Shell | Live origin | Bundled origin |
|---|---|---|
| iOS | absent (no `WKAppBoundDomains`; `'serviceWorker' in navigator` is false, `index.html` skips) | absent |
| Android | registers as today (harmless; HTTP cache plus SW speed repeat launches) | skipped by the `index.html` check |
| Electron | registers as today | scheme has no `allowServiceWorkers`; the check skips it anyway |

The probe (5.2 step 3) makes the SW irrelevant to the live/bundled choice.

### 5.8 Content-Security-Policy on the game page

With live-first, the integrity of the live origin is the integrity of the bridge; a CSP also protects web players.
Today there is none (`ops/nginx/billionaire-kart.conf` sends only `X-Content-Type-Options`) [V].
- `index.html` gets a `<meta http-equiv="Content-Security-Policy">` right after `<meta charset>` (so it deploys with
  the page and its hashes change in the same commit as the scripts):
  `default-src 'self'; script-src 'self' 'sha256-<step-0 script>' 'sha256-<importmap>' 'sha256-<BKBoot script>'
  'sha256-<SW script>'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:;
  connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`.
  The inline scripts are the new step-0 script, the import map (`index.html:36`), `BKBoot` (`:75`), and the service
  worker block (`:125`). The inline `onclick="location.reload()"` on the Reload button (`:71`) moves into the BKBoot
  script (`addEventListener`). [I] that `connect-src 'self'` covers same-host `wss:`/`ws:` in WKWebView and Android
  WebView (CSP Level 3 says it does); if the platform check or a shell shows a blocked socket, add
  `wss://billionaire-kart.okgodoit.com ws://localhost:5210 ws://localhost:5212` to `connect-src` (the local entries
  are harmless on production).
- `tools/csp-check.mjs` (new) recomputes the hashes of every inline `<script>` in `index.html` and fails when the meta
  tag disagrees; it joins `npm test`.
- nginx (S1): `add_header Content-Security-Policy "frame-ancestors 'none'" always;` in `location /` (a meta tag cannot
  set `frame-ancestors`). Applied by the lead with `ops/deploy.sh --setup`.
- The `/t/<id>/` forwarder pages keep their inline script and get no CSP (they hold no state and only forward).

---------------------------------------------------------------------------------------------------------------------

## 6. Haptics and rumble vocabulary

### 6.1 Rules

- The web decides what an event feels like and who feels it; shells render named device effects their own way.
- One list for everything a player may hold: `kartEffect` and `raceEffect` in `src/platform/haptics.js` name the moment and its
  strength, and `Haptics.feel` plays it on what that player holds (`Input.feltOn`): this device (`haptic.play`, or a browser's
  `navigator.vibrate` with `PULSES`), a controller (`MOTORS`, 6.3), or a paired phone. A keyboard player feels nothing.
- In solo play every device drives, and only the one used last is felt: a controller on the table stays still, and so does the phone
  beside a controller. A phone in a grip that has no motors (the slot says `rumble: false`) plays the effects itself, except
  while the game is on a TV.
- `settings.rumble === false` silences everything. Options row "Vibration", shown when `canVibrate()`: `P.has('haptics')`, a
  connected pad that can rumble, or a phone's or tablet's browser with `navigator.vibrate`. Turning it on plays a sample.
- On the touch controls (`Haptics.control`): on the gas is `tap` (pressed, back from a flick, or back from the brake), the brake is
  `bump`, and an item that is used is `spark`. After a flick the thumb is told where the gas is, and when it went too far.
- While a stronger effect is playing, a weaker one is dropped; max 30 per second. The shells do it for `haptic.play`, and
  `Input.rumblePad` for controllers, which play one effect at a time: a bump must not end the hit it comes with.
- Not mapped: coins, item use, hop, rank changes, lap, rescue, menu focus moves on pads.
- A player whose phone is the controller of another screen feels the same effects on that phone
  ([phone-controller.md](phone-controller.md#what-the-phone-lets-its-player-feel)).

### 6.2 Device effects (`haptic.play {fx, k}`)

| fx | Trigger (in `RaceSession._onEvent` unless noted) | k | iOS Core Haptics (intensity / sharpness / duration) | Android (primitive, scale; fallback one-shot ms/amp) | Browser fallback `navigator.vibrate` |
|---|---|---|---|---|---|
| `tap` | touch pedal down, back on the gas after a flick or the brake | 0.5 | transient .35/.9 | `PRIMITIVE_TICK` .5; 10 ms/80 | 8-30 ms (today's) |
| `count` | race `count` 3/2/1 | 0.4 | transient .4/.6 | `PRIMITIVE_CLICK` .4; 20 ms/90 | none |
| `go` | race `go` | 1 | transient 1/.7 + continuous .5/.3 120 ms | `PRIMITIVE_CLICK` 1 + `QUICK_FALL` .6; 60 ms/200 | 40 ms |
| `itemGet` | kart `itemReady` | 0.6 | 2 transients .5/1, 70 ms apart | `PRIMITIVE_TICK` .6 ×2 (70 ms); 15 ms×2 | none |
| `spark` | kart `driftTier` > 0; an item used on the touch controls (k 1) | tier/3 | transient (.3+.3k)/.8 | `PRIMITIVE_TICK` .3+.4k; 12 ms/(60+100k) | none |
| `turbo` | kart `miniTurbo` | tier/3 | transient (.5+.4k)/.6 + continuous .6/.4 (90+120k) ms, decaying | `PRIMITIVE_QUICK_RISE` .5+.4k; (60+60k) ms/200 | 60 ms at tier 3 (today) |
| `boost` | kart `boost` with kind `pad`, `draft`, `start`, `mushroom` (not `mini`, `trick`) | 0.6 | continuous .6/.3 180 ms, intensity 1→.3 | `PRIMITIVE_SLOW_RISE` .6; 120 ms/150 | none |
| `bump` | kart `bump`; onto the brake on the touch controls (k .5) | min(1, v/10) | transient (.4+.4k)/.5 | `PRIMITIVE_CLICK` .3+.5k; 25 ms/(80+120k) | none |
| `wall` | kart `wall` | min(1, v/14) | transient (.4+.6k)/.7; `hard` adds continuous .5/.2 80 ms | `PRIMITIVE_CLICK` k (hard: `PRIMITIVE_THUD` k); 40 ms/(100+150k) | ≤ 46 ms if v > 7 (today) |
| `land` | kart `land`, impact > 9 | clamp((impact−9)/9) | transient (.5+.5k)/.15 | `PRIMITIVE_THUD` .4+.6k; 50 ms/(120+130k) | none |
| `hit` | kart `hit` | 1 tumble/squash, .7 spin, .4 zap | transient 1/.5, then continuous .8k/.2 for 380 ms (520 tumble), decaying | `PRIMITIVE_THUD` 1 + waveform 300 ms falling | 60 ms (today) |
| `warning` | kart `incoming`; race `blueArrive`/`blueStrike` for own kart | 0.5 (strike 1) | 2 transients .45/1 120 ms apart (strike: 3, 80 ms) | `PRIMITIVE_TICK` .7 ×2; 20,60,20 pattern | 20,60,20 |
| `finish` | kart `finish` (own) | 1 win (not TT), .6 podium, .3 else | 3 rising transients .4, .6, .9k over 300 ms | `PRIMITIVE_CLICK` ×3 rising | win 30,60,30 |
| `land` k 0 | a menu press from the phone that found nothing to move to (`uiEdge`) | 0 | as above | as above | 36 ms (paired phone) |
| `uiMove` | menu focus move from a phone that works the menus of another screen | 0.3 | `UISelectionFeedbackGenerator` | `HapticFeedbackConstants.CLOCK_TICK` | none |
| `uiConfirm` | menu confirm (touch only) | 0.5 | `UIImpactFeedbackGenerator(.light)` | `CONFIRM` | none |
| `uiBack` | menu back (touch only) | 0.4 | `UIImpactFeedbackGenerator(.soft)` | `CONTEXT_CLICK` | none |

iOS engine: one `CHHapticEngine` with `playsHapticsOnly = true`, `stoppedHandler` and `resetHandler` set before
`start()`, restarted lazily after a stop, stopped when the app backgrounds; patterns cached per `(fx, k rounded to 0.1)`.
Android: `VibratorManager.defaultVibrator` (API 31) or `Vibrator`; primitives when `areAllPrimitivesSupported`, else
`createOneShot(ms, amp)` when `hasAmplitudeControl()`, else `createOneShot(ms, DEFAULT_AMPLITUDE)`;
`VibrationAttributes.USAGE_MEDIA`; permission `VIBRATE`.

### 6.3 Pad rumble

`MOTORS` in `src/platform/haptics.js`, by the same names and strengths k as 6.2. Most motors are weights on a shaft that need a moment to
spin up, so nothing is shorter than 100 ms.

| fx | strong / weak / ms | triggers, where they have motors |
|---|---|---|
| `count`, `go` | .25/.5/100, .45/.7/220 | right .5 on `go` |
| `itemGet` | .2/.6/120 | |
| `spark` | .15 / .4+.2k / 100 | right .15+.3k |
| `turbo` | .2+.45k / .5 / 100+110k | right .25+.6k |
| `boost` | .25/.6/180 | right .6 |
| `bump` | .35+.3k / .3 / 110 | |
| `wall` | max(.35, k) / .3 / 140 (hard: 200) | left k |
| `land` | .4+.4k / .2 / 120 | |
| `hit` | 1/1/520 (tumble, squash), 1/.8/380 (spin), .6/.8/240 (zap) | |
| `warning` | .1/.7/180, own strike .1/.9/300 | |
| `finish` | .2+.4k / .4+.4k / 250+200k | |

Hard braking from speed is felt in the left trigger alone. Menus never rumble a controller.

What cannot be done: Safari and web views on iPhone and iPad have no controller rumble of their own (our app has), Firefox has none, and Chrome
on Windows does not seem to reach a DualSense without Steam Input.

Player lights on pads are not in v1 (reserved `padLights`, 3.6.15).

---------------------------------------------------------------------------------------------------------------------

## 7. Achievements, leaderboards, and status text

### 7.1 Content file format (`src/content/achievements.js`)

```js
/* Achievements and leaderboards shared by every game service. DRAFT names and lines: owner approval pending.
   id: stable forever (platform ids derive from it). points: Game Center points (total ≤ 1000, each ≤ 100).
   src: 'save' (checked from the save at boot and after each race), 'race' (one race's events), 'online'. */
export const ACHIEVEMENTS = [
  { id: 'first_race', src: 'save', points: 5, name: 'Pre-Seed', line: 'Finish your first race. Most startups never get this far.' },
  // … one object per row of 7.4
];
export const LEADERBOARD_CC = 150;                         // Time Trial boards: one per track at this class
export const boardId = trackId => `tt150_${trackId}`;      // value: best race time in integer milliseconds, lower is better
export const TRIAL_FLOOR_MS = { 'silicon-valley': 0 /* … one entry per track, see below */ };
```

Platform ids (derived by each shell, never stored in the web):
| Service | Achievement id | Leaderboard id |
|---|---|---|
| Game Center | `bk.ach.<id>` | `bk.<boardId>`, with underscores for hyphens and a neutral name for two tracks (`BOARD_TRACK` in `gamekit.mjs`) (classic, Low→High, elapsed time, "Best Score") |
| Steam | `ACH_<ID UPPERCASE>` | `TT150_<TRACKID UPPERCASE, '-' → '_'>` (ascending, time ms) |
| Play Games | Console-generated; mapped in `apps/android/app/src/play/res/values/games-ids.xml` (P2) with resource names `ach_<id>` / `lb_<boardId with '-' → '_'>` | same file |

Web logic (`src/platform/achievements.js` + `services.js`):
- `CHECKS[id]` is a function of (save, race summary) returning true when earned. `src:'save'` ones run at boot and
  after each offline race/cup (retroactive for existing saves); `src:'race'` ones use per-race counters gathered in
  `_onEvent` for local karts (any local player in split-screen); `src:'online'` from `online.js` results.
- Never in attract mode or autopilot (`config.quiet` / `config.auto`, the tally's guard at `session.js:112`).
- **Storage (D2g): numeric `stats` keys only.** An unlock is `stats['ach:<id>'] = <unlock ms epoch>`; racers finished
  with are `stats['racer:<racerId>'] = <finished races with that racer>` (incremented in `_finishRace` for each local
  human's racer), and tracks where the player beat their own ghost `stats['ghost:<track>']`. Every shipped `better()` merges numeric stats by max and W1's `cleanSave` keeps unknown numeric stats
  keys, so no older bundled copy and no cross-origin merge can drop them (max keeps the later unlock time; only
  presence matters). No new section and no change to `save.js` in W6.
- `achievement.unlock` is sent for every recorded `ach:` key once per page load when `services.achievements` is
  present and `services.status().signedIn`; shells keep a reported-set, so re-sends are idempotent.
- Leaderboards: only from a race finished in this page session while `services.status().signedIn` is true: on
  `_finishRace` with `mode === 'timetrial'`, `cc === 150`, `saved.newBestRace`, a local human set the time, and
  `value >= TRIAL_FLOOR_MS[track]`, send `leaderboard.submit {board: boardId(track), value: Math.round(time*1000)}`.
  **No backfill** of existing bests from the save (a save can arrive from a link or another origin). A track with no
  `TRIAL_FLOOR_MS` entry never submits. W6 fills `TRIAL_FLOOR_MS` once as data: for each track, 0.7 × the race time of
  the 150cc autopilot in the existing development loop (`/?track=<id>&auto=1&intro=0&seed=1` with the 150cc class),
  rounded down to the second [I: the autopilot is slower than a skilled player, so 0.7 of it is below any real time;
  W6 checks this against its own best runs].
- Save-derived achievements can be earned from progress brought in by the confirm screen (4.7); that is accepted (the
  player saw and confirmed the import).
- In-game display of achievements for web players: not in v1 (Open questions).

### 7.2 How each service consumes it

- **Game Center (iOS, build now):** `GKLocalPlayer.local.authenticateHandler` at launch, presenting its view controller
  on the title or main menu. Report every new unlock with `GKAchievement.report` at `percentComplete = 100`.
  Set `showsCompletionBanner` only for the first new unlock per race, including its results, challenge, and cup.
  Menu and startup sync are silent. Scores use `GKLeaderboard.submitScore(_:context:player:leaderboardIDs:)`.
  Signed-in players have a button on the title and main menu that opens the Game Center dashboard. The page draws it
  (`Menus._gameCenter`, `.game-center` in `styles/main.css`) when the app has the capability `services.dashboard`: beside
  the language button on a wide screen, and in the corner across from it on an upright one, where the logo is in the
  middle. The apps lay nothing over the menus: they cannot see the logo, and an active system access point can leave
  GameOverlayUI in front of the camera after it disappears (#539). Configuration lives in
  `apps/apple/iOS/BillionaireKart.gamekit` (Xcode's local Game Center config) generated by hand from 7.4; testing via
  Xcode Debug Mode + Game Progress Manager; going live needs the App Store Connect record (owner).
  Leaderboard-based challenges in the Games app come with the leaderboards (configured per leaderboard in ASC).
- **Steam (prepared):** `SetAchievement` + `StoreStats`; `FindOrCreateLeaderboard` + `UploadLeaderboardScore`
  (`KeepBest`); Rich Presence from `app.state` (7.3).
- **Play Games Services v2 (prepared, play flavour):** `AchievementsClient.unlock`, `LeaderboardsClient.submitScore`;
  sign-in at launch; `services.signin` cap.

### 7.3 `app.state` and status text

`app.state` payload in v1 (all optional except `screen`):
```js
{ screen: '<menus.screen.spec.name>' | 'race',          // title, main, racers, options, onlineJoin, … ; 'race' while a session runs
  mode: 'grandprix' | 'quick' | 'timetrial' | 'online',
  scanning: bool,                                      // onlineJoin only, while the player wants the camera
  room: { joinable: bool, code: 'BCDF' } }               // code only when joinable (a private room, the player's own)
```
Sent by W2's hooks (`{screen}`) and completed by W6 (`mode`, `room`); sent only when it differs from the last one.
Consumers: back to live (`screen` is `title`/`main`), Android Back (`app.setBackHandling`), the Game Center access
point, the camera rule (`onlineJoin`), Steam `connect` (prepared).

Steam Rich Presence text (prepared, P1): P1 adds the fields it needs at that time as new optional fields (track,
lap, rank, players, room phase) and a status-text table for owner review; room codes and handles never appear in
any text. `connect` = `+bkroom <code>` only while `room.joinable`.

### 7.4 The achievements (Roger approved the names; 1000 points in all)

Made harder on 22 December 2026, after a TestFlight tester earned a third of them on the first day. "How soon" is an estimate for an ordinary
new player, who finishes one to five races on a day they play. It comes from the game's statistics (median of a finished race against rivals: 16
overtakes, 3 hits given, 4 taken, 16 coins, 17 s in the air) and from simulated races. Whoever has an achievement keeps it when its rule changes.
`tools/achievement-check.mjs` holds each changed rule to its line.

| id | src | Trigger | Points | Name | Line | How soon |
|---|---|---|---|---|---|---|
| first_race | save | `stats.races ≥ 1` | 5 | Pre-Seed | Finish your first race. Most startups never get this far. | Race 1 |
| first_win | save | `stats.wins ≥ 1` | 5 | Product-Market Fit | Win a race. Say it was the plan all along. | Day 1 or 2 |
| wins_25 | save | `stats.wins ≥ 25` | 40 | Serial Founder | Win 25 races. Exit, repeat. | 4 to 8 weeks |
| races_100 | save | `stats.races ≥ 100` | 40 | Burn Rate | Finish 100 races. Somebody else is paying for the tires. | 5 to 8 weeks |
| coins_1000 | save | `stats.coins ≥ 1000` | 30 | Liquidity Event | Bank 1,000 coins across all your races. | 3 to 4 weeks |
| takeovers_100 | save | `stats.hitsGiven ≥ 100` | 30 | Hostile Takeover | Land 100 hits on rivals. Call each one a merger. | 2 to 3 weeks |
| lawsuits_100 | save | `stats.hitsTaken ≥ 100` | 15 | Lawyered Up | Weather 100 hits. Your legal team bills by the hour. | 1 to 2 weeks |
| cup_seed | save | any `trophies['seed:*'].rank === 1` | 20 | Seed Round Closed | Win the Seed Round Cup. | Week 1 |
| cup_unicorn | save | rank 1 in `trophies['unicorn:<cc>']` at 100cc or faster | 40 | Valued at a Billion | Win the Unicorn Cup at 100cc or faster. Nobody can explain why. | Weeks 1 to 3 |
| cup_offshore | save | rank 1 in `trophies['offshore:<cc>']` at 150cc or faster | 50 | Offshore Account | Win the Offshore Cup at 150cc or faster. Your accountant would rather not discuss it. | Weeks 2 to 5 |
| three_stars | save | a trophy with `stars === 3` at 150cc or faster | 50 | Flawless Quarter | Win every race of a cup at 150cc or faster. | A month or more |
| cups_200 | save | rank 1 for `seed:200`, `unicorn:200`, `offshore:200` | 90 | Too Rich to Be Told No | Win every cup at 200cc. | Very good players only |
| trial_every_track | save | `best['<id>:tt:<cc>'].race` for every id in `TRACKS` (13), any cc | 50 | Ghost Writer | Set a Time Trial time on every track. | 1 to 3 weeks, for those who try |
| beat_ghost | save | `stats['ghost:<track>'] ≥ 1` for five tracks (a finished Time Trial that beat the player's best at that class) | 30 | Previous Record Holder: You | Beat your own Time Trial ghost on five tracks. | 1 to 3 weeks, for those who try |
| rocket_start | race | kart `rocketStart` with data ≥ 1, and rank 1 | 20 | Liftoff | Nail a perfect rocket start and win the race. | Week 1 |
| stalled | race | kart `burnout` | 5 | Failure to Launch | Rev too early and stall on the grid. | Day 1, by accident |
| purple_sparks | race | three kart `driftTier` with data 3 in one race | 25 | Hockey Stick | Turn your drift sparks purple three times in one race. | 2 to 4 weeks |
| clean_audit | race | own finish rank 1, not TT, that kart's `kart.stats.hitsTaken === 0` (the race's own counter, not the save's total) | 40 | Clean Audit | Win a race without taking a single hit. | A month or more |
| monopoly | race | rank 1 at every `lap` > 1 and finish rank 1 | 40 | Monopoly | Lead at the end of every lap and win. | 2 to 5 weeks |
| case_dismissed | race | kart `dodged` 'antitrust' | 20 | Case Dismissed | Beat an Antitrust Suit with a funding boost. | A month or more |
| perfectly_legal | race | race `steal` by a local kart | 10 | Perfectly Legal | Steal a rival’s item with Insider Trading. | Week 1 |
| too_big_to_fail | race | ≥ 3 `kartHit` with `bailout` by a local kart since its last `itemUse` of one | 30 | Too Big to Fail | Flatten three rivals with one Government Bailout. | 2 to 4 weeks |
| spin_doctor | race | ≥ 3 `kartHit` with `pr` by one local kart from one shock | 30 | Spin Doctor | Spin three rivals with one PR Blitz. | A month or more |
| hypergrowth | race | `kart.stats.overtakes ≥ 20`, and rank 1 | 40 | Hypergrowth | Make twenty overtakes in one race and win it. | 2 to 4 weeks |
| cloud_native | race | `kart.stats.airtime ≥ 30` at finish | 30 | Cloud Native | Spend thirty seconds in the air in one race. | 2 to 4 weeks |
| strategic_review | race | tally `rescues ≥ 3` for one kart | 10 | Strategic Review | Get fished out three times in one race. | 2 to 4 weeks, or at once on purpose |
| long_term_thinking | race | own finish rank = field (≥ 4), offline | 5 | Long-Term Thinking | Finish dead last. Call it a long-term bet. | Day 1 or 2 |
| challenge_beaten | race | `verdict(...).beat` on the results screen | 30 | Called Their Bluff | Beat a friend’s challenge. | With the first challenge from a friend |
| board_meeting | race | finished race with ≥ 2 local players | 10 | Board Meeting | Finish a split-screen race with friends. | With the first friend on the couch |
| going_public | online | own results row with rank 1 in an online race | 30 | Going Public | Win an online race. | 1 to 3 weeks of online races |
| unicorn_status | online | own `after ≥ 1 000 000 000` in a public race | 80 | Unicorn Status | Reach a billion-dollar valuation online. | Very good or very dedicated players |
| diversified | save | `stats['racer:<id>'] ≥ 1` for all 16 racers in `RACERS` | 50 | Diversified Portfolio | Finish a race with every racer. | 2 to 5 weeks |

"Too Big to Fail" repeats an item shout and an online tier name (`valuation.js:31`); owner may rename.
Leaderboards: 13 boards `tt150_<trackId>` for the 13 entries of `TRACKS` (`src/content/tracks.js`) [V].

---------------------------------------------------------------------------------------------------------------------

## 8. Feature matrix

Tiers: **Now** = build and verify on this Mac (simulators, emulators, owner's existing Apple team); **Now·CI** = build
and package on this Mac, run only on a CI runner of that OS (Windows, Linux) or on hardware; **Now·HW** = build
now, final check needs real hardware (listed in 13); **Prepare** = code behind its capability, off until an account or
listing exists; **Later**; **Skip**. Platforms: i = iPhone, P = iPad, A = Android phone/tablet, T = Android TV,
W = Windows, M = macOS, L = Linux, D = Steam Deck.

| Feature | Platforms | Tier | Reason |
|---|---|---|---|
| Shells load live with bundled fallback and probe (iOS submits bundled-first, D2a) | i P A T M; W L D | Now; Now·CI | Core of D2. |
| One native-backed save, compare-and-set store, reconcile, `cleanSave` passthrough | all | Now | D2d/D2g; data safety. |
| Content-Security-Policy on the game page | web (all) | Now | The live origin is the bridge's trust root (5.8). |
| Privacy and support page; delete my online data | web, server | Now (wording: owner) | Store prerequisites (D7, L1). |
| Hide install/"Get the app" UI inside apps | all | Now | Otherwise the app tells players to install the app. |
| Motion permission after the in-game flick card | i P | Now | No re-prompt each launch, and never without the player's answer (4.7.3). |
| Camera for QR join (platform prompt on iOS; scan screen only elsewhere) | i P A W M L | Now | Parity: the existing scanner works inside the shells. |
| Home indicator, edge-gesture deferral, status bar hidden | i P | Now | Thumbs cannot leave a race. |
| Sticky immersive + gesture exclusion | A | Now | Same for Android. |
| Landscape held during races | i A (P request only) | Now | Web cannot lock on iOS. |
| Keep screen awake | i P A T W M L D | Now | Controller races never dim. |
| Safe-area / overscan insets | A T | Now | WebView insets unreliable below ~M140; TV overscan. |
| System Back | A T | Now | Predictive back at target 36 requires it. |
| Pause on blur / overlay / resign-active | all | Now | Desktop alt-tab and notification shade pause local races. |
| Quit button, F11/Alt+Enter, window mode memory | M; W L D | Now; Now·CI | A PC game needs them; Deck needs Quit. |
| Cursor hidden while racing | M; W L D | Now; Now·CI | CSS only. |
| Single instance + `bkart://` scheme | M; W L (L only in packaged forms with a .desktop file) | Now; Now·CI | Links reach the running app. |
| Update notice for non-Steam desktop builds | W M L | Now | No auto-updater; an old Chromium must not keep loading live code (10.3). |
| Universal Links / App Links + `bkart://` | i P A | Now (AASA live after ops deploy; `assetlinks.json` only with a release fingerprint) | Room links, `/s/`, `/t/` open the app. Testable with `simctl openurl`, `adb am start`, `pm set-app-links`. |
| Track links routed into Quick Race | all | Now | `/t/` would otherwise trap players in the dev loop. |
| Share sheet with card image + link | i P A | Now | Android WebView has no `navigator.share`; iOS repeat-share bugs. |
| Save picture | i P A | Now | Blob downloads do nothing in phone web views; desktop keeps `<a download>` (E1 verifies). |
| Gamepad scrolling for Rich List, Records, How to play, results | all incl. web | Now | Controller-only players cannot read them today. |
| Device-true words and rows (keyboard/touch/TV) | all | Now | House rule: hints match the device. |
| Touch-overlay suppression on TV and Deck | T D | Now·HW | `ontouchstart` exists in Chromium there. |
| Device haptics, named effects | i A | Now·HW | Biggest iPhone win; simulator has no Taptic Engine. |
| Pad rumble native | i P A | Now·HW | iOS WebKit has none; Android WebView unproven. |
| Pad player lights | i P A | Later | Cosmetic; reserved `padLights`. |
| Display picker | W M L | Later | The window can be moved before going full screen; reserved `displays`. |
| Vibration setting | all | Now | One row, honours "show only if it does something". |
| Game Mode / game category flags | i P A M | Now | Plist and manifest only; device engagement best-effort. |
| `appCategory="game"`, full `configChanges` | A | Now | Orientation lock on tablets; no reload on rotate. |
| Renderer / WebContent crash recovery | all | Now | No white screens. |
| Android WebView version gate (≥ 111) | A T | Now | Below it the CSS/JS breaks. |
| Android TV launcher, banner, no-touch manifest | T | Now | Same APK; emulator image present. |
| Analytics app dimension + UA token | all | Now | Owner can see app play. |
| Game Center: auth, dashboard button, achievements, Time Trial boards | i P | Now (owner signs in to verify; ASC record to ship) | Owner has the team; local config testable. |
| Achievements/leaderboards web logic | all | Now | One table, every service. |
| Play on TV (external display scene) | i P | Now·HW | Only Apple TV route; Simulator external display; AirPlay latency on device. |
| tvOS probe (1 hour) | tvOS sim, owner's Apple TV | Now | Decides whether a sideload target is worth it. |
| tvOS sideload target | Apple TV (personal) | Later (only if probe passes) | Never shippable (2.5.1). |
| Bring my progress: app side (`bkart://…#moved=`, confirm screen) | i P A W M L | Now | Existing format and merge; never silent in an app. |
| Bring my progress: web entry point | web | Prepare | Needs store listings for the sheet. |
| Online identity transfer | all | Later (lead decision) | Server route; touches identity. |
| iCloud KVS save sync | i P | Prepare | Needs signed-in devices; owner verifies. |
| Keychain backup of `bk_player` | i P | Later (lead decision) | Bearer token policy. |
| Android Auto Backup of save folder | A | Now | Default-on; rules file only; `bmgr` on emulator. |
| Steam: achievements, leaderboards, Rich Presence + Join, invites list, Cloud paths, OSK, overlay pause, pad families | W M L D | Prepare | Needs Steamworks ($100) and the SDK download. |
| Steam Timeline markers | W L D | Later | Needs binding check + account. |
| Remote Play Together | W M L D | Prepare (no code) | Store tags only. |
| Play Games Services v2 | A | Prepare | Needs Play Console. |
| Play Install Referrer | A | Later | Needs Play listing. |
| Smart App Banner / `related_applications` | web | Prepare | Needs listings. |
| Microsoft Store MSIX | W | Later | Needs Partner Center; electron-builder on a Windows runner. |
| itch.io page with downloads | W M L | Later | Free account; same folders. |
| macOS signing + notarization | M | Prepare | Developer ID cert (owner as Account Holder). |
| Mac App Store via iPad app | M | Later | Opt out at first submission. |
| visionOS (iPad app) | Vision Pro | Later (opt out) | Controller input in third-party WKWebView unreliable there. |
| Fire OS (same APK) | Fire TV | Prepare | Amazon account; a `plain` flavour when P2 splits flavours. |
| ChromeOS / Play Games on PC | A | Prepare (comes with Play) | Mark all `uses-feature` not required. |
| Thermal / Low Power quality step-down | i A | Later | Device-only signal; best-effort. |
| Own music over the game (audio mix) | i A | Later | Needs device test of WKWebView `ambient`. |
| ReplayKit 15-second clip | i P | Later | WebGL + Web Audio capture unverified. |
| SharePlay "Race together" | i P | Later | Two Apple Accounts on FaceTime to test. |
| Game Center party codes → rooms | i P | Later | Party-code alphabet unverified; after leaderboards. |
| Native QR scanner | i A | Skip | Web scanner works once permission is granted; Camera app + links covers it. |
| Native CoreMotion | i | Skip | WebKit motion is fine. |
| Phones as controllers over Wi-Fi | all | Later | L effort, Local Network prompt; a web feature at heart. |
| Remote-only racing scheme on TV | T | Later | Menus work with a remote; racing needs a pad in v1. |
| Gyro steering on pads, adaptive triggers, DualSense lightbar on PC | various | Later | Cosmetic or niche. |
| High refresh rate | A W M L D | Now (nothing to build) | Chromium rAF follows the display; sim interpolates. |
| 120 Hz on iPhone | i | Skip | No public WKWebView API. |
| Home Screen quick actions / app shortcuts | i A | Skip | One tap saved on a one-tap title. |
| Widgets, Live Activities, push, iMessage, App Clip | i A | Skip | Nothing worth glancing at; review risk. |
| In-app review prompt | i A | Later | Low value now. |
| Discord Rich Presence / Activity | W M L / Discord | Later | Account + cookie/server change. |
| Telegram Mini App | — | Later | Low priority. |
| Native tvOS app (port) | Apple TV | Skip | Rewrite. |
| Consoles, WeChat, Playables, Instant Games | — | Skip | No web runtime / frozen copies break online. |

---------------------------------------------------------------------------------------------------------------------

## 9. Apple TV and other platforms, plainly

### 9.1 What is not possible

- An App Store Apple TV app hosting the web game: **not possible**. The tvOS 27 SDK has no WebKit, `BrowserEngineKit`
  is unavailable on tvOS, and using the private WebKit in the tvOS runtime violates guideline 2.5.1 [V]. Public
  alternatives (JavaScriptCore + a WebGL/Canvas/Web Audio reimplementation, React Native tvOS, a native rewrite, cloud
  streaming) are 3-9 months each or carry standing fees (note 10 §1.3).

### 9.2 Built now: "Play on TV" in the iPhone/iPad app

- iOS 27: the game view controller calls `registerSceneAccessory(.externalNonInteractive(sceneConfiguration:))` and keeps
  the `UISceneAccessoryRegistration`; iOS 17-26: handle the `windowExternalDisplayNonInteractive` role in
  `application(_:configurationForConnecting:options:)`. `TVSceneDelegate` only forwards the scene's connect, change, and
  disconnect; `ExternalDisplay` (`Shared/ExternalDisplay.swift`) creates, holds, and releases the external window (A4).
- On iOS 27 observe accessory availability and enable the registration when the game is ready. On earlier systems add a window to the connected scene. Wait through transient display geometry changes and Control Center. On failure stay on the phone and allow a retry. No controller appears until the external scene connects.
- The game keeps its session, camera, input assignment, and save. Its WebView fills the external window. The renderer still controls the internal resolution. The phone hosts a second, nonpersistent WebView serving only the bundled controller page with a local input handler. It runs [the same controller](../../src/pad/page.js) as a paired phone, with no room or network connection. [The game](../../src/platform/tv-controller.js) sends changes to the racer, item, count, and control state. Menu actions and raw touch changes travel back through the bridge.
- **Play here** releases the external window and disables the accessory. It leaves AirPlay connected. A local race pauses when control returns to the device. An online race continues. On iOS 27, losing the accessory scene alone does not mean the display detached. Keep the opt-out until the display goes away or the player requests another transfer through **Play on TV**. Mac and browser players use system sharing.
- Pads paired to the phone drive the race through the Gamepad API (open question: does WebKit deliver pad input when
  the web view is not in the key window? Probe first in Simulator with I/O → External Displays and a Mac-connected pad).
  Status (A4, 15 Dec 2026): **not answered.** In the Simulator the web view is first responder in the TV window on both
  paths, but no pad press could be made headlessly (WebKit lists a pad only after a press). Answer it on a real iPhone
  with a pad and a TV or HDMI adapter before release; if input stops, forward pads natively (reserved `padInput`) or
  keep the row hidden.
- See [display checks](../native-apps.md#play-on-tv) and [player research](../research/play-on-tv.md).

#### 9.2.1 Built now: "Play on TV" in the Android app

The same contract and the same controller page. Why it is built this way, with sources: [play-on-tv-android.md](../research/play-on-tv-android.md).

- **Files.** `TvSwitch.kt` decides, in plain Kotlin with a fake clock in its tests: which screen is a TV, and when the game goes there and back. `TvDisplay.kt` has the Android half: a `Presentation`, the controller's WebView, and the reading of screens. `MainActivity` hands on focus, keys, sticks, and insets.
- **Which screen.** By how it is connected, from the hidden but open `Display.getType()`, else from the words of `Display.toString()`. A cable and Miracast get the game by themselves. Google Cast (a screen made by `com.google.android.gms`), a screen that stands upright, and one the system will not describe are offered. Built-in panels and every other app's screen are ignored. A simulated screen counts in debug builds only.
- **The order.** The controller page loads out of sight, then an empty window opens on the TV, and when that is on the screen the game's WebView moves in one step. A failure before the last step leaves the game where it was. A window that Android refuses is asked for again, 12 times in three seconds.
- **The TV's window never takes the focus.** `document.hasFocus()` stays true, and the activity keeps its own rule that losing the focus pauses a race. It gives the game every key that is not the system's and the sticks through `onGenericMotionEvent`.
- **Size.** A WebView keeps the phone's density. The view is laid out so that the page has 540 CSS pixels on the short side and is scaled to the window. `screen.insets` are the 5% of an Android TV, and the renderer draws no more pixels than `external` has.
- **Rate.** While the game is on a TV, `RaceMode` asks the phone's screen for the TV's rate, because a WebView draws at the phone's.
- **The controller** has no bridge, no storage, and no network. A script gives its page the message handler that the iPhone app has, so [its code](../../src/pad/tv.js) is the same. It shares a process with the game, so a crash ends both: the next page goes to the TV again, and after a second crash the game stays on the phone.
- **Leaving the app** closes the TV's window, and coming back opens it. **Play here** lasts until the TV is connected again or asked for. A screen that is sent away within 15 seconds twice running is only offered from then on. A TV that keeps dropping out gets more time after each round, and after six the game stays on the phone.

### 9.3 Built now: the tvOS probe (one sitting)

A ~150-line throwaway app (simulator `BK Native tvOS probe`, tvOS 27.0 runtime) that `dlopen`s
`/System/Library/Frameworks/WebKit.framework/WebKit`, creates a `WKWebView` through the Objective-C runtime, loads a
page reporting `getContext('webgl2')`, renderer string, `navigator.getGamepads` with a pad, `AudioContext` state after a
press, a JIT timing loop, and then the bundled game. Result decides whether `apps/apple/TVProbe/` becomes a sideload-only
target that shares `Shared/` and maps Siri Remote presses to ArrowUp/Down/Left/Right, Enter, Escape. It is never
archived, never uploaded, never in CI upload lanes, and the owner is told it is personal-only.

### 9.4 Other platforms

| Platform | Now | Prepared | Not now |
|---|---|---|---|
| Android TV / Google TV | Same APK: `LEANBACK_LAUNCHER`, banner, touchscreen and gamepad `required="false"`, Back mapping, overscan insets, TV emulator checks | Play listing (TV review) | Remote-only racing |
| Fire TV (Fire OS) | the same APK sideloads | Amazon Appstore submission (`plain` flavour when P2 splits flavours) | Vega OS (not Android) |
| ChromeOS, Play Games on PC | Resizable, keyboard/mouse, all features optional | Come with the Play listing | — |
| Steam Deck | Electron Linux build; `form:'handheld'`, fullscreen default, Quit | Steam depot, Steam Input default config, OSK | If the sandbox or input fails under the Steam runtime: bundle-only Deck build (no Online) or the Windows build under Proton (D3c) |
| Mac App Store / visionOS | — | iPad app opt-in later | Electron `mas` build: never |
| Microsoft Store, itch.io, Epic, GOG | — | MSIX target later, itch page later | GOG, Epic until Steam exists |
| Discord Activity, Telegram | — | — | Later (accounts, cookie change) |
| PlayStation, Switch, Xbox store, smart-TV stores, Quest | — | — | Skip / later (note 10 §2) |

---------------------------------------------------------------------------------------------------------------------

## 10. Per-shell build notes

### 10.1 Apple (iPhone, iPad)

- Tools on this Mac [V]: Xcode 27.1 (27A9275), iOS 27.1 SDK, simulator runtimes iOS 26.5/27.0/27.1 and tvOS 27.0,
  XcodeGen 2.46.0 (supports Icon Composer `.icon`). Team `R73F7TNT65` (Individual), automatic signing,
  `-allowProvisioningUpdates` for device builds.
- `project.yml`: one target `BillionaireKart-iOS`, `platform: iOS`, `deploymentTarget: "17.0"`,
  `TARGETED_DEVICE_FAMILY: "1,2"`, `SWIFT_VERSION: "5.0"` (Swift 6 compiler, Swift 5 mode: fewer concurrency
  obstacles), `ENABLE_USER_SCRIPT_SANDBOXING: NO`, sources `Shared`, `iOS`, folder reference `build/Game` as a resource,
  pre-build script `export PATH="/opt/homebrew/bin:$PATH"; node "$SRCROOT/../../tools/build-site.mjs"
  "$SRCROOT/build/Game" --stamp`. Configurations: Debug (`#if DEBUG`) reads launch arguments `-BKLiveURL
  http://localhost:5210` (must match `^http://localhost:\d{2,5}$`), `-BKForceBundled YES`, and `-BKStartPath
  /apps/shared/probe.html` (loads that path on the live origin with the load watchdog off); Release compiles none of
  them in.
- Info.plist: `UIApplicationSceneManifest` (one application scene, `UIApplicationSupportsMultipleScenes = NO`, plus
  the external-display role for iOS < 27); `UILaunchScreen` with `UIColorName = LaunchBackground` (#0b1026);
  orientations iPhone: portrait, landscape left/right; iPad (`~ipad`): all four; no `UIRequiresFullScreen`;
  `UIStatusBarHidden = YES`; `ITSAppUsesNonExemptEncryption = NO`; `LSApplicationCategoryType =
  public.app-category.racing-games`; `LSSupportsGameMode = YES`; `GCSupportsGameMode = YES`;
  `GCSupportedGameControllers` ExtendedGamepad; `UIApplicationSupportsIndirectInputEvents = YES`;
  `NSCameraUsageDescription`, `NSPhotoLibraryAddUsageDescription`, `NSMotionUsageDescription` (DRAFT strings:
  "Scan a friend’s room code.", "Save your race poster to Photos.", "Tilt to steer and flick to trick.");
  `CFBundleURLTypes` scheme `bkart`; `BKStartMode = bundled` (D2a; `live` only if the A1 measurement says so); Debug
  only `NSAppTransportSecurity` →
  `NSAllowsLocalNetworking = YES`.
- Entitlements: `com.apple.developer.associated-domains = ["applinks:billionaire-kart.okgodoit.com"]` (Debug may add
  `?mode=developer`), `com.apple.developer.game-center = true`. iCloud KVS entitlement only with the `store.cloud` work.
- `PrivacyInfo.xcprivacy`: `NSPrivacyTracking false`; required-reason APIs only for what the Swift code uses (file
  timestamps `C617.1` if the save store reads mtimes; avoid UserDefaults or declare `CA92.1`); collected data must also
  describe the web side (guest identifier, first-party analytics, share uploads).
- First A1 check (5.1): secure-context status of `bkapp://game` (`isSecureContext`, `getGamepads`, `DeviceMotionEvent`).
- WKWebView configuration: `websiteDataStore = .default()`; `isElementFullscreenEnabled` left NO; `dataDetectorTypes =
  []`; `preferences.javaScriptCanOpenWindowsAutomatically = false`;
  `mediaTypesRequiringUserActionForPlayback = []`; `allowsInlineMediaPlayback = true`;
  `applicationNameForUserAgent = "BillionaireKart/<ver> (ios; <form>)"`; `setURLSchemeHandler(_, forURLScheme:"bkapp")`;
  `scrollView.isScrollEnabled = false`, `bounces = false`, `contentInsetAdjustmentBehavior = .never`;
  `allowsLinkPreview = false`, `allowsBackForwardNavigationGestures = false`; `isOpaque = false`, background #0b1026;
  `isInspectable` in Debug. The web view becomes first responder after `didFinish` and on scene activation (gamepads).
  `WKUIDelegate`: `requestDeviceOrientationAndMotionPermissionFor` and `requestMediaCapturePermissionFor` per 3.6.9.
  Native splash (`#0b1026`) removed at `didCommit` of the main frame (5.2).
- View controller: `prefersStatusBarHidden = true`; `prefersHomeIndicatorAutoHidden` and
  `preferredScreenEdgesDeferringSystemGestures` follow `screen.chrome`; orientation per 3.6.8 with
  `setNeedsUpdateOfSupportedInterfaceOrientations()` and `requestGeometryUpdate`; `prefersInterfaceOrientationLocked`
  behind `#available(iOS 26, *)`. Share sheet on iPad sets `popoverPresentationController.sourceView/sourceRect` from
  `anchor`.
- Accept 60 fps (no public WKWebView frame-rate API in iOS 27.1 [V]). Do not enable `WKAppBoundDomains`.
- App Review rules that shape code: the bundled copy is complete and plays in airplane mode from first launch; nothing
  says "website", "browser", or "install"; the bridge answers only allowed origins in the main frame; review notes
  explain plainly that Online loads the game's own current code from its own server, that camera and motion are never
  given to page code without the player's answer (4.7.3), and what the app adds natively; submit from a commit that is live and hold risky deploys during review (lead).
  Opt out of Mac and visionOS availability at first submission.
- Simulators: create `BK Native iPhone` (iPhone 18 Pro, iOS 27.1) and `BK Native iPad` (iPad Pro 13-inch M5, iOS 27.1);
  shut them down after use. Commands per note 04 §6.2, wrapped in `heavy.mjs`.

### 10.2 Android

- Versions [V note 06]: AGP 9.5.3 (built-in Kotlin; no `kotlin-android` plugin), Gradle 9.9.4 wrapper (generate once:
  `brew install gradle`, then `gradle wrapper --gradle-version 9.9.4 --distribution-type bin
  --gradle-distribution-sha256-sum b2e9488498a2495d12f499d55c9a16fc48b1961ef051d384e13276e333de9f9b`), JDK 17
  (`JAVA_HOME=/opt/homebrew/opt/openjdk@17`), Build Tools 36.0.0, compileSdk 36, targetSdk 36 (not 37: local-network
  permission), minSdk 26, `androidx.webkit:webkit:1.18.0`, current stable `androidx.activity`, `androidx.core`.
  SDK at `/opt/homebrew/share/android-commandlinetools`; `adb` and `emulator` not on PATH (use `$ANDROID_HOME/...`).
  The owner authorised Android installs: a builder may run `sdkmanager` for a `google_apis_playstore` arm64 image if the
  `google_apis` image's WebView is older than 111, and for platform-tools updates.
- One build flavour in v1 (P2 adds `play` and `plain` when Play Games Services work starts). Debug overrides are Gradle
  properties read into `BuildConfig` only for the debug build type: `-PbkLiveUrl=http://localhost:5210` (must match
  `^http://localhost:\d{2,5}$`), `-PbkForceBundled=true`, `-PbkStartPath=/apps/shared/probe.html` (watchdog off).
  Release signing reads `~/.gradle/gradle.properties` or env; no key in the repo; no real upload key is created by
  agents. A Gradle `Exec` task that runs `node` sets `PATH` to include `/opt/homebrew/bin` (Android Studio's PATH may
  not).
- Manifest: `<application android:appCategory="game" android:isGame="true" android:banner="@drawable/banner"
  android:usesCleartextTraffic="false" android:dataExtractionRules=… android:fullBackupContent=…>` +
  `android.game_mode_config` meta-data; one `MainActivity` `exported`, `launchMode="singleTask"`,
  `screenOrientation="unspecified"`, `resizeableActivity="true"`,
  `configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboard|keyboardHidden|navigation|uiMode|density|fontScale|locale|layoutDirection|mcc|mnc|fontWeightAdjustment|grammaticalGender|colorMode|touchscreen"`
  (a change that is not listed rebuilds the activity, which reloads the game and loses a race);
  intent filters: LAUNCHER + LEANBACK_LAUNCHER; App Links (5.6); `bkart`. Permissions: `INTERNET`, `VIBRATE`,
  `CAMERA` (web scanner). `uses-feature` touchscreen, leanback, gamepad, camera all `required="false"`.
  Debug source set: `network_security_config` allowing cleartext to `localhost` only.
- WebView settings: `javaScriptEnabled`, `domStorageEnabled`, `mediaPlaybackRequiresUserGesture = false`,
  `textZoom = 100`, `setSupportZoom(false)`, `setSupportMultipleWindows(false)`, `allowFileAccess = false`,
  `allowContentAccess = false`, `WebSettingsCompat.setAlgorithmicDarkeningAllowed(false)`, user agent + token;
  `setGeolocationEnabled(false)`; `mixedContentMode = MIXED_CONTENT_NEVER_ALLOW` (the default, set explicitly); Safe
  Browsing left on (no `EnableSafeBrowsing=false` meta-data); `WebViewClient.onReceivedSslError` always calls
  `handler.cancel()` (never `proceed()`); `WebChromeClient.onPermissionRequest` per 3.6.9 (video capture only, only on
  `onlineJoin`, after the runtime CAMERA permission; everything else `deny()`); `onGeolocationPermissionsShowPrompt`
  denies; `shouldOverrideUrlLoading` per 3.4 (https → Custom Tab on phones, nothing on TV; every other scheme dropped,
  never `Intent.parseUri`).
- Edge-to-edge (forced at 36): `enableEdgeToEdge()`, hide system bars with `BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`,
  re-apply on focus; cutout mode ALWAYS; `screen.insets` from `ViewCompat.setOnApplyWindowInsetsListener`
  (`systemBars() or displayCutout()`) in CSS px.
- Back: one `OnBackPressedCallback`, enabled per `app.setBackHandling`; posts `app.back`; disabled at the title so the
  system goes home (TV-DB). `onBackPressed`/`KEYCODE_BACK` are not delivered at target 36 [V]. Game controllers never
  produce `app.back`: `MainActivity.dispatchKeyEvent` sends every key event whose source has `SOURCE_GAMEPAD` or
  `SOURCE_JOYSTICK` straight to the WebView (`webView.dispatchKeyEvent(e)`) and returns true, and any `KEYCODE_BACK`
  carrying `KeyEvent.FLAG_FALLBACK` is consumed without effect (the generic key layout turns an unhandled
  `KEYCODE_BUTTON_B` into a fallback BACK [I]; the game already maps the pad's B/brake to back through the Gamepad
  API, so a second back would skip a screen). D1 checks it with `adb shell input keyevent --source gamepad
  KEYCODE_BUTTON_B` on a menu screen: exactly one screen back. TV remote Back (source `SOURCE_DPAD`/keyboard) still
  reaches the callback.
- Splash: `core-splashscreen` held until the main frame commits (5.2), then removed. WebView version gate: below major 111 show a native screen with an
  "Update" button opening `market://details?id=com.google.android.webview` (DRAFT strings).
- Auto Backup: `data_extraction_rules.xml` includes `filesDir/save/`; excludes nothing else of ours.
- AVDs: `BK_Native_Phone` (pixel_8), `BK_Native_Tablet` (pixel_tablet), `BK_Native_TV` (tv_1080p, google-tv image);
  emulator ports 5560, 5562, 5564; `-gpu host -no-snapshot -no-boot-anim`; hold a session slot while one runs.
- Play review shapes: airplane-mode first launch must play (bundle); no `addJavascriptInterface`; data safety covers
  web-side data; 12 testers × 14 days for a new personal account (owner).

### 10.3 Desktop (Electron)

- Versions [V note 07]: Electron 45.7.0 (Chromium 156), `@electron/packager` 20.3.1 (Node ≥ 22.12), `@electron/fuses`
  2.1.3; `steamworks-ffi-node` 0.12.0 only in the Steam flavour (prepared). No electron-builder in v1.
- `main.js`: `protocol.registerSchemesAsPrivileged([{scheme:'bkapp', privileges:{standard:true, secure:true,
  supportFetchAPI:true, stream:true, codeCache:true}}])` before `ready`; `protocol.handle('bkapp', …)` serving
  `process.resourcesPath/game` with path normalisation (403 outside), 404 logging; `app.commandLine.appendSwitch(
  'force_high_performance_gpu')`; `requestSingleInstanceLock`; `setAsDefaultProtocolClient('bkart')`;
  `second-instance` and `open-url` take links only per 3.6.3.
- `BrowserWindow`: `show:false`, `backgroundColor:'#0b1026'`, a visible desktop menu bar, webPreferences
  `{preload, contextIsolation:true, sandbox:true, nodeIntegration:false, webSecurity:true, spellcheck:false,
  backgroundThrottling:true, autoplayPolicy:'no-user-gesture-required'}`; `setVisualZoomLevelLimits(1,1)`;
  Game, Edit, View, Player, Race, and Help menus on all desktops, plus app and Window menus on macOS.
  Windows and Linux hide the bar in full screen until Alt. Handheld mode keeps the game full screen without a menu bar.
  See [amendment 63](amendments.md) for enabled actions.
- Overrides: `BK_LIVE_URL` (must match `^http://localhost:\d{2,5}$`), `BK_FORCE_BUNDLED`, `BK_START_PATH` (watchdog
  off), and `--remote-debugging-port` are honoured only when `app.isPackaged === false`. A packaged app ignores them, and
  exits at once if `remote-debugging-port`, `inspect`, or `inspect-brk` appears in `process.argv` or
  `app.commandLine.hasSwitch(...)` (no fuse blocks the Chromium switch). The smoke variables (`BK_SMOKE`,
  `BK_SMOKE_QUERY`, `BK_SOFTWARE_GL`) are honoured in packaged builds so CI can smoke the real package: they only force
  the bundled origin (never widen the allow-list), `BK_SMOKE_QUERY` must match `^[A-Za-z0-9=&._-]{1,200}$`, and
  `BK_SMOKE` must be an absolute path ending `.png`.
- Navigation/permissions: `will-navigate`/`will-redirect` lock to allowed origins (3.4; non-https schemes dropped);
  `setWindowOpenHandler` → `shell.openExternal` for https only, always `{action:'deny'}`; `will-attach-webview`
  prevented. `session.setPermissionRequestHandler` and `session.setPermissionCheckHandler` both allow only, for
  allowed origins in the main frame: `media` with video only and only on `onlineJoin` (3.6.9),
  `clipboard-sanitized-write`, `fullscreen`; everything else false. macOS camera needs `NSCameraUsageDescription` and
  `systemPreferences.askForMediaAccess('camera')`.
- IPC: `ipcMain.on('bk:msg')` and `ipcMain.on('bk:boot')` (sync) both check `event.senderFrame ===
  win.webContents.mainFrame` and the frame URL's origin against the allow-list; `bk:boot` answers `null` otherwise.
- Keys: `before-input-event` handles F11 and Alt+Enter (prevented from reaching the page), emits `window.changed`.
- Window state in `userData/window.json` (machine-local); first run windowed 1280×800, fullscreen when `form` is
  handheld; restore only if the rectangle intersects a display.
- Fuses: `RunAsNode:false`, `EnableNodeOptionsEnvironmentVariable:false`, `EnableNodeCliInspectArguments:false`,
  `EnableEmbeddedAsarIntegrityValidation:true`, `OnlyLoadAppFromAsar:true`, `GrantFileProtocolExtraPrivileges:false`,
  `EnableCookieEncryption`: true for win32 and darwin, false for linux (Linux gaming mode has no keyring).
- Packaging (`scripts/package.mjs`): win32-x64 folder + zip, darwin-universal `.app` + zip, linux-x64 folder + tar.gz,
  game folder as `extraResource`. Windows from this Mac relies on packager's `resedit` (no Wine) [I; first thing to
  test]. Icons: `.ico` from a Node script, `.icns` via `iconutil` from the 1024 master.
- Smoke mode: env `BK_SMOKE=<png>` + `BK_SMOKE_QUERY=track=silicon-valley&r=elon&auto=1&intro=0&seed=4` forces bundled,
  polls `window.BK?.app?.session?.race?.time > 0.5` (180 s), captures the page, fails on console errors, 404s, or a
  flat image; `BK_SOFTWARE_GL=1` adds `use-angle=swiftshader`, `enable-unsafe-swiftshader`, `ignore-gpu-blocklist`.
  Linux CI exercises Chromium's sandbox for the .deb, folder, and Steam. The [strict Snap](snap.md) alone uses
  `--no-sandbox` under snapd with the shipped game only, a script policy, and no code downloads. It keeps the
  Electron bridge isolated and uses the production server for data and multiplayer. The host's namespace policy stays on.
- Staying current: non-Steam builds (`store` `direct`) fetch `<liveOrigin>/app-version.json` (published by
  build-site; `{"desktop":"<marketing version>","url":"<https download page>"}`) after the probe at launch; when
  their `shellVersion` is lower, the shell shows one native dialog per new version: heading "A new version is ready",
  buttons "Download" (opens `url`, https only) and "Later" (DRAFT strings). The lead rebuilds on each new Electron
  major and keeps to the three majors Electron supports. Steam builds update through Steam.
- npm: `npm install` inside `apps/desktop` is allowed; it installs that folder's own `node_modules` (not the linked
  root one) and downloads the Electron binary from Electron's official GitHub releases.
- Signing: macOS needs a Developer ID Application certificate the owner creates as Account Holder; notarize with an
  App Store Connect API key (`@electron/notarize`). Windows unsigned (Steam installs carry no Mark-of-the-Web).
- Steam (prepared): `steam.js` in main only; `init()` failure leaves the app working with no `services` cap; Rich
  Presence + `connect`; `GameRichPresenceJoinRequested_t` / launch `+bkroom` → `link.open`; overlay activation →
  `app.pause {reason:'overlay'}`; floating keyboard for `ui.textInput`; pad families via Steam Input
  (`getInputTypeForHandle`); never call `RestartAppIfNecessary` before a store page. Linux sandbox tested inside the
  Steam runtime; if it cannot start, the Deck build ships bundle-only (the shell never loads the live origin; Online
  hidden) or the Windows build runs under Proton (D3c). `--no-sandbox` never ships with live content.

---------------------------------------------------------------------------------------------------------------------

## 11. Local test recipe (one local origin for every client)

Assigned ports: **5210** site + online server (primary); **5212** second instance (another agent or a second
checkout, own database). Never **5211**: `tools/net-bot.mjs:27` defaults to it and other sessions run it (both 5210
and 5212 are already in `SERVER_HOSTS`, `src/core/tally.js:13`). Before starting a server, `lsof -iTCP:<port>
-sTCP:LISTEN` must be empty; desktop debugging ports **9230-9239**: 9230 Electron instance 1, 9231 Electron instance 2,
9232 Android phone WebView (CDP forward), 9233 Android tablet, 9234 Android TV, 9235-9239 spare. Emulator console
ports 5560/5562/5564. Never 8765 (other sessions).

```sh
W=/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/<your worktree>
S=/private/tmp/claude-501/s/885284667265/scratchpad/native
createdb billionaire_kart_native 2>/dev/null || true            # 5212 uses billionaire_kart_native2
git -C $W rev-parse HEAD > $W/version.txt                       # the shells' probe needs it; never commit it
node $S/heavy.mjs "build server" -- dotnet build $W/server -v q -nologo
# run in the background (run_in_background); serves $W as the game, same origin as /api and /ws
ASPNETCORE_ENVIRONMENT=Development \
ConnectionStrings__Kart="Host=localhost;Database=billionaire_kart_native" \
Kart__StaticRoot=$W Kart__KeyDirectory=$S/out/dev-keys Kart__AdminToken=dev \
dotnet $W/server/src/BillionaireKart.Server/bin/Debug/net10.0/BillionaireKart.Server.dll \
  --contentRoot $W/server/src/BillionaireKart.Server --urls http://localhost:5210
curl -s http://localhost:5210/healthz ; curl -s http://localhost:5210/version.txt
```
- Why 5210: it is in `SERVER_HOSTS`, so the game shows Online with no code change; the README default 5105 is not.
  Development allows `http://localhost:*` origins and a non-Secure cookie over http [V notes 02]. `--contentRoot`
  keeps the server from taking the current directory as its content root. The dev server does not serve
  `.well-known/` (dot folders are excluded by default) [I]; nothing local needs it.
- Bundle for the shells: `node tools/build-site.mjs <dir> --stamp` (each shell's build does this).
- **iOS Simulator:** Debug launch args `-BKLiveURL http://localhost:5210` (and `-BKForceBundled YES` to test the
  bundle; `-BKStartPath /apps/shared/probe.html` for the bridge test). The simulator shares the Mac's network. Deep links: `xcrun simctl openurl <udid> "bkart://open/?room=BCDF"`
  (universal links need the public AASA, so locally test the scheme form and `link.open` routing). Inspect with Safari
  › Develop › Simulator.
- **Android emulator:** `adb -s emulator-5560 reverse tcp:5210 tcp:5210`; debug build property
  `-PbkLiveUrl=http://localhost:5210` (BuildConfig; `-PbkStartPath=/apps/shared/probe.html` for the bridge test),
  never `10.0.2.2` (not in `SERVER_HOSTS`, refused by the origin
  policy). Links: `adb shell am start -a android.intent.action.VIEW -d "bkart://open/?room=BCDF"
  com.okgodoit.billionairekart`. Controller Back: `adb shell input keyevent --source gamepad KEYCODE_BUTTON_B`. App
  Links without a published fingerprint: `adb shell pm set-app-links --package com.okgodoit.billionairekart 2
  billionaire-kart.okgodoit.com`. CDP: `adb forward tcp:9232 localabstract:webview_devtools_remote_<pid>`.
- **Electron** (unpackaged only; a packaged build ignores these, 10.3): `BK_LIVE_URL=http://localhost:5210 npx
  electron . --remote-debugging-port=9230`; second player `--user-data-dir=$S/out/electron-2
  --remote-debugging-port=9231`; `BK_FORCE_BUNDLED=1` for the bundle; `BK_START_PATH=/apps/shared/probe.html` for the
  bridge test.
- **Browser:** `http://localhost:5210/` (a headless Playwright page for automated checks).
- **Fallback test:** stop the server (or point the debug live URL at `http://localhost:5299`): the shell must reach
  the bundle within ~3 s, Online hidden, save intact. Start the server, return to the main menu, foreground the app:
  Online appears; choosing it loads live and opens the hub.
- **Online cross-play test:** one client creates a friends' room, another joins by code. Heavy-slot rule: one shell
  session plus one headless browser is the maximum pair; run shell-vs-browser per shell, one after another (iPhone vs
  browser, then Android vs browser, then Electron vs browser). A three-shell race is the lead's scheduled job.
- **Bridge contract test:** start each debug shell with its start-path override (above), which loads
  `http://localhost:5210/apps/shared/probe.html` with the load watchdog off; it lists caps, round-trips every request, and logs events. Screenshots to `$S/shots/<area>/`.
- Clean up: quit simulators/emulators/Electron/servers you started; `dropdb` is not needed between runs.

---------------------------------------------------------------------------------------------------------------------

## 12. Work packages (dependency order; one agent, one sitting each)

File ownership: a package owns the files listed; no two packages that can run in parallel own the same file. Later
packages may edit an earlier package's files only after it merged. W2 creates every new web module as a stub and
registers it in `offline-shell.js` (4.1), so no later package edits `offline-shell.js` or the `App` constructor for
them. **The shells do not wait for W2:** A1, D1, and E1 start their native halves (project, scheme handler / path
handler / protocol, probe, load controller, store, bridge host, origin checks) from section 3 at once, testing against
the bundle and a page of their own; they switch to `probe.html` and the real game when W2 merges.

| ID | Title | Area | Depends on | Owns | Account |
|---|---|---|---|---|---|
| W1 | Save passthrough and shared merge | web | — | `src/core/save.js` (`clean*` only), `src/moved.js`, `tools/save-check.mjs` | none |
| S1 | Stamped bundle, association file, CSP header, analytics labels | server | — | `tools/build-site.mjs`, `.well-known/apple-app-site-association`, `app-version.json`, root `.gitignore`, `ops/nginx/billionaire-kart.conf`, `server/.../Analytics/Queries.cs` | none (ops deploy by lead) |
| L1 | Privacy and support page; delete my online data | web, server | S1 (build-site line only) | `privacy/index.html`, a new server route and its test, a "Delete my online data" control (in `src/ui/online.js` only after W4b merged, or on the privacy page), `tools/build-site.mjs` DIRS line (after S1) | none (wording: owner) |
| W2 | Platform core: bridge, store, device, boot seams, stubs, CSP meta, probe page | web | W1 | `src/platform/*.js` (all, bodies of bridge/platform/store/device), `src/content/achievements.js` (stub), `src/ui/bring.js` (stub), `index.html`, `offline-shell.js`, `src/core/save.js` (3 call sites), `src/core/tally.js`, `src/ui/install.js`, `src/game/app.js` (`_describeVisit`, constructor instances, race start/end `P.state`), `src/ui/menus.js` (`_doMount` lines only), `apps/shared/probe.html`, `tools/platform-check.mjs`, `tools/csp-check.mjs`, `package.json` (`npm test` entries) | none |
| W3 | Links, bring-progress screen, lifecycle, screen control, bundled Online | web | W2 | `src/platform/links.js`, `src/platform/store.js` (`importMoved` body), `src/ui/bring.js`, `src/main.js`, `src/game/app.js` (rest), `src/ui/menus.js` (`drawOnline` condition only) | none |
| W5 | Haptics, rumble routing, Vibration setting data, TV key fixes | web | W2 | `src/platform/haptics.js`, `src/core/input.js`, `src/game/session.js`, `src/ui/touch.js`, `src/core/save.js` (DEFAULTS.rumble), `tools/rumble-check.mjs` | none |
| W4a | Pad scrolling and device-true words | web | W3 (shares `menus.js`) | `src/ui/menus.js` (lists, title words, How to play, players), `src/ui/online.js` (Rich List rows only) | none |
| W4b | App-only rows and buttons | web | W3, W4a, W5 | `src/ui/menus.js`, `src/ui/online.js`, `src/ui/share.js`, `styles/*.css` | none |
| W6 | Achievements, leaderboards, full `app.state` | web | W3, W4b, W5 | `src/content/achievements.js`, `src/platform/{services,achievements}.js`, then small hooks in `app.js`, `session.js`, `online.js`, `menus.js` (challenge verdict) | none |
| A1 | Apple shell core | apple | section 3 at once; W2 for the real game; S1 (stamp) | `apps/apple/project.yml`, `Shared/{BridgeHost,SaveStore,BundleSchemeHandler,LoadController,LinkRouter}.swift`, `iOS/*` (except gamekit), `.gitignore` | none |
| A2 | Apple haptics, pad rumble, Game Mode | apple | A1, W5 | `Shared/{Haptics,Pads}.swift` | none (device check later) |
| A3 | Game Center | apple | A1, W6 | `Shared/Services.swift`, `iOS/BillionaireKart.gamekit`, entitlements line | Owner signs in to verify; ASC record to ship |
| A4 | Play on TV (external display) | apple | A1, W4b | `iOS/TVSceneDelegate.swift`, `Shared/ExternalDisplay.swift` (the web row is W4b's) | none (AirPlay check on device) |
| A5 | tvOS probe | tv | A1 | scratch only (`$S/out/tvprobe/`); writes a result note | none (owner's Apple TV for the device half) |
| D1 | Android shell core | android | section 3 at once; W2 for the real game; S1 | `apps/android/**` except Haptics/Pads/Share/Links files; Gradle wrapper; AVDs | none |
| D2 | Android links, share, save picture, TV entries | android | D1, W3, W4b | `Links.kt`, `Share.kt`, manifest TV + link filters, `res/drawable/banner.png`, `xml/file_paths.xml` | none (Play signing fingerprint later) |
| D3 | Android haptics, pad rumble | android | D1, W5 | `Haptics.kt`, `Pads.kt` | none (device check later) |
| E1 | Electron shell core | desktop | section 3 at once; W2 for the real game; S1 | `apps/desktop/{package.json,main.js,preload.js,load.js,store.js,links.js}`, `.gitignore` | none |
| E2 | Electron window, quit, packaging, smoke, icons, update notice | desktop | E1, W4b | `apps/desktop/{window.js,smoke.js,update.js,scripts/*}` | none (mac signing waits for Developer ID) |
| C1 | App CI | ci | A1, D1, E2 | `.github/workflows/apps.yml` | none |
| G1 | App icon candidates for the owner | web | — | `tools/gen-app-icons.mjs`, `apps/shared/icon-1024.png` after the owner picks | none (owner picks) |
| X1 | Docs: how to build and run each app | docs | A1, D1, E2 | `docs/native-apps.md` | none |
| P1 | Steam integration (prepared) | desktop | E2, W6 | `apps/desktop/steam.js`, Steam flavour in `scripts/package.mjs`, the Rich Presence fields of 7.3 | Steamworks ($100) + SDK download |
| P2 | Play Games Services (prepared) | android | D3, W6 | `apps/android/app/src/play/**`, the `play`/`plain` flavour split | Play Console ($25) |
| P3 | iCloud save sync (prepared) | apple | A1, W2 | `Shared/CloudStore.swift`, entitlement | Owner-signed-in devices; ASC for release |
| P4 | Store-side web entry points (bring progress, Smart App Banner) | web | W4b, store listings | `src/ui/install.js` sheet variants | App Store / Play listings |

Package scopes:
- **W1:** `cleanSave`/`cleanSettings` and the per-entry cleaners pass unknown data through (limits in 4.3); `moved.js`
  exposes `BKSaveMerge`; save-check covers: unknown sections, unknown fields inside known sections and entries, and
  unknown numeric stats keys survive a round trip; garbage is still cleaned; old saves load; **version skew**: a save
  written by the new code with extra `stats['ach:x']`, `stats['racer:y']`, and a field inside `best[k]`, passed
  through today's `cleanSave` + `better()` path of an "old copy" simulation (the pre-W1 functions kept as a fixture),
  then through the new code, keeps whatever the new W1 code may keep. Ship to main first.
- **S1:** `--stamp` from `git archive HEAD`; `assets/bliss.jpg` excluded in every mode; `.well-known/` (AASA only;
  `assetlinks.json` not published until a release fingerprint exists, 5.6), `'.well-known'` and `app-version.json` in
  build-site; `/version.txt` in `.gitignore`; nginx AASA location and the `frame-ancestors` header (5.8); admin labels
  for `app`, `tv`, `handheld`. Lead applies `ops/deploy.sh --setup`.
- **L1:** a plain page at `/privacy/` in the site's own style (existing tokens) covering what is stored (the save on
  the device, the guest cookie, the online name and ratings, first-party analytics, share cards), how to delete it, and
  a support contact the owner chooses; a server route `POST /api/me/delete` (cookie-authenticated, Origin-checked like
  the other `/api` writes) that deletes the guest player's server rows and clears the cookie; a control "Delete my
  online data" with a confirm step. All wording DRAFT for the owner. Server test covers the delete.
- **W2:** modules of 4.1 (bridge, platform, store, device bodies; every other module a stub) with web defaults;
  `index.html` step-0 script, BKBoot posts, SW skip, CSP meta and the Reload button listener; reconcile with
  compare-and-set and the conflict path; install.js native=installed; analytics context; `app.state {screen}` and
  `setBackHandling` hooks; insets; `probe.html`; `tools/platform-check.mjs` loads the game with a fake `BKShell`
  (Playwright `addInitScript`) and asserts: `app.boot`/`app.hello`/`app.ready` sent, no install sheet, reconcile cases
  (only-N, only-L with `base:0` refused by a fake shell → conflict → merge, both-different), `store.set` with `base`
  on write, `app.state` on screen change, nothing changes without BKShell; `tools/csp-check.mjs`. Both join `npm test`
  (not `test:race`, which stays as it is).
- **W3:** links.js (5.6), the `bringProgress` screen and `importMoved` (4.7), main.js guard and launchUrl routing,
  app.js lifecycle/back/fullscreen/orientation/chrome/keepAwake, `liveReachable` + bundled Online, pendingLink.
- **W5:** haptics.js (6), input.js pad routing and mapping, the `e.key` fallback and the no-join rule (4.3), session.js
  one-line hook, touch.js, `settings.rumble`; rumble-check extended with a fake `padRumble` shell.
- **W4a:** gamepad/D-pad scrolling for Records, How to play, results, Rich List; device-true words (4.4). A web win
  that ships on its own; screenshots at phone/tablet/desktop widths.
- **W4b:** Quit, Vibration row, Play on TV row (9.2), Share and saveImage routing, TV hiding and the TV name button,
  cursor-idle, `orientation.lock` rule; screenshots at phone/tablet/desktop with and without a fake shell.
- **W6:** content file (including `TRIAL_FLOOR_MS`), checks, services, numeric-stats storage, full `app.state`; tested
  with the fake shell. If the `src:'race'` rows do not fit the sitting, they move to a follow-up W6b; the `src:'save'`
  and `src:'online'` rows ship first.
- **A1:** first the secure-context check (5.1); XcodeGen project, scheme handler, load controller (5.2), save store with
  compare-and-set + snapshot injection and re-injection (3.1/3.6.1), bridge host with origin checks, links (scheme +
  universal), share/saveImage/orientation/chrome/keepAwake, permission delegates (3.6.9), crash recovery, splash;
  the launch measurement (5.2) and the motion second-launch check; verified in `BK Native iPhone` and `BK Native
  iPad` against localhost:5210, the bundle (`-BKForceBundled`), and probe.html.
- **A2:** Core Haptics engine and effect table, GCController slot table, `pads.changed`, rumble engines, Game Mode
  keys; plumbing verified by logs in Simulator with a Mac-connected pad; feel on device later.
- **A3:** GameKit config for 7.4 and 13 boards, auth, unlock/submit/show; verified with a
  fake services path and by the owner signing in.
- **A4:** scene accessory + pre-27 path, web view move, phone screen, `display.*`; verified with Simulator external
  display.
- **A5:** the probe in 9.3; result decides a later TVProbe target.
- **D1:** Gradle project and wrapper, AVDs, WebView setup and the explicit settings of 10.2, `SiteAssets`
  PathHandler, load controller, bridge (document-start with the top-frame check + web message listener), store with
  compare-and-set (`AtomicFile`) + Auto Backup rules, back with the controller rule, immersive/insets, lifecycle, crash
  recovery, version gate, `navigator.clipboard` check, CDP-driven boot check on the phone AVD.
- **D2:** App Links + `bkart` + `onNewIntent`, share/saveImage, orientation/keepAwake/chrome commands, camera
  permission on `onlineJoin`, TV launcher/banner/no-touch, TV emulator walkthrough with D-pad, Enter, and Back.
- **D3:** `VibrationEffect` table, InputDevice vibrators, `pads.changed`; first check whether WebView's own
  `getGamepads()` sees an emulated pad; device feel later.
- **E1:** main/preload/protocol/probe/fallback/store (compare-and-set, flushed writes)/navigation lock/permission
  request and check handlers/IPC sender checks/override gating/single instance/`bkart`/lifecycle blur; checks that
  `<a download>` and `navigator.clipboard.writeText` work.
- **E2:** window modes, Quit, cursor, packaging for three OSes from this Mac (test Windows packaging without Wine),
  per-OS cookie-encryption fuse, smoke mode, icons, update notice. Windows and Linux packages are built here but run
  only in C1 (tier Now·CI).
- **C1:** workflow: desktop matrix (package + smoke, artifacts), Android `assembleDebug` + boot on an emulator only if
  cheap, iOS simulator build on macos runner; `workflow_dispatch` and PRs touching `apps/**`; never a dependency of the
  Pages deploy.
- **G1:** several rendered 1024 px icon candidates (house rule: design is chosen); no real logos.
- **X1:** owner-facing build/run doc (commands from 10 and 11).
- **P1-P4:** prepared code behind caps; off in builds until accounts exist.

## Open questions

1. **Store content before the first Apple submission** (Challenges 9): keep, change, or make store-safe variants of the
   real logo pins, the Apple Park track, and the real people? If a variant is wanted, the web side uses the reserved
   capability `content.storeSafe`. This decision comes before any submission.
2. iOS start mode for the first submission: `bundled` by default (D2a) unless the A1 measurement says live is under
   2 s. Confirm, and confirm that Plan B (D2h: a token next to the cookie and `bkapp://game` as an allowed origin on the
   server) is acceptable to keep on the shelf for a 2.5.2 / 4.7.2 rejection.
3. Confirm the Apple TV answer (D3d): no App Store tvOS app; "Play on TV" from iPhone/iPad; a personal sideload build
   only if the probe passes. Keep A5 at all?
4. Bundle id / package name `com.okgodoit.billionairekart`, display name, `productName`, and scheme `bkart` (all
   permanent once shipped).
5. Online identity transfer from browser to app (server route that re-issues `bk_player`): wanted? Keychain / Steam
   Cloud backup of the cookie: allowed?
6. Privacy page wording, the support contact, and what "Delete my online data" removes (L1).
7. Motion grant after the in-game flick card (3.6.9): acceptable as the player's consent under 4.7.3, or use WebKit's
   own prompt (`.prompt`) every launch?
8. Achievement names, lines, and points (7.4); keep "Too Big to Fail"? Show achievements to web players in-game?
9. Game Center leaderboards at 150cc only (13 boards) or all four classes (52)?
10. Owner hardware: Android phone, Bluetooth pads (how many, which), Apple TV model or USB-C/HDMI adapter, Steam Deck?
11. Who applies the nginx change (`ops/deploy.sh --setup`) and when; when to add the Play/Amazon fingerprints (and
    publish `assetlinks.json`).
12. iOS audio: keep the web's `playback` session (ignores the silent switch) in the app? (Unchanged by default.)
13. Mac App Store via the iPad app: opt out at first submission (recommended) or in?
14. Will the lead hold risky deploys while an App Review is open?
15. Where non-Steam desktop builds are downloaded from (the `url` in `app-version.json`): itch.io, GitHub releases, or
    a page on the site?
16. New strings for owner review: "Quit", "Vibration", "On"/"Off" values reused, "Play on TV", "Playing on the TV",
    "Pause", "Play here", "Save picture", "Saved to Photos", "Bring in your progress?", "{records} records, {trophies}
    trophies, and {races} races from your browser.", "Bring it in", "Not now", "A new version is ready", "Download",
    "Later", "Delete my online data" and its confirm step, the privacy page, WebView update screen text, usage
    descriptions in 10.1, all achievement names and lines in 7.4.

---------------------------------------------------------------------------------------------------------------------

## 13. Risks and what only real hardware can verify

| Risk | Mitigation | Verify on |
|---|---|---|
| App Review rejects on content: real logo pins, Apple Park, real people (5.2.1, 4.1(c), 5.2.5, 1.1.1); the feasibility report rates this 60-85% for a first submission | Owner decision before submission (Open questions 1); reserved `content.storeSafe` | App Review |
| App Review rejects on code (2.5.2, 4.2, 4.7.2, 4.7.3) | iOS submits bundled-first (D2e answers 4.2); no silent permissions (4.7.3); origin-restricted bridge; honest review notes; Plan B D2h costed for 2.5.2 / 4.7.2 | App Review |
| Store listings blocked by missing privacy policy, support URL, or deletion (5.1.1(v)) | L1 | App Store Connect, Play Console |
| A bad or compromised live deploy reaches every app | Probe + boot-failure fallback; CSP (5.8); https-only, rate-limited side effects; no silent permissions; confirm before imports; no leaderboard backfill; lead holds risky deploys during reviews | — |
| Version skew wipes newer save data | W1 passthrough inside known sections ships first (D2g); new records as numeric stats keys; save-check skew case | save-check |
| A stale or partial snapshot overwrites a newer native save | Compare-and-set `store.set` with `base`; conflicts merge, never overwrite (3.6.1, 5.4) | platform-check, each shell |
| Native write torn by a crash or power loss | temp + fsync + rename; unparseable counts as absent and is repaired by merge | — |
| Crafted `bkart://…#moved=` link | Confirm screen (4.7); leaderboards only from races finished in this session | — |
| `bkapp://` not a secure context on iOS (gamepads or motion missing offline) | First A1 check (5.1); lead decides before other shells copy | Simulator, then device |
| Live load slow on a weak network | Watch by silence, not duration (5.2); iOS bundled-first; native splash only until commit | throttled network, real phones |
| iOS motion grant does not carry to later launches | Keep the first-tap ask (3.6.9); A1 checks a second launch | iPhone |
| Gamepad API not seeing pads inside Android WebView (AnkiDroid precedent) | Test first in D3; `padInput` reserved for a native fallback | real Android phone + pad |
| Android controller B arrives as system Back as well as through the Gamepad API | `dispatchKeyEvent` routes gamepad sources to the WebView; fallback backs ignored (10.2) | D1 emulator, real phone + pad |
| TV remote keys with empty `code`; remote Enter joining as a keyboard player | `e.key` fallback; no join without a keyboard (4.3) | TV emulator, real TV remote |
| WebKit gamepads need first responder; may stop in an external-display window | First-responder handling; probe in A4 | iPhone + pad + TV |
| Pad slot mapping wrong with 2+ identical pads | Name/vendor match; unmapped pads get no rumble | 2-4 real pads on iOS and Android |
| Steam Deck controls not visible to Chromium in the Steam Linux Runtime; duplicate virtual pads | Test native Linux and Proton; dedupe Valve `28de` virtual pads when `steamInput` | Steam Deck |
| Linux Chromium sandbox fails under Steam | Never `--no-sandbox` with live content: bundle-only Deck build or Proton (D3c) | Steam Deck |
| Non-Steam desktop builds fall behind on Chromium security fixes | Update notice from `app-version.json`; rebuild per Electron major | — |
| CSP blocks the WebSocket or a bundled origin | platform-check, each shell's boot; widen `connect-src` per 5.8 | browser, each shell |
| Android TV memory/GPU too weak | Lowest quality tier on TV; renderer-crash recovery | real TV stick |
| Haptics feel, battery | Few named effects, Vibration setting, rate limits | iPhone, Android phones |
| Universal Links / App Links silently fall back to the browser (wrong AASA/fingerprint) | Room handoff remains; `pm set-app-links` locally; Apple CDN delay | devices after ops deploy |
| AirPlay latency makes Play on TV unpleasant | USB-C/HDMI as the recommended path; ship only if acceptable | iPhone/iPad + Apple TV/HDMI |
| WKWebView WebContent killed under memory pressure | Crash → START; quality drop | older iPhones/iPads |
| Windows packaging from macOS without Wine untested; Windows and Linux builds cannot run here | E2 tests packaging first; run in C1 (Now·CI) | CI |
| Steam overlay unreliable in Electron | No feature depends on it except Timeline (later) | Windows/Deck |
| Name lock-in: bundle id, package, productName, `bkart` scheme | Owner confirms before first distributed build | — |
| Cross-shell tests exceed the two-slot rule | Pairwise shell-vs-browser sessions; lead schedules three-way | — |

[I] items a package depends on: Android `domStorageEnabled` default off; `setNetworkAvailable` drives `navigator.onLine`;
message order on all transports; AASA first-match ordering; `pm set-app-links` syntax on API 36; packager `resedit` on
macOS; Electron privilege names `codeCache`/`stream` and the clipboard permission string; WebKit gamepad index order;
WebKit motion-permission gesture and caching rules (3.6.9); Android `BUTTON_B` → BACK fallback (10.2); TV remotes with
empty `KeyboardEvent.code`; Electron's default download dialog and `navigator.clipboard` in Electron and Android
WebView; CSP `'self'` covering same-host WebSockets and custom-scheme origins; the 150cc autopilot as an upper bound for
`TRIAL_FLOOR_MS`; the dev server excluding `.well-known`.

---------------------------------------------------------------------------------------------------------------------

## Review record

Findings from `21-review-security-store.md` (S) and `21-review-feasibility.md` (F), each checked against the code at
`be27f63` and notes 01-10. "Accepted" means the document was changed as listed.

| # | Finding (lens, severity) | Verdict | What changed |
|---|---|---|---|
| 1 | Camera and motion auto-granted to live code; Apple 4.7.3 never cited (S, blocker) | Accepted | D5 carve-out; 3.6.9 rewritten (iOS camera `.prompt`; Android/Electron camera only on `onlineJoin`; motion granted only after the in-game flick card, else `.prompt`); 3.4 denies all other permissions; §8 rows replaced; 10.1-10.3 delegates/handlers; review notes state 4.7.3; Open question 7. |
| 2 | D2e is not a 2.5.2 / 4.7.2 answer; note 04 §7.5 Plan B dropped; "no code change" still needs a review (S, major) | Accepted | D2e described as the 4.2 / launch-speed switch, new binary per change; D2h added (cross-origin bundle online: `bkapp://game` origin, token next to the cookie, base URL), costed and unbuilt; Challenges 2; Open question 2. |
| 3 | Native store is last-writer-wins; "Only L" overwrites newer native data (S, major) | Accepted | 3.6.1 compare-and-set (`at`, `base`; `store.changed {source:'conflict'}`); 5.4 steps 2-4 and the conflict path merge into the in-memory save; Risks row. |
| 4 | W1 passthrough misses fields inside known sections; `better()` drops diverged achievements (S, major) | Accepted | D2g and 4.3 W1 row: passthrough inside every known object and entry plus unknown numeric stats keys; 7.1 stores unlocks as `stats['ach:<id>']` and racers as `stats['racer:<id>']`; no new save section; W1 save-check skew case. |
| 5 | `#moved=` links + leaderboard backfill let one link post fake scores (S, major) | Accepted, floor adapted | D6/D7; confirm screen `bringProgress` (4.7); 7.1 no backfill, submit only races finished this session while signed in; per-track `TRIAL_FLOOR_MS` as data. The shipped track data has no reference times [V `src/content/tracks.js`], so the floor is 0.7 × the 150cc autopilot time, measured once by W6 [I]. |
| 6 | Electron overrides not tied to a debug build; `--remote-debugging-port`; `bk:boot` sender unchecked (S, major) | Accepted with one exception | 3.4 defines "debug build" per shell (Electron `!app.isPackaged`, localhost-only pattern); 10.3 overrides, exit on debugging switches, `bk:boot` sender check, `setPermissionCheckHandler`. Exception: the smoke variables stay honoured in packaged builds so C1 can smoke the real package; they can only force the bundled origin and are pattern-checked. |
| 7 | `--no-sandbox` on Linux Steam with remote content; no updater for zip builds (S, major) | Accepted | D3c; 3.4; 9.4 Deck row; 10.3 Steam: bundle-only Deck build or Proton, never `--no-sandbox` with live content; update notice from `app-version.json`; rebuild per Electron major; §8 row; Risks. Also per-OS cookie encryption. |
| 8 | Document-start script bakes `mode`/`save`/`launchUrl`; page reloads go stale; same-origin subframes (S, minor) | Accepted | 3.1: `mode` computed from `location.origin`; iOS user script and Android ScriptHandler re-installed after each store write (debounced) and after `launchUrl` delivery; Android and Electron scripts return unless top frame; 5.2 note on page-started loads. |
| 9 | Non-https schemes reach the OS; Android settings list incomplete; no rate limit or store caps (S, minor) | Accepted | 3.4: https only, every other scheme dropped, never `Intent.parseUri`; side-effect commands 1 per 2 s in the foreground; store caps 64 keys / 20 MB; 10.2 explicit settings (`onReceivedSslError` cancel, geolocation off, Safe Browsing, `MIXED_CONTENT_NEVER_ALLOW`); 10.1 `dataDetectorTypes = []`. |
| 10 | Debug keystore fingerprint in production `assetlinks.json` (S, minor) | Accepted | 5.6: only release / Play signing fingerprints; `assetlinks.json` not published until one exists; local tests with `pm set-app-links`; S1 scope. |
| 11 | No CSP on the live origin (S, minor) | Accepted, adapted | 5.8: CSP as a `<meta>` in `index.html` (hashes change in the same commit as the scripts; there are four inline scripts including the import map, not two) plus `frame-ancestors` from nginx; inline `onclick` moved; `tools/csp-check.mjs`. |
| 12 | `bkapp://` secure-context status unverified on iOS (S, minor) | Accepted | 5.1 and 10.1: first A1 check; consequence for D2a stated. |
| 13 | iOS live-first has no service worker; ~110 module revalidations; 45 s cap (S, minor) | Accepted; **lead decision changed** | D2a: iOS submits bundled-first unless the A1 measurement (5.2) shows live under 2 s; 4e duration cap removed (see 17). |
| 14 | No tombstones; cloud ping-pong; old shell drops non-v1 keys silently; no fsync (S, minor) | Accepted | 3.6.1: no delete in v1, `store.delete` with tombstones reserved; 5.4 canonical comparison; web mirrors only v1-pattern keys; temp + fsync + rename per shell. |
| 15 | Bundled `checkOnline` answering `'ok'` breaks Share (F, major) | Accepted | 4.3: `onlineState` unchanged; new `app.liveReachable` read by `drawOnline` and `goOnline`; 5.2 back-to-live step 2. [V `menus.js:186`, `share.js:194,204,211`] |
| 16 | build-site copies the working tree, so `assets/bliss.jpg` would ship (F, major) | Accepted | 2: `--stamp` builds from `git archive HEAD`; `assets/bliss.jpg` excluded in every mode; S1 scope. [V `tools/build-site.mjs:13-19`, `ops/deploy.sh:52`] |
| 17 | 5 s `app.boot` rule fires on slow links; 45 s duration cap (F, major) | Accepted | 3.5 and 4.3: `app.boot {step:0}` from the first `<head>` element; 5.2 step 4c timed from it; 4e removed (BKBoot's 20 s silence rule sends `app.bootFailed`). [V `index.html:13,30-35,74,80`] |
| 18 | Work-package file ownership collides (F, major) | Accepted | 4.1: W2 creates every module as a stub, registers all in `offline-shell.js`, constructs `app.haptics`/`app.services`, emits `app.state {screen}` + `setBackHandling` from `Menus._doMount`; 12 table re-cut (W4a after W3; W4b; L1 after S1). |
| 19 | `screen.insets` has no consumer (F, major) | Accepted | 4.3 platform.js row: sets `--safe-*` on `documentElement` (W2). [V `styles/main.css:13-16`] |
| 20 | `stats.racers` reopens the skew hole; `better()` ignores achievements (F, major) | Accepted | Same change as 4: racers and unlocks as numeric stats keys, merged by max in every shipped `better()`; `diversified` trigger updated. |
| 21 | `#moved=` merged after the title is overwritten by the in-memory save (F, major) | Accepted, different fix | The diagnosis is right [V `app.js:31`, `save.js:89`]. The proposed fix (shell loads `/#moved=`) would make the import silent again, contradicting 5; instead the confirm screen merges into the in-memory save and writes through `Save.write()` (4.7). |
| 22 | Treating motion permission as permanent may switch flick-to-trick off (F, major, [I]) | Accepted | 3.6.9: keep today's boot and first-tap ask; `motionGranted` only words the flick card; A1 checks a second launch. |
| 23 | Android pad B becomes system Back as well (F, major, [I]) | Accepted | 10.2: gamepad sources go straight to the WebView; `FLAG_FALLBACK` backs ignored; D1 check with `adb shell input keyevent --source gamepad`. |
| 24 | Store content risk (logos, Apple Park, real people) missing (F, major) | Accepted | Challenges 9; Open question 1; Risks first row; reserved `content.storeSafe`; D2a bundled-first for iOS. |
| 25 | No privacy policy, support URL, or deletion (F, major) | Accepted | D7; package L1 (privacy page, `POST /api/me/delete`, control); §8 row; Open question 6. |
| 26 | TV remote Enter joins a phantom keyboard player; name input pops the IME (F, minor) | Accepted | 4.3 input.js row (no join without a keyboard, W5); online.js row (TV name button, W4b). [V `keyboard.js:8`, `input.js:148`] |
| 27 | TV remotes with empty `e.code` (F, minor, [I]) | Accepted | 4.3 input.js row: `e.key` fallback for arrows, Enter, Escape. [V `input.js:108`] |
| 28 | Native splash hides the web loading screen (F, minor) | Accepted | 5.2 step 4: splash removed at main-frame commit; 10.1, 10.2. |
| 29 | "Play on TV" in the crowded small-button row (F, minor) | Accepted | 9.2: an Options row. [V `menus.js:262-266`] |
| 30 | Over-build cut list (F, minor) | Accepted except two items | Cut: `displays` and the Display row, `padLights`, `app.state` beyond `{screen, mode, room.joinable, room.code}` (status text moves to P1), `nav.useBundled`, `store.get`, `store.remove`, desktop `saveImage` and the `clipboard` cap (both reserved, verified in E1/D1), the GPU relaunch, Android flavours until P2, `app.boot` after step 0. Kept: race-type achievements (they may move to W6b if the sitting runs long); the tvOS probe A5 (one sitting; owner question 3). |
| 31 | Test recipe: port 5211 collides; probe.html vs watchdog; content root (F, minor) | Accepted | 11: ports 5210/5212, never 5211; `--contentRoot`; debug start-path overrides with the watchdog off on every shell (5.2, 10.x); 3.4 debug origins. [V `tools/net-bot.mjs:27`, `tally.js:13`] |
| 32 | W4 too large; W/L verified only in CI; platform-check in test:race; shells should start from the contract (F, minor) | Accepted | W4 split into W4a/W4b; tier Now·CI for Windows/Linux/Deck; platform-check and csp-check join `npm test`, `test:race` unchanged; 12 preamble: A1/D1/E1 start from section 3 at once. |
| 33 | Builder guesses (F, minor) | Accepted | `?track=` only with `auto=1` (4.3 main.js); no Display row; `BKShell.liveAvailable`; `app.hello.web` is `""`; `clean_audit` uses `kart.stats.hitsTaken`; every `app.pause` reason pauses; Pause-in-portrait hidden only with `orientation.lock`; DMI `board_vendor = Valve`; Homebrew PATH in Xcode/Gradle scripts; `apps/desktop` npm install allowed (10.3). |
| 34 | Line references drifted (F, minor) | Accepted | Tally guard `session.js:112`; `cleanSave` `:65-78`, `cleanSettings` `:37-46`; `checkOnline` `:337-363`, `goOnline` `:364-369`; `_finishRace` `:447`, `gpNext` `:499`; `ops/deploy.sh:54` for `version.txt`. |
