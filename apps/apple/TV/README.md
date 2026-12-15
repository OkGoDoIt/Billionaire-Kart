# Billionaire Kart for Apple TV (personal sideload only)

**This app can never go to the App Store or TestFlight.** The tvOS SDK has no WebKit, so the app loads the WebKit
that is inside tvOS at run time and drives it through the Objective-C runtime. That is private API (App Store
guideline 2.5.1). It is for the owner's own Apple TV, installed from Xcode. Never archive it (the target sets
`SKIP_INSTALL`, so an archive holds no app), never upload it, and never add it to a CI upload lane.

It runs the same web game as the iPhone app, through the same bridge contract (`docs/native/architecture.md`
section 3), with `platform: 'tvos'`, `form: 'tv'`, and the capabilities `store`, `updates`, `keepAwake`, and `insets`.

## What it does

- Always runs the game from the device, at `bkapp://game/`: the same `../scripts/build-game.sh` copy as the iPhone app, or
  a newer one it downloaded ([offline-updates.md](../../../docs/native/offline-updates.md)). The versions are the iPhone
  app's own file, `../Shared/GameVersions.swift`. Downloads live in `Library/Caches/game/`, which tvOS may empty; the app
  then plays the copy it came with and fetches them again.
- One save across all versions, with compare-and-set. tvOS keeps almost nothing an app writes: the main save lives in
  the app's user defaults (the only local storage tvOS does not purge; Apple documents 500 KB, this app keeps at most
  400 KB there, as UTF-8 data), and time-trial ghosts live in `Library/Caches/save/`, which tvOS may empty when the device is short
  of space (a lost ghost costs a replay, never a record). 64 keys and 20 MB in all.
- Siri Remote: arrows, Select, and Play/Pause reach the game as the keys an Android TV remote sends. Menu is the
  game's Back; on the title screen it leaves to the Home screen (the app asks for that itself, with another private
  call, because WebKit's view would otherwise keep the press). Controllers reach the game through the Gamepad API.
  Swipes on the touch surface do nothing yet: menus move with clicks on the edges of the clickpad, and keep moving
  while an edge is held.
- The picture fills the screen; menus and race displays stay inside tvOS's safe area (60 points top and bottom, 80 at
  the sides).
- No text entry: a focused text field (the online name) opens no keyboard on a TV yet.
- Full screen at 1920x1080, sound without a press, the screen kept awake during a race, a race paused when the app
  is interrupted, and recovery when the game's web process dies (three restarts a minute, then a stop until the app
  comes back to the foreground).

## Build and run

```sh
cd apps/apple/TV && xcodegen generate --spec project.yml
# Simulator (Debug):
xcodebuild -project BillionaireKart-tvOS.xcodeproj -scheme BillionaireKart-tvOS -configuration Debug \
  -destination "generic/platform=tvOS Simulator" -derivedDataPath build/DerivedData build
# Device SDK, no signing (compile check):
xcodebuild -project BillionaireKart-tvOS.xcodeproj -scheme BillionaireKart-tvOS -configuration Release \
  -destination "generic/platform=tvOS" -derivedDataPath build/DerivedData CODE_SIGNING_ALLOWED=NO build
```

On the owner's Apple TV: pair it with Xcode (Window > Devices and Simulators), open the generated project, pick the
Apple TV, and Run. Signing is automatic with team R73F7TNT65. A free or personal provisioning profile expires; run
from Xcode again when it does.

Debug builds only (compiled out of Release): `-BKLiveURL http://localhost:<port>` uses a local game server
for online play and updates; `-BKGameDir <folder>` runs the game from a folder on the Mac; `-BKStartPath <path>` opens that page at launch; `-BKScript <file>`
runs a JavaScript file in every page after it loads; `-BKCmd <file>` polls a command file for remote presses
(`remote select`, `remote menu`, `key Enter`, `js …`, `wait <ms>`).

To relaunch in the Simulator, terminate the app, wait two seconds, then launch it. `simctl launch
--terminate-running-process` sometimes lands on the Home screen: tvOS goes Home when the front app is killed, and when
the new launch gets in first, that step runs after it and covers the app. The app's log says when its scene leaves
(`scene: will resign active`, `scene: in the background`).

The icon and top shelf images are made from the web icon and the title logo by `scripts/make-art.mjs`.
