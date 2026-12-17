# Release log for #439 and #65

## December 16

- At takeover the deployed site was at 18412e44 (#501). Its CI change left the game and the online server at the race code of #500. The server accepts the current race and the two older race versions already on the list.
- #495 was still open. #499 contains all of it through the parent of aba85647, and 3fc4a5d6 independently fixed the last two checks. Closed as delivered.
- TestFlight 1642 was built from 18412e44. Apple accepted both platforms. The Mac retry used standard resource permissions after the first package contained root-only files. Check each platform in App Store Connect before retrying, and keep the build in apps/store-versions.json.
- The earlier long check found a link tested before the title listened, a viewport change mistaken for a moving Online button, and sound checked before the first frame. Kept 5394b396 and changed the checks to use the device size from launch and to sample the audio context when the app reports ready. The game itself is unchanged. Local npm test is running.
- Both store listings already have their own copy and review notes. All eight screenshots for each of the three devices match the private capture set by checksum. Neither version has a build selected. Wait for a real iPhone race on Datacenter Dash online and the first release with problem reporting before selecting the 1.0.0 builds. The owner handles approval and release.
- Problem reports and driver identification are being finished on their own branches. Protect the race version before changing driver labels. Keep Apple TV paused.
- The Apple feedback tool reads usage counts by build and platform, requests hang signatures and iOS memory metrics, and leaves tester comments out unless explicitly requested in private. Live read-only calls worked for iOS and Mac. There were no feedback submissions and no iOS performance metrics for the affected build. Those gaps do not establish that the crash is fixed. Verified pagination, comments, and response handling with synthetic records.
- The local version check passed, including version changes during an online race, rollbacks, kept builds, and moving to and from older rooms. Another checkout user is changing phone-controller files while the rest of the checks run. Use a separate worktree for the release tests.

## Integrated release

- #502 fixed the underlying late music start. #503 resolved a menu timing issue. The combined checks sample audio at app readiness and after boot, and open each menu at the right size. The first main run used the updated menu, room-link, and sound checks while it ran. Its platform and controller checks passed. The isolated release suite has its own checkout.
- #504 registers 1642 and the earlier iOS build 1550. The two platforms share one TestFlight number. Archive, export, and the compatibility rebuild use the shared job limit.
- The release includes problem reports through a2bf26f7, driver labels through 3ecf7d56, phone controllers through 89d272b4, and the corrected mobile item check. Registry changes must be live before this release. No changes to CI, the privacy pages, app manifests for privacy, or App Privacy answers.
- Database migrations, server startup, and the full game checks run locally. Check active rooms immediately before merging. No online tests against production.

The first full npm test finished successfully on the Mac. The release branch also passed the store edition, including controller opt-out with empty web storage, and the version change tests. The standalone phone check exposed a timing problem in its item test. The check now waits for a legal use after a spin and watches the item-use counter. Build 1645 from 48528b25 is valid in both internal TestFlight groups. #504 merged as e102e863. Check its deployment before merging the game.

## Release checks

The site reports e102e863, the registry change. Both /healthz and the files it serves confirm that it keeps 0e6d1272d19cb9 alongside the two earlier race versions. The combined game at 155855ea produces 1c511d25c70005.

- All 72 server tests passed. The local problem check built with no warnings. A script error, disconnect, and lost graphics context arrived within 456 ms. After the browser renderer died during Datacenter Dash, the next launch reported the prior visit within 241 ms and a new visit within 657 ms. The admin and alert command passed, with pictures kept private.
- The local network bot completed a friends’ race on Datacenter Dash and a public race. Reconnection, spectators, and returning to the hub after a server restart passed. The mobile bot completed a full race. The spectator layout recheck covered 44 screens. The shared-screen proof used separate driving clients and verified the visible controls after rotating the phone, renaming a player, and losing the larger display.
- Physical iPhone memory, smoke, personal audio playback, and camera checks are still open. The first live release with reports is the candidate for both 1.0.0 store builds. Do not submit or release it from the build script.

## First live release with problem reports

[PR #505](https://github.com/OkGoDoIt/Billionaire-Kart/pull/505) merged as 338bdd7e on December 16 Pacific time. There were no rooms when it merged. The site and server both reported this commit, race 1c511d25c70005, three earlier race versions, and a healthy problem monitor. The home video was visible and moving and the new controller choice appeared at 390, 820, and 1280 pixels. No page or console errors. Player and admin exercises used only local services.

The combined Mac suite passed through platform-check. The phone handoff check missed one impact. With the preceding effects cleared and the next hit tested in a free vibration interval, the interactions passed. The remaining scroll, track sign, and desktop bot checks passed. The final store edition and version checks passed again. Native coverage included 75 iOS simulator tests, 13 Mac tests, Android JVM tests, and 78 desktop tests plus a separate packaged game check. See [phone checks](phones.md), [driver labels](whoiswho.md), and [problem reports](problem-reports.md).

The physical iPhone test is still required for 1.0.0. Test an online Datacenter Dash race and a rematch, white drift smoke, and personal music during play. If it closes, reopen the app once to recover the previous session when statistics are enabled. Leave all App Store decisions with the owner.

Build 1719 from 338bdd7e is valid and in internal beta testing for iOS (iPhone and iPad) and macOS. This entry registers both under their shared TestFlight number. No store builds selected, submitted, or released. The follow-up changes the compatibility list, this log, and a picture only. The server version stays at 338bdd7e.

## TestFlight 1780

- [#507](https://github.com/OkGoDoIt/Billionaire-Kart/pull/507) is live at [44966760](https://github.com/OkGoDoIt/Billionaire-Kart/commit/4496676035bac07c197c9a5ae9bad79a84d10ba6). The iPhone and iPad build and the separate Mac build passed Apple processing. Both use race 096146514c5162.
- The live film was visible and moving at the three checked sizes. The title, menu, and phone-controller action drew without page errors. Check Datacenter Dash online on a real iPhone, including a rematch and resuming after an interruption.
- This follow-up keeps the shipped build available when the race version changes. Confirm the new web stamp, the accepted list, and the pinned race after deployment. No new game code, server restart, or App Store submission.

## TestFlight 1901

- [#508](https://github.com/OkGoDoIt/Billionaire-Kart/pull/508) is live at [e7d49160](https://github.com/OkGoDoIt/Billionaire-Kart/commit/e7d49160f9e7a9688be5ac7575cc9b9a087c56b6). The iPhone and iPad build and the separate Mac build passed Apple processing. Both use race 074efe70bc9db3.
- Live checks at phone, tablet, and desktop sizes showed a moving film, title, and working menu with no page errors. The full game suite ran in sections, including passing reruns for sharing, controller labels, room name restoration, and service counters. The native Mac and iOS suites passed 56 and 96 tests. Datacenter Dash ran in offline iPhone and iPad simulators. Real iPhone online testing is still needed.
- This follow-up keeps the shipped build available when the race version changes. Confirm the new web stamp, the accepted list, and the pinned race after deployment. No new game code, server restart, or App Store submission.

## TestFlight 1914

- [#516](https://github.com/OkGoDoIt/Billionaire-Kart/pull/516) is live at [e1eac361](https://github.com/OkGoDoIt/Billionaire-Kart/commit/e1eac3616aa00624c1486697dcdd101166cba1e7). The iPhone and iPad build and the separate Mac build passed Apple processing. Both use race 074efe70bc9db3.
- The game includes the menu fixes from #513 and the title and graphics recovery from #516. The full local suite ran in sections on the same tree, including a passing mobile bot retry and 748 platform assertions. The iPhone simulator recovered from forced graphics loss. The live film, title, and menu were visible at phone, tablet, and desktop sizes. Real iPhone confirmation is still needed.
- This follow-up keeps the shipped build available when the race version changes. Confirm the new web stamp, the accepted list, and the pinned race after deployment. No new game code, server restart, or App Store submission.

## TestFlight 1972

- [#519](https://github.com/OkGoDoIt/Billionaire-Kart/pull/519) is live at [6c47296a](https://github.com/OkGoDoIt/Billionaire-Kart/commit/6c47296a744ba03546cc829470ab055f4a91da03). The iPhone and iPad build and the separate Mac build passed Apple processing. Both use race 138aa968b1666d.
- Automatic graphics responds to power saving and serious heat. See the [platform follow-up](platform-followup.md) for the device, menu, startup, and analytics checks. All 16 combined test groups passed locally. The [Windows packages](https://github.com/OkGoDoIt/Billionaire-Kart/actions/runs/50010922425) and [Mac and Linux packages](https://github.com/OkGoDoIt/Billionaire-Kart/actions/runs/50012390788) passed. The live site and server reported the same release. Checked visible motion, the title, and the main menu at phone, tablet, and desktop sizes. Physical iPhone testing is still needed.
- This follow-up keeps the shipped build available when the race version changes. Confirm the new web stamp, the accepted list, and the pinned race after deployment. No new game code, server restart, or App Store submission.

## TestFlight 1980 and Apple 1.0.0

- [#521](https://github.com/OkGoDoIt/Billionaire-Kart/pull/521) went live at [dfafc9bd](https://github.com/OkGoDoIt/Billionaire-Kart/commit/dfafc9bd28bbb610ee8c21a8b3063f9703b14d58). All 16 local test groups and 792 platform assertions passed. The release drops old track references between races, shares one result, and shows at most one Game Center banner per race. See [Apple checks](apple-submission.md).
- Apple processed 1980 for iPhone, iPad, and Mac. Both builds entered internal testing and are selected for 1.0.0. The approved store wording was saved. All 24 screenshots still match. Add for Review, submission, and release stay with the owner.
- This change registers the TestFlight build and both store candidates with race version 138aa968b1666d. It changes no game or server code. Check the selected commit again if a build is replaced before release.

## TestFlight 1984

- [#524](https://github.com/OkGoDoIt/Billionaire-Kart/pull/524) added the track flyover before the online countdown. The iOS and Mac TestFlight uploads both use [0298c0c4](https://github.com/OkGoDoIt/Billionaire-Kart/commit/0298c0c403934cce7bcf051a194fcecf45bb203d) and race version `1f24e177c03643`.
- Keep the previous race version as well. Players on 1980 and 1984 need matching builds to share a room in the Apple apps. The App Store selections remain on 1980.

## TestFlight 1986

- [#525](https://github.com/OkGoDoIt/Billionaire-Kart/pull/525) changed the touch controls and paired phone. The iOS and Mac builds from [9f1e96b4](https://github.com/OkGoDoIt/Billionaire-Kart/commit/9f1e96b4d7d27c7c31215a5e8d29dbdc31f1bef0) use race version `1a87474db3da67`. Keep 1984 as well so people can still play online before updating.
