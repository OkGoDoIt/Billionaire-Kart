# Release status, December 17, 2026

Start with the open pull requests, the latest runs on main, [/version.txt](https://billionaire-kart.okgodoit.com/version.txt), and [/healthz](https://billionaire-kart.okgodoit.com/healthz). One lead merges, deploys, and uploads TestFlight. Coordinate on #65. Keep GitHub checks short and run the full suite locally.

## Live

- [#519](https://github.com/OkGoDoIt/Billionaire-Kart/pull/519) at 6c47296a is the latest game and server. **TestFlight 1.0.0 (1972)** is valid and in internal testing on iPhone, iPad, and Mac. [#520](https://github.com/OkGoDoIt/Billionaire-Kart/pull/520) at e623510a registers this build. The site and server keep all seven race versions for ten registered builds. The current race is 138aa968b1666d. Two installed apps should use the same race version.
- The [platform follow-up](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/platform-followup.md) includes automatic graphics for heat and power, controller name entry and battery warnings, Apple and Android recovery, and desktop improvements. The release also includes [faster startup](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/startup-speed.md), the menus and split-screen messages from #515, and the analytics fixes from #518. All 16 local test groups passed with 787 platform assertions. Manual Windows, Linux, and Mac package checks passed. The Mac download still needs Developer ID.

## Earlier releases

- #513, #514, and #516 shipped the menu, analytics, and title recovery work through e1eac361. #517 registered TestFlight 1914 before the next race change.

- [#505](https://github.com/OkGoDoIt/Billionaire-Kart/pull/505) shipped [problem reports](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/problems.md), phone controllers, and driver identification in TestFlight 1719. The earlier rooms, music, analytics, and load memory fixes are included. #495 was incorporated and closed.
- [#507](https://github.com/OkGoDoIt/Billionaire-Kart/pull/507) shipped nearby rooms, invitation links, Apple system integration, Android controls, and graphics recovery. The server moved to 44966760 at that release. #509 registered TestFlight 1780 before the next game change.
- [#508](https://github.com/OkGoDoIt/Billionaire-Kart/pull/508) shipped shared screens, cup recovery, Game Center, and desktop changes. TestFlight 1901 came from e7d49160. [#510](https://github.com/OkGoDoIt/Billionaire-Kart/pull/510) at 08fd4276 only registers the build and adds evidence. This kept six race versions for the eight builds registered then.
- The active platform branches and the phone-controller work are merged. The Game Center trial merge is only a reference. Do not repeat it. See the [release log](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/release.md) and [platform checks](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/platform-release.md). Keep Apple TV paused and private branches and old admin captures off GitHub.

## Next

1. On a physical iPhone, try Datacenter Dash online in 1972 and start a rematch. Check white drift smoke and other music. With Graphics on Automatic, turn Low Power Mode on and off. A manual choice should persist. If it closes, reopen once and note the time. See [race memory](race-memory.md) and check the new reports. Local graphics recovery and offline simulator races passed. The physical memory limit remains unproven.
2. Both 1.0.0 listings use manual release and have no build attached. All 24 screenshots match. Checked 32 Game Center achievements and track routing on 13 boards. Have the owner choose the build, wording, pictures, and the two proposed activities and 13 challenges. Build 1719 was the first with reporting. Its iOS TestFlight beta is marked expired. Use the nearby rooms wording for 1780 or later. Register the two store builds before release. The owner alone adds for review and releases.
3. Check real phone pairing, camera, sound, cloud saves, SharePlay, invitations, Game Center with two accounts, and platform hardware. Follow #89 and #439. Desktop packages from the manual workflow are for testing. Steam and Google Play accounts and a Developer ID certificate are still needed for those distribution channels.
4. The next platform candidates include screen-reader navigation, foldables, a desktop frame-rate selector, and Windows handheld layouts. Game Center friends’ times need scores from two accounts. Decide how to handle progress before considering server-backed transfer codes. Keep Apple TV paused.
