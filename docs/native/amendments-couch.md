# Amendments from the couch work

Written on 16 December 2026, for playing on one screen: cups, phones, and controllers.

## Bridge

- **`pads.changed`** takes slots 0 to 7, the family `deck` (a Steam Deck's own controls: A, B, X, Y, L1, R1, L2, R2), and the
  optional `hide: ['054c:0ce6', …]`, the vendor and product of the controllers that Steam shows a second time as its own virtual
  ones (28de:11ff). The page leaves those out while a virtual one is there. With `28de:11ff` in the list it is the other way
  round: Steam's is left out while a real one is there. Every list of controllers in the game is `gamepads()` in
  `src/platform/haptics.js`, at most eight. Seats stay at four.
- **`keyboard.layout { keys: { KeyW: 'Z', … } }`**, an event from an app whose web view cannot say (`setPrinted` in
  `src/core/keyboard.js`). Digits keep their digit. Keys still work by their place.
- **`pad.offer { url }`** (capability `padOffer`): the address of the controller page while its code is on the screen, and
  `{ url: null }` when it goes.
- **`app.state`** says screen `pad` while this phone is a controller for another screen, `phones` on Join with a phone.
- **`screen.keepAwake`** is also asked for while somebody at a phone has pressed something in the last ten minutes.

## The save

- A cup that is under way has a save key of its own, `billionaire-kart-v2:cup`, so that every app holds it (an Apple TV keeps
  nothing else). It is written at each race start and after each result, and as `{ at, over: true }` when the cup has ended. It is
  offered for a week. `src/game/resume.js` reads it as it would a stranger's.
- `last.trialTrack` is the track of the last Time Trial, for `shortcuts.state`.

## Not in the save

- `bk-room`: the room this player was in a moment ago, with the time and how long the server holds the seat. In an app it is in
  localStorage, in a browser in the tab's own sessionStorage. At the next start, and only within that time, the game goes back
  to the room (`App.comeBack`).
- `bk-pad-screen`, the key of the phones paired with this screen, is in localStorage in an app, so they are back after it was closed.

## Pads inside an app

A `/pad/#CODE` link opens the controller page's own screen over the game (`App.openPad`, `src/pad/app.js`). The game stands still,
hidden and silent, with a race of the player's own paused, and is there again exactly as it was. Both the overlay and the dedicated
controller page (`pad/index.html` and `src/pad/main.js`) ship in the app. They share `src/pad/page.js`, `src/pad/phone.js`,
and `styles/pad.css`. The overlay uses the app’s own names and pictures. The dedicated page also loads its pictures from
the bundled edition and checks the saved reporting preference before sending any statistics.
