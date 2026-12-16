# 21 · Adversarial review of 20-architecture.md (lens: feasibility, completeness, simplicity)

Reviewer read: 20-architecture.md in full; notes 01, 02, 04, 06, 07 (risks/open questions, F12-F28 of 01); the code at
`/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps` (be27f63); server config; the feasibility report.
No file edited except this one. **[V]** = I opened the file / ran the command. **[I]** = inference to confirm.
Line numbers are at be27f63.

---------------------------------------------------------------------------------------------------------------------

## A. Seams the document names: do they exist, and is the change as small as claimed?

| Doc seam (4.3) | Code reality [V] | Verdict |
|---|---|---|
| `save.js cleanSave/cleanSettings :52-77` | `cleanSettings` is `:37-46`, `cleanSave` `:65-78`. `stats` keeps **only** `DEFAULTS.stats` keys (`:72`) | Exists; line drift. See B6 (stats.racers). |
| `save.js Save.constructor :85-88`, `write() :89`, `setGhost() :110` | `:84-88`, `:89`, `:110` | Exact. |
| `moved.js` expose `better, unpack` | IIFE; `better(a,b)` `:65-83` mutates `a`, merges only `best`, `trophies`, `stats` numeric (`pos()`), ignores every other section | Exists; but see B6/B7 (merge drops new data; in-memory issue). |
| `index.html` BKBoot step/fail | `BKBoot` `:79-122`; `fail()` takes no reason; module `onerror` `:124`; `main.js:19` window error → `fail()` | Small change; but timing is wrong for the 5 s rule (B3). |
| `index.html` SW block | `:126-135`, `local` list | Exact, trivial. |
| `main.js :58` "bare ?track=" | `:58` tests `track || auto || r || fly`; three `boot.done()` calls (`:57, :88, :94`) | "bare" undefined (C1). `P.ready()` beside `BKBoot.done()` needs 3 edits; put it inside `BKBoot.done()` instead (1 edit). |
| `tally.js :43-44, describe() :47-61` | `describe()` `:47-61` uses `matchMedia(pointer: coarse)` `:51,57` | Exact. |
| `install.js installContext() :126` etc. | `installContext` ~`:126-145`, `announceApp :74`, `takeRoom :93` | Exact. |
| `app.js _describeVisit :83-93` | `:83-93` | Exact. |
| `app.js fullscreen() :225-230`, `onMenu 'fullscreen' :122` | `:225-230`, `:122` | Exact. |
| `app.js _lockLandscape :244` | `:244` | Exact. |
| `app.js _wake :303-305` | `:303-305`; `_wake(false)` already in `backToRacers :434`, `quitToMenu :436`, missing in `backToTracks :435` | Exact. |
| `app.js checkOnline :337-361`, `goOnline :362` | `:337-363`, `:364-369` | Exists, **but the proposed change breaks Share** (B1). |
| `app.js openRoomLink :95-102` | `:97-102`; mid-race drops (`:98`) | Exact. |
| `app.js _finishRace :448`, `gpNext :500` | `:447`, `:499` | Exact. |
| `input.js rumble() :334-350` | `:334-350`; ids `[0..3]` for `'any'` (`:337`) | Exact; per-index routing fits `padRumble(index, id,…)`. |
| `session.js _onEvent :152-210` | `:152-212`; tally guard is `:112` (doc says `:107`, which is `setGhost`) | Exact; one wrong ref. |
| `touch.js buzz :14, isTouchDevice :159, handheldWord :158` | `:14`, `:159` | Exact. |
| `menus.js title :213-227`, `s_main row :257`, `s_options :601-646`, share `:183-207`, Share track `:447-458` | all [V] | Exact. |
| `online.js` share `:618-625`, QR `:627-641`, scan `:86-89, :493-540`, name `:566-580`, Rich List `:863-895` | all [V] | Exact. |

## B. Defects in the design (evidence + fix)

**B1 (major) — Bundled `checkOnline()` answering `'ok'` breaks sharing.** `menus.js:186` sets
`base = onlineState === 'ok'||'old' ? location.origin : null`; `share.js:194` makes `url = base + '/s/' + id` and
`share.js:204,211` POST `/api/session` and `/api/shares` relative to the page. On `bkapp://game` /
`https://appassets.androidplatform.net` with `P.liveAvailable` true, the player shares `bkapp://game/s/<id>` and the
upload 404s. Fix: leave `onlineState` meaning "this origin's server answers" (bundled stays `'down'`); add a separate
flag `A.liveReachable` read only by `drawOnline` (`menus.js:272-276`) and `goOnline`.

**B2 (major) — `assets/bliss.jpg` would ship inside every app.** `tools/build-site.mjs:13-19` copies the working tree
(`cp` of `assets/`), not git content. `assets/bliss.jpg` exists in the main checkout (`ls -la` [V], `!!` in
`git status --ignored`). RULES forbid any copy of it; production avoids it only because `ops/deploy.sh:52` runs
`git archive` first. Fix: `--stamp` mode copies from `git archive HEAD` (as deploy does) or build-site filters by
`git ls-files`; at minimum exclude `assets/bliss.jpg`. Also makes the stamped SHA honest (today a dirty tree gets
HEAD's SHA).

**B3 (major) — "no `app.boot` within 5 s of commit → BUNDLED" fires on slow but working networks.** The doc posts
`app.boot` from the BKBoot inline script, which sits after `src/moved.js` (`index.html:13`), six stylesheets
(`:30-35`) and the blocking `offline-shell.js` (`:73`). Inline scripts wait for pending stylesheets, so on a slow
cellular link step 1 can arrive > 5 s after commit and a working live site is thrown away for the launch (no Online).
Note 02 Risks warned "silence, not duration". Fix: first element of `<head>`: a 1-line inline script that posts
`app.boot {step:0}`; keep the 5 s rule against that. Drop 4e's 45 s **duration** cap (BKBoot's 20 s silence rule
already sends `app.bootFailed`), or make it 90 s.

**B4 (major) — work-package file ownership collides.** (a) `offline-shell.js` is owned by W2, but W3 (`links.js`),
W5 (`haptics.js`), W6 (`services.js`, `achievements.js`, `content/achievements.js`) add static imports that must be
listed there (RULES; `tools/sw-check.mjs`), and W3‖W5 run in parallel. (b) W5 needs `this.haptics = new Haptics(...)`
in `App` and `settings.rumble` in `applySettings`, but `app.js` belongs to W3 while W5 runs. (c) `app.state` (W6) is
needed by A1/D1/E1 ("back to live only on title/main"), by A3 (access point) and implicitly by Android Back; and
`P.backHandling()` has no call site in 4.3 at all. The natural hook is `Menus._doMount` (`menus.js:112`, already
calls `track('screen')`), owned by W4. Fix: W2 creates every `src/platform/*.js` and `src/content/achievements.js` as
stubs with web defaults, registers all in `offline-shell.js`, adds `app.haptics`/`app.services` instances, and emits a
minimal `app.state {screen}` + `setBackHandling` from `_doMount` and race start/end. Later packages fill bodies only.

**B5 (major) — insets seam missing.** Cap `insets` / event `screen.insets` is specified (3.6.8) but 4.3 has no
consumer. Code: `styles/main.css:13-16` `--safe-t/r/b/l = env(...)`; `hud.js:28-31` re-sets per pane with `''`
to inherit. Fix (W2 or W3, ~5 lines): on `P.on('insets')` set `--safe-*` inline on `document.documentElement`.

**B6 (major) — W6 recreates the version-skew hole D2g exists to close.** W6 adds `stats.racers` (a list). W1's
passthrough covers unknown *top-level* sections and settings only; `cleanSave` rebuilds `stats` from
`DEFAULTS.stats` keys with `count()` (`save.js:72`), so any pre-W6 bundled copy deletes `stats.racers` on its
first write, and `better()` (`moved.js:80`) skips non-numbers. Fix: store it as a new top-level section
(`racersUsed: {id: 1}`), or make W1 also pass unknown `stats` keys through. Same for `achievements`: add a union of
`achievements` to `better()` in W6 (today the merge keeps only the newer side's set, losing `src:'race'` unlocks
earned on the other origin).

**B7 (major) — `#moved=` merge after the title loses the import.** `routeLink` merges into localStorage while `App`
already holds `save.data` (`app.js:31`); the next `save.write()` (`save.js:89`) writes the old in-memory object over
the merge. `moved.js` already does this import correctly *before* `Save` reads (`index.html:13`, `moved.js:38-58`).
Fix: for `moved` links the shell loads `<origin>/#moved=<packed>` (cold and warm) and lets `moved.js` do it; reconcile
then mirrors the result. Delete the `moved` branch from `routeLink`/`parseGameLink`.

**B8 (major, [I]) — `motionGranted` removing the first-tap re-ask may switch flick-to-trick off for good on iOS.**
`app.js:182-189` asks without a gesture at boot, then again on the first tap. In WebKit `requestPermission()` without
user activation rejects before the UI delegate is consulted [I, WebKit `DeviceOrientationAndMotionAccessController`],
and the delegate grant is cached per data-store session, not across launches [I]. Fix: keep today's first-tap ask
(silent with the delegate grant); use `motionGranted` only to skip the flick card's permission wording. Verify in
the simulator first (A1).

**B9 (major, [I]) — Android: controller B becomes system Back.** Android's generic key layout gives
`KEYCODE_BUTTON_B` a `fallback BACK` when the view does not consume it; with `OnBackPressedCallback` enabled the page
gets `app.back` *and* the Gamepad API's own brake=back (`input.js` pad menu mapping): double back in menus. Fix: in
`MainActivity.dispatchKeyEvent`, events from `SOURCE_GAMEPAD|SOURCE_JOYSTICK` go to the WebView and return true; or
ignore `KeyEvent.FLAG_FALLBACK` backs. Test in D1 with an emulated pad (`adb shell input keyevent --source gamepad`).

**B10 (major) — store-content risk is missing from the whole document.** The feasibility report
(`reports/Native app and Steam port feasibility.md:64-87`) rates first Apple submission 60-85% likely rejected on
5.2.1/4.1(c) (real logo pins), 5.2.5 (Apple Park, Tim Cook), 1.1.1; it is larger than the 2.5.2/4.2 risk the doc
analyses. Live-first also removes the report's mitigation "per-store content variant", and 3.3 rule 4 forbids
branching on `platform`/`store`. Fix: add to Risks and Open questions ("logo pins and Apple content decided before
first submission"); if a store variant is wanted, reserve a capability (e.g. `content.storeSafe`) now so the web may
branch on it.

**B11 (major) — nothing prepares the store prerequisites a player-facing app needs.** Both stores need a privacy
policy URL (note 06 §6, App Store Connect) and a support URL; Apple 5.1.1(v) needs account deletion "if your app
supports account creation" (guest handles appear publicly on the Rich List). No package owns a privacy page on the
site or a "delete my online data" control. Fix: add package L1 (web/legal page + server delete route; owner approves
text), or record it as an owner decision.

**B12 (minor) — TV remote Enter joins a phantom keyboard player.** `keyboard.js:8` puts Enter in `kb2`; on the
players/join screen `input.js:148` `onJoinKey` joins "Keyboard P2" when a TV remote's centre press arrives (note 01
F24). Fix: when `device.js hasKeyboard()` is false, keyboard devices only drive menus, never join.

**B13 (minor, [I]) — TV/remote keys may have empty `e.code`.** `input.js:108,131-149` maps by `e.code` only.
Chromium derives `code` from the scan code; IR/CEC remotes can deliver scan code 0 → `code === ''` and the menus do
nothing. Fix: `input.js` falls back to `e.key` for arrows/Enter/Escape when `e.code` is empty (harmless on the web).
Check on the TV emulator and a real remote.

**B14 (minor) — native splash hides the web's own loading screen.** 5.2 step 4 keeps the native splash until
`app.ready` (up to the hard cap). The web boot screen (`index.html:64-72`) shows progress lights, the faces, and
"The game didn't load." Fix: remove the native splash at first paint/commit; both are `#0b1026`.

**B15 (minor) — "Play on TV" button in the main menu small row.** `menus.js:262-266`: in short landscape (a phone on
its side, which is exactly when it is plugged into a TV) the row has no spare width, so the Install button is already
moved to Options. Fix: put "Play on TV" as an Options row or a title-screen chip, or replace the Records slot only when
`externalDisplay` is live.

**B16 (minor) — "Pause in portrait when touch and no orientation cap"** hides the row on iPad, which announces
`orientation` but can only request a lock (3.6.8). Fix: hide only when the shell can really hold landscape
(new cap string `orientation.lock`, or `form === 'phone'`).

**B17 (minor) — line refs wrong**: tally guard is `session.js:112`; `cleanSave` `:65-78`.

## C. Places a builder would have to guess

1. `main.js` "bare `?track=`" when native: E2's smoke query is `track=…&r=elon&auto=1&intro=0&seed=4`. Since shells
   always load `/` (5.6), the guard is only reachable by the page's own `/t/<id>/` forwarders. Say exactly: ignore
   `?track=` unless `auto=1` (smoke) — or cut the guard.
2. Who calls `P.backHandling()` and `P.state()` (no rows in 4.3) — see B4.
3. Who constructs `Haptics` / `Services` on `App` — see B4.
4. "Display" as a `cycle()` row: `cycle()` (`menus.js:610-615`) is bound to `S[key]` and writes the save; a display id
   is not a setting. Needs a custom row (or cut, D2).
5. How `probe.html` is opened in a shell, and how it survives the load watchdog (no `app.boot`/`app.ready` → BUNDLED
   after 5 s). Add a debug-only `-BKStartPath`/`BK_START_PATH` that also disables the watchdog.
6. `P.liveAvailable` initial value on a bundled page (event is "on change" only). Put `liveAvailable` in `BKShell`.
7. `app.hello.web` on bundled reads `bundle.json` — async fetch vs "posts on import". Say: send `web:""` and don't
   wait, or inline the SHA into `BKShell.bundledBuild` (already there) and drop the field.
8. `clean_audit`: `stats.hitsTaken === 0` — save stats or `kart.stats` (`app.js:461` sums kart stats into save)?
9. `app.pause` reasons → which ones pause a race (all? `inactive` too?).
10. Page-initiated reloads (`conn.js:112`, `online.js:204`, `app.js:365`, `index.html:71`, `/t/*` forwarders,
    `moved.js:30`) reuse the iOS user script / Android document-start script built at the last shell-started load, so
    `BKShell.save` is stale. Benign (merge is monotonic, nothing ever deletes a key) but say so, and drop
    `store.remove` (no caller) so it stays benign.
11. Electron `form: 'handheld'` from env `SteamDeck=1` only [I]: not set outside Steam. Add DMI fallback
    (`/sys/devices/virtual/dmi/id/board_vendor` = `Valve`).
12. iOS Xcode pre-build script runs `node` with Xcode's minimal PATH (`/usr/bin:/bin:/usr/sbin:/sbin`); Homebrew node
    is `/opt/homebrew/bin/node`. Script must `export PATH="/opt/homebrew/bin:$PATH"`. Same for Gradle launched from
    Android Studio.
13. `npm install` in `apps/desktop` downloads the Electron binary from GitHub releases — say it is allowed, and that
    `node_modules` there is not the linked root one.

## D. Seams from the requested grep that the document missed or under-specifies

| Grep hit [V] | In doc? | Note |
|---|---|---|
| `requestFullscreen` `app.js:227`; `document.fullscreenEnabled` `menus.js:640`; `fullscreenchange` `menus.js:626` | yes | Electron honours the Fullscreen API already; only the F11-started-natively case needs `window` (see D1). |
| `navigator.share` `menus.js:451`, `share.js:226-238`, `online.js:619` | yes | |
| `serviceWorker` `index.html:127-134`, `app.js:365`, `online.js:205` | partly | reload paths: C10. |
| `navigator.vibrate` `touch.js:14`, `input.js:349` | yes | |
| `vibrationActuator` `input.js:339` | yes | |
| `wakeLock` `app.js:304` | yes | |
| `getUserMedia` `online.js:87,521`; `enumerateDevices` `:89` | yes | |
| `DeviceMotionEvent/DeviceOrientationEvent` `input.js:355-383` | yes | B8. |
| `location.reload` `index.html:71`, `conn.js:112`, `online.js:204`, `app.js:365`; `location.replace` `moved.js:30`, `t/*/index.html:24` | **no** (only in note 01 F18) | C10. |
| `standalone`/`display-mode` `install.js:124-125` | yes | |
| `localStorage` `install.js:41-84` (`STORE_KEY`, `ROOM_KEY`, `APP_KEY`), `tally.js:43-73` (queued events), `sessionStorage install.js:276` | **no** | Not mirrored, correctly (per origin). Say so; tally's queue on bundled never sends (host check `tally.js:64`). |
| `matchMedia('(pointer: coarse)')` direct: `menus.js:213,309,615,869`, `online.js:88`, `gfx.js:21`, `trackmesh.js:168`, `bliss-hills.js:228` | partly (title, options, howto) | `menus.js:309` (players `touchOnly`) and `online.js:88` (camera guess) not listed. On Android TV pointer is `none`, so these read "not touch" — fine; on Steam Deck in game mode check `coarse`. |
| `window.open`, `alert(`, `confirm(`, `prompt(` | none in `src/` | `P.openExternal` has no caller in the game today; it is for future links. Cut or keep as one line. |
| `<a download>` `share.js:243` | yes | Electron's default `will-download` already shows a save dialog [I]; desktop `saveImage` unnecessary. |

## E. Can every menu be driven by a pad or TV remote?

Spatial focus over `[data-f]` (`menus.js:151-176`), pads and keys both feed `Menus.handle` [V]. Code entry is an
on-screen letter grid (`online.js:489-491`) [V]. Unreachable today: Rich List rows, Records table, How to play text,
long results tables (no `scrollBy` anywhere) — the doc's W4 gamepad-scrolling fix covers these. Not covered by the
doc: B12 (remote Enter joins), B13 (`e.code`), name `<input>` on TV (focus by D-pad may pop the IME on every pass;
`online.js:568`) — fix: on `form==='tv'` make the name row a button that focuses the input only on confirm. Title
Back on Android goes home (doc), good.

## F. Bridge commands vs named APIs (spot checks)

- iOS `requestDeviceOrientationAndMotionPermissionFor` / `requestMediaCapturePermissionFor`: WKUIDelegate, iOS 15+ [V
  note 04 header ref]. Behaviour w.r.t. gestures: B8.
- iOS `callAsyncJavaScript(_:arguments:in:in:)`, `WKScriptMessageHandlerWithReply`: iOS 14+. Notices must still call
  the reply handler (`replyHandler(nil, nil)`), or WebKit logs and the page promise never settles.
- iOS 27 `registerSceneAccessory(.externalNonInteractive…)`: cited from SDK [V note 05:37]. Gamepad input to a web view
  in a non-key window is the unproven part (doc says probe first) — if it fails, Play on TV has no input at all (touch
  is on the phone). The fallback `padInput` is reserved but unbudgeted.
- Android `addDocumentStartJavaScript`/`addWebMessageListener` (androidx.webkit 1.18): fine. `WebViewAssetLoader`
  `PathHandler` at `/`: allowed.
- Electron `registerSchemesAsPrivileged` names `codeCache`, `stream`: exist (Electron ≥22) [I]. Permission
  `clipboard-sanitized-write`: exists [I].
- `clipboard` cap on Android/desktop: `navigator.clipboard.writeText` works in Electron with the permission handler and
  in Android WebView for a focused secure page [I]. Verify in D1/E1; cut the cap if it works.

## G. Over-built for one owner (cut list)

1. `displays` cap, `window.displays`, `window.useDisplay`, the Display row (who uses it: a player can move the window
   before F11). Keep `window.get/setMode/changed` only.
2. `padLights` (cosmetic; 3.6.11, A2, D3).
3. `app.state` lap/rank fields, the 3 s throttle and the 7.3 status-text table: only Steam Rich Presence (prepared, no
   account) consumes them. v1: `{screen, mode, room.joinable, room.code}`.
4. `nav.useBundled` (duplicates `app.bootFailed`), `store.get` ("rarely needed"), `store.remove` (no caller).
5. `app.boot` per step (only the first message is used by the watchdog).
6. Desktop `saveImage`, and `clipboard` everywhere unless E1/D1 show `navigator.clipboard` fails.
7. Electron "GPU process gone twice → relaunch with SwiftShader".
8. Android `play`/`plain` flavours before any store account exists: one flavour now, split when P2 starts.
9. Reserved-names list 3.6.15 (documentation only; harmless, but every name there is a promise).
10. W6 race-event achievements (`src:'race'`, per-race counters in `_onEvent`): v1 could ship only `src:'save'` ones
    (retroactive, no session hook, no new stats); the content table stays.
11. Possibly the tvOS probe (A5): a personal sideload build is not what "Apple TV" means to the owner; keep only if
    cheap.

## H. Work packages: independence, order, verifiability

- Independence broken by shared files: B4.
- Start of the critical path is serial: W1 → W2 → (A1, D1, E1, W3, W5). Shells can start their native halves
  (scheme handler, probe, load controller, store) from the contract alone; say so explicitly so A1/D1/E1 do not wait.
- W4 is not "one sitting" (menus, online, share, styles, scrolling, 3 new rows, TV hiding, cursor, Play on TV button,
  screenshot matrix at 3 widths × with/without shell). Split: W4a pad scrolling + device words (pure web win, ships
  first), W4b app-only rows/buttons.
- Not verifiable on this Mac: Windows and Linux Electron builds can be packaged but not run (smoke only in C1, which
  runs only after the lead pushes); Game Center sign-in (RULES forbid agent sign-in); haptics, rumble, Deck input,
  real TV remote. The doc's "Now" tier hides the first item; mark W/L as Now·CI.
- `npm run test:race` gains `platform-check` (W2 edits `package.json`): RULES say test:race "passes unchanged"; adding a
  check changes the script. Put platform-check in `npm test` or state the lead accepts it.

## I. Test recipe (section 11) checked against the server

- `dotnet build $W/server` builds `BillionaireKart.slnx` (tests too) [V layout]; dll path
  `server/src/BillionaireKart.Server/bin/Debug/net10.0/BillionaireKart.Server.dll` matches `net10.0` [V csproj].
- `dotnet <dll>` makes the **current directory** the content root (no `appsettings.Development.json`, no admin
  `wwwroot`). Works for the game because every setting comes from env and `Kart__StaticRoot` is absolute
  (`Program.cs:126-136`), but say `--contentRoot $W/server/src/BillionaireKart.Server` to avoid surprises.
- `Kart__KeyDirectory` is optional outside Production (`Program.cs:24-26`); harmless. `Kart__AdminToken=dev` enables
  `/admin` (fine locally).
- Origins: Development allows `http://localhost|127.0.0.1` any port (`Players.cs:58-60`) [V]; cookie non-Secure on
  http in Development (`Players.cs:29`) [V]. So iOS sim, Android via `adb reverse`, Electron, browser all work as
  written. `10.0.2.2` correctly refused.
- `/version.txt` from `$W` and `/healthz` [V `Program.cs:144`]. Probe regex matches a full SHA.
- Postgres is up on `/tmp:5432` [V `pg_isready`]; `createdb` on PATH [V].
- **Port 5211 collides**: `tools/net-bot.mjs:27` defaults to 5211 and other sessions run it (`tally.js:13` comment:
  "5212: a second local server while another session's test holds 5211"). Assign 5210 and 5212 to this effort, or
  check `lsof -iTCP:5211` first.
- `.well-known` would not be served by the dev server (PhysicalFileProvider excludes dot-prefixed paths by default)
  [I]; irrelevant locally, note it so nobody debugs it.
- probe.html: C5.

## J. Challenges to the working decisions (beyond the doc's own)

1. Decision 2 (live-first) on iOS also forfeits the feasibility report's cheapest mitigation for its largest risk (a
   store-safe content variant), unless a content capability is added (B10). The report itself (line 60) concluded
   Apple "rule[s] out an app that loads the live website"; the doc's D2e switch is the right hedge — consider making
   bundled-first the **default** for the first iOS submission and live-first a later update once approved.
2. Decision 5 (all app features through the bridge): fullscreen on Electron does not need the bridge (Fullscreen API
   works); `window` survives only for the natively-started fullscreen case.

## Open questions

1. Is the owner willing to change logo pins / Apple content before the first iOS submission (B10)?
2. Privacy policy, support URL, and "delete my online data": who writes them, where do they live (B11)?
3. Port plan: 5210 + 5212 for native work? (I)
4. Accept `platform-check` inside `npm run test:race`? (H)
5. Keep A5 (tvOS sideload probe)?

## Risks

- B3/B9/B13 are the ones most likely to surface only on real networks/hardware: slow-link false fallback, double Back
  from pads on Android, dead remote keys on some TVs.
- B8 could silently disable flick-to-trick on every iOS app launch after the first.
- B2 is a rule breach that would distribute the owner's private photo in every app build.
- Parallel W3/W5/W6 without B4's stub step will produce merge conflicts in `offline-shell.js` and `app.js`.
