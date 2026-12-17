# Bug fixes of 16 December 2026

**All of this is merged and live** (#499 with #495, and #500). The rest is history, and what still needs a real device.

## #495, `claude/version-one`

Rooms that stay open, your own name, apps that start or say why not. Reviewed and approved. Its `app-bridge` ended with two failures. **Both were faults in the check, not in the game, and both are fixed on #499** (`3fc4a5d6`):

1. The store edition's case asked for a friend's typed name after moving to a public room, which forgets typed names on purpose.
2. The new name and pick cases ran in a browser that had gone full screen at the first tap, as GitHub's does, and then cannot be resized.

The same commit fixes a small real error: a race that started while the title was still coming up threw "Cannot read properties of null (reading 'pass')".

## #499, `claude/bug-fixes-1`

On top of #495, so merging it lands both. Apple Park online, track picks and rules that stay, best times set while signed out of Game Center, the controller badge, an id of its own for the downloaded Mac app, and `testflight.mjs` keeping each build's race version.

## Not proven, and needs a real device

- The player's own music going on during a race: in the Simulator, iOS never told the app about other sound. If it does not on a phone, all is as before. In Console, filter on `com.okgodoit.billionairekart` and read the line `audio: at launch`.
- The message after a failed start, on an iPad.
- On an iPad, whether the Back button is clear of the window buttons. Nothing was changed for it.

## What the fixes taught

- The server had its own list of tracks, and it lacked Apple Park. A test now keeps its tracks, racers, and cups equal to the game's. If somebody changed the Tracks setting in the live `/admin`, add `apple-park` there by hand.
- Safari does not focus a button for a tap.
