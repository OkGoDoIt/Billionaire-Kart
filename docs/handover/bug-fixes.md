# Bug fixes on their way (16 December 2026)

## #495, `claude/version-one`

Rooms that stay open, your own name, apps that start or say why not. Reviewed and approved. Everything passed except `app-bridge`, which ended with two failures:

1. **"store edition: a friends' room has the field with the name typed before, sends it once..."** Everything that the message prints is right, so the part that failed is probably the count of `name` messages sent (`names.length === 1` in `tools/platform-check.mjs`). The case opens the name field and then moves the room on, which may send the name a second time. Find out whether that is the game (fix `src/ui/online.js` or `room-name.js`) or only the test.
2. **`page.setViewportSize: ... To resize minimized/maximized/fullscreen window, restore it to normal state first`.** A browser error in the check itself, after which the rest of it did not run.

## #499, `claude/bug-fixes-1`

On top of #495, so merging it lands both. Apple Park online, track picks and rules that stay, best times set while signed out of Game Center, the controller badge, an id of its own for the downloaded Mac app, and `testflight.mjs` keeping each build's race version.

## Not proven, and needs a real device

- The player's own music going on during a race: in the Simulator, iOS never told the app about other sound. If it does not on a phone, all is as before. In Console, filter on `com.okgodoit.billionairekart` and read the line `audio: at launch`.
- The message after a failed start, on an iPad.
- On an iPad, whether the Back button is clear of the window buttons. Nothing was changed for it.

## What the fixes taught

- The server had its own list of tracks, and it lacked Apple Park. A test now keeps its tracks, racers, and cups equal to the game's. If somebody changed the Tracks setting in the live `/admin`, add `apple-park` there by hand.
- Safari does not focus a button for a tap.
