# Release log for #439 and #65

## December 16

- The deployed site is at 18412e44 (#501). Its CI change left the game and the online server at the race code of #500. The server accepts the current race and the two older race versions already on the list.
- #495 was still open. #499 contains all of it through the parent of aba85647, and 3fc4a5d6 independently fixed the last two checks. Closed as delivered.
- TestFlight 1642 was built from 18412e44. Apple accepted the iPhone and iPad build. Retrying the Mac upload with standard build permissions after the package was rejected for root-only files. Check each platform in App Store Connect before retrying, and keep the build in apps/store-versions.json.
- The earlier long check found a link tested before the title listened, a viewport change mistaken for a moving Online button, and sound checked before the first frame. Kept 5394b396 and changed the checks to use the device size from launch and to sample the audio context when the app reports ready. The game itself is unchanged. Local npm test is running.
- Both store listings already have their own copy and review notes. All eight screenshots for each of the three devices match the private capture set by checksum. Neither version has a build selected. Wait for a real iPhone race on Datacenter Dash online and the first release with problem reporting before selecting the 1.0.0 builds. The owner handles approval and release.
- Problem reports and driver identification are being finished on their own branches. Protect the race version before changing driver labels. Keep Apple TV paused.
- The Apple feedback tool reads usage counts by build and platform, requests hang signatures and iOS memory metrics, and leaves tester comments out unless explicitly requested in private. Live read-only calls worked for iOS and Mac. There were no feedback submissions and no iOS performance metrics for the affected build. Those gaps do not establish that the crash is fixed. Verified pagination, comments, and response handling with synthetic records.
- The local version check passed, including version changes during an online race, rollbacks, kept builds, and moving to and from older rooms. Another checkout user is changing phone-controller files while the rest of the checks run. Use a separate worktree for the release tests.
