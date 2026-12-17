# Rooms and platform features

## December 16, 2026

The first group combines the [room links and nearby rooms](platform-rooms.md), [Apple system integration](platform-apple.md), and [Android](platform-android.md) on top of #506. Desktop support, Game Center challenges, and couch play continue separately. No changes to automatic GitHub checks.

- Both signed Apple archives from b0464736 verified, including the iOS extension and the Game Center, associated domain, group session, and cloud key-value entitlements. Both use race 096146514c5162. The six earlier builds are on the live list. Recheck the actual release and register its new build before another race change.
- All 84 combined server tests passed locally. Immediate and long-poll room updates both forbid caching. The room platform cases passed. The save comparison needed the new nearby default. A regression check now verifies that a host who chooses Invited only keeps that choice through a race, settings change, and reload. The longer Mac suite is in progress.
- A host's room name and racer appear on a shared link preview. Nearby rooms can also show the host's chosen name to people on the same network. A system profile does not supply a room name. Apple cloud analytics uses the game's own random value.
- The host needs the new nginx route for /r/. Compare the existing site file first, test the config under the shared nginx lock, and reload that site configuration. Check the active room count immediately before merging. Keep tests local.
- These are TestFlight changes. The owner still handles App Store review and release. Do not change the privacy page or App Privacy answers.

### Additional local checks

- After a graphics interruption during a local Datacenter Dash race, the game reloaded textures in a single sequence of small batches. No scene draw happened while graphics were unavailable or being restored. The test waited for two rendered frames after recovery. This covers the observed interruption, not iPhone memory pressure or a killed process.
- Older Android shells can suggest a device name. A service may also supply an alias before it reports sign-in status. Only a first name actively selected or entered in the editor should reach a room or paired controller from these apps.
- The room preview route was installed under the host configuration lock. The configuration matched the published version before the change, passed its syntax check, and was reloaded with no rooms open.

### Reruns on the combined branch

The full local run was split at failures. The version suite passed with an incompatible room opening its own message and retry. The platform reruns for title, rooms, and away all passed. The challenge now uses a reachable local server, the first links wait for the actual destination, and the dropped socket emits a close event as a browser does. The final Android unit suites passed 83 direct and 82 Play tests. The combined server passed 84 tests. The controller test covered 2,876 Chromium and 1,368 WebKit layouts. Real device audio, Game Center, nearby invitations, and the iPhone memory ceiling need device checks.
