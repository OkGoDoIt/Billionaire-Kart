# Release status, December 16, 2026

Start with the open pull requests, the latest runs on main, [/version.txt](https://billionaire-kart.okgodoit.com/version.txt), and [/healthz](https://billionaire-kart.okgodoit.com/healthz). One lead merges, deploys, and uploads TestFlight. Coordinate on #65. Keep GitHub checks short and run the full suite locally.

## Live

- [#505](https://github.com/OkGoDoIt/Billionaire-Kart/pull/505) shipped [problem reports](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/problems.md), phone controllers, and driver identification in TestFlight 1719. The earlier rooms, music, analytics, and load memory fixes are included. #495 was incorporated and closed.
- [#507](https://github.com/OkGoDoIt/Billionaire-Kart/pull/507) shipped nearby rooms, invitation links, Apple system integration, Android controls, and graphics recovery. The server runs 44966760. #509 registered TestFlight 1780 before the next game change.
- [#508](https://github.com/OkGoDoIt/Billionaire-Kart/pull/508) shipped shared screens, cup recovery, Game Center, and desktop changes. **TestFlight 1.0.0 (1901)** from e7d49160 is valid and in internal testing for iPhone, iPad, and Mac. [#510](https://github.com/OkGoDoIt/Billionaire-Kart/pull/510) at 08fd4276 only registers the build and adds evidence. All eight registered builds have their six race versions on the server. Players still need matching versions to race together.
- The active platform branches and the phone-controller work are merged. The Game Center trial merge is only a reference. Do not repeat it. See the [release log](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/release.md) and [platform checks](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/platform-release.md). Keep Apple TV paused and private branches and old admin captures off GitHub.

## Next

1. On a physical iPhone, try Datacenter Dash online in 1901 and start a rematch. Check white drift smoke and other music. If it closes, reopen once and note the time. See [race memory](race-memory.md) and check the new reports. Local graphics recovery and offline simulator races passed. The physical memory limit remains unproven.
2. Both 1.0.0 listings use manual release and have no build attached. All 24 screenshots match. Checked 32 Game Center achievements and track routing on 13 boards. Have the owner choose the build, wording, pictures, and the two proposed activities and 13 challenges. Build 1719 was the first with reporting. Use the nearby rooms wording for 1780 or later. Register the two store builds before release. The owner alone adds for review and releases.
3. Check real phone pairing, camera, sound, cloud saves, SharePlay, invitations, Game Center with two accounts, and platform hardware. Follow #89 and #439. Desktop packages from the manual workflow are for testing. Steam and Google Play accounts and a Developer ID certificate are still needed for those distribution channels.
