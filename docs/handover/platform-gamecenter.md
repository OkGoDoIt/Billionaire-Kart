# Game Center integration, December 16, 2026

The [bridge contract](../native/amendments-gamecenter.md) and [App Store setup and two-account checks](../../apps/apple/AppStore/game-center.md) describe invitations and 150cc challenges. The app keeps sign-in prompts on the title or main menu and takes invitations through the existing link queue. A player can type a room name. The app supplies no Game Center name or account id to the page or game server.

[The Apple app](../../apps/apple/Shared/Services.swift) submits each valid 150cc Time Trial finish to GameKit if the player is authenticated at the finish. Game Center handles offline delivery and keeps the best score. Signed-out times stay in local records. The app never replays them on sign-in or restart because a submission can consume a challenge attempt. Successful online data deletion removes any legacy retry file. Game Center retains its own submitted results.

The challenge button only appears for boards the app can challenge. On older systems the fallback URL opens the Time Trial flow for track selection.

## Checks

- `node apps/apple/scripts/gamekit.mjs --check` passed with 32 achievements, 990 points, and 13 boards. The store resources link the right 13 challenges and leaderboards to Time Trial. Both activity images and all 13 challenge images were present in the local art directory.
- The [before and after captures](../../screenshots/pr-gamecenter/) show the Time Trial results and Records in phone, tablet, and desktop layouts. These are synthetic examples from the feature branch.
- At d0fdf3c8, the Mac test target passed 52 tests, including nine for Game Center. `node tools/platform-check.mjs --only gamecenter` passed on a local test server. The phone and desktop checks exercised both buttons, all 13 boards, and slower attempts. Separate cases covered later sign-in, partially configured challenges, opening links, and successful and failed data deletion. No page errors were reported.
- Real Apple accounts are needed to verify Apple’s sheets, the access point, challenge attempts, and joining a friend from the Games app while running or closed.

The original change included no store submission or real account testing. See the [December 21 device checks](apple-followup.md#apple-checks-on-december-21-2026) for subsequent hardware and simulator results.
