# Who is driving each kart

16 December 2026, feature branch. Continued the two existing changes from `e6222454` and `83eafef5`. Synced with `18412e44` and kept #500's staged race start. The room's players are passed in at creation, so the first tags already have the right names. The offline shell includes both new modules. The local `npm test` runs `who-check` in addition to #501's checks. No new GitHub checks.

The race version will change. Both `src/game/session.js` and `src/ui/online.js` count toward it. Preserve every supported app version on the live server first.

Pending local checks and review of the three layouts, long names, reconnects, taunts, split screens, and standings. Pictures must use a made-up room. No release from this branch.

The rule check passed for shared play, friends, public races, autopilot, returning players, and unchanged text including wide letters, several scripts, emoji, and markup. Tags now release their canvases with the staged uploads, repaint on demand, and leave the set of active tags at teardown. The local two-player check expects the friend's name above their racer on the results screen.

The two-player check now types a maximum-length name. It asks the friend to land a hit and checks the label, the taunt, the feed, both symbols, and each name in the results. The text check counts each human twice on the lobby with final standings, once on each list. These checks still need the browser.
