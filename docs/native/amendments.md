# Amendments after the foundation wave

Written by the lead on 14 December 2026, after packages W1, S1, W2, A1, D1, and E1 merged. Where this file differs
from `architecture.md` or `lead-decisions.md`, this file wins. Every later package reads it.

## State of the branch

`claude/native-apps` holds: the save passthrough (W1), the stamped bundle and association file (S1), the web platform
core under `src/platform/` with the probe page `apps/shared/probe.html` and `tools/platform-check.mjs` (W2), and the
cores of the three shells under `apps/apple/`, `apps/android/`, and `apps/desktop/`. `main` was merged in after that
(the analytics work of 14 December). Each shell boots the real game live and bundled, keeps one save across both
copies, passes the probe page, and reaches an online lobby against the local server.

Not built yet, and stubbed on the web side: `src/platform/links.js`, `haptics.js`, `services.js`, `achievements.js`,
`src/content/achievements.js`, `src/ui/bring.js`, and `importMoved` in `store.js`.

## Contract changes (section 3 and 5)

1. **`store.set` for a key the app does not hold (3.6.1).** The app writes it whatever `base` says. Nothing can be
   lost, and a refusal could not be reported: there is no stored value to send back. iOS and desktop already do this.
   Android follows the old wording and changes back, with a unit test.
2. **A link that arrives while the bundled copy is showing (5.2).** For a room link (`?room=`) or a `?go=online` link,
   when the page's last reported screen is `title` or `main` (or it has reported none): the app checks the live origin
   first. If it answers, the app loads the live copy with the link as `launchUrl`. If not, the bundled page gets
   `link.open` as before. Never during a race or on any other screen. iOS does this; Android and desktop match it.
3. **A live load that fails after the check passed (5.2).** The app sets `liveAvailable` false and tells the page, then
   checks again after 1, 5, and 15 minutes; the count resets on `app.ready` from a live page. All three shells.
4. **Crash recovery has an end (5.2).** At most three reloads a minute, then the bundled copy once, then no more
   reloads until the app returns to the foreground or is relaunched. All three shells.
5. **Message sizes (3.2).** Limits are per command. `share.open` and `media.saveImage` may carry up to 4 MB. A request
   over its limit that has an `id` is answered `invalid`; it is never dropped in silence. All three shells.
6. **User-agent token (4.5).** Exactly ` BillionaireKart/<shellVersion> (<os>; <form>)` on every shell.
7. **`P.state` is called every frame during a race.** It must return before any `JSON.stringify` when it is handed the
   same object as last time. W3 adds that fast path.
8. **`P.share` and `P.saveImage`.** The game's Share buttons each keep their own browser path, unchanged. They call
   `P.share` only when `P.has('share')`, and `P.saveImage` only when `P.has('saveImage')`.
9. **Desktop pictures.** The desktop app saves a downloaded picture straight to the Downloads folder with a free file
   name and no dialog, so "Picture saved" is true. Desktop does not offer the `saveImage` capability.
10. **The link handler is registered early.** The page starts listening for `link.open` before `app.hello` is
    answered, so a link that arrives during boot is not lost (W3).

## Rules for data in the save (4.3), for W5 and W6

- A new setting is a plain value (boolean, number, or a string of 200 characters or fewer) with a default in
  `DEFAULTS.settings`. An older copy keeps unknown settings only when they are plain values.
- Anything a player must never lose (an unlocked achievement, a per-racer count) is a positive number under a new
  key in `stats`. Those survive every copy of the game and the merge.
- A field added inside one best time or one trophy is not durable: an older copy that sets a new record drops it.
- Sizes are characters of JSON. All unknown data in one save shares 256 K. Names in `RETIRED` are never reused.

## Findings to fix in later packages

- **TV:** the title says "TAP TO START" and D-pad Center does not start the game. W5 owns the keys, W4a the words.
- **iPad, portrait:** the friends-room screen looks left-aligned. W4a looks at it.
- **Android:** the "Update needed" screen's three strings are DRAFT for the owner.
- **Admin analytics:** `main` now classes every installed visit as arriving by "The installed game". App visits fall
  in the same class, and the "Installed" and "App" cuts tell them apart. No change needed.

## Working conditions

- Xcode has no signed-in Apple account on this Mac. Signed device builds fail until the owner signs in. Simulator
  builds and unsigned Release builds work.
- The owner is away, so no access dialog gets answered. Agents drive simulators with `simctl` and debug hooks, Android
  with `adb` and the devtools socket, and the desktop app over CDP.
- Commit trailers name the model that did the work.
- The shared local server on port 5210 serves this worktree. Builders run their own on 5212 when they need to stop
  and start one.

---------------------------------------------------------------------------------------------------------------------

# Amendments after the features wave

Written by the lead on 15 December 2026, after packages W3, W4a, W4b, W5, W6, A2, A3, A4, D2, D3, E2, and C1 merged
and `main` was merged in again. This part wins over everything above it.

## State of the branch

Every package of section 12 that this build keeps is merged. The stubs named in the first part are real files now.
Xcode is signed in to the owner's team, so signed device builds work for the lead. A signed Release build has run
`codesign --verify` clean and is installed on the owner's iPhone.

## Contract changes

11. **`nav.goLive` can carry a link (3.6.2, 5.2).** `nav.goLive {then, url?}`. `url` is a game link the page was
    handed (`link.open` or `launchUrl`) and could not follow on the bundled copy. A shell that understands it announces
    the capability `liveLink`. The shell checks `url` exactly as it checks a link from outside (live origin or the
    production origin, a path the game knows), checks the live origin, and loads the live copy with `url` as
    `launchUrl`. If the live origin does not answer, it sends `app.liveAvailable {available:false}` as today. The same
    guard as before applies: only from a bundled page whose last reported screen is `title` or `main`. The page
    (`src/platform/links.js`) uses it for a room or challenge link when `P.mode === 'bundled'`, `P.liveAvailable`, and
    `P.has('liveLink')`: it returns to the main menu first, then sends the notice. Without the capability, or with the
    live origin down, the page shows the existing "Can't reach the online server" screen.
12. **Haptics (3.6.10, 6.2).** `haptic.play` takes an optional `hard: true` (a wall hit). The page sends
    `haptic.stop {}` on pause, blur, `pagehide`, hidden, and quit.
13. **`padRumble` is announced whenever the shell can drive a pad's motors,** whether or not a pad is connected. The
    page decides from the connected pads. iOS and Android do this.
14. **`display.changed` carries `using`** (`'device'` or `'external'`), and the page keeps it as `P.display.using`.
    "Play on TV" is offered only while `using` is `'device'`. Since 22 December 2026 it also says how the TV is connected, how a
    move went, and why the game came back (`link`, `by`, `ms`, `why`, `steps`), on iOS and Android
    ([3.6.14](architecture.md#3614-externaldisplay--play-on-tv-ios-android)). Fixed codes and numbers for the statistics, never a name.
15. **Achievements and boards (7.1, 7.2).** The table has 32 rows (1,000 points). Every app records unlocks and racer
    counts in the save (`stats['ach:<id>']`, `stats['racer:<id>']`); only sending needs `services`, its sub-capability,
    and a signed-in player. When the app reports a sign-out the page forgets what it has sent, so the next player gets
    everything the save holds. The page sends Time Trial times in milliseconds; the iOS app converts to hundredths.
    `apps/apple/scripts/gamekit.mjs --check` runs before every iOS build and in the Apps workflow.
16. **Android links (5.6).** A link opens once: only on a new launch, never from Recents or a restored activity.
    `launchUrl` leaves the snapshot as soon as `app.ready` arrives. `share.open` answers `shared` when the player picks
    a target. Known gap: the App Link filter also claims `/s/<id>.jpg`.
17. **Play on TV on iOS (9.2).** On iOS 27 the scene accessory stays off until the player requests a transfer, so
    mirroring keeps working. Unplugging sends `app.pause {reason:'overlay'}`, then `app.resume` only when the phone's
    scene is in the foreground. The additive `display.controller` capability enables separate handset controls.
    [Section 3.6.14](architecture.md#3614-externaldisplay--play-on-tv-ios-android) describes the events and notices.
18. **Desktop.** `window.changed` follows every `app.hello`. The smoke test is a command-line switch with a JSON
    result.

## Lead decisions for the last wave

- **Game Center sign-in sheet:** presented on the title or the main menu, never anywhere else.
- **Apple TV:** the probe passed. A sideload-only tvOS app is built under `apps/apple/TV/` (package T1). It is never
  archived, uploaded, or added to a CI upload lane.
- **TV remote alone:** menus work with a remote; racing with a remote alone is not designed in this build. The race
  hint on a TV names the controller, never keyboard keys.
- **Steam Deck text entry** stays as the game's own name field until Steam exists (no `textInput` capability yet).

## Known items for the last wave

- Web: no touch overlay while `P.display.using` is `'external'`; the pause card says "phone" on tablets; the race
  hint on a TV shows key names.
- iOS and Android have not been run end to end with the web code of W3, W4b, and W6 (links, Back, pause, share, save
  picture, Vibration row, achievements).
- Nothing in `.github/workflows/apps.yml` has run on GitHub yet. Windows and Linux packages have never been started.

---------------------------------------------------------------------------------------------------------------------

# After the review wave

Written on 15 December 2026, after the review fixes (web, Apple, Android, desktop, and CI) and the Apple TV app (T1) merged.
It lists where the merged code differs from `architecture.md`, `lead-decisions.md`, and the two parts above. This part wins.
How to build, run, and release is in `docs/native-apps.md` (package X1).

## File names

- `lead-decisions.md` and some code comments call the specification `20-architecture.md`, and `lead-decisions.md` calls
  itself "22". The files are `architecture.md` and `lead-decisions.md`. Notes 01 to 10 and the two `21-review-*` files are
  in `research/`.

## In the architecture, but not in the code

- **Cut by the lead:** the Content-Security-Policy (3.4 last bullet, 5.8, and its rows in 8, 12, and 13), `app-version.json`
  and the update notice (2, 8, 10.3, 12, 13, open question 15), the privacy page and the delete control (D7, package L1),
  and the Steam, Play Games, and iCloud packages. So `apps/desktop/update.js`, `apps/desktop/steam.js`, and
  `privacy/index.html` do not exist.
- **`apps/apple/TVProbe/`** (2, 9.3, 12) is `apps/apple/TV/`. The sideload app that section 8 marks "Later" is built.
- **`apps/shared/icon-1024.png`** (2) does not exist. Every icon is made from the 512-pixel web icon.
- **The desktop bundled copy** (2) is made by `apps/desktop/build-game.mjs`, which `scripts/package.mjs` calls. The package
  script stops at the folder; the Apps workflow makes the archive.
- **Edit menu** (10.3). Native text editing commands are available on desktop. See amendment 63.
- **`BK_SMOKE` and `BK_SMOKE_QUERY`** (10.3): the self-test is `--smoke[=<absolute path>.json]` and `--smoke-timeout=<s>`. It
  boots to the title and does not run a race. `BK_SOFTWARE_GL=1` is as written.
- **Desktop save dialog** (3.6.5): replaced by amendment 9. The app saves only a JPEG or PNG the game made itself, up to
  20 MB, at most one every 2 seconds.
- **Reached by nothing yet:** the page can send `ui.textInput`, but no shell offers `textInput`. `services.show` has no
  button in the game. iOS and Android announce `motionGranted`, and the page does not read it.

## Contract, as merged

19. **Amendment 11 is built on both sides.** iOS, Android, and desktop announce `liveLink` and accept `url` in `nav.goLive`.
    The Apple TV app does not: it takes no links.
20. **The menu rule is checked again after the live check, except in one place.** iOS and desktop check that the page is on
    `title` or `main` both before the live check and when it answers. Android does so for links from outside, but not for
    `nav.goLive`. There, a player who starts a race within the 3 seconds the check may take can lose it to the live load.
21. **`platform` and `os` may be `tvos`** (3.1), with `form: 'tv'`, from the Apple TV app. Its insets are 60 points top and
    bottom and 80 at the sides. Android TV keeps 27 and 48. The admin's analytics have no label for `tvos`.
22. Settled: see 28.
23. Settled: see 28.
24. **The live check on iOS and Android refuses redirects.** Desktop follows them.
25. **`keepAwake` on desktop** is announced and uses `powerSaveBlocker`, as 3.6.8 says.
26. **When a page keeps crashing (amendment 4)**, each app ends differently. iOS shows "The game didn't load." with Reload.
    Desktop asks "The game stopped." with Reload and Quit. Android shows an empty screen with no words, and a tap, Enter, or
    the A button starts the game again.
27. **Sizes (3.2).** A `store.set` may hold 2.5 MiB counted in the page's characters. iOS measures UTF-8 bytes and allows
    three per character.

## The save

- **A damaged save file is kept**, not only treated as absent: iOS renames it, and desktop copies it to `.bad`. Desktop
  writes nothing for a key whose file it could not read.
- **Apple TV:** the main save is in user defaults, at most 400 KB, and ghosts are in the caches folder, which tvOS may clear.

## Shells

- **iOS:** the build script is `apps/apple/scripts/build-game.sh`, and it first checks the Game Center files. The simulators
  run iOS 27.0: the iOS 27.1 runtime would not create them on this Mac. There are more debug launch arguments than 10.1 lists.
- **Android:** debug builds also take the overrides as intent extras. The version code is the commit count. `bundleRelease`
  fails without a signing key; `assembleRelease` does not. The TV banner is in `drawable-xhdpi` and `drawable-xxxhdpi`.
- **Desktop:** a packaged app refuses 16 switches, not three (`BAD_SWITCHES` in `main.js`).
- **CI (section 12, C1):** the bridge checks run in the job `app-bridge` of `more-checks.yml`, and any of them can turn it red.
  No deploy waits for the job.

## Settled from "Known items for the last wave"

- The three web items are fixed: no touch controls while the game is on the TV, a pause card that names the device, and a
  race hint on a TV that never names a key. The last one applies to Android TV and Apple TV alike.
- iOS has run with the merged web code for links, share, and Save picture. On Android and desktop, the page's half of
  amendment 11 has not been run together with the app's half.
- The Apps workflow still has not run on GitHub.

## Left open by the review

- Android's `nav.goLive` does not check the screen again (point 20).
- The achievement line "Pass seven rivals in one race." counts places gained, not seven different rivals. The line is also
  in the Game Center files, so change `src/content/achievements.js` and run `gamekit.mjs` together.
- Android's "Update needed" screen uses the system font, because Android cannot read the game's WOFF2 files.
- A link to `/s/<id>.jpg` still opens the Android app (amendment 16).
- The first iOS launch after an install is slow in the Simulator, and the cause is not known.

## Decided by the lead after the review

28. **Links try the live game first, in every app (5.2, amendments 2 and 3).** A link is the player's own act. A room link,
    a challenge link (`/?c=<id>` and `/s/<id>`), and `?go=online` always check the live origin first, at launch and while the
    bundled copy is on `title` or `main`, also during the 1, 5, or 15 minute wait after a failed live load. Only when the
    check fails does the bundled page get the link. The Apple TV app takes no links.
29. **The save store keeps at most 256 keys (3.4, 3.6.1; it was 64).** A ghost takes one key per track and engine class, so
    sixteen tracks alone pass 64, and new ghosts were dropped without a word. Every byte limit stays as it is. All four stores.
30. **When the network comes back after being gone, the next live check skips the wait (amendment 3),** once, and at most
    every 10 seconds. It still runs only on `title` or `main`, and loads nothing by itself. Every app.
31. **Names of counters in `stats` (4.3, `STAT_NAME` in `src/core/save.js`).** A letter, then up to 40 letters, digits, or
    `_`, then optionally `:` and an id of 1 to 100 letters, digits, `.`, `_`, or `-`: `ach:first_race`, `racer:elon`. A name
    is at most 120 characters, and its value a positive whole number. A counter with any other name is dropped the next time
    the save is read. At most 512 unknown counters are kept, `ach:` and `racer:` first.

One case of 28 is open on the page's side: a link that reaches the bundled page during a race is held until the race is over.
If the live game counts as down by then, the page shows "Can't reach the online server" without asking the app to check,
because an app that checks and gets no answer may send no event when nothing changed.

---------------------------------------------------------------------------------------------------------------------

# Offline play and game updates

Written on 15 December 2026. The owner asked that an installed app play everything but online races without a connection, that
updates reach it without a new app, and that they work offline too. The owner then added that everyone in an online race
must run the same version. [offline-updates.md](offline-updates.md) is the design, and it wins over everything above and
over `architecture.md` wherever they differ.

32. **Online no longer loads the website.** Every app runs the game from the device, always. This replaces D2a to D2f, and
    sections 5.1, 5.2, and 5.7. `BKStartMode`, the live check, the watchdog for live pages, and every rule about moving between
    the live and bundled copies are gone (amendments 2, 3, 11, 28, and 30, and points 19, 20, and 22 to 24).
33. **Plan B (D2h) is what was built,** with two differences: the player's token travels as a WebSocket subprotocol,
    and the copy on the device keeps itself current.
34. **Allowed origins (3.4)** are now the app's own origin and nothing else. Any web page, the game's site included, opens
    in the system browser.
35. **Bridge.** Added: capability `updates`, request `update.get`, event `update.progress`, notice `update.use`, and the
    optional field `BKShell.player`. New apps no longer announce `live` or `liveLink`, send `app.liveAvailable`, or accept
    `nav.goLive`. `mode` is always `bundled`. Builds from before this still load the site with `mode: 'live'`, and the page still
    supports that.
36. **Crash recovery (amendment 4)** ends with the copy the app shipped with. A downloaded version that fails before
    `app.ready` does not count as a crash: the version before it loads ("What becomes of a version that did not boot").
37. **The Apple TV app** shares `apps/apple/Shared/GameVersions.swift` with the iPhone app, so it now holds some Swift.
38. **Play analytics** (`src/core/tally.js`) now run in every app's copy, as they did on the live page. The iPhone app used to
    send them only from Online. The privacy manifest already describes them.

Added on 16 December 2026, for races with players whose app may not update itself ("A build that may not update itself" in
offline-updates.md):

- **Bridge.** Capability `updates.kept`, the optional arguments `race` and `at` of `update.get`, and the optional field
  `BKShell.kept`. Every app that announces `updates` has all three.

Added on 16 December 2026, for km/h and mph (`src/core/units.js`):

- **Bridge.** The optional field `BKShell.units`: the measurement system the player chose in the system's settings (`metric`,
  `ussystem`, or `uksystem`), or null when it only follows their region. The page then checks a regional override and the time zone.
- **Language and region, 21 December 2026.** Optional `BKShell.languages` lists preferred language tags in order.
  `BKShell.regionOverride` carries an explicit Unicode region override. `BKShell.region` is a weaker formatting hint when a
  time zone supplies no location. Both regions are two-letter codes. Older apps can omit these fields. See [Automatic](../i18n/units.md).

---------------------------------------------------------------------------------------------------------------------

# Typing and racing with a TV remote

Written on 15 December 2026. This part wins over "TV remote alone" and "Reached by nothing yet" above, and over
`architecture.md` 3.2 and 3.6.13.

39. **`ui.textInput` (3.6.13) has two kinds of reply.** An app whose keyboard covers the screen answers with the whole text,
    `{value}`, when the player is done, and with the error `cancelled` when they leave it. The page cuts the text to the
    field's length. An app whose keyboard types into the field answers `{}`, as before. **The page waits up to ten minutes**
    for either one, not 60 seconds (3.2), because a name is slow to type with a remote. The Apple TV app announces
    `textInput`. On Android TV the name is a text field with the system's own keyboard.
40. **A TV remote alone can race.** On a TV (`form: 'tv'`) with no controller connected, the kart accelerates by itself from
    the start signal, Left and Right steer, Select uses the item, Down brakes, and Menu or Back pauses. The page does all of
    it, from the keys the apps already send, so the bridge has nothing new. A connected controller turns it off at once, and
    split screen still needs controllers. The race hint and How to play name the remote's buttons. A remote has no button
    for drifting or tricks.

---------------------------------------------------------------------------------------------------------------------

# What the game runs on

Written on 16 December 2026, for the play statistics. The page decides whether to ask and what to keep. The app only answers.

41. **Capability `deviceInfo`.** Every app announces it. Request `device.info {}` (any argument is `invalid`), answered within
    about a second. Event `device.changed`. Every field is optional, and an app leaves out what it cannot know: never null,
    an empty text, or a guess.

    | Field | What it is | iPhone, iPad | Apple TV | Android | Desktop |
    |---|---|---|---|---|---|
    | `model` | The hardware id as the system gives it: `iPhone18,3`, `Pixel 9`, `Mac17,9`, `Jupiter` (a Steam Deck) | yes | yes | yes | yes |
    | `maker` | `Apple`, `Google`, `Valve` | yes | yes | yes | yes |
    | `osVersion` | `27.0`. On Linux the distribution and its version | yes | yes | yes | yes |
    | `apiLevel` | Android's API level | | | yes | |
    | `arch` | `arm64`, `arm`, `x64`, or the system's own word for another | yes | yes | yes | yes |
    | `memoryMb` | Memory the system has, a little under what the box says | yes | yes | yes | yes |
    | `refreshHz` | The fastest the screen can be. On desktop, what the display is set to | yes | yes | yes | yes |
    | `network` | `wifi`, `cellular`, `wired`, `none`, or `other` | yes | yes | yes | only `none` |
    | `cellular` | `5g`, `lte`, or `3g`, while `network` is `cellular` | yes | | | |
    | `metered`, `dataSaver` | The connection costs by the byte (a hotspot too). The player asked to save data | yes | yes | yes | |
    | `lowPower` | Low Power Mode, or Battery Saver | yes | always false | yes | |
    | `thermal` | `nominal`, `fair`, `serious`, or `critical` | yes | yes | Android 10 | Mac |
    | `launchMs` | From the start of the process until the first page was asked to load | yes | yes | yes | yes |
    | `installer` | Only if it says more than `BKShell.store`: `testflight`, or the Android package that installed the app | yes | | yes | |
    | `lastExit` | See 43 | yes | yes | Android 11 | yes |
    | `emulator` | `true`, in a simulator or emulator only. Apple's reports the Mac's `memoryMb` and `network` | yes | yes | yes | |
    | `copy` | `shipped`, `downloaded`, or `kept`: the copy of the game that is running | yes | yes | yes | yes |
    | `update` | `{result, at}` of the last quiet look for a newer version: `ready`, `current`, `failed`, or `store`. One that a race or a player stopped is not counted | yes | yes | yes | yes |

42. **`device.changed`** carries the whole of `network`, `cellular`, `metered`, `lowPower`, and `thermal`, as far as they are
    known, when any of them changed. **One that is missing is no longer known**, so the page replaces all five and never
    merges them: `cellular` is gone on Wi-Fi, `metered` without a network, and a desktop app back online sends no `network`.
    At most one a second, and the last state always gets through. It goes only to a page that has asked `device.info`,
    which is after its `app.hello`, and a new page has to ask again. Desktop learns of a lost network within 5 seconds,
    because Electron has no event for it.
43. **`lastExit {reason, at}`** is how the run before this one ended, the same for every page of one launch.
    - *iPhone, iPad, and Apple TV:* only `web_process`, the game's page crashing while the player was looking. The app
      notes it in `last-exit.json`, beside the folder of downloaded versions and not in it, because that folder is cleared.
      The next launch that is asked reports it, once. An app that crashed as a whole is not reported.
    - *Android:* the system's own record. `crash`, `anr`, and `memory`; an app that was closed for its memory while nobody
      was looking at it is `normal`, as is one the player or an update closed. Reasons that say nothing are left out.
    - *Desktop:* `web_process`, `normal`, or `crash` for a run that did not end cleanly. **That also counts a computer that
      lost power and an app that was forced to quit**: the app cannot tell them from a crash. A Mac that shuts down asks the
      app to quit first, and Windows tells its window, so those should be `normal` (neither was tried). The `at` of a
      `crash` is when that run was first asked `device.info`, the last time it is known to have been well. A run that was
      never asked is not noted.
44. **What it costs.** Nothing is read before the first `device.info`, and the watching starts with it, so a player who turned
    statistics off costs nothing. The exceptions are a clock at the first load, and the note that a page crashed. The answer
    is put together off the main thread where the system allows it.
45. **What it never holds.** No identifier (advertising, vendor, Android ID, or serial number), no name of the device, the
    network, or the carrier, and no location. No new permission. On iOS nothing on Apple's list of APIs that need a reason,
    read again on 16 December 2026: the process's start comes from its entry in the process table (`sysctl`), not from the
    system's uptime.

Each app has it in one file: `apps/apple/Shared/DeviceInfo.swift` (Apple TV too), `DeviceInfo.kt`, and `apps/desktop/device.js`.
Not seen yet, because it needs the real thing: `cellular`, `testflight`, and everything on Windows and
Linux.

46. **Where a share went, and screenshots** (added on 16 December 2026, for the same statistics). `share.open` may answer
    `{result: 'shared', via}`: the app or action the player picked, in the system's own words. On iPhone and iPad it is the
    activity type (`com.apple.UIKit.activity.Message`), and on Android the component (`com.whatsapp/.ContactPicker`). It never
    names a person or a conversation. It is left out when the system does not say, when the share was cancelled, and on
    desktop, which has no `share`. Capability `screenshots` and event `app.screenshot {}`: the player took a screenshot of
    the game. Only the fact: no app sees the picture. It is announced on iPhone and iPad, and on phones and tablets from
    Android 14, where it takes the permission `DETECT_SCREEN_CAPTURE`, granted at install with no question. Links may
    carry who invited (`i=`), and every app passes a link's whole query on, as it always has.
---------------------------------------------------------------------------------------------------------------------

# Apps that behave like apps

Written on 16 December 2026. The owner asked that the apps stop asking and waiting where only a web page has to.

47. **Motion is granted to our own page, with no question (3.6.9, and the motion half of D5's carve-out).** The owner's
    decision. The iPhone and iPad app answers WebKit's motion question with yes for the allowed origin in the main frame,
    whatever the save says. `motionGranted` keeps its name: an app that has it needs no flick card. The page marks the card
    as answered in the save (`settings.motionAsked`), because an earlier build of the app goes by that. The camera is as it was.
48. **Event `motion.ask {}`** (iPhone and iPad), sent at every `app.ready`: the page may ask for motion now. WebKit lets a page ask
    only while it handles a tap, and counts a message from the app as one (`callAsyncJavaScript`), so flicks and tilt to
    steer work before anybody touches the screen. Seen in the Simulator on iOS 27.0. Without the event the first tap asks, as silently.
49. **The start lights reveal the main menu** in a phone, tablet, or desktop app. At the reveal, `App#titleUp` checks
    for a controller or invitation that arrived during loading. The title still waits for a press on a TV, on a Steam Deck,
    with a controller, when a link needs a response, and after going Back. The first race can finish loading behind the menu.
50. **Sound starts with the title** in every app. All four already let a page play without a tap.
51. **Nothing is paced for a network in a copy on the device** (`mode: 'bundled'`): the tracks that the title does
    without come in together as soon as it is drawn, not 50 ms apart. The iPhone, iPad, and Apple TV apps load the page at once, and look for an
    old player cookie beside it.
52. **A controller is shown while there is one:** `Input#hasPad` is true for a pad the page sees, a pad in `pads.changed`, and
    a Steam Deck. The Simulator's pretend "Gamepad" is left out of `pads.changed`; `-BKFakePad` adds one.
53. **A race goes either way up (3.6.8).** Nothing pauses when the screen is turned upright, and the Options row Pause in portrait is
    gone. `screen.orientation {lock:'landscape'}` is sent during a race only while tilt steers, or while a phone is held sideways
    (`accelerationIncludingGravity`, for 0.4 s), because the system's rotation lock would show the race upright there. Held
    upright, it is `any`, with the optional field `upright: true`: iOS leaves a screen sideways that it is free to turn, so the
    iPhone app then asks for portrait. The page no longer reads `orientation.lock`; the apps go on announcing it for older pages.
54. **The reminder to turn the phone** is a race hint at the bottom, for five seconds, on a screen whose short side is under 600
    points: every phone and a closed iPhone Duo (466), not an opened one (669) or an iPad mini (744). A player sees it five times at most.
55. **Online is always on an app's main menu,** whatever the server does. Pressed while it cannot be reached, it opens the hub's
    "Can't reach the online server" with Try again and Back. A browser shows it only when the server answers, as before.
56. **Android pauses for a lost window focus only when it lasts 0.4 s,** because the focus also goes for a moment as the screen turns.

---------------------------------------------------------------------------------------------------------------------

# The Mac App Store app

Written on 16 December 2026. The owner decided to sell a Mac app in the App Store, so there are two Mac apps: this one, Swift and
AppKit (`apps/apple/Mac/`), and the Electron one for downloads outside the store. They look and behave the same.

60. **`platform` may be `macos`** (3.1), with `os: 'macos'`, `form: 'desktop'`, and `store: 'appstore'`. The Electron app keeps
    `platform: 'desktop'`.
61. **What it offers:** `store`, `links`, `openExternal`, `quit`, `window`, `menubar`, `keepAwake`, `share`, `saveImage`, `deviceInfo`, and `services`
    with its two parts; `updates` and `updates.kept` in builds that are not for the store. Not `padRumble`: WebKit on a Mac rumbles a
    controller itself. No camera: WebKit gives the page none, so a room code is typed.
62. **`share.open`** opens the Mac's share menu at the button, and answers `shared` when the player picks a target, as on Android.
    It never says `via` (46): the name the Mac gives may be a person's.
    **`media.saveImage`** writes to Downloads under a free name, as the Electron app does (amendment 9).
63. **Capability `menubar`** covers AppKit, iPad, and desktop Electron, including Steam in desktop mode.
    - The page sends `menubar.state {items: {<id>: true | false}, paused, net, watching, sound}` when something changes. A missing command is hidden, a false command stays dimmed. The shell owns all labels and shortcuts. The page rechecks `menubar.choose {id}` before acting, including when a menu has stayed open across a room update.
    - Game handles modes, matchmaking, invitations, and the current room. Player handles names, controller setup, phone pairing, records, and game services. Race handles driving and results. Online, opening the race menu lets a stand-in drive. Leave Race still shows the last-place warning in an unfinished public race.
    - Keep screen-specific actions on their original buttons with `data-command`. The page checks that the button is present and enabled. The app never needs a copy of the room code, a player name, or the rules to build a menu.
    - `src/platform/menubar.js` owns availability. `apps/apple/Shared/GameCommand.swift` supplies the Mac and iPad commands. `apps/desktop/window.js` supplies the downloads. A reload disables game commands until the new page reports in. About is native and works while the game loads.
    - Windows and Linux show the menu bar in windowed mode. Full screen hides it until Alt. Handheld mode keeps the controller interface.

---------------------------------------------------------------------------------------------------------------------

# Before the first App Store release

Written on 16 December 2026. Faults found by reading the code, and what the apps do now.

64. **The shipped copy has a clock too (iPhone, iPad, and the Mac App Store app).** With no other version to fall back to, a page
    that cannot be loaded, or that has not said `app.boot` after 30 s, ends in "The game didn't load." with Try again. `app.boot` is the
    first line of the page, so how long the game itself takes to start is never held against it, and time away from the screen does not
    count. A page that still comes takes the words away again. From `app.boot` on, the page says so itself, as before.
65. **Capability `audioMix` (iPhone and iPad),** the name reserved in 3.6.15. The player's own music or podcast goes on, and only the
    game's music steps aside.
    - Field `BKShell.otherAudio` (true or false), read before the first page loads, and event `audio.otherPlaying {on}`. On a return to
      the app the event comes before `app.resume`, because the game's own sound would stop what began to play meanwhile. A page in
      an app with `audioMix` therefore waits for `app.resume`, not for `visibilitychange`, before it sounds again.
    - While it is on, the page asks WebKit for `ambient` sound, which mixes, and holds the music at zero without touching the setting.
      Ambient sound obeys the Silent switch. With nothing else playing the game asks for `playback`, as before, and is heard on silent.
    - While something plays and the app is in front, the app looks every 2 seconds whether it still does.
    - `app.pause {reason: 'headphones'}`: what the player was listening with is gone. A race alone pauses. Online nobody can stop the race,
      so only the sound goes, until the next press.
66. **After any `app.pause` the sound stays off** until `app.resume` or a press. New music used to start it again.
67. **`app.pause {reason: 'blur'}` holds until `app.resume {reason: 'blur'}`** (both Mac apps, Windows, and Linux). Another window has the
    keyboard, so no other reason brings the sound back, such as the computer waking up, and a race alone whose countdown ends
    meanwhile pauses at its start. An online race goes on.
68. **The 2-second gap between side effects (3.4) counts for each command by itself** on iPhone, iPad, the Mac App Store app, and Android,
    and not at all for `share.open`: there is one sheet at a time, and only the player closes it. Save picture and then Share used to be
    refused. **The page waits ten minutes for `share.open`,** not one (3.2): the message is written while the sheet is up.
69. **`leaderboard.submit` goes to the app signed in or not (7.1).** Apple apps submit each signed-in finish once, at race end.
    Signed-out times stay in local records. See the [Game Center challenge rules](amendments-gamecenter.md).
70. **`GCSupportsControllerUserInteraction`** is in the Info.plist of the iPhone, iPad, and Mac App Store app. With it the App Store shows the
    controller badge, and players can change the buttons for this app in the system's settings.
71. **Local race highlights.** A phone or tablet advertising `shareVideo` accepts `share.video` with
    `{mime, base64, anchor?}`. The MIME type is `video/mp4` or, on Android, `video/webm`. Allow 16 MiB
    of Base64 text (12 MiB decoded) and 4096 characters for the envelope. The anchor rectangle,
    ten-minute timeout, and result follow `share.open`. Only the chosen video goes to the sheet.
    The playable challenge and its poster still use the existing share path.
