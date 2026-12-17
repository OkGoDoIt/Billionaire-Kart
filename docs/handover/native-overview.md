# The native apps: 1.0.0, and the platform features after it

**Release update, December 16.** The active platform branches below shipped in #505, #507, and #508. Start with [current status](STATUS.md) for TestFlight 1901 and the remaining device and store work. The original plan and branch notes below are historical. Keep Apple TV paused.

Written 16 December 2026 by the coordinating session, from the code, the commits, and each agent's own reports, after the session that led this work stopped. "Proven" is what an agent reported, unless it says otherwise. Every branch is pushed as it was at 3:51 PM Pacific.

## 1. The road to the App Store

See [current release status](STATUS.md) first. The owner plans to release iPhone, iPad, and the native Mac app together. The App Store edition, listing source (`apps/apple/AppStore/listing.md`), achievement art, Game Center files, and signed TestFlight builds are in place. The lower memory use in #500 is live. [Problem reports](problem-reports.md) shipped in #505. Both Apple uploads for 1719 are from that release, 338bdd7e.

1. Confirm [Datacenter Dash online](race-memory.md) on a physical iPhone. Try a rematch, drift smoke, and another app playing music. Try the phone controller on iPad.
2. Get owner approval for the controller text and pictures. Both listings already have descriptions, review notes, and eight uploaded pictures per device class. Checksums matched all 24 private originals. Check the boards near the frame edges and the signs “Hoover Tower” and “Sand Hill Rd” before review. No repeat upload needed.
3. After device clearance and owner approval, use the first live reporting build for both stores. Put `appstore` and `macappstore` in `apps/store-versions.json` and deploy before release. No build is currently selected. The owner handles Add for Review and release.

The Steam and Google Play accounts and a Developer ID certificate for the signed Mac download need the owner. The Microsoft Store package is on `claude/pf-windows`.

## 2. Original requests

| What | Where |
|---|---|
| Show who is who in a race: people and computer drivers, controller symbols, friends' names in labels and taunts | Merged in #505 |
| A share sheet that says whose room it is, with a picture | `claude/pf-rooms` |
| See who invited whom, and count one person's devices as one | `claude/pf-gamecenter`, `claude/pf-apple-system`, and #498 |
| Deeper integration with every system | Section 3 |
| A link to invite somebody to TestFlight | Answered in the old session; check that his friend has the app |

## 3. The feature branches

After 1.0.0. All are based on an early state of #495. Each has its contract in `docs/native/amendments-<name>.md` on its branch. The shared contract and the builders' rules are in the private handover folder (`private-docs/reports/platforms/CONTRACT.md` and `RULES.md`), as are each agent's full brief and reports (`native-helpers/`).

| Branch | What it adds | Proven | Not proven or unfinished |
|---|---|---|---|
| `pf-rooms` | Rooms nearby, invitation cards at `/r/CODE`, paste to join, a suggested name, `room.state` for the apps, `?go=` links, the player kept with the save | 21 room tests; `--only rooms` at its first step | The link page's tests, the newer page cases, and every look at the new screens. Adds SkiaSharp (MIT) to draw the cards |
| `pf-couch` | Continue a cup or a room, join with a phone at any time, names on phones, the pad inside the app, controller names | A cup survives a reload | Looks, platform cases, HUD checks |
| `pf-gamecenter` | Game Center friends, rooms as activities, challenges, boards in Records | Run in a simulator with a stand-in player: warm links, parties, the nickname | Needs `d6366a3c` from `pf-rooms` for links straight into the room; a real Game Center account |
| `pf-apple-system` | One save through iCloud, icon actions, Siri, Spotlight, SharePlay, the iPad menu bar, the room calling a player back | 22 unit tests; another device's save came in on the iPad Simulator | The last commit `9220d34e` was never built. The room calling back, the share sheet, and archives with the new entitlements |
| `pf-mac` | Dock, share menu, Handoff, quiet behind other windows, a download that updates itself | Its page cases; the processor use falls from 53% to 8% behind other windows | The Mac unit tests and a real self-update between two signed packages |
| `pf-windows` | Installer, own update, taskbar, jump list, Share window, no Sticky Keys question, recovery from a graphics crash, a Store package | On GitHub: install, race, update over a running game, uninstall; Windows 11 on ARM | Sharing on Windows 11, that progress is kept after an uninstall. The game's window looked blank in pictures there |
| `pf-linux` | A `.deb`, a launcher for Steam, gaming mode, Steam behind a stand-in | 141 unit tests; installs and starts on Ubuntu and in Valve's container | A real Deck, sound, Steam Input. Contains `pf-windows` up to `e58f973a` |
| `pf-android` | Power modes, 90 and 120 Hz, notices, shortcuts, links, sound output | Power modes, notices, and sharing on the emulator | A phone that folds mid-race, the update feed (its test package was not committed), a real phone |
| `pf-whoiswho` | One rule for what each driver is called, used by tags, bubbles, feed, maps, and boards | Works on its first run, with the same number of draw calls | The last commit `83eafef5` was never run. The sheet with three layouts to choose from, and the longest names |
| `pf-tv` | Apple TV: remote, rumble, Top Shelf, saves for each person | See its `docs/native/amendments-apple-tv.md` | **Paused by Roger. Do not work on it until he says so** |

### Order to combine them

1. **`pf-rooms`** first: everything else listens to it.
2. **`pf-apple-system`**, which has its own copy of an early `pf-rooms` commit, so the conflicts in 13 files are mostly the same lines twice. Take the version of `pf-rooms`.
3. **`pf-android`**, for the same reason (12 files).
4. **`pf-gamecenter`** and **`pf-couch`**.
5. **`pf-linux`** (it brings most of `pf-windows`), then **`pf-windows`**, then **`pf-mac`**.
Driver identification shipped early in #505. Keep it in the room and couch changes.

Files that conflict: `tools/platform-check.mjs` (nearly every pair; keep both sides), `apps/apple/iOS/GameViewController.swift`, `apps/apple/Mac/GameViewController.swift`, `apps/apple/project.yml`, `src/ui/menus.js`, `src/game/app.js`, `src/main.js`, `offline-shell.js`, and `tools/build-site.mjs`. The three desktop branches conflict in `apps/desktop/main.js`, `README.md`, and `scripts/package.mjs`. `claude/problem-reports` conflicts with nearly all of them, so land it first.

Land them in three or four pull requests, not ten: rooms with Apple; Android; couch with Game Center; the desktops. New names the pages need from each other are at the end of `CONTRACT.md`.

### Rules learned the hard way

- **Never test against the live server.** An installed app knows only the real one: the Windows check once opened an invitation there. On GitHub's runners the site's name must point to the machine itself, as `pf-windows` does now. Do not start the Apps workflow on an older commit of that branch.
- Clean up only folders and processes that you started. One agent's cleanup deleted another's work folder.
- Send the server only what the App Privacy answers cover. If Roger wants a Game Center name there, it has to be declared to Apple first, not disguised.

## Integration notes after reports and phone controllers

On December 16, a read-only comparison against the combined game at 0a7a1b84 found the conflicts below. Counts are for each branch against the same game independently. Expect different counts as each group lands. The existing branches are still the sources. Keep TV paused.

| Order after 1.0.0 | Branch and tip | Direct conflicts | Carry forward |
| --- | --- | ---: | --- |
| 1 | pf-rooms e2545b66 | 3 | offline-shell.js, online.js, and platform-check.mjs. Keep the staged race start, player map, phone scanner, and private-room screen selection. Verify seat holding, room news, and links including the host rule for /r. |
| 1 | pf-apple-system 9220d34e | 6 | Take the newer rooms code over its older duplicate. Keep both Apple view controllers’ problem queues, bridge events, and the checks for early audio and links. |
| 2 | pf-android f7d0431d | 6 | Use the common rooms protocol. Keep Bridge.kt and MainActivity.kt problem recovery, disconnect handling, and the saved statistics switch. |
| 3 | pf-gamecenter 0c4003df | 7 | Keep the retry queue for unsent times. A system alias must never become an online name or controller name. Check account change and erase with pending scores, and reconcile the page and native save limits. |
| 3 | pf-couch e22612f1 | 15 | Start from the integrated pairing flow. Reconcile input, phone pages, screen ownership, app bundling, load reports, and the new checks. The trial Game Center merge is only a reference. |
| 4 | pf-linux e64e2b06, pf-windows 8875392c, pf-mac 8f270be6 | 14 each | Linux already contains part of Windows. Keep the desktop problem queue, store build inputs, packaging, and current manual workflow triggers. Exclude the online identity file from cloud saves. |

Check the current approval state before any store operation. Both 1.0.0 listings already have text and eight pictures per device class. Compare the new controller paragraph in the listing source with the saved text before review. Do not upload pictures twice. Build numbers for the stores must come from the first live reports release, after a real iPhone check. No review or release by an agent.

## Remaining notes from the other native overview

[The earlier overview](https://github.com/OkGoDoIt/Billionaire-Kart/blob/bbf86c6e606e04cd1f11605c412dc4f112493105/docs/handover/native-overview.md) is preserved separately. Its code base is older. Carry these decisions forward.

- Keep the approved countries and platforms. Rotating a phone upright never pauses a race. Keep TV paused.
- The current server can match a web player to a supported older app. Two fixed app builds on different race versions cannot play each other. Before a second store release with a different race version, plan and test shipping supported earlier races inside the new app. See K12 and K13 in the offline update guide.
- During platform work, check that test launches identify themselves as development builds. Keep the Android test package and pretend update feed out of the site. A distribution key needs the owner's choice.
- Preserve the in-race restart work for the couch branch. Show invitation cards in chat before shipping them. Keep Apple aliases local. Joining devices uses the game's own random identifier.
- The offer of daily report reviews and a public TestFlight invitation both await the owner. Neither is enabled by the reporting feature.
