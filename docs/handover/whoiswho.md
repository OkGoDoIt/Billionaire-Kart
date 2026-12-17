# Who is driving each kart

16 December 2026, feature branch. Continued the two existing changes from `e6222454` and `83eafef5`. Synced with `18412e44` and kept #500's staged race start. The room's players are passed in at creation, so the first tags already have the right names. The offline shell includes both new modules. The local `npm test` runs `who-check` in addition to #501's checks. No new GitHub checks.

The race version will change. Both `src/game/session.js` and `src/ui/online.js` count toward it. Preserve every supported app version on the live server first.

Pending local checks and review of the three layouts, long names, reconnects, taunts, split screens, and standings. Pictures must use a made-up room. No release from this branch.
