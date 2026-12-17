# Release status, December 17, 2026

Start with the open pull requests, the latest runs on main, [/version.txt](https://billionaire-kart.okgodoit.com/version.txt), and [/healthz](https://billionaire-kart.okgodoit.com/healthz). One lead merges, deploys, and uploads TestFlight. Coordinate on #65. Keep GitHub checks short and run the full suite locally.

## Live

- [#521](https://github.com/OkGoDoIt/Billionaire-Kart/pull/521) at dfafc9bd is live. **TestFlight 1.0.0 (1980)** is valid and in internal testing for iPhone, iPad, and Mac. Both App Store 1.0.0 drafts use 1980. [#522](https://github.com/OkGoDoIt/Billionaire-Kart/pull/522) at f847718d registers the TestFlight and both store entries. The live site keeps all seven race versions for 13 registry entries. The race version is still 138aa968b1666d. The server is at 6c47296a.
- [Apple review and rematch checks](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/apple-submission.md) cover the old track references, result sharing, and Game Center banners. The game passed 16 local test groups with 792 platform assertions. Check the pinned commit again if a draft moves to a newer build.

## Earlier releases

- [#519](https://github.com/OkGoDoIt/Billionaire-Kart/pull/519) at 6c47296a shipped the previous game and the current server. **TestFlight 1.0.0 (1972)** is valid and in internal testing on iPhone, iPad, and Mac. [#520](https://github.com/OkGoDoIt/Billionaire-Kart/pull/520) at e623510a registers this build. At that point, the site and server kept all seven race versions for ten registered builds. The current race is 138aa968b1666d. Two installed apps should use the same race version.
- The [platform follow-up](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/platform-followup.md) includes automatic graphics for heat and power, controller name entry and battery warnings, Apple and Android recovery, and desktop improvements. The release also includes [faster startup](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/startup-speed.md), the menus and split-screen messages from #515, and the analytics fixes from #518. All 16 local test groups passed with 787 platform assertions. Manual Windows, Linux, and Mac package checks passed. The Mac download still needs Developer ID.

- #513, #514, and #516 shipped the menu, analytics, and title recovery work through e1eac361. #517 registered TestFlight 1914 before the next race change.

- [#505](https://github.com/OkGoDoIt/Billionaire-Kart/pull/505) shipped [problem reports](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/problems.md), phone controllers, and driver identification in TestFlight 1719. The earlier rooms, music, analytics, and load memory fixes are included. #495 was incorporated and closed.
- [#507](https://github.com/OkGoDoIt/Billionaire-Kart/pull/507) shipped nearby rooms, invitation links, Apple system integration, Android controls, and graphics recovery. The server moved to 44966760 at that release. #509 registered TestFlight 1780 before the next game change.
- [#508](https://github.com/OkGoDoIt/Billionaire-Kart/pull/508) shipped shared screens, cup recovery, Game Center, and desktop changes. TestFlight 1901 came from e7d49160. [#510](https://github.com/OkGoDoIt/Billionaire-Kart/pull/510) at 08fd4276 only registers the build and adds evidence. This kept six race versions for the eight builds registered then.
- The active platform branches and the phone-controller work are merged. The Game Center trial merge is only a reference. Do not repeat it. See the [release log](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/release.md) and [platform checks](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/platform-release.md). Keep Apple TV paused and private branches and old admin captures off GitHub.

## Next

1. The physical iPhone check passed on 1972, including online Datacenter Dash and a rematch. A WebKit memory warning prompted the scene cleanup in 1980. Repeat on 1980 and compare memory warnings. Check white smoke, other audio, the first controls, and sharing. No phone logs in the repository.
2. The approved wording is saved and all 24 screenshots still match. Manual release is selected. The owner checks published privacy answers and account notices, then handles Add for Review, submission, and release. Include 32 achievements and 13 leaderboards with the first app submission. Submit Mac separately. The two activities and 13 challenges are optional follow-ups.
3. Check real phone pairing, camera, sound, cloud saves, SharePlay, invitations, Game Center with two accounts, and platform hardware. Follow #89 and #439. Desktop packages from the manual workflow are for testing. Steam and Google Play accounts and a Developer ID certificate are still needed for those distribution channels.
4. The next platform candidates include screen-reader navigation, foldables, a desktop frame-rate selector, and Windows handheld layouts. Game Center friends’ times need scores from two accounts. Decide how to handle progress before considering server-backed transfer codes. Keep Apple TV paused.
