# Apple platform work, December 16, 2026

The [Apple system contract](../native/amendments-apple-system.md) covers the shared save, ways to start a race, SharePlay, and Live Activities. The [room contract](../native/amendments-rooms.md) describes invitation links and the events the apps receive.

The initial integration at e3c61f56 built for generic iOS in Store configuration with signing disabled. The Mac test target also ran the shared cloud, room, bridge, and link tests. All 38 tests passed. This covered the local model of the cloud store, with no Apple account.

Follow-up checks cover a delayed account lookup interrupted by opt-out, deletion, or an account change, room credentials in headers only, replies to the correct Live Activity, and system aliases kept out of room suggestions. The player can still type their own name in the game. A new launch refreshes the icon menu even when there is no saved room or cup. Crash queues and the player's sound preference remain part of the bridge.

At c226b451 all 43 Mac tests passed. The cloud browser case initially stopped before the simulated deletion because the live mode rejects arbitrary localhost ports. Running that case in the app’s bundled mode reached the local stub. `node tools/platform-check.mjs --only cloud` passed, including erasure and 200 three-device trials with no lost records or further writes after convergence.

## What needs devices

- Check that the iOS and macOS profiles include Group Activities and the same iCloud key-value store. The iOS app embeds a separate widget extension.
- With two devices, sign in to the same iCloud account and make different records offline. Check that both appear after reconnecting and that the same devices can occupy separate seats.
- Open a private room, switch to Messages, and have another player join and start the race. Check the Lock Screen, the Dynamic Island, and a quick return to the game and back. Try again with Live Activities disabled.
- Try the share sheet and SharePlay on a FaceTime call. Check the sound, a canceled invitation, and leaving the room.
- Launch a race from Siri, Spotlight, the icon menu, the Dock, and Control Center with the game open and closed. Check the iPad menu during a race and with a sheet open.

No store operations, account changes, or uploads were performed.
