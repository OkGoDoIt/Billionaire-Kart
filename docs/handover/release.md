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
