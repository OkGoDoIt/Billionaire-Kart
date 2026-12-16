# 02: Saves, identity, the service worker, and live-first / bundled-fallback loading

Worktree read: `/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps` (branch `claude/native-apps`, level with main).
All paths below are relative to it. "Verified" = read in code or quoted from a source; "Inferred" = my reasoning or
platform knowledge I did not re-check today. Nothing was run except reads and `grep`.

---

## 0. Facts from the code that drive the design (verified)

Storage the game uses today (all `localStorage` of the page's origin):

| Key | Written by | Size | Belongs in native store? |
|---|---|---|---|
| `billionaire-kart-v2` | `src/core/save.js:89` `Save.write()` (every setting change, every race, every cup) | a few KB; grows with `best`, `trophies`, `drivingGuide` (capped at 2000 entries per table, `save.js:19`) | YES (the save) |
| `billionaire-kart-v2:ghost:<track>:<cc>` | `src/core/save.js:110` `setGhost()` | one per track × class. A ghost is `{racer, step, time, d:[x,y,z,yaw,…]}` sampled every 0.1 s, cap 4000 samples (`src/core/ghost.js:5-6`), about 26 chars/sample in JSON → about 30 to 50 KB for a 2 to 3 minute run, at most about 105 KB. 13 tracks × 4 classes = 52 slots → worst case about 2.5 to 5 MB, typical player well under 300 KB (inferred from the format) | YES (part of the save) |
| `billionaire-kart-tally`, `billionaire-kart-tally:<visit>` | `src/core/tally.js:43-44,65-79` | visitor id, unsent analytics | no (live origin only; tally is off off-host, `tally.js:64`) |
| `bk-install`, `bk-room`, `bk-app-seen` (+ cookie `bk-room`, sessionStorage `bk-sheet-seen`) | `src/ui/install.js:29,40-43,53-68,74-77,276` | tiny | no (browser-to-app handoff state) |

- `Save` reads synchronously once, in the `App` constructor (`src/game/app.js:31`, `save.js:84-88`); ghosts are read synchronously at
  time-trial start (`save.js:109`). Every stored value goes through `cleanSave()` (`save.js:65-78`), so the web side already tolerates
  any garbage a store hands it. `cleanSave` drops unknown fields.
- A merge rule for two saves already exists: `better()` in `src/moved.js:65-83` (best time/lap = min, trophy = better rank then points,
  stats = max; settings and `last` = this side's). Ghosts: "a ghost already here stays" (`moved.js:49`).
- Online gating: `App.checkOnline()` (`src/game/app.js:337-361`) returns `'none'` when `location.host` is not in `ONLINE_HOSTS`
  (`app.js:341`), which is `SERVER_HOSTS` from `src/core/tally.js:13`:
  `['billionaire-kart.okgodoit.com','localhost:5210','127.0.0.1:5210','localhost:5211','127.0.0.1:5211','localhost:5212','127.0.0.1:5212']`.
  `'none'` → `onlineState='down'`, no retry timer (`app.js:352-358`), and the main menu hides Online (`src/ui/menus.js:271-275`).
  So **the bundled copy on any non-listed origin is automatically an offline game with no Online button, no tally, no handoff calls**
  (`install.js:49-51` `server()` rejects off-host). That is exactly the wanted fallback behavior with zero code.
- Everything online is relative/same-origin: `fetch('/api/session')` (`src/ui/online.js:122`), `/api/handle` (`:455`),
  `/api/leaderboard` (`:877`), `Conn.open()` builds `ws(s)://${location.host}/ws` (`src/net/conn.js:51-53`), shares `/api/session` +
  `/api/shares` (`src/ui/share.js:204,212`), challenges `/api/shares/<id>` (`src/ui/challenge.js:18`), tally `/api/tally`.
  Room links/QR use `location.origin + location.pathname + '?room='` (`online.js:44`); share base is `location.origin` when online
  (`menus.js:186`); `gameAddress()` is hard-coded canonical (`share.js:24`).
- Protocol-update path reloads the page: `app.js:365` and `online.js:202-206` (`navigator.serviceWorker?.getRegistration()` is
  optional-chained, safe where `serviceWorker` is absent).
- Service worker: `sw.js` is network-first for code, stale-while-revalidate for `webp|png|jpg|jpeg|mp3|ogg|woff2`, precaches `SHELL`
  (`offline-shell.js`), and falls back to cached `index.html` for navigations (`sw.js:61-69`). `index.html:127-134` registers it
  except on `localhost`/`127.0.0.1`/`[::1]`, where it unregisters it. `src/ui/online.js`, `src/net/*` are NOT in `SHELL` (loaded on
  demand; network-first caches them once fetched).
- Loading screen: `window.BKBoot` (`index.html:80-122`) fails after 20 s of *silence* (not slowness) and shows "The game didn't load." +
  Reload (`index.html:71,113`). `main.js` calls `boot.step(3..4)` and `boot.done()` after the title draws.
- `installContext()` (`install.js:124-145`) decides "standalone" from `navigator.standalone` / `display-mode` latched at load.
  **In WKWebView, Android WebView and Electron, none of these match**, so `standalone=false`; on a phone (`coarse`) `installOffer()`
  (`install.js:153-162`) returns `'ios'` (iPhone/iPad UA) or `'menu'` (Android UA) and `autoInstall()` (`install.js:273-282`) would open
  the **"Get the app / Add to Home Screen" sheet inside the app**. Also `takeRoom()`/`announceApp()` (`install.js:74-104`) are skipped
  because they require `standalone`. This must be fixed by the platform module (section 4).
- Server origin rules (`server/src/BillionaireKart.Server/Program.cs:112-124`, `Web/Players.cs:38-59`): any `/api` request carrying an
  `Origin` header not in `Kart:AllowedOrigins` (or `http://localhost|127.0.0.1:*` in Development) gets 403; the WebSocket handshake
  requires an allowed Origin AND a valid `bk_player` cookie (`Players.cs:208-225`). No CORS middleware at all. Cookie
  `bk_player`: HttpOnly, `SameSite=Lax`, `MaxAge=400 days`, `Path=/`, `Secure = !Development || IsHttps` (`Players.cs:24-34`).
- nginx (`ops/nginx/billionaire-kart.conf`): no CSP, no X-Frame-Options, only `X-Content-Type-Options: nosniff`. Code and everything
  else under `location /`: `Cache-Control: no-cache` (always revalidate) (`:34-38`). Media `webp|png|jpg|jpeg|mp3|ogg|woff2`:
  `public, max-age=3600` (`:39-43`). gzip for css/js/json/manifest/svg. `/.well-known/acme-challenge/` only on port 80; on 443
  `/.well-known/*` falls into `location /` → `try_files` from the release folder.
- Dev server: `Properties/launchSettings.json` binds `http://localhost:5105`, and server/README.md says `dotnet run` → 5105, but
  **5105 is not in `SERVER_HOSTS`, so a plain `dotnet run` game shows no Online button** (pre-existing; `tools/net-bot.mjs:27,50`
  uses 5211 with `--urls`). Development: migrates on start (`Program.cs:99-103`), serves the repo as static root
  (`appsettings.Development.json` `Kart:StaticRoot "../../.."`), allows `http://localhost|127.0.0.1` origins, cookie not Secure on http.
  New-player limit 40 per 10 min per IP (`Web/AdminAuth.cs:42-57`), fine for local tests.
- Deploy carries dotfiles: `tools/build-site.mjs:13-19` copies `DIRS` recursively, skipping only `*.md` and `.DS_Store`; CI rsyncs
  `_upload/` (`.github/workflows/checks.yml:164,180`); `ops/site-deploy/install.py:29-53` accepts any plain files. So a
  `.well-known/` folder only has to be added to `FILES`/`DIRS` in `build-site.mjs`.

---

## 1. One save across the live origin and the bundled origin

### Decision
The native shell owns a dumb **string key/value store** (`store` capability). The web side keeps using `localStorage` as its working
copy and writes through to the native store; at boot it reconciles. The shell never parses values (schema stays in `save.js`), which
keeps the contract additive.

### Keys
Only the save prefix: `billionaire-kart-v2` and `billionaire-kart-v2:ghost:*` (one rule: `k === KEY || k.startsWith(KEY + ':')`,
the same rule `moved.js:23,43` uses). Everything else stays per-origin.

### Shell storage (inferred, standard APIs)
- One file per key, atomic replace: iOS `Data.write(to:options:.atomic)` under `Application Support/save/` (NOT `UserDefaults`, which
  rewrites one plist and is the wrong place for MBs); Android `AtomicFile` under `filesDir/save/`; Electron `fs.writeFileSync(tmp)` +
  `fs.renameSync` under `app.getPath('userData')/save/`. File name = key with `:` → `~` (keys are short ASCII, `save.js:31`).
- A per-key `at` (ms) kept beside the value (in the file as `{"at":…,"v":"<string>"}` or a sidecar), for later cloud merge.
- Steam Auto-Cloud can point straight at that folder later (no code).

### Getting values into the page before `Save` runs
- iOS: `WKScriptMessageHandler` is async only, so the shell injects a snapshot with
  `WKUserScript(source:, injectionTime: .atDocumentStart, forMainFrameOnly: true)` defining
  `window.BKNative = { v:1, platform:'ios', shellVersion, mode:'live'|'bundled', liveOrigin, bundledBuild, caps:[…], store:{key:string,…} }`.
- Android: `@JavascriptInterface` methods are synchronous, but use the same shape for uniformity: either
  `WebViewCompat.addDocumentStartJavaScript` (androidx.webkit, feature `DOCUMENT_START_SCRIPT`) with the snapshot, or a sync
  `BKAndroid.snapshot()` the platform module calls. Must also `settings.domStorageEnabled = true` (WebView default is off; inferred,
  verify) or `localStorage` is null.
- Electron: preload script, `ipcRenderer.sendSync('store:snapshot')`, `contextBridge.exposeInMainWorld('BKNative', …)`.
- Size: inject everything under the prefix. Typical < 300 KB; worst case a few MB of JSON text, parsed once at boot. Acceptable; if it
  ever matters, inject only the main save plus ghost keys and fetch ghost bodies on demand.

### Web side (`src/platform/native.js`, inert without `window.BKNative`)
- `readSaveKey(k)`, `writeSaveKey(k, v)`, `removeSaveKey(k)`. Without a shell they are exactly `localStorage.getItem/setItem/removeItem`.
- `save.js` changes are three call sites: constructor read (`:86`), `write()` (`:89`), ghost get/set (`:109-110`). Writes still go to
  `localStorage` first (unchanged behavior and failure handling), then `BKNative.post({t:'store.set', key, value})`.
- Must be listed in `offline-shell.js` (RULES) since `save.js` would import it statically.

### When to read / write
- Read: once at boot (reconcile, below). Ghost reads stay sync from `localStorage`.
- Write: every `Save.write()` / `setGhost()` (already infrequent: settings changes, race and cup ends, one ghost per new best trial).
  No debounce needed. Message order is preserved on all three platforms (iOS main-thread handler queue, Android JS-bridge calls are
  synchronous, Electron IPC ordered), so a shell that swaps origins after handling queued messages loses nothing.

### Conflict rule (boot reconcile, in JS, one place)
1. Native has key, local does not → copy native to local (normal case after an origin switch or webview data loss).
2. Local has key, native does not → copy local to native (first launch of a shell version that adds the store, or a failed native write).
3. Both, different:
   - main save: progress merged with `better()` (move it out of `moved.js` into an exported pure function, keep `moved.js` a copy since
     it is a classic script); settings, `last`, `online.name`, `drivingGuide` from the native side (the store of record). Write the
     result to both.
   - ghost: keep the one with the smaller `time` (a ghost is a best run).
4. Values that do not parse are treated as absent; `cleanSave()` then defends the game as today.
Progress therefore never goes backwards; preferences can lose at most the last change made while a native write was failing.

### Failure modes
- Native write fails (disk full): `localStorage` still holds it; step 2/3 repairs on next boot. Shell reports nothing to the player.
- Webview storage evicted or cleared (WKWebView data store eviction, ITP uncertainty, Android "clear cache" does not clear localStorage
  but a WebView reset might): step 1 restores everything. This is the main reason to have the store at all on the live origin.
- Old shell without `store` cap: page behaves like the web (per-origin `localStorage`); the bundled copy then has its own save. Never
  crashes.
- New shell, old page (store cap present but page never writes it): native store stays empty; harmless.
- App uninstall: both gone (until cloud sync).
- Injection of a corrupt file: treated as absent.

### Invisible on the web
`window.BKNative` undefined → the platform functions are `localStorage` pass-throughs; `npm run test:race`, `tools/save-check.mjs`
unchanged. No new storage keys in a browser.

### Cloud sync later
Yes, same store, merge stays in JS: the shell delivers a remote value as `{t:'store.remote', key, value}`, the page merges with the
rule above and writes back with `store.set`. Apply only at a safe moment (title/menus). Limits that shape it:
- iCloud `NSUbiquitousKeyValueStore`: 1 MB total, 1024 keys (Apple limits, inferred from docs memory): main save fits; ghosts do not
  belong there (use iCloud Drive files or CloudKit, or skip ghosts).
- tvOS has no persistent local storage guarantee and only small `UserDefaults`; moot unless a tvOS shell exists (see Challenges).
- Steam: Auto-Cloud on `userData/save/`. Google Play Games Saved Games needs Play Games sign-in (later, needs the account).

---

## 2. Shell loading logic

### Origins
- Live: `https://billionaire-kart.okgodoit.com/` (debug builds: a configurable URL, for example `http://localhost:5210/`).
- Bundled fallback, on its OWN origin (never the live origin):
  - iOS/iPadOS: custom scheme via `WKURLSchemeHandler`, e.g. `bk-app://game/index.html` (WKWebView cannot handle `http`/`https`
    schemes). Must return correct `Content-Type` (`text/javascript` for `.js`, `application/manifest+json`, `image/webp`, `audio/mpeg`,
    `font/woff2`) or module scripts fail.
  - Android: `androidx.webkit.WebViewAssetLoader` on `https://appassets.androidplatform.net/` (secure context, real https origin).
  - Electron: `protocol.registerSchemesAsPrivileged([{scheme:'bk-app', privileges:{standard:true, secure:true, supportFetchAPI:true,
    corsEnabled:true, stream:true}}])` + `protocol.handle('bk-app', …)` from the packaged `build-site` folder.
- Why not serve the bundle under the live origin (possible on Android via `shouldInterceptRequest`, on Electron via
  `protocol.handle('https', …)` + `net.fetch(req, {bypassCustomProtocolHandlers:true})`, verified in Electron docs; impossible on iOS):
  it would mix bundled and live files per request, and the live service worker's network-first handler would cache bundled (older) code
  into the live cache. One mechanism on all platforms (separate origin + native save) is simpler and safe.
- Bundle contents: exactly `node tools/build-site.mjs <dir>` output plus `version.txt` with the commit (as CI does,
  `checks.yml:164`), so the shell can report `bundledBuild`.

### State machine (per launch; never loops)
```
START
 ├─ OS says no network (NWPathMonitor / ConnectivityManager / Electron net.isOnline()) ─► BUNDLED
 └─ load liveURL (or the deep-link URL)
      ├─ main-frame navigation fails (didFailProvisionalNavigation / onReceivedError isForMainFrame / did-fail-load)
      │   or not committed within 8 s ─────────────────────────────────────────────────────► BUNDLED
      ├─ committed, but no {t:'hello'} bridge message from origin == liveOrigin within 10 s
      │   (captive portal, error page, wrong site) ──────────────────────────────────────────► BUNDLED
      ├─ {t:'boot', step} messages keep arriving: keep waiting (slow is fine)
      ├─ {t:'bootFailed'} (BKBoot.fail) or 20 s with no boot progress before {t:'ready'} ─────► BUNDLED
      └─ {t:'ready'} ─► LIVE
BUNDLED is final for this attempt. A failed live attempt sets liveFailedAt.
```
- Web changes for this, all inert on the web: `BKBoot.step` and `fail` also call `window.BKNative?.post(...)` (`index.html:106,113`);
  `main.js` posts `ready` where it calls `boot.done()`; the platform module posts `hello` (with its bridge version) on load.
- When BUNDLED was reached from a live failure, the shell keeps the failed page's in-flight writes: they went to the native store as
  they happened.

### Back to live (never mid-race)
- The page reports where it is: `{t:'idle', safe:true|false}` (safe = title or top-level menus, no race/showroom flow/online room;
  derived from `app.menus.screen.spec.name` and `app.session`/`app.attract`).
- Triggers, shell side, only while BUNDLED:
  1. App returns to foreground after ≥ 60 s away, or a cold start: probe, and if OK and the page is `safe`, load live.
  2. Network path becomes satisfied: probe; if OK tell the page `{t:'net', live:true}`. The platform module then makes the main
     menu's Online button appear (it answers `checkOnline()` with `'ok'` while bundled and live is reachable); tapping Online calls
     `{t:'goLive', then:'online'}`, the shell loads `liveURL?online=1`-style intent (or passes it via the snapshot), and the live page
     opens Online. No automatic reload while the player is in a menu: no surprise screen swaps.
- Probe = `GET <liveOrigin>/version.txt`, `Cache-Control: no-store`, 4 s timeout, success only if HTTP 200 and the body matches
  `/^[0-9a-f]{7,40}$/` (this also rejects captive portals). Allowed by RULES (players' browsers do this, `tally.js:89`).
- A deliberate live attempt that fails returns to BUNDLED and backs off (1, 5, 15 min) before trigger 2 fires again; trigger 1 always
  allowed once per foreground.

### checkOnline / ONLINE_HOSTS in the fallback copy
- Unchanged code already yields `'none'` → Online hidden (`app.js:341`, `menus.js:271-275`). Keep that.
- Add to `checkOnline()` one additive rule for debug builds: also treat `location.origin === BKNative.liveOrigin && BKNative.mode==='live'`
  as a server host, so a debug shell pointed at a LAN dev server (`http://192.168.x.y:5210`) gets Online without editing
  `SERVER_HOSTS`. Production is unaffected (the live host is already listed).

### Should the fallback copy talk to the live server? No.
- It cannot without server changes: from `bk-app://game` or `https://appassets.androidplatform.net` every `/api` call carries a foreign
  `Origin` → 403 (`Program.cs:118-122`), the `SameSite=Lax` cookie is never sent cross-site, and `/ws` refuses the Origin
  (`Players.cs:211`). Making it work = CORS + token identity = the server-auth change decision 2 avoids.
- It does not need to: online play is always the live page, whose code matches the server by construction.
- Consequences: no tally from offline sessions (acceptable; they are offline), share in the fallback shares the picture, not a link
  (`share.js:233-247`, `base=null` because `onlineState!=='ok'`, `menus.js:186`).

---

## 3. Service worker in each webview

| Webview | SW available? | Verified / inferred |
|---|---|---|
| WKWebView (iOS/iPadOS) | **No supported way.** Apple Frameworks Engineer: "There's no supported way for you to explicitly support service workers in iOS WKWebView with the APIs currently available" (https://developer.apple.com/forums/thread/773539). Reported to work only for domains in `WKAppBoundDomains` (max 10) with `limitsNavigationsToAppBoundDomains = true`, max 3 SW per webview (WebKit bug https://bugs.webkit.org/show_bug.cgi?id=227531). Adding `WKAppBoundDomains` puts EVERY WKWebView in the app into a mode that denies JS injection, `WKUserScript`, cookie-store access and **`messageHandlers`** unless the view sets `limitsNavigationsToAppBoundDomains` (https://webkit.org/blog/10882/app-bound-domains/). Custom schemes were meant to count as app-bound (https://bugs.webkit.org/show_bug.cgi?id=213889), unverified in shipped behavior. | verified (sources) |
| Android WebView | Yes (`ServiceWorkerController`; SW subresource fetches go through `ServiceWorkerClient.shouldInterceptRequest`, not `WebViewClient`). | inferred, standard |
| Electron | Yes on `https` (persisted under `userData`); on a custom scheme only with `allowServiceWorkers`. | inferred + Electron docs |

Design: **the service worker is an optimization, never relied on.**
- Do not add `WKAppBoundDomains` in v1: it risks the bridge (message handlers, user scripts) for a gain the bundled copy already gives.
  Optional later experiment: `WKAppBoundDomains = [live domain]` + `limitsNavigationsToAppBoundDomains = true` (the shell never
  navigates elsewhere anyway; external links open via `UIApplication.open`).
- iOS live loads then rely on the WebKit HTTP disk cache: code is `no-cache` (one 304 revalidation per file per launch, about 130 files
  over HTTP/2), media `max-age=3600` then revalidated. Inferred cost: a second or two on a good link; the watchdog covers bad links.
- Index.html: `'serviceWorker' in navigator` is false in WKWebView → no registration; `navigator.serviceWorker?.…` calls are already
  optional (`app.js:365`, `online.js:205`). No change needed.
- Android/Electron live origin: keep registration as today; when the device is offline at launch the shell goes straight to BUNDLED
  (OS network check) so the SW copy is rarely the one that boots; if it does (network flaky, SW serves cached `index.html`), the page
  still reaches `ready` on the live origin and the game's own `checkOnline` retries (`app.js:59-63`). Fine either way, save is shared.
- Fallback origin: skip SW registration. Add `|| window.BKNative?.mode === 'bundled'` to the `local` test in `index.html:128-129`.
  Otherwise Android's `https://appassets.androidplatform.net` would register `sw.js`, whose `cache.addAll` would fail unless the
  ServiceWorkerClient also serves assets: pointless work.
- Android WebView `navigator.onLine` / `online` events: WebView only learns connectivity from `WebView.setNetworkAvailable(bool)`, which
  the shell should call from a `ConnectivityManager.NetworkCallback` (inferred; verify). The game's recheck uses the `online` event
  (`app.js:62`).
- Mid-session network loss on iOS live: already-loaded code keeps running; files not yet fetched (on-demand `online.js`, uncached art or
  audio) fail. Same as a first-visit web player. Accepted.

---

## 4. Identity

Will `bk_player` persist and be sent? Yes on all three, with the live origin as the top-level page:
- iOS: use `WKWebsiteDataStore.default()` (persistent). Server-set HttpOnly cookies with `Max-Age` persist across launches and are sent on
  same-origin `fetch` (`credentials:'same-origin'`) and on the `wss` handshake. Inferred standard behavior. The 7-day ITP cap targets
  script-writable storage, and whether it applies inside apps is not documented (https://developer.apple.com/forums/thread/651138,
  https://bugs.webkit.org/show_bug.cgi?id=211775); the cookie is server-set, and the save is protected by the native store anyway.
- Android: `CookieManager` persists (it writes to disk periodically); call `CookieManager.getInstance().flush()` in `onPause`/`onStop`
  so a kill right after `/api/session` keeps the player (inferred). `setAcceptCookie(true)` is the default; third-party settings are
  irrelevant (same-origin).
- Electron: default persistent session (`userData/Cookies`); cookie has an expiry, so it persists. Two dev instances need different
  `--user-data-dir` to be two players.

What gets in the way: nothing on the live origin. No CSP/X-Frame-Options (nginx), top-level load, Origin is the live origin which
production already allows. Nothing new to configure on the server.

Consequences to plan for:
- Each app is a **new guest player** with a fresh handle and rating: its cookie jar is separate from Safari/Chrome. The iOS 17.2
  "cookies copied at Add to Home Screen" path (`install.js:9-11`) does not apply to an App Store app. A "bring my player" transfer
  (short-lived code minted from the browser's cookie, redeemed in the app) would be an additive server endpoint, not an auth change.
  Open question for the lead/owner.
- User-Agent: append, never replace (`WKWebViewConfiguration.applicationNameForUserAgent`, Android `settings.userAgentString += " …"`,
  Electron default already appends `Electron/x`). Reasons: `RoomHandoff.DeviceOf` (`Web/RoomHandoff.cs:73-97`) parses the OS part,
  and `installContext()` sniffs the browser. Note WKWebView's default UA has no `Safari/` token → `browser:'other'`; Android WebView UA
  has `; wv` and `Chrome/` → `'chrome'`.

Installed-app and room-handoff flows inside a real app (adapt, do not delete):
- The platform module must make `installContext()` report `standalone: true` (plus `app: '<platform>'`) when `BKNative` is present.
  Then `installOffer()`/`installButton()`/`installPanel()` return null (no "Get the app" sheet in the app), `announceApp()` posts
  `/api/app` on launch and foreground, and `takeRoom()` claims a room left by the phone's browser. This works for the native app as is:
  the handoff key is network + `iPhone 18_6` / `Android 14 Pixel 8` from the UA (`RoomHandoff.cs:53-56`), which the app's webview
  shares with Safari/Chrome on the same phone. It is the backup for room links that opened in a browser anyway (in-app browsers, typed
  links, taps on the same domain inside Safari, unverified App Links).
- Only on the live origin (`server()` already rejects elsewhere). Desktop: no handoff, harmless.
- The browser-side sheet's copy ("Open Billionaire Kart from your Home Screen", `install.js:249,258`) and its install steps will need an
  App Store / Play Store variant once listings exist. Out of scope now.
- `launchQueue` (`app.js:67-74`) does not exist in webviews; deep links come from the shell instead (section 5).

---

## 5. Deep links

### URL patterns to claim (all on the live host)
| Pattern | Meaning today |
|---|---|
| `/?room=XXXX` | room link (`app.js:97-102`, `online.js:103-106`) |
| `/s/<id>` | shared result; server redirects players to `/?c=<id>` (`Web/Shares.cs:114-160`) |
| `/?c=<id>` | challenge (`src/ui/challenge.js`) |
| `/t/<track>/` | track page, forwards to `/?track=<id>` (`t/*/index.html`) |
| `/` | the game |
Exclude: `/admin*`, `/api*`, `/ws`, `/healthz`, `/version.txt`, `/s/*.jpg`, static folders (`/assets/*`, `/src/*`, `/styles/*`, `/vendor/*`).

### iOS universal links
- Entitlement `com.apple.developer.associated-domains`: `applinks:billionaire-kart.okgodoit.com` (debug: `…?mode=developer`, which
  fetches from the server directly instead of Apple's CDN and needs the device's Associated Domains Development setting; still needs a
  public https host, so not testable against localhost).
- `/.well-known/apple-app-site-association` (no extension, JSON, HTTPS, no redirects; serve as `application/json`; Apple's CDN caches it):
```json
{ "applinks": { "details": [ { "appIDs": ["<TEAMID>.<bundle id>"], "components": [
  { "/": "/admin*", "exclude": true }, { "/": "/api/*", "exclude": true }, { "/": "/s/*.jpg", "exclude": true },
  { "/": "/assets/*", "exclude": true }, { "/": "/src/*", "exclude": true },
  { "/": "/s/*" }, { "/": "/t/*" }, { "/": "/", "?": { "room": "????" } }, { "/": "/", "?": { "c": "*" } }, { "/": "/" } ] } ] } }
```
  Components are matched in order, first match wins (inferred from Apple's format; verify), so excludes go first. The Team ID is in the
  owner's Apple account (not in the repo).
- Shell: `scene(_:continue:)` with `NSUserActivityTypeBrowsingWeb` (and `scene(_:willConnectTo:options:)` `userActivities` on cold start).

### Android App Links
- Manifest: `<intent-filter android:autoVerify="true">` VIEW/DEFAULT/BROWSABLE, `scheme https`, `host billionaire-kart.okgodoit.com`,
  paths `/`, `/s/`, `/t/` (`pathPrefix`). Query matching (`?room=`) only with API 35+ `<uri-relative-filter-group>` (inferred); claiming
  path `/` covers it anyway.
- `/.well-known/assetlinks.json`:
```json
[{ "relation": ["delegate_permission/common.handle_all_urls"],
   "target": { "namespace": "android_app", "package_name": "<package>",
               "sha256_cert_fingerprints": ["<debug keystore SHA-256>", "<Play App Signing SHA-256, later>"] } }]
```
  Research note: Play review failures trace to the upload key's fingerprint instead of Play App Signing's
  (`research_notes/…/android_and_google_play.md:21,77,84`). Local test: `adb shell pm verify-app-links --re-verify <pkg>`,
  `adb shell pm get-app-links <pkg>`, or force with `adb shell pm set-app-links --package <pkg> 2 all` (inferred commands; verify on API 36).

### Desktop
No https link handling. Optional later: `app.setAsDefaultProtocolClient('billionaire-kart')` for `billionaire-kart://room/XXXX`, Steam
lobby joins via Steamworks. Not needed for v1.

### Carrying the files in the deploy
- Add `.well-known/apple-app-site-association` and `.well-known/assetlinks.json` to the repo root and `'.well-known'` to `DIRS` in
  `tools/build-site.mjs:13`. CI rsync and `install.py` carry dotfiles unchanged. GitHub Pages (old address) gets a copy too; harmless.
- nginx (`ops/nginx/billionaire-kart.conf`), inside the 443 server, before `location /`:
```nginx
location = /.well-known/apple-app-site-association { default_type application/json; add_header Cache-Control "public, max-age=3600" always; try_files $uri =404; }
location = /.well-known/assetlinks.json { add_header Cache-Control "public, max-age=3600" always; try_files $uri =404; }
```
  (`.json` already maps to `application/json` through nginx's mime types; the AASA has no extension.) Applying it needs
  `ops/deploy.sh --setup` (README), a lead/owner step.
- Note: putting the AASA live affects only devices with an app whose entitlement names the domain, so it is safe to ship early.

### What the shell does with an incoming URL
1. Accept only `https://<live host>/…` (and the debug live origin). Anything else: ignore.
2. Cold start: use it as the initial live URL instead of `/` (the server redirects `/s/<id>`, the track page forwards). If the launch
   ends BUNDLED: the bundled copy opens normally; room/challenge links need the server, so the platform module shows the existing
   strings "Can’t reach the online server" / "Check your connection and try again." (`online.js:28`) instead of failing silently.
3. Warm, page is LIVE and has cap `open-url`: post `{t:'open', url}`; the platform module routes `?room=` → `app.openRoomLink(code)`,
   `?c=` and `/s/` and `/t/` → if `safe`, `location.assign(url)`; if mid-race, hold it and apply at the next `safe` moment (today
   `openRoomLink` drops a link mid-race, `app.js:97`, which is wrong for an app the OS just switched to).
4. Warm, page is BUNDLED: treat like a foreground trigger (probe, then load the URL live if reachable).
5. Page without `open-url` cap (older web, newer shell): navigate the webview to the URL when the shell's last `idle` said safe,
   else queue.

---

## 6. Local test recipe (one origin for simulator, emulator, desktop window, and a browser)

Port: use one in `SERVER_HOSTS` so the game shows Online with no code change. **5210** is listed and no tool listens on it
(`tools/tally-check.mjs:16` only uses the string). 5211 is `net-bot`'s default; 5212 is "a second local server". The lead must
assign the port (RULES); 5105 (the README default) does not show Online. Use `localhost`, not `127.0.0.1`, everywhere, so the
origin is the same string in every client.

```sh
W=/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps
S=/private/tmp/claude-501/s/885284667265/scratchpad/native
createdb billionaire_kart_native                                     # once; own DB, so net-bot's timer edits on _dev never collide
node $S/heavy.mjs "build server" -- dotnet build $W/server -v q -nologo
# run (background; it serves the worktree's files as the game, no service worker on localhost)
ASPNETCORE_ENVIRONMENT=Development \
ConnectionStrings__Kart="Host=localhost;Database=billionaire_kart_native" \
Kart__StaticRoot=$W Kart__KeyDirectory=$S/out/dev-keys Kart__AdminToken=dev \
dotnet $W/server/src/BillionaireKart.Server/bin/Debug/net10.0/BillionaireKart.Server.dll --urls http://localhost:5210
curl -s http://localhost:5210/healthz                                 # {"ok":true,...,"protocol":1,...}
```
Development migrates the DB on start (`Program.cs:99-103`), allows `http://localhost:*` origins, and sets `bk_player` without
`Secure` over http (`Players.cs:29`), so the Secure-cookie-on-http question never arises (WebKit and Chromium both just store a
non-Secure cookie). `Kart__KeyDirectory` keeps players across server restarts.

Clients (each its own cookie jar = its own player):
- iOS Simulator: shares the Mac's network, so `http://localhost:5210/` works. Debug Info.plist: `NSAppTransportSecurity` →
  `NSAllowsLocalNetworking = YES` (ATS). Debug shell setting `liveURL = http://localhost:5210/`.
- Android emulator: `adb reverse tcp:5210 tcp:5210`, then the WebView loads `http://localhost:5210/` (origin `http://localhost:5210`,
  in `SERVER_HOSTS` and allowed by the Development policy). Do NOT use `10.0.2.2:5210`: not in `SERVER_HOSTS` (no Online) and refused by
  `OriginPolicy` (403). Debug `res/xml/network_security_config.xml`:
  `<domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">localhost</domain></domain-config>`.
  Chromium treats `http://localhost` as a secure context.
- Electron: `loadURL('http://localhost:5210/')`; second instance with `--user-data-dir=$S/out/electron-2`.
- Plain browser: `http://localhost:5210/`.
- Race: one client Online → Friends → new room; others Join with the code (or the link `http://localhost:5210/?room=XXXX`); or all
  pick Find a race.
- Physical devices on the LAN: bind `--urls http://0.0.0.0:5210`, set `Kart__AllowedOrigins=http://<mac-ip>:5210`, and rely on the
  `liveOrigin` rule proposed in section 2 (otherwise `SERVER_HOSTS` hides Online).
- Fallback test: build the bundle with `node tools/build-site.mjs $S/out/site` (+ `version.txt`), stop the server (or set the debug
  live URL to a dead port), launch: the shell must reach BUNDLED within about 8 s, Online hidden, save shared. Restart the server,
  foreground the app: back to live only from the title/menus.
- Service worker on a local origin: `index.html` unregisters it on `localhost`, so SW behavior is only testable via a `*.localhost`
  name like `tools/sw-check.mjs` does (Chromium-based: Android WebView, Electron), and that host is not in `SERVER_HOSTS` (offline only).
- Slots: a three-way race (simulator + emulator + Electron) is three live game sessions; RULES allow two heavy jobs machine-wide and
  "never two of your own game sessions at once". The lead must schedule this explicitly (for example simulator vs browser tab, then
  emulator vs browser tab).
- Deep links locally: `xcrun simctl openurl <udid> "http://localhost:5210/?room=XXXX"` only reaches the app through a debug custom scheme
  or a debug hook; Android: `adb shell am start -a android.intent.action.VIEW -d "https://billionaire-kart.okgodoit.com/?room=XXXX" <pkg>`
  (explicit package bypasses verification) with the debug shell mapping the live host to the debug origin.

---

## Challenges to the working decisions

1. **Apple TV cannot use decision 3.** WebKit/`WKWebView` is not available to tvOS apps: Apple says WebKit is only on iOS, iPadOS
   and macOS (https://developer.apple.com/forums/thread/698287; also https://developer.apple.com/forums/thread/771256). There is no
   public web view on tvOS at all, so "thin WKWebView shell hosting the same web game" cannot ship on Apple TV. The only paths are a
   native renderer (a rewrite, against decision 1) or dropping Apple TV. (tvOS also has no guaranteed persistent local storage.)
2. **Live-first on iOS vs App Review 4.2 / 2.5.2 (moderate risk, not a reason to drop it).** The earlier research found rejections cluster
   on apps that load a remote site, and recommended loading from the bundle
   (`reports/…`, `research_notes/…/ios_wrapper_and_app_store_process.md:28,38,64`; `native_features_and_middle_paths.md:72`). Live-first
   with a bundled offline fallback answers the "browser error page when offline" tell, and native features help, but a reviewer
   could still see a web app updating itself. Keep a fallback plan ready: iOS **bundled-first for offline modes, live origin only when
   the player opens Online** (single-player then runs the app's bundled build until the next app update; cross-play unaffected because
   Online is always the live page). The save design above supports both without change.
3. **Service workers in WKWebView are not a supported feature** (Apple engineer, section 3). The design must not assume the live origin
   on iOS has an offline cache; the bundled copy is the only offline path there. (Not a contradiction of decision 2, but it removes a
   tempting shortcut.)

No evidence against decisions 4 and 5. Decision 2's "one save across both, native-backed" holds; it is needed even more because the
fallback must sit on a different origin (section 2).

## Open questions
- Which local port does the lead assign (5210 suggested; 5105 hides Online)?
- Should the app offer "bring my player from the browser" (rating/handle transfer)? Needs an additive server endpoint.
- Back-to-live trigger: is "Online button appears when the network returns, tap = switch" acceptable copy-wise, or should it switch
  silently at the next title screen only?
- Exact `idle`/`safe` set of screens (title + main menu only, or any non-race menu?).
- App IDs: Apple Team ID + bundle id, Android package name and the debug keystore SHA-256 for the association files.
- Should share/QR in the app use the canonical origin explicitly (`online.js:44` uses `location.origin`, correct on live, `localhost` in
  dev)? Fine as is for live-first.
- Ghost cloud sync: worth it, or main save only?

## Risks
- `installContext()` misdetects every webview as a phone browser → "Get the app" sheet inside the app (`install.js:124-162,273-282`).
  Must be handled in the first platform-module commit.
- Android: forgetting `domStorageEnabled` (null `localStorage` → save silently lost per launch), `setNetworkAvailable`, and
  `CookieManager.flush()`.
- WKWebView custom-scheme bundle: wrong MIME types break module loading; Range requests for audio if any media element streams.
- Version skew: the bundled build is older than live; it never talks to the server, so no protocol risk, but its save writes must stay
  readable by newer `cleanSave` (they are: the save format is append-only and defended field by field).
- Universal links depend on Apple's CDN fetching the AASA from production; a mistake there silently sends links to Safari (the handoff
  path is the backup).
- iOS live loads with no SW: on a slow but connected network the first boot can be long; the watchdog must not be so tight that it
  flips to bundled while a large first download is progressing (hence "silence", not "duration", like `BKBoot`).
- Cross-shell race testing exceeds the two-slot rule unless scheduled.
- Unverified items above marked "inferred": Android `domStorageEnabled` default, `setNetworkAvailable` effect, iCloud KVS limits, AASA
  first-match ordering, `pm set-app-links` syntax on API 36, whether custom-scheme pages count as app-bound.
