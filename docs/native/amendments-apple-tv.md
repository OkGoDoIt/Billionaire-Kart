# Amendments from the Apple TV builder

Written on 16 December 2026. The code is in `apps/apple/TV`, `apps/apple/Shared/PadLights.swift`, `src/platform/tv-remote.js`, and
`src/platform/pad-lights.js`. The page cases are in `tools/platform-cases/apple-tv.mjs` (`node tools/platform-check.mjs --only tv`).

1. **The Siri Remote is not a controller.** tvOS counts it as a `GCController`, and WebKit lists every one of those as a gamepad, the
   remote with an empty `mapping`. The Apple TV app runs `Sources/pads.js` in the page before the game: a pad without the
   standard mapping does not exist for the page, nor do its events, and the real ones take places 0 to 3 in the order they
   connected, which are also the app's slots in `pads.changed`. The page needs no change.
2. **A controller's press is not the remote's.** tvOS also turns a controller's buttons into presses (A is Select, B is Menu, X
   is Play/Pause). The two take different ways into the app, so either may come first. The app tells them apart by the moment
   (`Sources/PressOrigin.h`). With a controller connected, a press of the remote that could be a controller's waits 60 ms.
3. **Capability `padLights`**, notice `pad.light {slot, player, color}`: slot as in `pads.changed`, player 1 to 4 or null, color
   `#rrggbb` or null. The page says it when it changes, and again after every `pads.changed`. On Apple devices
   `PadLights.swift` sets the number light and, where there is one, the colored light. The Mac app has no `Pads.swift`, so
   there the same file also sends `pads.changed`, with `rumble: false`.
4. **A remote alone, on any TV,** has tricks by themselves and the steering help, none in a time trial (`tv-remote.js`). Android TV gets this too.
5. **Capability `remoteSteer`** (Apple TV): notice `remote.steer {on}` while a race wants the thumb, and event `remote.steer {x}`, -1 to 1. Only
   with `settings.remoteSteer` at `slide`. It starts at `press`, which is how the remote steered before.
6. **The Apple TV app takes links** (`links`; amendments 19 and 28 say that it does not): `bkart://open/…`, which its Top Shelf uses. It reads `shortcuts.state` for the
   cup that can be continued.
7. **Notice `tv.pads`** goes from `pads.js` to the Apple TV app's log only: what WebKit lists, and what the game sees of it.

## Where this stands (paused on 16 December 2026)

Run in the tvOS 27 Simulator, with controllers made by the Debug build (`pad add …`), never with real ones: WebKit lists a remote with an empty mapping and the
game does not see it; a race with the remote alone; one controller beside the remote; the number light's message; a pretend controller's rumble in the log; the
screen with Try again after five crashes, and Try again; four players. Run in Chromium: the first nine cases of `--only tv`.

Written, type-checked, and not run:

- The fix for a controller's press that counted twice. The Simulator showed the fault, also for X, which counted as Play/Pause. The fix came after that run.
- The thumb on the remote. In the Simulator it steered nowhere; the way it listens was changed after that. Its row in Options does not exist.
- The save in iCloud, links into the app, and the Top Shelf. The Top Shelf built, but nobody has seen it on the Home Screen.
- The cases for the thumb and for a phone beside the remote in `--only tv`, and that whole file after the merges.
- `install.mjs` past its search for an Apple TV, the Release build for a device, and the Apple TV step in `apps.yml`. That step is in the iPhone job and can turn it red.
- The couch features on the TV, and text sizes with two, three, and four panes.
