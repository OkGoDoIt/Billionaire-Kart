# Who is driving each kart

16 December 2026, feature branch. Continued the two existing changes from `e6222454` and `83eafef5`. Synced with `18412e44` and kept #500's staged race start. The room's players are passed in at creation, so the first tags already have the right names. The offline shell includes both new modules. The local `npm test` runs `who-check` in addition to #501's checks. No new GitHub checks.

The race version will change. Both `src/game/session.js` and `src/ui/online.js` count toward it. Preserve every supported app version on the live server first.

Pending local checks and review of the three layouts, long names, reconnects, taunts, split screens, and standings. Pictures must use a made-up room. No release from this branch.

The rule check passed for shared play, friends, public races, autopilot, returning players, and unchanged text including wide letters, several scripts, emoji, and markup. Tags now release their canvases with the staged uploads, repaint on demand, and leave the set of active tags at teardown. The local two-player check expects the friend's name above their racer on the results screen.

The two-player check now types a maximum-length name. It asks the friend to land a hit and checks the label, the taunt, the feed, both symbols, and each name in the results. The text check counts each human twice on the lobby with final standings, once on each list. These checks still need the browser.

Compared three layouts on the same crowded section of Silicon Valley on a phone in both orientations, a tablet, a desktop, and two and four panes. [Comparison](../../screenshots/pr-who-is-who/layouts.jpg). Choose C. A lost the third friend to overlap, and B's small racer line faded into the bridge. C keeps friends easy to spot, with distinct symbols and lighter labels for computer drivers. Removed A and B from the game. The tablet picture caught a speech bubble over a label, so it now sits a little lower in that shape. Verify with a new picture.

Draw calls matched before and after in all seven views, including 201 on desktop, 190 upright, and 417 in four desktop panes. The eight tag canvases in the desktop friends scene fell from 127,656 to 95,694 pixels. These measure tag area, not process memory. Disconnect and return, stable colors, rename, safe markup, both edges, and identical pixels after a staged texture release passed in a local browser.

For shared online panes, pass `shared: !!this.net?.shared?.size` into the name rule after pairing the screens. A guest needs the host's name on their kart. The map now uses each player's room color, and the board updates both names and the symbol when a driver changes. Assign each pane's kart its own tag layer, even when a guest drives from another device. Touch uses the Join screen's phone symbol.
