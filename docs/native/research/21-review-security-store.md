# 21 · Adversarial review of 20-architecture.md: security and store rules

Reviewer lens: can anything other than the game reach the bridge; does live-first plus a native bridge break Apple
2.5.2 / 4.2 / 4.7.x, Google Play, or Steam rules, and is Plan B real; live-first versus bundle-only; per-shell webview
settings against first-party guidance; save mirroring data loss. Read-only review; no repository file was changed.

Marks: **[V]** verified in code (worktree `claude/native-apps` at `be27f63`) or a first-party page fetched today;
**[I]** inference.

Sources fetched today:
- Apple App Review Guidelines, https://developer.apple.com/app-store/review/guidelines/ (2.5.2, 4.2, 4.7, 4.7.1-4.7.5 quoted) [V]
- Google Play "Device and Network Abuse", https://support.google.com/googleplay/android-developer/answer/16273414 [V]
- Android "Insecure WebView native bridges", https://developer.android.com/privacy-and-security/risks/insecure-webview-native-bridges [V]
- androidx `WebViewCompat` reference, https://developer.android.com/reference/androidx/webkit/WebViewCompat [V]
- Electron protocol-handler advisory, https://electronjs.org/blog/protocol-handler-fix [V]
- WebKit gamepad secure-context status: search only, inconclusive (https://lists.webkit.org/pipermail/webkit-changes/2024-February/297994.html, https://bugs.webkit.org/show_bug.cgi?id=269514) [mixed]

---------------------------------------------------------------------------------------------------------------------

## A. Who can reach the bridge (attack surface walk)

Verdict: the origin and main-frame gating in 20 §3.4 is sound in principle; no outside page can call the bridge
directly. The holes are around it: what the live origin is allowed to do without a person's consent, page-initiated
navigations that reuse a stale document-start script, debug overrides that are not tied to a debug build on Electron,
and inbound deep links that write to the save.

| Vector | Result | Evidence |
|---|---|---|
| Cross-origin subframe | Blocked on all three: iOS checks `frameInfo.isMainFrame` + `securityOrigin`; Android `isMainFrame` + `sourceOrigin`; Electron `senderFrame === mainFrame`. | 20 §3.4 |
| Same-origin subframe, Android | `addDocumentStartJavaScript` and `addWebMessageListener` inject into **every frame** whose origin matches ("will be executed in any frame whose origin matches", WebViewCompat ref) [V]. The script checks `location.origin` but not `window === top`, so a same-origin iframe gets `BKShell` with the full save snapshot. Messages from it are dropped (isMainFrame). Low risk today (no iframes in the game) but cheap to close. | WebViewCompat ref; 20 §3.1 |
| Redirects | Covered: iOS `decidePolicyFor` sees redirects; Android `shouldOverrideUrlLoading` sees redirects (API 24+); Electron `will-redirect`. nginx only redirects http→https on the same host (`ops/nginx/billionaire-kart.conf:11`) and `/s/<id>` redirects to `/` (`Web/Shares.cs:119,144`) [V]. | |
| Link inside the game to another site | Goes to the system browser. But 20 §3.4 says "anything else opens in the system browser"; only `app.openExternal` is restricted to `https:`. A navigation to `tel:`, `sms:`, `itms-apps:`, `market:`, `intent:` would be handed to the OS. On Android `intent:` URIs are the classic intent-redirection vector. | 20 §3.4 |
| Look-alike origin | Exact `scheme://host[:port]` string match on all shells [V 20 §3.4]. Android rules must not use `*` or `*.` patterns (WebViewCompat ref: "If a wildcard "*" is provided, it will inject the JavaScript object to all frames"). Fine as designed. | |
| Compromised live origin (bad deploy, stolen deploy key, agent mistake on main) | This is the real exposure. Every installed app runs whatever main deploys, with the bridge. What it gains over a browser tab: camera with **no WebKit/Chromium per-site prompt** (20 §3.6.9, §10.2 `onPermissionRequest` grants, §10.3 permission handler allows `media`), `app.openExternal` and `share.open`/`media.saveImage` **with no user gesture and no rate limit** (only haptics/rumble are rate-limited, 20 §3.4), and unlimited `store.set` writes (2.5 MB each, no key-count or total cap). No CSP on the live origin (`ops/nginx/billionaire-kart.conf` has none; `index.html` has none; inline scripts at `index.html:75,125` and an inline handler at `index.html:71`) [V]. | |
| Bundled custom scheme, iOS `bkapp://game` / Electron `bkapp://game` | Not registered in `CFBundleURLTypes` (only `bkart` is) so no other app can open it [V 20 §10.1]. A live page can navigate the main frame to `bkapp://game/` (it is an allowed origin): it then runs with the document-start script built for the live load, so `BKShell.mode === 'live'` on a bundled page (mode is baked in, 20 §3.1 table, §3.5 step 1). Harmless today, confusing tomorrow (SW skip check `index.html` uses `mode === 'bundled'`). | 20 §3.1, §4.3 |
| Bundled origin, Android `https://appassets.androidplatform.net` | Shared well-known host used by every app that uses `WebViewAssetLoader`; safe only because the `PathHandler` at `/` answers every path (20 §5.1 says 404 for missing; keep it that way: an unanswered request goes to the network). | 20 §5.1 |
| Inbound deep links (`bkart://`, universal / App Links, Steam `+bkroom`, argv) | Any app or web page can fire `bkart://open/#moved=<packed>`. 20 §5.5/§5.6 route `moved` straight into `BKSaveMerge` + `store.set` with **no confirmation**. With 20 §7.1's leaderboard backfill ("at first signed-in boot send every existing best") and save-derived achievements, a crafted link submits fake Time Trial times and unlocks achievements under the victim's Game Center (later Steam / Play Games) identity. The web already merges `#moved=` silently (`src/moved.js:35-61`) [V], but on the web it has no global leaderboard consequence. The 20 000 ms floor (20 §7.1) does not stop a plausible-but-impossible time. | `src/moved.js`; 20 §5.5, §7.1 |
| Windows protocol handler argv injection | CVE-2018-1000006 class is fixed in Electron itself (advisory) [V]; the design's `second-instance` handler should still take only one argv element that starts with `bkart://`, and `--room=` only if it matches the room regex. | Electron advisory |
| Electron debug overrides | `BK_LIVE_URL`, `BK_FORCE_BUNDLED`, `BK_SMOKE`, `BK_SOFTWARE_GL`, `--remote-debugging-port` (20 §10.3, §11). 20 §3.4 says the debug origin is allowed "in debug builds only", but Electron has no build configuration: nothing in 20 ties these to `app.isPackaged === false`. A Steam launch option (`BK_LIVE_URL=https://x %command%`) would then put an arbitrary origin into the allow-list. `--remote-debugging-port` is a Chromium switch the `EnableNodeCliInspectArguments` fuse does not block. | 20 §10.3, §11 |
| Electron `bk:boot` IPC | `ipcRenderer.sendSync('bk:boot')` returns the whole save snapshot; 20 §3.4 validates the sender only for `bk:msg`. Electron's checklist: validate the sender of **all** IPC. | 20 §3.1, §3.4 |
| Electron Linux under Steam with `--no-sandbox` | 20 §3.4/§10.3 accept `--no-sandbox` on Linux Steam if the sandbox fails (note 07 §485 says field reports usually need it). With remote content and a Chromium that only updates when the app updates, that is remote content in an unsandboxed renderer. | 20 §10.3; note 07 |
| Electron direct downloads (zip / itch) | No updater in v1 (20 §10.3 packaging, no `autoUpdater`). Electron supports only the newest three majors; a zip build loading a remote origin stops getting Chromium security fixes within months [I from Electron's published support policy]. | 20 §10.3 |
| Electron cookie at rest | `EnableCookieEncryption:false` everywhere (20 §10.3) because Linux gaming mode lacks a keyring: the `bk_player` bearer cookie sits in plaintext on Windows and macOS too. Low value target, but the restriction can be per-OS. | 20 §10.3 |
| Android assetlinks with the debug fingerprint on production | 20 §5.6/S1 publishes `sha256_cert_fingerprints: ["<debug keystore SHA-256>"]` on the live origin. The debug keystore has a public password and is not protected like a release key; any APK signed with it can verify App Links for the domain. Local testing does not need it (`adb shell pm set-app-links`, which 20 §13 already lists). | 20 §5.6 |

## B. Store rules

### Apple (text fetched today) [V]
- 2.5.2: "...nor may they download, install, or execute code which introduces or changes features or functionality of the app".
- 4.7: "Apps may offer certain software that is not embedded in the binary, specifically HTML5 and JavaScript mini apps and
  mini games ... You must also ensure that the software adheres to the additional rules that follow in 4.7.1 through 4.7.5."
- 4.7.2: "Your app may not extend or expose native platform APIs or technologies to the software without prior permission from Apple."
- **4.7.3: "Your app may not share data or privacy permissions to any individual software offered in your app without
  explicit user consent in each instance."** 20 never cites 4.7.3. The camera and motion auto-grant (20 §3.6.9, §8
  "Motion + camera permission auto-grant", §10.1) is exactly "sharing privacy permissions to software not in the binary
  without consent in each instance" if a reviewer treats the live game as 4.7 software. That is the single cleanest
  rejection hook in the design, and it is self-inflicted for a feature (in-game QR scan) that 20 §8 itself calls
  low-value next to universal links.
- 4.7.4 (index with universal links) and 4.7.5 (age gating) apply only if the game is read as "offered software"; the
  argument that it is the app itself (first party, same as the bundle) is reasonable, but the review notes should make
  it explicitly.
- 4.2: mitigated by offline bundle, Game Center, haptics, rumble, share sheet, external display. Fine.

### D2e Plan B is not the Plan B note 04 costed
Note 04 §7.5 defined Plan B as: the bundle stays the app even online, talking to the server cross-origin (`bkapp://game`
in `Kart:AllowedOrigins`, a server base URL in the client, a guest token in a header and the WebSocket handshake instead
of the SameSite=Lax cookie). 20 D2e replaced it with "bundled-first; choosing Online loads the live origin". Under D2e
the app still executes live code with the full bridge whenever a player goes online, so a 2.5.2 or 4.7.2 objection
("downloads code that changes features"; "exposes native APIs to non-binary software") is **not answered** by D2e. D2e
answers only a 4.2 objection and launch speed. Also "flipping with no code change" (20 D2a) still means a new binary and a
new review: `BKStartMode` lives in Info.plist (correct: a remote switch would itself be a 2.3.1 hidden-behaviour risk).

### Google Play [V]
- "an app may not download executable code (such as dex, JAR, .so files)... This restriction does not apply to code that
  runs in a virtual machine or an interpreter ... JavaScript in a webview or browser." Live JS is allowed.
- Violation example: "containing a webview with added JavaScript Interface that loads untrusted web content". The design
  avoids `addJavascriptInterface` and uses origin-scoped `addWebMessageListener` as Android's own guidance recommends.
- Not in 20: `onReceivedSslError` must never call `proceed()` (Play's SSL error handler warning) [I, well-known Play
  policy enforcement]; https-only external launching (intent redirection).

### Steam
- Nothing found that bars a game whose code loads from its own server [search inconclusive]. Practical rules that bite:
  no links promoting other storefronts in the product (the hidden "Get the app" UI already helps); Deck sandbox issue (A).

## C. Live-first versus bundle-only with an update mechanism (argued both ways)

For bundle-only (strongest case):
- Launch speed on iOS: no service worker in WKWebView (20 D2f), nginx serves code `Cache-Control: no-cache`
  (`ops/nginx/billionaire-kart.conf:36`) and media `max-age=3600` (`:41`) [V]. Every iOS cold launch is a probe round
  trip, then ~110 module revalidations (`find src -name '*.js'` = 109 files) in import-depth waterfalls, then media
  revalidation after an hour. On a weak-but-alive network the probe passes (3 s cap) and modules crawl; 20 §5.2 then
  waits up to 45 s (`e.`) before falling back. A bundle starts in well under a second.
- Review: note 04 §7.3 estimates 15-25% bundle-only versus 25-40% live-first (judgement).
- Offline: equal (both ship the bundle).

For live (decisive for online):
- Online is "owner-authoritative karts, puppets" (commit `13865ad`) [V]: each client simulates its own kart. The server's
  version guard is wire-only: `Wire.Proto = 1`, `Wire.MinProto = 1` (`server/.../Rooms/Model.cs:56-58`), client
  `ONLINE_PROTO = 1` (`src/game/app.js:22`), `'old'` → reload (`app.js:365`, `src/net/conn.js:112`,
  `src/ui/online.js:204`) [V]. Physics, items, and the track list are not versioned. A bundle that lags web deploys
  (App Store updates take days; main deploys many times a day) would race with different physics and could be handed a
  track it does not have in the track vote.
- An in-app "update mechanism" that downloads new web bundles is code push: the same 2.5.2/DPLA 3.3.1(B) status as
  live loading, plus a second distribution channel to secure (signature checking of bundles) and an extra copy to keep
  in sync. It buys nothing on review risk and costs security work.

Verdict: online must run live code; that settles cross-play in favour of D2 for online. For single-player the
bundle wins on launch speed and review optics and loses nothing on cross-play. So: keep live-first on Android and
Electron (service worker makes repeat launches fast there; review risk is low). On iOS, make bundled-first (D2e) the
submitted default unless an iOS cold-launch measurement on a throttled network says live-first is under ~2 s, and keep
live-first as the switch. Either way, build the real Plan B (note 04 §7.5) as a costed, unbuilt design, because D2e does
not answer 2.5.2/4.7.2.

## D. Webview settings against platform guidance

iOS (20 §10.1): good: no app-bound domains, `.default()` store, inspectable only in Debug, ATS default in Release with
`NSAllowsLocalNetworking` Debug-only, `allowsLinkPreview = false`, back/forward gestures off. Missing:
`dataDetectorTypes = []` (phone numbers or dates in text would become links that leave the app) [I];
`javaScriptCanOpenWindowsAutomatically` should stay false (default) [I]; external opens should be https-only.
Unverified: whether `bkapp://` is a secure context in iOS 27 (note 04 §506 "reports conflict"). If not, besides
`crypto.randomUUID` and the scanner, `navigator.getGamepads()` (WebKit has been moving it to secure contexts, see
search links above) and `DeviceMotionEvent.requestPermission` may be unavailable, which would make the offline bundle
controller-less on iPhone/iPad. This must be the first A1 check, not a late surprise.

Android (20 §10.2): good: no `addJavascriptInterface`, origin-scoped listener and script, `allowFileAccess`/
`allowContentAccess` false, `usesCleartextTraffic=false`, cleartext only to localhost in the debug source set,
`setSupportMultipleWindows(false)`. Missing explicit lines: keep `setSafeBrowsingEnabled(true)` (default),
`setGeolocationEnabled(false)`, `mixedContentMode = MIXED_CONTENT_NEVER_ALLOW` (default; state it),
never override `onReceivedSslError` to proceed, `shouldOverrideUrlLoading`: https only to Custom Tabs, drop every other
scheme (no `Intent.parseUri`), document-start script must check `window === window.top`.

Electron (20 §10.3): good: `contextIsolation`, `sandbox`, `nodeIntegration:false`, `webSecurity:true`, navigation and
window-open locks, permission request handler, fuses, `will-attach-webview` prevented, custom protocol over `file://`.
Missing against the Electron security checklist: a Content-Security-Policy (none on the live origin at all); a
`setPermissionCheckHandler` alongside the request handler; sender validation on `bk:boot`; `app.isPackaged` gating of
env/switch overrides; a current-Electron update path for non-Steam builds.

## E. Save mirroring: data-loss walk

Code facts [V]: `cleanSave` rebuilds `stats` only from `DEFAULTS.stats` keys and `online` only as `{name}`
(`src/core/save.js:71-80`); `cleanSettings` keeps only known settings plus `padBinds`/`keyBinds` (`:38-47`);
`better()` (`src/moved.js:65-82`) keeps `a`'s sections wholesale and merges only `best`, `trophies`, and every numeric
`stats` key by max; there is no erase/reset feature and no `removeItem` on save keys today (grep).

| Scenario | Outcome under 20 §5.4 | Severity |
|---|---|---|
| Crash mid-write, native | "atomic replace" (§3.6.1). Node `writeFile`+`rename` without fsync can leave a zero-length file on power loss on some filesystems; Android must use `AtomicFile` or temp+fsync+rename. Reconcile then treats an unparseable native side as absent and repairs from L. Mostly fine. | minor |
| Crash between localStorage write and native write | Next boot: L newer → merge → repaired. Fine. | — |
| iOS WebContent killed, localStorage write not yet flushed | N has it → reconcile restores. This is the point of the mirror. Fine. | — |
| Shell announces `store` but the snapshot is missing a key (size cap, injection bug, truncated ghosts) | Step 2 "Only L → `store.set(L)`" writes the stale local value over a **newer** native value. The native store is plain last-writer-wins with no stamp check (`store.set` is a notice, no reply), so it cannot refuse. | **major** |
| Page-initiated reload / navigation on iOS and Android | The user script / ScriptHandler persists "for every navigation after this call" (WebViewCompat ref) and is rebuilt only for loads the **shell** starts (20 §3.1). The game reloads itself in three places (`app.js:365`, `conn.js:112`, `online.js:204`, plus `index.html:71`) [V]. The page then reconciles against the launch-time snapshot; on the same origin L is current, so the merge keeps data, but `mode` and `launchUrl` are stale too (a cold-start link can be routed twice). | minor |
| Two origins diverged, then merged | `better()` takes settings, `last`, `online`, `drivingGuide`, and every new section from the newer side wholesale. W6's `achievements` map and `stats.racers` list (20 §7.1, §12 W6) are not union-merged: unlocks recorded only on the older side are lost from the save (race-type achievements cannot be re-derived). | **major** |
| Old bundled copy (post-W1, pre-W6) writes the shared save | W1 passes unknown **top-level** sections and settings keys only (20 §4.3). `stats.racers` is a new field **inside** a known section; the old copy's `cleanSave` strips it and the mirror writes the stripped save back. The same hole applies to any future field inside `best[k]`, `trophies[k]`, `last`, or `online`. D2g is not general enough. | **major** |
| Deletion | `store.remove` exists but reconcile takes the union with no tombstones: a key removed on one origin is resurrected from the other origin's localStorage. No erase feature today, so latent. | minor |
| Two devices (iCloud KVS, later) | Merge is per-side "newer stamp wins" for settings with device clocks; "write back if differs" must compare canonical JSON (after `cleanSave`) or two devices ping-pong forever on key order. | minor |
| Old shell + new web client | Additive contract holds. New web code that mirrors a key outside the v1 regex is silently dropped by an old shell (notice, no error); the web must only mirror keys matching the v1 pattern, or check a new cap. | minor |
| New shell + old bundled web | Fine; v1 kept. | — |
| `#moved=` link | Silent merge into the native save (A above). | major (via leaderboards) |

## F. Concrete fixes (ranked)

1. Camera: return `.prompt` (iOS `requestMediaCapturePermissionFor`), and on Android/Electron grant video capture only
   while the last `app.state.screen` is the scan screen; drop "camera auto-grant" from §3.6.9/§8. Keep motion grant but
   only after the in-game flick card has been answered (`settings.motionAsked`), or also `.prompt`. Cite 4.7.3 in the
   review notes.
2. Plan B: restore note 04 §7.5 as the documented answer to 2.5.2/4.7.2 (server Origin allow-list for `bkapp://game`,
   header/handshake guest token, base URL), costed and unbuilt; describe D2e honestly as the 4.2/launch-speed switch.
3. Native store compare-and-set: every `store.set` carries `at` and `base` (the stamp the writer last saw); the shell
   writes only if `base` equals its stored `at` (or the key is absent), else drops the write and emits
   `store.changed {source:'conflict'}` with its value so the web merges. Reconcile's "Only L" path uses `base:0`
   ("only if absent").
4. Save schema: W1 also passes unknown fields through **inside** every known section (cleaned known fields over the raw
   object's unknown fields, size-capped), and keeps unknown numeric `stats.*` keys. W6 stores unlocks and racers as
   numeric stats keys (`stats['ach:<id>'] = unlock ms`, `stats['racer:<id>'] = count`): every shipped `better()`
   already merges numeric stats by max, so no frozen bundle can lose them.
5. Deep-link `moved`: in the app, show a confirm screen with the counts that will come in; never backfill leaderboards
   from save (submit only `newBestRace` from a race finished in this session while signed in); per-track floor from the
   track's shipped AI/dev best rather than a flat 20 s.
6. Snapshot freshness and mode: derive `mode` in the document-start script from `location.origin` (bundled origin →
   'bundled'), and re-install the iOS user script / Android ScriptHandler after each native store write (debounced) and
   after consuming `launchUrl`; Android script also checks `window === window.top`.
7. Electron: gate every env/switch override on `!app.isPackaged`; refuse to start packaged with
   `--remote-debugging-port`; validate sender on `bk:boot`; add `setPermissionCheckHandler`; enable cookie encryption on
   Windows/macOS; Linux Steam: if the sandbox will not start, run the Deck from the bundle only (or the Proton Windows
   build) rather than live content with `--no-sandbox`; non-Steam builds check a small latest-version file and tell the
   player to update.
8. All shells: external opening is https only; everything else dropped. Rate-limit `app.openExternal`, `share.open`,
   `media.saveImage` (1 per 2 s, foreground only); cap the native store (e.g. 64 keys, 20 MB).
9. Add a CSP header on the live origin (`script-src 'self' 'sha256-…'` for the two inline scripts, move the inline
   `onclick` at `index.html:71` into script) — protects web and every app.
10. Remove the debug fingerprint from production `assetlinks.json`; test with `pm set-app-links`.
11. iOS A1 first check: secure-context status of `bkapp://` for `getGamepads`, `DeviceMotionEvent`, `crypto.randomUUID`.
12. Android explicit settings list (section D); `dataDetectorTypes = []` on iOS.

## Challenges to the working decisions

- Decision 2 (live first) holds for online play: the evidence (owner-authoritative karts, wire-only protocol version)
  makes live code necessary for cross-play. On iOS specifically the evidence favours bundled-first for single-player
  (no service worker, `no-cache` code, ~110 module revalidations per launch, review optics); D2e should be the default
  iOS submission unless a throttled-network launch measurement says otherwise.
- Decision 5 (native features through the bridge) needs one carve-out: privacy permissions (camera, motion) must not be
  silently granted to live code (Apple 4.7.3).

## Open questions

1. Does the lead accept `.prompt` for camera in the app (an extra tap the first time per session) to remove the 4.7.3 hook?
2. iOS default start mode for the first submission: live or bundled (owner/lead; measure first)?
3. Is the Plan B server change (token alongside the cookie, `bkapp://game` origin) acceptable to keep on the shelf?
4. Leaderboard backfill from existing saves: drop it, or keep it with the confirm-on-import rule?
5. Steam Deck: if the Chromium sandbox will not start under the Steam runtime, bundled-only on Deck or the Proton build?
6. Is `bkapp://` a secure context in iOS 27 WKWebView (gamepads in the offline bundle depend on it)?

## Risks

- A compromised or careless deploy to main reaches every app instantly with camera, external-open, and save-write
  powers (mitigated by fixes 1, 8, 9; no kill switch other than another deploy).
- 4.7.3 rejection if camera/motion stay auto-granted; 2.5.2/4.7.2 objection not answered by D2e.
- Save data loss through stale-writer overwrites and nested-field stripping by older bundled copies (fixes 3, 4) —
  this is the one that silently costs players progress, and it is invisible in testing because it needs version skew.
- Leaderboard pollution through `#moved=` links once Game Center boards are live.
- Unsandboxed, non-updating Chromium on Linux Steam / zip builds loading remote content.
- iOS offline bundle may lose gamepads if `bkapp://` is not a secure context (unverified).
