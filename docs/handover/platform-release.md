# Rooms and platform features

## December 16, 2026

The first group combines the [room links and nearby rooms](platform-rooms.md), [Apple system integration](platform-apple.md), and [Android](platform-android.md) on top of #506. Desktop support, Game Center challenges, and couch play continue separately. No changes to automatic GitHub checks.

- Both signed Apple archives from b0464736 verified, including the iOS extension and the Game Center, associated domain, group session, and cloud key-value entitlements. Both use race 096146514c5162. The six earlier builds are on the live list. Recheck the actual release and register its new build before another race change.
- All 84 combined server tests passed locally. Immediate and long-poll room updates both forbid caching. The room platform cases passed. The save comparison needed the new nearby default. A regression check now verifies that a host who chooses Invited only keeps that choice through a race, settings change, and reload. The longer Mac suite is in progress.
- A host's room name and racer appear on a shared link preview. Nearby rooms can also show the host's chosen name to people on the same network. A system profile does not supply a room name. Apple cloud analytics uses the game's own random value.
- The host needs the new nginx route for /r/. Compare the existing site file first, test the config under the shared nginx lock, and reload that site configuration. Check the active room count immediately before merging. Keep tests local.
- These are TestFlight changes. The owner still handles App Store review and release. Do not change the privacy page or App Privacy answers.
