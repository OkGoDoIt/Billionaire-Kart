# Release status, December 16, 2026

Start with the open pull requests, runs on main, /version.txt, and /healthz. One lead handles merging, production, and TestFlight. Coordinate on #65.

## Live

- [#505](https://github.com/OkGoDoIt/Billionaire-Kart/pull/505), 338bdd7e, is the game and server. It combines problem reporting, phone controllers, and driver identification. The earlier rooms, music, analytics, and load memory fixes are included. #495 was fully incorporated and closed. See the [release checks](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/release.md).
- TestFlight **1.0.0 (1719)** from 338bdd7e is valid and in internal testing on iPhone, iPad, and Mac. [#506](https://github.com/OkGoDoIt/Billionaire-Kart/pull/506), 756dc534, only registers this build and adds release evidence. Verified the site stamp, server stamp, healthy Problems status, and the four served version files after deployment. The six TestFlight builds use four race versions. Two installed apps still need the same race version to race together.
- Keep GitHub checks short. Run the full suite locally. The phone-controller session handed over both commits. Local tests used separate servers and synthetic data. The admin and diagnostic checks are in [the reporting guide](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/problems.md).

## Next

1. Physical iPhone, TestFlight 1719. Try Datacenter Dash online, a rematch, plain white drift smoke, and personal music. If it closes, reopen once and note the time. Check [race memory](race-memory.md) and the new reports. Also check phone pairing and the camera on real devices.
2. Both 1.0.0 store versions have copy and eight verified pictures per device class. No build is selected. Confirm the new phone pairing wording and this candidate with the owner. Register the two store versions before release. Only the owner adds for review and releases.
3. [Combine the remaining platform branches](native-overview.md) after 1.0.0. Keep Apple TV paused. Preserve outstanding accounts, signing, and device work in #439 and #89. Do not publish private branches or old admin captures.
