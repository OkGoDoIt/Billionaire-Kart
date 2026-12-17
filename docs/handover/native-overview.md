# Native apps: overview for whoever goes on

Written December 16, 2026, 3:55 PM Pacific, in a hurry. The contract and the rules that the platform branches were built on, the platform plans, and the helper scripts are saved elsewhere by the coordinating session.

## Where version 1.0.0 stands

| Piece | State |
|---|---|
| PR 495, `claude/version-one` | Rooms that stay open, the player's own name, Start only with a friend, "didn't load" with Try again, own music. Reviewed. |
| PR 499, `claude/bug-fixes-1` | On top of 495: the track vote, Apple Park online, leaderboard times set while signed out, controller badge, the downloaded Mac app's own id, `testflight.mjs` |
| `claude/race-memory` | The crash as a race starts. Works in measurement, **not ready to ship** (below) |
| `claude/problem-reports` | Crash and problem reports from every player. A feature in progress, wanted in 1.0.0 before the game is shared widely |
| TestFlight | Build 1580 for iPhone, iPad, and Mac. It still has the crash |
| App Store Connect | Listing, age rating, price, countries, Game Center, review notes, and 24 store pictures are in, as a draft. Nothing is submitted |

### The crash
The owner's iPhone 17 (TestFlight build 1550) lost the page's process as an online race on Datacenter Dash was being built, and the app loaded the page again a second later. The phone kept no report. Memory is the best lead and **not proven on his phone**: the peak was about 2.4 GB at phone size in this Mac's WebKit, where 1.5 to 2 GB is the limit others report. With the fix, 12 of 13 tracks stay under 1.5 GB (Davos not measured). Apple Park (1496 MB) and Datacenter Dash (1442) are only just under. Runs differ by about 200 MB.

Left before it ships: online, three races in a row, the other tracks' textures, split screen, coming back from the background, a check for black flashes on phone and computer, and `npm test`. It is in shared code, so the website needs it too, and it goes out ahead of everything once proven.

## Before the App Store submission
1. Merge and deploy 495, 499, race-memory, and problem-reports.
2. Build and upload from the live commit: `node apps/apple/scripts/testflight.mjs "what to test"`. It adds the build to `apps/store-versions.json`. Commit that and let it deploy before race code changes again.
3. Add two lines for the store builds, `appstore` and `macappstore`, with `tools/keep-versions.mjs --add`, from one and the same commit, and deploy before the release.
4. Try the list below on real devices.
5. Choose the builds on both version pages, and check that achievements and leaderboards go with the version.
6. **Only with the owner's explicit word:** Add for Review. Both versions wait for a manual release.

## What only the owner can do
- The two China declarations in App Store Connect (App Compliance).
- On his iPhone: a race on Datacenter Dash and Apple Park after the fix; a podcast while the game starts; five minutes in Messages with a room open; flick, tilt, and turning the phone.
- On his iPad: the name field both ways up, and whether the window buttons cover Back. That fault was never confirmed, and nothing was changed for it.
- On his Mac: sign in to Game Center in the app, a controller, a phone as the controller.
- Approve a signing key for Android, a Developer ID certificate for the Mac download, the Steam account and Valve's agreement, and a Play Console account with 12 testers for 14 days.
- Two people with two Apple accounts for Game Center invitations and SharePlay.

## Promised to him and not delivered
- The crash fix, and an app that leads back into the race after a restart (`pf-couch`).
- Problem reports from everybody, with a page in the admin, and an offer to look at them every morning (he has not answered).
- Pictures of the new invitation card in chat bubbles (`pf-rooms`), and of the labels that show who is who (`pf-whoiswho`), before they go live.
- A public TestFlight link, which needs Apple's beta review (he has not answered).
- New store builds must carry the race code of every older store release that is still supported, so that two app versions can race each other. **Not started. Due before the second App Store release.** Until then, two store apps with different race code cannot meet.
- Android as a download from the website (waits for his yes to a signing key).

## The platform branches (after 1.0.0)
In this order, because each builds on the one before: `pf-rooms`, `pf-couch`, `pf-gamecenter`, `pf-apple-system`, `pf-mac`, `pf-windows`, `pf-linux`, `pf-android`, `pf-whoiswho`. `pf-linux` already contains much of `pf-mac` and `pf-windows`, so take it after them. `pf-tv` is paused at the owner's word.

| Branch | What nobody has proven yet |
|---|---|
| pf-rooms | The page cases for links and invites, every new screen, the drawn card's fallback. 21 room tests pass |
| pf-couch | No report came back: read its commits and cases first |
| pf-gamecenter | Anything with a real, signed-in player |
| pf-apple-system | The room calling back while the app sleeps, SharePlay, iCloud between real devices, signing with the new entitlements |
| pf-mac | The Mac unit tests and the self-update after the last changes, Dock and share on a real run |
| pf-windows | That progress survives an uninstall, the Share window, the picture on a real screen |
| pf-linux | A race, not only a start. A real Deck, a graphics card, sound, controllers through Steam |
| pf-android | Nearly everything on a device: it compiled, and most runs were still in the queue |
| pf-whoiswho | The choice between the layouts, and the owner has not seen them |
| pf-tv | A real Siri Remote. See `docs/native/amendments-apple-tv.md` on the branch |

## His decisions for this work
- The store edition stays close to the original. Only racer names and Apple things differ, and no feature is removed from it.
- Available everywhere, China, Vietnam, Macs, and Vision Pro included.
- A race never pauses because the phone is upright.
- Friends' rooms are visible on the same network by default, with a switch (told to him, no objection).
- The privacy page and the App Privacy answers are his. Do not change them.
- One person's Apple devices are joined by a random id of our own in their iCloud. Who invited whom comes from our own events. **No Game Center id is sent.**
- The Apple TV is paused.

## Also open
- `pf-android`: its local folder has an untracked `download/` with a test package and a pretend release feed. Never commit it: on the site it would be offered as a real update.
- An app that runs in CI, or a finished build opened by hand for a test, should say store `dev`, so that it stays out of the statistics. In `apps/desktop/main.js`, treat `process.env.CI` like `DEV`, and give the Apple and Android apps a launch switch.
