# Billionaire Kart for Apple TV (personal sideload only)

**This app can never go to the App Store or TestFlight.** The tvOS SDK has no WebKit, so the app loads the WebKit
that is inside tvOS at run time and drives it through the Objective-C runtime. That is private API (App Store
guideline 2.5.1). It is for the owner's own Apple TV, installed from Xcode. Never archive it (the target sets
`SKIP_INSTALL`, so an archive holds no app), never upload it, and never add it to a CI upload lane.

It runs the same web game as the iPhone app, through the same bridge contract (`docs/native/architecture.md`
section 3), with `platform: 'tvos'`, `form: 'tv'`, and the capabilities `store`, `updates`, `updates.kept`, `keepAwake`,
`insets`, `textInput`, `deviceInfo`, `links`, `shortcuts`, `padRumble`, `padLights`, and `remoteSteer`
([amendments-apple-tv.md](../../../docs/native/amendments-apple-tv.md)).

## What it does

- Always runs the game from the device, at `bkapp://game/`: the same `../scripts/build-game.sh` copy as the iPhone app, or
  a newer one it downloaded ([offline-updates.md](../../../docs/native/offline-updates.md)). The versions are the iPhone
  app's own file, `../Shared/GameVersions.swift`. Downloads live in `Library/Caches/game/`, which tvOS may empty; the app
  then plays the copy it came with and fetches them again.
- One save across all versions, with compare-and-set. tvOS keeps almost nothing an app writes: the main save lives in
  the app's user defaults (the only local storage tvOS does not purge; Apple documents 500 KB, this app keeps at most
  400 KB there, as UTF-8 data), and time-trial ghosts live in `Library/Caches/save/`, which tvOS may empty when the device is short
  of space (a lost ghost costs a replay, never a record). 256 keys and 20 MB in all.
- Siri Remote: arrows, Select, and Play/Pause reach the game as the keys an Android TV remote sends. Menu is the
  game's Back; on the title screen it leaves to the Home screen (the app asks for that itself, with another private
  call, because WebKit's view would otherwise keep the press). Controllers reach the game through the Gamepad API.
  tvOS counts the remote as a controller too, and turns a controller's buttons into presses like the remote's. `Sources/pads.js` hides
  the remote from the page, and `Sources/PressOrigin.m` tells whose press it was. The log line `pads: WebKit shows …` says what the page sees.
  In the menus a swipe on the touch surface moves the focus, as a click on an edge of the clickpad does. One flick is
  one step, a finger that keeps travelling makes more at a calm rate, and an edge held down keeps moving. A click is
  never also a swipe, and swipes do nothing on the title or in a race. The distances and times are at the top of `Sources/SwipeSteps.m`.
- Racing with the remote alone: the kart accelerates by itself, clicks on Left and Right steer, Down brakes, Select uses
  the item, and Menu or Play/Pause pauses. The game does this itself on any TV with no controller connected
  (`remoteAlone` in `src/core/input.js`), and tricks and the steering help come with it (`src/platform/tv-remote.js`); a controller takes over as soon as it is connected.
  With `settings.remoteSteer` at `slide`, a thumb that slides steers, and a press on the left or right edge also drifts (`Sources/ThumbSteer.m`).
- Controllers rumble, and show their player's number and color, with the iPhone app's own files (`../Shared/Pads.swift`, `../Shared/PadLights.swift`).
- The Top Shelf (`TopShelf/`): Continue cup, Race with Friends, and every track, each a `bkart://open/…` link.
- A save for each person: see below.
- The picture fills the screen; menus and race displays stay inside tvOS's safe area (60 points top and bottom, 80 at
  the sides).
- Typing: choosing your name in an online room opens tvOS's own full-screen keyboard. Done keeps the name; Menu changes
  nothing. A room code is picked from the letters on the Join screen, as on every device.
- Full screen at 1920x1080, sound without a press, the screen kept awake during a race, a race paused when the app
  is interrupted, and recovery when the game's web process dies (three restarts a minute, then a screen with Try again).

## A save for each person

The app runs as the person whose profile the Apple TV is on (`com.apple.developer.user-management`), so tvOS keeps a save, the
downloads, and the settings apart for each of them. There is no code for it. The save from before belongs to the Apple TV's
default user. iCloud is the person's own as well: the same save as on their iPhone, iPad, and Mac (`../Shared/CloudSave.swift`), and without an
iCloud account the save stays on this Apple TV. To change the person, hold the TV button on the remote and choose one under Control Center; tvOS ends the app, so the save is written
to disk at every pause. A new person starts fresh, and downloads the newest version of the game once.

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

On the owner's Apple TV, once it is paired ([how, and what to try first](../../../docs/native/apple-tv-first-visit.md)), one command from the repository's root builds, signs, installs, and opens it:

```sh
node apps/apple/TV/scripts/install.mjs          # --log stays and shows the app's log; --name "…" when several are paired
```

Signing is automatic with team R73F7TNT65. The install works until the day its provisioning profile ends, which the command prints. In the
last two weeks the app says so once a day on the title or the main menu. Running the command again renews it, and the save stays.
CI only compiles the app (`.github/workflows/apps.yml`).

Debug builds only (compiled out of Release): `-BKLiveURL http://localhost:<port>` uses a local game server
for online play and updates; `-BKGameDir <folder>` runs the game from a folder on the Mac; `-BKStartPath <path>` opens that page at launch; `-BKScript <file>`
runs a JavaScript file in every page after it loads; `-BKCmd <file>` polls a command file for remote presses
(`remote select`, `remote menu`, `key Enter`, `js …`, `wait <ms>`, `net down`, `net up`, `type <text>` into the open
keyboard, `pad add remote`, `pad add controller`, `pad 1 a 200`, `link bkart://open/t/davos/`, and `crash`); `-BKFakePad ps` connects a controller that only writes its
rumble to the log; `-BKLink <url>` opens the app with a link; `-BKFakeCloud <folder>` keeps the iCloud copies in a folder on the Mac; `-BKInstallDays 10` shows the note about the install's end. The rules for swipes, for whose press it was, and for the thumb have their
own checks, which run on the Mac: the command is at the top of each `scripts/test-*.m`.

To relaunch in the Simulator, terminate the app, wait two seconds, then launch it. `simctl launch
--terminate-running-process` sometimes lands on the Home screen: tvOS goes Home when the front app is killed, and when
the new launch gets in first, that step runs after it and covers the app. The app's log says when its scene leaves
(`scene: will resign active`, `scene: in the background`).

The icon and top shelf images are made from the web icon and the title logo by `scripts/make-art.mjs`.
