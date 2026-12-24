# The native apps

How to build, run, test, extend, and release the Billionaire Kart apps. Start here. Commands run from the repository root unless a block changes folder first. Written 15 December 2026.

## What exists

Each app is a small hand-written shell around the same web game. The shell shows the game in a web view and supplies what a web page cannot do: one save kept by the app, links, haptics, sharing, Game Center, and window control.

| App | Folder | Made of | Runs on |
|---|---|---|---|
| iPhone and iPad | `apps/apple/` | Swift, WKWebView, XcodeGen | iOS and iPadOS 17 and later |
| Mac App Store | `apps/apple/Mac/` | Swift, AppKit, WKWebView, in the iPhone app's Xcode project | macOS 14 and later |
| Android | `apps/android/` | Kotlin, Android WebView, Gradle | Phones, tablets, and TVs, Android 8 and later |
| Desktop, outside the stores | `apps/desktop/` | Electron, `@electron/packager` | Windows, macOS, Linux, and Steam Deck |
| Apple TV, personal only | `apps/apple/TV/` | Objective-C and the WebKit inside tvOS, loaded at run time | The owner's own Apple TV, installed from Xcode |

The Apple TV app uses private API. It can never go to the App Store or TestFlight. [Its README](../apps/apple/TV/README.md) covers it.

The idea in one paragraph: every app carries a complete copy of the game, stamped with the commit it was built from, and always runs the game from the device. With a connection it quietly downloads the files that changed on `https://billionaire-kart.okgodoit.com`, checks them, and uses the new version from the next launch, online or offline. Only online play talks to the server. Everyone in a race must have the same race code, so a copy that has fallen behind updates on the way into Online. All versions share one save, which the app holds. [native/offline-updates.md](native/offline-updates.md) has the rules. The page and the app talk only through one contract, `window.BKShell`. The web half is `src/platform/`, and it does nothing in a normal browser.

The design record is in [docs/native/](native/). When its files disagree, this order wins:

1. [offline-updates.md](native/offline-updates.md), for where the game comes from and how it updates
2. [amendments.md](native/amendments.md), with later parts over earlier ones
3. [lead-decisions.md](native/lead-decisions.md)
4. [architecture.md](native/architecture.md), the full specification

[phone-controller.md](native/phone-controller.md) covers phones as controllers for a race on another screen. `docs/native/research/` is background. The record is not edited to match the code. Differences go in the amendments.

## Build, run, and test on this Mac

### Before the first build

- Run `npm ci` at the repository root. The iOS build reads the game's tracks, and they need the `three` package. In a worktree, linking the main checkout's `node_modules` also works.
- **Commit before you build an app.** The bundled copy comes from the committed `HEAD` (`tools/build-site.mjs --stamp`), never from the working tree. An uncommitted web change is not in the app.
- At most four heavy jobs may run on this Mac at once, counting every session. Put `node tools/with-slot.mjs` in front of every build, as below. The repository's own tools (`tools/*-check.mjs`, `npm test`) take a slot themselves. While a simulator, emulator, or app window is running the game, hold a slot for it: `node tools/with-slot.mjs sleep 1500` in another shell, and stop it when you are done. Stopping it stops the command and all that it started, and only then is the slot free.

Debug switches work only in development builds: an Xcode Debug build, an Android debug APK, or an unpackaged desktop run. Release builds ignore them. A local server's address must look like `http://localhost:5210`. The server it points at is described under "Testing a web change inside the apps".

### iPhone and iPad

Needs Xcode 27 and XcodeGen. `project.yml` is the source; the `.xcodeproj` is generated and ignored.

```sh
cd apps/apple
xcodegen generate --spec project.yml

# Debug build for the Simulator
node ../../tools/with-slot.mjs xcodebuild -project BillionaireKart.xcodeproj -scheme BillionaireKart-iOS \
  -configuration Debug -destination "generic/platform=iOS Simulator" -derivedDataPath build/DerivedData build

# Unit tests
node ../../tools/with-slot.mjs xcodebuild test -project BillionaireKart.xcodeproj -scheme BillionaireKart-iOS \
  -destination "platform=iOS Simulator,name=BK Native iPhone" -derivedDataPath build/DerivedData

# Release build without signing: a compile check
node ../../tools/with-slot.mjs xcodebuild -project BillionaireKart.xcodeproj -scheme BillionaireKart-iOS \
  -configuration Release -destination "generic/platform=iOS" -derivedDataPath build/DerivedData \
  CODE_SIGNING_ALLOWED=NO build
```

Run it, still in `apps/apple`. The simulators are `BK Native iPhone` and `BK Native iPad` (iOS 27.0).

```sh
open -a DeviceHub                    # Xcode 27's simulator window; leave it out to run without one
xcrun simctl boot "BK Native iPhone"
xcrun simctl install "BK Native iPhone" build/DerivedData/Build/Products/Debug-iphonesimulator/BillionaireKart.app
xcrun simctl launch "BK Native iPhone" com.okgodoit.billionairekart -BKLiveURL http://localhost:5210
xcrun simctl spawn "BK Native iPhone" log stream --style compact \
  --predicate 'subsystem == "com.okgodoit.billionairekart"'
```

For a real device, open the generated project in Xcode and Run. Signing is automatic with team `R73F7TNT65`, and Xcode must be signed in to that team.

| Launch argument | What it does |
|---|---|
| `-BKLiveURL http://localhost:5210` | Uses a local server, for online play and for updates |
| `-BKGameDir "$PWD/../.."` | Runs the game from that folder on the Mac, here the working tree, so an edit shows on reload |
| `-BKGameUpdates NO` | Does not look for a newer version of the game |
| `-BKStartPath /apps/shared/probe.html` | Opens that page in place of the game |
| `-BKTestLink "bkart://open/?room=BCDF"` | Delivers a link at launch, and again 5 seconds later |
| `-BKScript <file>` | Runs a JavaScript file from the Mac in each page after it loads |
| `-BKFakeHaptics YES` | Offers haptics in the Simulator and logs each effect |
| `-BKFakePad xb` | Adds a pretend controller (`xb`, `ps`, `nin`, or `other`) and logs its rumble |
| `-BKOtherAudio YES` | Behaves as if the player's own music were playing, which the Simulator never reports |
| `-BKFakeGameCenter YES` | Adds a pretend signed-in player; unlocks and times are logged, never sent |
| `-BKFakeSignIn 8` | The pretend player signs in after 8 seconds |
| `-BKFakeActivity friends=000-443` | A Game Center invitation opened the app, here to the room BCDF; `trial=bk.tt150_davos` is a challenge ([amendments-gamecenter.md](native/amendments-gamecenter.md)) |
| `-BKShowTVScreen YES` | Previews the bundled phone controller without a display |
| `-BKFakeCloud <folder>` | A folder on the Mac in place of iCloud: two simulators, or a simulator and the Mac app, share a save |
| `-BKSelfTest <name>` | Runs one scripted check: `foreign-origin`, `motion-tap`, or `reload-tap` |

### Play on TV

Open **How to play → Play on TV** or launch with `-BKStartPath '/index.html?go=tv'`. AirPlay and HDMI are system connections. Connecting a compatible display moves the game automatically. The iPhone or iPad runs the [shared phone controller](../src/pad/page.js) locally. Tap **Play here** for ordinary mirroring until the display disconnects, or pick **Play on TV** to switch back sooner. Mac and web players can use the setup guide and the existing controllers. See [player scenarios and screenshots](research/play-on-tv.md) and the [bridge contract](native/architecture.md#3614-externaldisplay--play-on-tv-ios-android).

Run `node tools/platform-check.mjs --only tv` from the repository root for web setup, transfer, cancellation, failure, retry, split input, gamepad loss, and older app behavior. Give a booted iPhone or iPad Simulator an external display for the native checks.

```sh
xcrun simctl io "BK Native iPhone" screenConfig --display=external geometry 1920x1080
xcrun simctl io "BK Native iPhone" screenConfig --display=external power on     # power off unplugs it
```

1. Connect before launching, from Main, mid-race, and from **Time Trial → Pause → Options → Play on TV**. The app should move automatically in each case. A paused trial returns to Pause on the TV. The phone shows the same racer card, arrows, and OK as a paired phone.
2. Check that arrows and OK work immediately on Main. Start a race, use Skip, drive, use an item, pause, and resume. Switch the gas side in Options. Test both orientations.
3. Tap **Play here** on the controller. Check that resuming and opening menus leave the game on the phone. Reconnect the display to switch back automatically, then power it off while holding GO. A local race should return paused. Resume and verify the same race and released controls. Online racers continue.
4. With a local server, choose **With friends**. Verify the host is a TV, a second phone scanning the invitation joins its screen, and both drivers control their own karts.

Debug scripts can post `debug.tvButton` with `{name}` for `up`, `down`, `left`, `right`, `confirm`, `gas`, `steerLeft`, `steerRight`, `brake`, `item`, `release`, `pause`, and `here`. Capture either screen with `xcrun simctl io "BK Native iPhone" screenshot --display=external tv.png` or `--display=internal`. These scripts exercise the bridge and game. These debug presses operate the actual controller page. The platform tests check both touch zones together, and the Swift tests cover the display report and controller data. Use physical devices for the checks below.

**Android.** An emulator can simulate the TV, and a debug build treats it as one. The size and density are up to you, and `none` unplugs it.

```sh
"$ADB" shell settings put global overlay_display_devices 1920x1080/320
"$ADB" shell settings put global overlay_display_devices none
"$ADB" logcat -s BKShell | grep tv:        # which screens it found, what it took them for, and every step of a move
```

Go through the same four steps, then leave the app and come back, lock and unlock the phone, turn it, and fold it. The simulated TV also draws a small preview on the phone, which is not part of the app. `debug.tvButton` works here, too. `TvSwitchTest.kt` covers what an emulator cannot show: other kinds of screens, a window that is refused, and pages that crash.

Build output is in `apps/apple/build/`: the stamped game in `Game/`, Xcode's output in `DerivedData/`.

### Mac App Store

The target `BillionaireKart-macOS` in the same `project.yml`. It shares `apps/apple/Shared/` and the bundle ID with the iPhone app, because App Store Connect keeps both in one record. Haptics, controller handling, and separate handset controls are specific to iOS. The Mac app and Electron use the same menu bar, one game window, and a pause when another app takes the keyboard. **Help → Play on TV** explains sharing the window and extending the desktop.

```sh
cd apps/apple
xcodegen generate --spec project.yml

# Debug build with the normal game; the scheme "Billionaire Kart (Mac App Store)" has the store's edition (Store Debug, Store)
node ../../tools/with-slot.mjs xcodebuild -project BillionaireKart.xcodeproj -scheme BillionaireKart-macOS \
  -configuration Debug -destination "generic/platform=macOS" -derivedDataPath build/DerivedData -allowProvisioningUpdates build

# Unit tests, on this Mac
node ../../tools/with-slot.mjs xcodebuild test -project BillionaireKart.xcodeproj -scheme BillionaireKart-macOS \
  -destination "platform=macOS" -derivedDataPath build/DerivedData -allowProvisioningUpdates

# Run it, with a file for its log lines
open -n "build/DerivedData/Build/Products/Debug/Billionaire Kart.app" --stdout /tmp/bk-mac.log \
  --args -BKLiveURL http://localhost:5210 -BKFakeGameCenter YES
```

The launch arguments are the iPhone app's: `-BKLiveURL`, `-BKGameDir`, `-BKGameUpdates`, `-BKStartPath`, `-BKTestLink`, `-BKScript`, and the three for a pretend Game Center. A folder or a script must be under `/Users` or `/private/tmp`: a Debug build may read those (`Mac/Debug.entitlements`), a Store build nothing outside its own container. A script can press real keys, click, and use the menu bar through the notices in `Mac/DebugTools.swift`.

- **The save** is in `~/Library/Containers/com.okgodoit.billionairekart/Data/Library/Application Support/save/`, apart from the Electron app's. All builds of this app share it, and the window's place (`window.json`) is beside it.
- **What it may do** is in `Mac/BillionaireKart.entitlements`, with the reason for each line. Controllers need none.
- **The icon** is `Mac/AppIcon.icon`, an Icon Composer file with the square 1024-pixel picture in it. macOS 26 and later give it their own shape, and Xcode draws the rounded icon with its margin for macOS 14 and 15. The picture is a copy of the iPhone app's: the icon compiler does not follow a link.
- **Frame rate:** WebKit draws a page at no more than 60 frames a second, on a 120 Hz display too, and has no public switch for it. The Electron app follows the display.
- **Links:** every build makes itself known to the system for `bkart://`. Afterwards, forget a copy with `/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u <the app>`.

### Apple TV

[apps/apple/TV/README.md](../apps/apple/TV/README.md) has its build commands and launch arguments. The simulator is `BK Native tvOS probe` (tvOS 27.0). Its log subsystem is `com.okgodoit.billionairekart.tv`.

### Android

Needs JDK 17 and the Android SDK. Gradle comes from the committed wrapper. The two exports are enough. Android Studio also wants `apps/android/local.properties` (ignored by git) with the line `sdk.dir=/opt/homebrew/share/android-commandlinetools`.

```sh
cd apps/android
export JAVA_HOME=/opt/homebrew/opt/openjdk@17
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools

# JVM unit tests and a debug APK that uses a local server
node ../../tools/with-slot.mjs ./gradlew :app:testDirectDebugUnitTest :app:assembleDirectDebug -PbkLiveUrl=http://localhost:5210

# Release APK of the website's download: minified and linted, and unsigned unless a key is set
node ../../tools/with-slot.mjs ./gradlew :app:assembleDirectRelease
```

There are two flavors with one app id: `direct`, the download from the website, and `play`, for Google Play. Both have the game as on the website. `-PbkPlayEdition=store` builds `play` with the App Store's edition instead.
`:app:assemblePlayDebug` builds the second one to look at. [amendments-android.md](native/amendments-android.md) says how they differ.

Run it in the same shell. The emulators are `BK_Native_Phone`, `BK_Native_Tablet`, and `BK_Native_TV`. Add `-no-window` to the emulator for a headless run.

```sh
$ANDROID_HOME/emulator/emulator -avd BK_Native_Phone -gpu host -no-snapshot -no-boot-anim -port 5560 &
ADB="$ANDROID_HOME/platform-tools/adb"; export ANDROID_SERIAL=emulator-5560
"$ADB" wait-for-device
"$ADB" install -r app/build/outputs/apk/direct/debug/app-direct-debug.apk
"$ADB" reverse tcp:5210 tcp:5210        # the emulator's localhost:5210 is now the Mac's
"$ADB" shell am start -n com.okgodoit.billionairekart/.MainActivity
"$ADB" logcat -s BKShell BKBridge BKPads BKHaptics BKShare BKRoom BKServices
```

Use `adb reverse`, not `10.0.2.2`: the app and the game accept only `localhost` as a local server.

| Gradle property | Intent extra for `am start` | What it does |
|---|---|---|
| `-PbkLiveUrl=http://localhost:5210` | `--es bkLiveUrl http://localhost:5210` | Uses a local server, for online play and for updates |
| (none) | `--es bkGameFrom http://localhost:5210` | Runs the game's files from that server, so an edit shows on reload |
| `-PbkGameUpdates=false` | `--ez bkGameUpdates false` | Does not look for a newer version of the game. The property works in release builds too |
| `-PbkStartPath=/apps/shared/probe.html` | `--es bkStartPath /apps/shared/probe.html` | Opens that page in place of the game |
| (none) | `--ei bkMinWebView 999` | Shows the "Update needed" screen |
| (none) | `--ez bkEarlyEngine false` | Starts the web engine with the first WebView, as before, to compare the launch |
| (none) | `--ez bkFakePlayGames true` | `play` flavor: a pretend game service that logs what it is told |

The extras change a debug APK without a rebuild. Force-stop the app first, so that it starts fresh.

```sh
# Run JavaScript or inspect the page: open chrome://inspect in Chrome, or forward the devtools socket
"$ADB" forward tcp:9232 localabstract:webview_devtools_remote_$("$ADB" shell pidof com.okgodoit.billionairekart)
# A link
"$ADB" shell am start -a android.intent.action.VIEW -d "bkart://open/?room=BCDF" com.okgodoit.billionairekart
```

`apps/android/tools/virtual-pad.sh` plugs a virtual controller with rumble into an emulator. The script's header explains it. Build output and test reports are in `apps/android/app/build/`.

### Desktop

Needs Node 22.12 or later. `npm ci` does not always fetch the Electron program, so the second command does.

```sh
cd apps/desktop
npm ci
node node_modules/electron/install.js
npm test                       # unit tests, plain Node
npm run game                   # puts the stamped game copy in apps/desktop/game
BK_LIVE_URL=http://localhost:5210 npm start -- --remote-debugging-port=9230 --user-data-dir="$HOME/.bk-desktop-a"
```

Test packages default to the local server on port 5210, identify themselves as development builds, and skip game and app updates. A Mac signed with Developer ID or a direct Windows or Linux build made with `BK_RELEASE=1` uses the release server and updates. Store builds follow the store rules. To package offline, set `BK_ELECTRON_ZIP_DIR` to the folder of cached Electron archives.

An unpackaged run without `--user-data-dir` uses the same save folder as an installed app. Pass an absolute folder to keep tests apart, and a second folder for a second player. The app logs to the terminal, and its lines start with `[bk]`.

| Setting | What it does |
|---|---|
| `BK_LIVE_URL=http://localhost:5210` | Uses a local server, for online play and for updates |
| `BK_GAME_DIR=<folder>` | Runs the game from that folder, such as the working tree, so an edit shows on reload |
| `BK_GAME_UPDATES=0` | Does not look for a newer version of the game. When packaging, it makes a package that never does |
| `BK_START_PATH=/__dev/probe.html` | Opens the bridge probe page in place of the game |
| `BK_EXTERNAL_DRY=1` | Logs links to the system browser instead of opening them |
| `SteamDeck=1` | Behaves as on a Steam Deck in gaming mode: full screen, and no window options. Packages read this one too. |
| `BK_STEAM=standin` | Plays with a pretend Steam and logs what it is told. `BK_STEAM=480` uses the real one with Valve's test app ([steam.md](native/steam.md)) |
| `BK_EDITION=store` | For `npm run game` and for packaging: the edition with altered names |

Package it, then start the package in its self-test:

```sh
node ../../tools/with-slot.mjs node scripts/package.mjs mac arm64    # or: mac universal, win x64, linux x64, linux arm64
node ../../tools/with-slot.mjs "out/Billionaire Kart-darwin-arm64/Billionaire Kart.app/Contents/MacOS/Billionaire Kart" \
  --smoke="$PWD/out/smoke.json" -ApplePersistenceIgnoreState YES
```

The self-test boots the shipped copy in a hidden window with a throwaway save, prints one line of JSON, and exits 0 or 1. With a path it also writes the line there and a picture beside it. `BK_SOFTWARE_GL=1` renders without a GPU on Windows and Linux; it does not work on macOS. The last switch is for macOS alone. Without it, macOS asks whether to reopen windows after a run that was cut off, and the self-test waits for an answer until it times out.

Packages go to `apps/desktop/out/`. Every `.js` file in `apps/desktop/` itself is in the package. A new feature is a file with `attach(kit)`, named in `FEATURES` in `main.js`. [windows.md](native/windows.md) and [linux.md](native/linux.md) have what each system adds. `--smoke-race` makes the self-test also drive the start of a race.

## Testing a web change inside the apps

Run the app straight from the working tree: `-BKGameDir` on iOS and Apple TV, `BK_GAME_DIR` on the desktop, and `bkGameFrom` on Android, which needs the server below. A reload then shows an uncommitted edit, and the app does not look for updates to it. Online play and updates need a local server. It needs Postgres and the .NET 10 SDK. The ports are 5210, and 5212 for a second server. The game offers Online on those; the server's own default, 5105, is not on its list. Port 5211 belongs to `tools/net-bot.mjs`. Check that a port is free with `lsof -iTCP:5210 -sTCP:LISTEN`.

```sh
W=$(git rev-parse --show-toplevel)
createdb billionaire_kart_native                 # once; use billionaire_kart_native2 for port 5212
node tools/with-slot.mjs dotnet build server -v q -nologo
ASPNETCORE_ENVIRONMENT=Development \
ConnectionStrings__Kart="Host=localhost;Database=billionaire_kart_native" \
Kart__StaticRoot="$W" Kart__AdminToken=dev \
dotnet "$W/server/src/BillionaireKart.Server/bin/Debug/net10.0/BillionaireKart.Server.dll" \
  --contentRoot "$W/server/src/BillionaireKart.Server" --urls http://localhost:5210
```

Then check `http://localhost:5210/healthz`, and start an app with its local address. The working tree has no `race.txt`, so the server accepts every copy of the game, and no `bundle.json`, so there is nothing to update to.

1. **A web change:** run the app from the working tree, as above.
2. **The shipped copy:** commit, rebuild the app, and start it without those switches.
3. **No connection:** point the app at `http://localhost:5299`, where nothing listens. Everything but Online must work, with the save intact.
4. **The bridge itself:** open the probe page with the start-path switch. It lists what the app offers, runs its checks, and has a button for every command. It is never published.

### Trying an update

`tools/site-variants.mjs` makes deploys to practice with, from the committed `HEAD`:

```sh
node tools/site-variants.mjs /tmp/bk-sites a=same b=race@10 c=words@20 broken=broken@30
ln -sfn /tmp/bk-sites/a /tmp/bk-sites/current        # the site "serves" this one
```

Start the server with `Kart__StaticRoot=/tmp/bk-sites/current` and build the app from the same commit. To deploy, point the link at another folder. The server takes the new race version within two seconds. The app looks three seconds after its title is up, and its log lines about this start with `versions:` and `load:`. `b` changes the race code and the words on the title, `c` only the words, and `broken` does not start. `fit` has an online module that does not load into a page from before it. `node tools/version-check.mjs` runs the browser side of all this by itself, in Chrome and in Safari's engine.

### Online play across apps

Point every client at the same server: an app, a second app, and a browser at `http://localhost:5210/`. In one, choose Online, then Race with Friends. In another, choose Join with a code. The iOS Simulator shares the Mac's network. Android needs `adb reverse`. Two desktop windows need two `--user-data-dir` folders and two debugging ports.

Keep to one app and one browser at a time, because each counts as a heavy job. Never open test rooms on the production server. `node tools/net-bot.mjs` covers browser against browser and starts its own server on 5211.

## Adding to the bridge contract

The contract is section 3 of [architecture.md](native/architecture.md), as changed by the [amendments](native/amendments.md). It is version 1.

The rules:

- **Only add.** New commands, events, optional fields, and capabilities are fine. Never rename one or change what it means. A changed behavior gets a new name.
- **One capability per feature.** The app lists it in `BKShell.caps`, and the page asks `P.has('name')` before it uses the feature. Check the reserved names in 3.6.15 first.
- **The page decides from `caps` and `form`**, never from `platform` or `os`. Those are for wording and analytics.
- **Capabilities are read once per page load.** If something can arrive later, such as a controller, announce the capability always and send an event when it changes.
- **An old app with a new page:** the capability is missing, so the page must do what it did before, or hide the control.
- **A new app with an old page:** rare now that a page comes from the app's own copy or a newer one. The page may never send the new command and ignores events it does not know. The app must work without an answer.
- **Unknown commands:** the app answers a request with `unsupported` and drops a notice. A request over its size limit is answered `invalid`.
- **The page's screens are part of the contract.** The apps go by their names in `app.state` (the camera only on `onlineJoin`, a first
  name only on `privateName`, nothing interrupts `race`). `node tools/apps-agree-check.mjs`, in `npm test` and on GitHub, reads those names from
  the apps' code and fails when the page has no such screen any more. Moving a function to another screen needs a look too.
- **Check everything in the app:** allowed origin, main frame only, types, ranges, and sizes.
- **Deploy the server and the site first.** No app may reach players before the live server accepts its requests.
- **A page that needs a newer app** than the ones in use raises `CONTRACT` in `tools/build-site.mjs`. Older apps then leave that version alone and say "Update needed" when the player goes online. Avoid it: a capability is almost always enough.

Where each side lives:

| Side | Files |
|---|---|
| Web | `src/platform/bridge.js` (messages), `src/platform/platform.js` (`P`, what the game calls), and the feature's own module beside them |
| iPhone and iPad | `apps/apple/iOS/GameViewController.swift` (`registerCommands`), `apps/apple/Shared/BridgeHost.swift` |
| Mac App Store | `apps/apple/Mac/GameViewController.swift` (`registerCommands`), `apps/apple/Shared/BridgeHost.swift` |
| Android | `MainActivity.kt` (`caps()`, `onCommand`) and `Bridge.kt`, under `apps/android/app/src/main/kotlin/com/okgodoit/billionairekart/` |
| Desktop | `apps/desktop/main.js` (`CAPS`, `onMessage`), `apps/desktop/message.js` (size limits), `apps/desktop/preload.js` |
| Apple TV | `apps/apple/TV/Sources/GameController.m` |

A new web module also goes in `offline-shell.js`.

Extend these checks with the feature:

- `tools/platform-check.mjs`: a case with the capability and a case without it, using its stand-in app.
- The unit tests of each shell that gains it: `apps/apple/Tests/`, `apps/apple/MacTests/`, `apps/android/app/src/test/`, and `apps/desktop/test/`. A Swift file under test must be listed for `BillionaireKartTests` in `apps/apple/project.yml`.
- `apps/shared/probe.html`: a row in `COMMANDS`.

Then record the addition in the amendments.

Other changes that reach the apps:

- **A new track or achievement:** run `node apps/apple/scripts/gamekit.mjs` and, for a track, `node apps/apple/scripts/tracks.mjs` (the names that Siri knows), and commit what they write. Every iOS build and CI fail until the files match. `node tools/achievement-check.mjs` holds each rule to its words. `node apps/apple/scripts/achievement-texts.mjs` shows which descriptions differ in App Store Connect. The [store job](../ops/stores/README.md) gives those a new version and sends them with the first App Store version that has the new rule. Points cannot change any more once players have the achievement. A new achievement is made in App Store Connect by hand first, or the job sends no version. A new track, or a change to kart physics, also needs `TRIAL_FLOOR_MS` in `src/content/achievements.js` measured again with `node tools/sim.mjs --trial`.
- **The number of tracks:** each app keeps at most 256 save keys, and a ghost takes one per track and engine class, which is enough for 63 tracks. The limit is in all four save stores: `SaveStore.swift`, `SaveStore.kt`, `store.js`, and the Apple TV app's `SaveStore.m`.
- **New data in the save:** follow "Rules for data in the save" in the [amendments](native/amendments.md), so that an older bundled copy cannot lose it.

## Checks and CI

`npm test` runs these in order: `npm run test:race` (every headless rule check and the simulation), then `audio-check`, `boot-check`, `version-check`, `platform-check`, `pad-check` (phones as controllers), `pad-scroll-check`, `sign-clip-check`, `sign-sight-check`, and `bot`. It does not build or test the apps. `node tools/platform-check.mjs` took about 13 minutes here; `--only w6` runs the achievement cases alone, `--only device` the ones about the copy on the device, `--only menubar` the ones about a Mac's menu bar, `--only name` the ones about the name in a friends' room, and `--only pick` the ones about picking a track and the rules. `version-check` needs Postgres, the .NET SDK, and Playwright's WebKit (`npx playwright install webkit`); `BK_PORT` moves its server from 5213, and `--kept` runs only the part about store builds. `BK_SOFTWARE_GL=1` in front of `platform-check` or `pad-scroll-check` renders without the GPU, as a CI runner does. In both, wait for a frame or an event, never for a length of time in which a frame should have been drawn. Run the unit tests of a shell you changed as well.

| Workflow | Runs on | What it does |
|---|---|---|
| **Apps** (`.github/workflows/apps.yml`) | By hand only | **Desktop:** unit tests, a package, and its self-test on Windows, macOS, and Linux. **Android:** unit tests, debug APK, and minified release build. **iPhone and iPad:** Game Center file check, Simulator build, and unit tests. |
| **More checks** (`.github/workflows/more-checks.yml`) | By hand only | The browser bot, `store-edition`, and `app-bridge`: the Game Center file check, `pad-scroll-check`, and `platform-check`. Normally they run on your own machine, with `npm test`. |

Neither the Apps workflow nor `app-bridge` holds up a deploy of the site. Apps signs nothing and uploads nothing to a store. Its desktop packages and debug APK can be downloaded from the run page for seven days. The Apple TV app is not in CI.

The Linux job starts the app in three ways, each with the sandbox on: installed from the `.deb` under Ubuntu's own block, as a folder, and inside Valve's container for Steam games. See [linux.md](native/linux.md). `desktop-release.yml`, started by a tag such as `desktop-v1.0.1`, makes a draft release of the Linux files.

## Releasing

### For every store

Done in code:

- [x] App id `com.okgodoit.billionairekart`, name "Billionaire Kart", link scheme `bkart`. The Mac app to download is `com.okgodoit.billionairekart.desktop`, because one Mac may also have the App Store's
- [x] The stamped game copy, with the three.js license, and without `assets/bliss.jpg`

To do:

- [ ] Owner: confirm the app id, the name, and the scheme. They cannot change after the first release.
- [x] Owner: decide the store content. The App Store gets an edition of its own, with altered names and no logos: [app-store-edition.md](native/app-store-edition.md).
- [ ] Owner: approve the new wording. Every new string is a draft, including the achievement names and the permission prompts.
- [x] Merge to `main` and let the server and the site deploy before any app goes out. Until then a release app plays everything offline and shows no Online button.
- [ ] Owner: decide for each store whether the app may update its own game. The setting is `BK_GAME_UPDATES` (iOS), `bkGameUpdates` (Android), and `BK_GAME_UPDATES` (desktop); see "A build that may not update itself" in [offline-updates.md](native/offline-updates.md).
- [x] A privacy policy page, a support page, and a way to delete a player's online data.
- [ ] Optional: a 1024-pixel icon master. Every app icon is enlarged from `assets/icons/icon-512.png`.

### After the first version: by itself

Once Apple has put a version of a platform on sale, the [store job](../ops/stores/README.md) on the signing Mac does the rest for that platform: a TestFlight build a day, for everybody, and an App Store version every three days. The first update is sent by a command. For you this leaves:

- A pull request with new texts adds an entry to `apps/apple/AppStore/next.json`: what players read, and what App Review has to know.
- `Store: now` as a line of a commit message, for a repair that cannot wait.
- `MARKETING_VERSION` in `apps/apple/project.yml`, only for a new track or something as big: raise it to 1.1.0. Otherwise every build gets the number after the one on sale ([next-version.mjs](../apps/apple/scripts/next-version.mjs)), the same on the iPhone and the Mac. A platform that waits for its first approval gets that number too, so change the number of its version in App Store Connect before you pick a newer build there.

The steps below are the same ones by hand.

### Before sending a build to TestFlight

Internal testers can receive the app as soon as Apple finishes processing it. The server must accept the archive's online protocol, and its race has to stay online after later deploys, so every build goes on the list of store builds first ([tools/store-list.mjs](../tools/store-list.mjs)).

Run `node apps/apple/scripts/testflight.mjs` from the repository root. It uses the live commit unless you pass `--commit <commit>`, puts one line for both platforms on the list, and checks each archive against that line before uploading. The list is on GitHub, on the branch `store-builds`, so there is nothing to commit and no deploy to wait for: the live commit's race is online already, and every later deploy keeps it. For an older commit whose race is no longer online, the uploader waits up to 30 minutes for a deploy. If interrupted, run the same command with `--commit <original-commit>` to resume the same build. It skips uploads Apple already has.

For a manual upload, put the build on the list with `node tools/with-slot.mjs node tools/keep-versions.mjs --add testflight <marketing-version>-<build-number> <archive-commit>`. Run the archive check below before uploading.

### Giving a TestFlight build to the public group

An upload reaches only the team. People who joined with the link on the website are in the public group, Friends, and get a build when this script gives it to them. Upload first, and wait until Apple has processed the build.

```sh
node apps/apple/scripts/testflight-public.mjs --build <number>             # what Apple has now for both platforms; changes nothing
node apps/apple/scripts/testflight-public.mjs --build <number> --release   # gives it to the public group
```

Add `--only ios` or `--only mac` for one platform. The build needs its line on the list and its notes in `apps/apple/AppStore/TestFlight/<number>.json`, in every language of the game. For a build that was uploaded with `--general`, add `--general` here too: its notes are the general line. The first command names everything that is missing. With anything missing, `--release` changes nothing.

`--release` adds the build to the group, asks for Apple's beta review when Apple wants one, and waits up to 10 minutes until the public has it. Apple approved both platforms of build 3008 within three minutes. A longer review ends with "Run this again later to confirm". Running it again is always safe: it skips what is done. It never sends anything to App Review.

### App Store (iPhone and iPad)

Done in code:

- [x] Automatic signing with team `R73F7TNT65`. A signed Release build has been installed on the owner's iPhone.
- [x] Privacy manifest, permission texts, associated domain, and Game Center entitlement
- [x] 32 achievements, 13 leaderboards, 13 challenges, and 2 activities, generated into `apps/apple/iOS/BillionaireKart.gamekit`
- [x] The app link file, `.well-known/apple-app-site-association`, published with the site
- [x] iCloud (key-value store), Group Activities, and a widget extension, `com.okgodoit.billionairekart.widgets` ([native/amendments-apple-system.md](native/amendments-apple-system.md))

To do:

- [ ] Owner: create the App Store Connect record, with the privacy answers, screenshots, and age rating. Every field is in
  [apps/apple/AppStore/listing.md](../apps/apple/AppStore/listing.md).
- [ ] Owner: turn on Game Center for the version and add the achievements, each with a 1024 by 1024 image, and the leaderboards. First open the `.gamekit` file once in Xcode, because its format was worked out from Xcode itself and not from a published description. To test against it, tick GameKit Debug Mode in the scheme's Run options.
- [ ] The two Game Center activities and 13 challenges (iOS and macOS 26): [apps/apple/AppStore/game-center.md](../apps/apple/AppStore/game-center.md), with the test for two accounts.
- [x] Owner: apply the nginx step for the app link file after the merge: `ops/deploy.sh --setup` (see [ops/README.md](../ops/README.md)). Until then, links to the site open the browser.
- [x] Owner, once, before the first build goes on that list: run `ops/site-deploy/setup.sh` (see [site-deploy/README.md](../ops/site-deploy/README.md)). The installer on the host loses the kept versions at a rollback until then.
- [ ] With every build that goes to review by hand: `node tools/keep-versions.mjs --add appstore <version> <commit>`. If the live server does not have its race yet (`/healthz`), let a deploy go live before the app is released. Without it, the app's players can go online only until the next change to race code. See "The list and the deploy" in [offline-updates.md](native/offline-updates.md).
- [ ] For each upload, from `apps/apple`. Xcode signs in with the account in its settings. The build number is the number of commits, and
  Apple refuses the same one twice. Once a version is on sale, add `MARKETING_VERSION=<the next one>` as well: Apple takes no more builds with a number that it has approved. The short `PATH` matters: with Homebrew's `rsync` in front, the export stops with "Copy failed".

```sh
xcodegen generate --spec project.yml
node ../../tools/with-slot.mjs xcodebuild archive -project BillionaireKart.xcodeproj -scheme "Billionaire Kart (App Store)" \
  -destination "generic/platform=iOS" -archivePath build/Store.xcarchive -derivedDataPath build/DerivedData \
  -allowProvisioningUpdates CURRENT_PROJECT_VERSION=$(git rev-list --count HEAD) && \
node scripts/check-archive.mjs ios build/Store.xcarchive && \
node ../../tools/with-slot.mjs env PATH=/usr/bin:/bin:/usr/sbin:/sbin xcodebuild -exportArchive -archivePath build/Store.xcarchive \
  -exportOptionsPlist AppStore/upload.plist -exportPath build/upload -allowProvisioningUpdates
```

### Mac App Store

The same App Store Connect record as the iPhone app, with its own build, screenshots, and review.

- [x] Sandbox, hardened runtime, privacy manifest, icon, and the store's edition of the game
- [ ] Owner: screenshots for the Mac, 2880 by 1800. See "Pictures for the store" below.
- [ ] With every build that goes to review by hand: put it on the list, as for the iPhone (`macappstore`).
- [ ] For each upload, from `apps/apple`. The first two commands need a person signed in to the team in Xcode's settings.

```sh
xcodegen generate --spec project.yml
node ../../tools/with-slot.mjs xcodebuild archive -project BillionaireKart.xcodeproj -scheme "Billionaire Kart (Mac App Store)" \
  -destination "generic/platform=macOS" -archivePath build/StoreMac.xcarchive -derivedDataPath build/DerivedData \
  -allowProvisioningUpdates CURRENT_PROJECT_VERSION=$(git rev-list --count HEAD) && \
node scripts/check-archive.mjs mac build/StoreMac.xcarchive && \
node ../../tools/with-slot.mjs env PATH=/usr/bin:/bin:/usr/sbin:/sbin xcodebuild -exportArchive -archivePath build/StoreMac.xcarchive \
  -exportOptionsPlist AppStore/upload.plist -exportPath build/upload-mac -allowProvisioningUpdates
```

To look at the package without sending it, use a copy of `upload.plist` whose `destination` is `export`.

**Pictures for the store.** Build the scheme "Billionaire Kart (Mac App Store)" (Store Debug) and start it on a Retina screen with `-BKScript <file>`. The file makes the window 1440 by 900 points, with no title bar and square corners, which is 2880 by 1800 pixels:

```js
BKShell.post(JSON.stringify({ v: 1, cmd: 'debug.size', args: { w: 1440, h: 900, bare: true } }));
```

Play to the moment you want, and take the window's picture with Command-Shift-4, Space, and an Option-click (Option leaves out the shadow). From a shell it is `screencapture -x -o -l <window id> picture.png`. App Store Connect takes no transparency, so make it a JPEG: `sips -s format jpeg picture.png --out picture.jpg`. To start in a race, add `-BKStartPath "/?track=crypto-cove&r=elon&cc=150&auto=1&intro=0&q=ultra"`: the autopilot drives. Without `auto=1` an app goes to the title.

### Google Play (phones, tablets, and TVs)

Done in code:

- [x] One app for all three, with the TV launcher entry and banner
- [x] The version code is the number of commits, so build from a full clone. `BK_VERSION_CODE` or `-PbkVersionCode` overrides it.
- [x] `:app:bundlePlayRelease` stops when there is no signing key
- [x] The original game, with its real names (the owner's decision of 24 December 2026). `-PbkPlayEdition=store` builds the App Store's edition, should Google refuse the original.

To do:

- [ ] Owner: finish the identity check of the Play Console account. It is an old personal account that Google reinstated on 23 December 2026. The closed test with 12 testers for 14 days is only for personal accounts made after 13 November 2023.
- [ ] Owner: create an upload key and keep it out of the repository. Set `bkKeystore`, `bkKeystorePassword`, `bkKeyAlias`, and `bkKeyPassword` in `~/.gradle/gradle.properties`, or the variables `BK_KEYSTORE`, `BK_KEYSTORE_PASSWORD`, `BK_KEY_ALIAS`, and `BK_KEY_PASSWORD`.
- [ ] Build with `./gradlew :app:bundlePlayRelease`. The file is `apps/android/app/build/outputs/bundle/playRelease/app-play-release.aab`.
- [x] The website's bare address goes on to the browser, although the link filter has to claim it (a room link has the same path). `MainActivity.toWebsite`
- [ ] Once a release key exists, put its SHA-256 fingerprint in `apps/android/signing.json` (`play`: the key Play signs with, from Play Console, App integrity), run `node apps/android/scripts/assetlinks.mjs`, and commit `.well-known/assetlinks.json`. Never a debug key's fingerprint. Until then, links to the site do not open the app by themselves.
- [ ] With every build that goes to review: put it on the list, as for the iPhone (`googleplay`), because this flavor does not update its game.

- [ ] After that, for achievements and leaderboards: turn on Play Games Services in the console, run `node apps/android/scripts/playgames.mjs`, and import
  the zip it writes (Achievements, Import achievements). Two of its leaderboards keep the App Store edition's names (WeWere Memorial, Cupertino Circuit), because Google shows them on its own pages, where real brands stay out. Add the 13 leaderboards by hand from its list: a time, Smaller is better. Every achievement
  wants a 512-pixel picture. The console then gives the ids, and the code for them goes into `apps/android/app/src/play/`.

### Android download from the website

Signed Direct releases are public on the [Android page](https://billionaire-kart.okgodoit.com/download/android/).
Keep the existing Direct key outside Git and backed up. Its public certificate fingerprint is pinned in
`download/android/release.js`. The separate `apps/android/signing.json` controls App Links and can stay unset.
Do not change link associations as part of publishing a download.

1. Commit the source, then run the Direct and Play unit tests and assemble a Direct release with game updates enabled.
   On the signing Mac use the existing local signing helper for the unsigned output, or Gradle with the same key.
   Keep the signed output in `apps/android/app/build/outputs/apk/direct/release/app-direct-release.apk`.
2. From the repository root run `node apps/android/scripts/release.mjs download`. It checks the package, release
   certificate, and version before writing the APK and `download/android.json`. A new binary needs a higher build number.
3. Include the signed APK and feed together in the website PR. Rebuild the site, check the Android guide and an
   in-place update, and run the full suite before pushing. After deployment verify the live file against the feed.
   The Direct app checks this feed for shell updates. It refreshes game content separately.

- [ ] Owner: Google asks who makes an app, also for downloads outside its store: register the package and the key as a verified developer, with ID.

### Desktop downloads

Done in code:

- [x] Plain folders for Windows, macOS, and Linux, with the security switches set
- [x] `entitlements.mac.plist` and the hardened runtime, which notarization needs

To do:

- [ ] Owner: the Mac download, below.
- [ ] Owner: decide where downloads live, the publisher name (now "OkGoDoIt"), and whether to sign the Windows app. It is unsigned.
- [x] Linux: a `.deb` with an AppArmor profile, and the folder for the Steam Deck and other systems. Releasing them is in [linux.md](native/linux.md).
- [ ] Owner: an hour with a Steam Deck, with the list in [linux.md](native/linux.md#an-afternoon-with-a-deck).
- [x] The app around the game updates itself on a Mac, from the first signed release on (`apps/desktop/app-update.js`). Windows and Linux use the same file on our site.

**The Mac download.** Without a certificate, `scripts/package.mjs` signs for this Mac only, as always. The owner does this once:

1. Xcode > Settings > Accounts > the team > Manage Certificates > **+** > **Developer ID Application**. Only the Account Holder can. Keep a copy of it: in Keychain Access, under My Certificates, export it as a `.p12` with a password, and put it where the other keys are. A new app has to be signed by the same team, or the copies that players have refuse it.
2. App Store Connect > Users and Access > Integrations > App Store Connect API > **+**, role **Developer**. Download the `.p8` file (it can be downloaded once), and note the Key ID and the Issuer ID. An existing key with that role will do.
3. In the Terminal: `xcrun notarytool store-credentials billionaire-kart --key <the .p8 file> --key-id <Key ID> --issuer <Issuer ID>`. It goes into the keychain, not into the repository.
4. Confirm the app's id (`appBundleId` in `scripts/package.mjs`). It cannot change after the first release.

Then each release, from a clean checkout of `main` with its whole history. Raise `version` in `apps/desktop/package.json` first.

```sh
cd apps/desktop
BK_MAC_IDENTITY="Developer ID Application: <name> (R73F7TNT65)" node ../../tools/with-slot.mjs node scripts/package.mjs mac universal
```

It signs, has Apple check the app and the disk image (a few minutes each), and leaves a `.dmg` for players, a `.zip` for updates, and `mac.json` in `out/release/`. The last line says what to do with them: upload the two files as a GitHub release, try the disk image on another Mac, and only then put `mac.json` in `download/` and deploy the site. From that moment every copy out there updates itself when its player quits. The website's Mac button opens the guide in `download/mac/` (`tools/home-downloads.mjs`), and so does the one on the results screen.

To try an update on one Mac without any of this, use an Apple Development identity. Make two packages with a commit between them, both with `BK_APP_FEED=http://localhost:<port>/mac.json` and `BK_RELEASE_URL=http://localhost:<port>`. Serve the second one's `out/release/` there, and start the first.

### Steam

[steam.md](native/steam.md) has the owner's steps in order, with prices, and the draft of the store page.

- [x] Join Game, invitations, achievements, leaderboards, the name, the keyboard, and a save for each player, tried only against a pretend Steam
- [ ] Owner: decide which names go to Steam, the altered ones or the original.
- [ ] Owner: try it with Valve's free test app, then a Steamworks account ($100) and a store page.
- [ ] Decide the Steam Deck build on a Deck: native Linux starts in Valve's container in CI, else the Windows app under Proton.

### Apple TV

Never released. Install it from Xcode on the owner's own Apple TV.

## What only real hardware can verify

**iPhone and iPad**

- How each haptic effect feels, and the Vibration option, which the Simulator hides
- Flick to trick and tilt to steer from the first race on, with nothing asked. The Simulator grants motion but has no sensor
- That a podcast or another app's music goes on at launch, on a return to the game, and in a race, with the game's effects over it; that the game's music is back once it ends; and that the game is heard with the phone on silent when nothing else plays
- That taking AirPods out, or pulling a cable, pauses a race
- The time from launch to title. The first launch after a fresh install was slow in the Simulator (17.7 seconds) and needs a profile on a phone.
- Real Game Center: sign-in, banners, the Game Center button on the main menu, times on a board, and a change of player
- Links to the site opening the app, once the nginx step is done
- Leaving Messages in the share sheet, then sharing again
- The screen turning back to portrait after a reload during a race
- Memory pressure on older devices, battery, and Game Mode

**The system around the app (iPhone and iPad)**

- The room calling back: open a friends' room, share the link, stay in Messages for five minutes, and let a friend come in. Does the Dynamic Island or the Lock Screen say so within seconds?
- One save: two devices with one Apple Account, records on both, one of them offline for a while
- SharePlay on a FaceTime call: the game's sound beside the voices, and the offer on the other phone. Two iPhones held together with a room open
- Siri, the Action button, and the buttons in Control Center, with the app closed and open

**Play on TV (AirPlay or HDMI)**

- Physical handset steering, drift, tilt, and item timing, then a Bluetooth gamepad paired to the phone while WebKit is on the TV
- Whether the TV mirrors the phone before Play on TV and after Play here, above all on iOS 26 and earlier
- Delay, frame rate, heat, and the TV's real resolution

**Play on TV from Android**: nothing about it has been tried on a real phone or TV.

- A cable on a Pixel and on a Galaxy, with DeX or the desktop on the TV and without
- Smart View, and Google Cast twice in a row
- Where the sound comes from, the delay, and a TV that comes up at 4K and 30 pictures a second
- A controller on the phone while the game is on the TV
- A folding phone, opened and closed while connected, and that its own second screen never gets the game

**Controllers**

- Rumble on Xbox, DualSense, and Switch Pro controllers, on iOS and Android
- Two or more controllers: the right one rumbles
- The Gamepad API inside Android WebView with a real controller, including the B button as Back

**Android**

- Haptics on a real motor, and Android 8 to 11
- The "Update needed" screen on Android 8 and 9, where Chrome draws web pages
- A real TV: speed, memory, the remote's key codes, racing with the remote, the home row banner, and typing a name
- Links to the site, once `assetlinks.json` is published

**Desktop**

- Windows and Linux on real machines: graphics, full screen keys, `bkart://` links, the "The game stopped." dialog, and keeping the screen on. CI covers only starting the package.
- A Steam Deck: the sandbox, its controls (and whether they appear twice), full screen, and text entry
- The camera in a signed Mac app, sleep and wake, and a network that comes back

**Apple TV**

- A signed build on a real Apple TV: the Siri Remote (how swipes in the menus and steering with clicks feel), typing a name with it, a controller, sound, speed, and keeping the screen on
- Whether tvOS clears the stored ghosts
