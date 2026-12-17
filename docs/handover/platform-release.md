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

## Shared screens, Game Center, and desktop apps

The second group combines [couch play](platform-couch.md), [Game Center](platform-gamecenter.md), and [desktop](platform-desktop.md). One Mac handler receives both system and Game Center URLs. The dock, controller lights, and controller offer attach to the same room and bridge. Time Trial results keep the leaderboard buttons and the couch button spacing. The Options screen offers one sound output picker. The offline cache lists each startup file once.

The Windows checks map the site to localhost and reject any external address before opening links. Use the manual Apps workflow only. Windows and Linux packages from the checks are for testing. The store descriptions and the new Game Center pictures and words still need owner approval.

- Windows x64 and ARM passed their helper, package, graphics, sharing, and installer checks after the [ARM fixes](platform-desktop.md). The installed test runs against localhost.
- The service worker test passed after removing duplicate startup entries. The cold offline menu drew and all tracks loaded without the network.
- Each of the thirteen unpublished Game Center boards now has its own track key. None of their scores, ranges, or localizations changed. The two activities and thirteen challenges have local artwork and copy. They have not been submitted.

### Combined checks

- The signed Apple archives at 0e5c253c both use race 074efe70bc9db3. The integrated Mac target passed 56 tests. The live build before this change is TestFlight 1780 from 44966760 with race 096146514c5162. Verify that the server accepts that race before the next game deploy.
- The race suite includes the phone seat and score assertions in a two-player cup. Controller menus passed 3,428 Chromium and 1,584 WebKit layouts. Keyboard scrolling and version transitions passed. The title challenge, early startup links, and socket interruption use the fixtures in the first group.
