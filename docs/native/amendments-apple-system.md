# Contract amendments: the system around the iPhone, iPad, and Mac apps

Written on 16 December 2026. The Swift side is in `apps/apple/Shared/` (`SystemFeatures.swift` ties it together), `apps/apple/iOS/RoomCall.swift`, and
`apps/apple/Widgets/`. The page's side is `src/platform/cloud.js` (`node tools/platform-check.mjs --only cloud`) and what
[amendments-rooms.md](amendments-rooms.md) describes.

## One save on all devices

1. **Capability `cloudSave`.** Request `cloud.get {}` answers `{values: [text, …]}`, every other device's copy. Notice `cloud.set {value}` is this device's copy,
   sent within three seconds of a change. Event `cloud.changed {value}`: another device's copy arrived.
2. **Every device has a place of its own,** the key `save.<id>` in iCloud's key-value store, and writes nothing else. Merging happens on the page, by the save's own
   rules (`better` and `laterName`), and the result becomes part of this device's copy. So two devices at once, a device that was away for weeks,
   and an old version of the app cannot undo what another one earned. `store.changed {source: 'cloud'}` was reserved for this and is not used.
3. **What goes:** best times, trophies, counters (achievements are counters), and the name typed for friends' rooms with its time. It is a list of what goes, in
   `shared()`: a new part of the save stays on the device until somebody adds it there. Settings, last choices, control lessons, ghosts (too large), a cup
   half way, and the online player stay.

| Case | What happens |
|---|---|
| First launch on a second device, or after a reinstall | The page asks at its start. What iCloud brings later comes as an event, also in the middle of a race. |
| No iCloud account, or iCloud off for the game | The system keeps what is written on the device. When an account comes, it goes there. |
| Another account | This device's copy is written there, and that account's copies come here. Nothing is taken away. |
| A new phone set up from a backup | The id is kept out of backups. If two devices do share a place, the one that notices takes a new one. |
| iCloud is full (1 MB for a game) | Copies that this device has taken in make room, oldest first: all but the 12 newest, or 3 when the system says it is full. A device that comes back writes its copy again. |
| Delete my online data | The forgotten name has a time, like a typed one, and the later time wins on every device. |

### Which devices are one person's

3a. **`account` in `device.info` and `device.changed`** (amendments 41 and 42; iPhone, iPad, and Mac): 32 random hex characters, the same on all devices with one
   iCloud account, so that the statistics count one person and not three devices. It is in the same iCloud store under a key of its own, `person`, and comes from nothing: not the Apple
   Account, not Game Center, not the device. This replaces amendment 45's "no identifier" for this one field.
   - It is made when the page first asks `device.info`, which it does only while statistics are on, and 30 seconds later, because another device's may still be on its way. Until then it is left out, and `device.changed` brings it.
   - The first one made wins. A device that made its own meanwhile takes over the older one. Another iCloud account is another person.
   - Notice `cloud.forget {}`, sent by "Delete my online data", removes it on every device. One from before the deletion never comes back. A new one is made when statistics next ask.
   - Turning statistics off cancels a pending lookup. Account changes restart the wait only if statistics are still on.
   - In `device.changed`, an explicit null clears the previous account from the current visit.

The Apple TV app can use `CloudSave.swift` as it is: `[[BKCloudSave alloc] initWithFolder:<Caches> arrived:]`, `others`, `set:`, and `flush`, and the entitlement
`com.apple.developer.ubiquity-kvstore-identifier` with `$(TeamIdentifierPrefix)com.okgodoit.billionairekart`, the iPhone app's and not its own.

## Ways in

4. **Capability `shortcuts`** feeds the icon's menu and the Dock's (`IconMenu.swift`). iOS shows four entries: Race with Friends and Quick Race from `Info.plist`, and before
   the app has run nothing else, then the first two of: the room, the cup, the last Time Trial.
5. **Siri, Shortcuts, Spotlight, the Action button:** `Intents.swift`, with the phrases in `AppShortcuts.swift`. The tracks are `TrackChoice.swift`, written by
   `scripts/tracks.mjs` with the names of both editions. Every build checks it. Control Center's buttons are in the extension.
6. **All of them are links** (`WaysIn.swift`) and go where a tapped link goes.
7. **`/r/<CODE>`, `/pad/`, and `/play?go=`** open the app (`.well-known/apple-app-site-association`, `LinkRouter.swift`). A Mac hands `/pad/` back to the browser.

## SharePlay

8. A room name suggestion can only come from a name the player chose for the game. Game Center aliases and system account names stay out of the bridge.
   The activity is the room's code, title, and link. The race runs on our server as ever. The room has a **SharePlay** button while the player is on a call,
   the share sheet of a room's link has it always, and two iPhones held together offer the open room. Leaving the room leaves the session, for this player alone.

## The room calls back

9. When the player of a friends' room goes to another app, and somebody else is there or was invited (`holdMs` above 0, amendments-rooms.md), a Live Activity shows the room and how long the seat is kept. iOS itself asks
   `GET /api/rooms/news` ([online-protocol.md](../online-protocol.md)) and wakes the app for the answer. Two requests run: one for people and one for the start,
   both begun as the player leaves, because iOS puts off requests that an app makes in the background, and each in a session of its own, because iOS wakes an app only when a whole session is done. It ends when the player is back or closes the game, the last friend has left, the seat is gone, or the room has
   closed. Each reply belongs to one Live Activity, and the player's token goes only in the request header. No permission is asked. If iOS does not wake the app, the activity only counts down.

## The iPad's menu bar

10. `iOS/MenuBar.swift`, with the Mac's items and `menubar.state` (amendment 63). Edit and Window are the system's.

## Trying it

| Launch argument | What it does |
|---|---|
| `-BKFakeCloud <folder on the Mac>` | That folder in place of iCloud: two simulators, or a simulator and the Mac app, share a save |
