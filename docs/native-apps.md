# The native apps

How to build, run, test, extend, and release the Billionaire Kart apps. Start here. Commands run from the repository root unless a block changes folder first. Written 15 December 2026.

## What exists

Each app is a small hand-written shell around the same web game. The shell shows the game in a web view and supplies what a web page cannot do: one save kept by the app, links, haptics, sharing, Game Center, and window control.

| App | Folder | Made of | Runs on |
|---|---|---|---|
| iPhone and iPad | `apps/apple/` | Swift, WKWebView, XcodeGen | iOS and iPadOS 17 and later |
| Android | `apps/android/` | Kotlin, Android WebView, Gradle | Phones, tablets, and TVs, Android 8 and later |
| Desktop | `apps/desktop/` | Electron, `@electron/packager` | Windows, macOS, Linux, and Steam Deck |
| Apple TV, personal only | `apps/apple/TV/` | Objective-C and the WebKit inside tvOS, loaded at run time | The owner's own Apple TV, installed from Xcode |

The Apple TV app uses private API. It can never go to the App Store or TestFlight. [Its README](../apps/apple/TV/README.md) covers it.

The idea in one paragraph: online play always runs the live web code from `https://billionaire-kart.okgodoit.com`, so every platform races on the same code. Every app also carries a copy of the game, stamped with the commit it was built from, for playing without a connection. Android and the desktop app start live and fall back to the bundled copy. The iPhone, iPad, and Apple TV apps start on the bundled copy and load the live one for Online. Both copies share one save, which the app holds. The page and the app talk only through one contract, `window.BKShell`. The web half is `src/platform/`, and it does nothing in a normal browser.

The design record is in [docs/native/](native/). When its files disagree, this order wins:

1. [amendments.md](native/amendments.md), with later parts over earlier ones
2. [lead-decisions.md](native/lead-decisions.md)
3. [architecture.md](native/architecture.md), the full specification

`docs/native/research/` is background. The record is not edited to match the code. Differences go in the amendments.

## Build, run, and test on this Mac

### Before the first build

- Run `npm ci` at the repository root. The iOS build reads the game's tracks, and they need the `three` package. In a worktree, linking the main checkout's `node_modules` also works.
- **Commit before you build an app.** The bundled copy comes from the committed `HEAD` (`tools/build-site.mjs --stamp`), never from the working tree. An uncommitted web change is not in the app.
- At most two heavy jobs may run on this Mac at once. Put `node tools/with-slot.mjs` in front of every build, as below. The repository's own tools (`tools/*-check.mjs`, `npm test`) take a slot themselves. While a simulator, emulator, or app window is running the game, hold a slot for it: `node tools/with-slot.mjs sleep 1500` in another shell, and stop it when you are done.

Debug switches work only in development builds: an Xcode Debug build, an Android debug APK, or an unpackaged desktop run. Release builds ignore them. A local live address must look like `http://localhost:5210`. The server it points at is described under "Testing a web change inside the apps".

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
| `-BKLiveURL http://localhost:5210` | Uses a local server as the live game |
| `-BKStartMode live` | Starts on the live copy (the shipped default is `bundled`) |
| `-BKForceBundled YES` | Stays on the bundled copy |
| `-BKStartPath /apps/shared/probe.html` | Opens that page, with the load timeouts off |
| `-BKTestLink "bkart://open/?room=BCDF"` | Delivers a link at launch, and again 5 seconds later |
| `-BKScript <file>` | Runs a JavaScript file from the Mac in each page after it loads |
| `-BKFakeHaptics YES` | Offers haptics in the Simulator and logs each effect |
| `-BKFakePad xb` | Adds a pretend controller (`xb`, `ps`, `nin`, or `other`) and logs its rumble |
| `-BKFakeGameCenter YES` | Adds a pretend signed-in player; unlocks and times are logged, never sent |
| `-BKShowTVScreen YES` | Shows the phone's "Playing on the TV" screen with no display attached |
| `-BKSelfTest <name>` | Runs one scripted check: `foreign-origin`, `motion-tap`, or `reload-tap` |

To test Play on TV, give the Simulator an external display:

```sh
xcrun simctl io "BK Native iPhone" screenConfig --display=external geometry 1920x1080
xcrun simctl io "BK Native iPhone" screenConfig --display=external power on     # power off unplugs it
```

Build output is in `apps/apple/build/`: the stamped game in `Game/`, Xcode's output in `DerivedData/`.

### Apple TV

[apps/apple/TV/README.md](../apps/apple/TV/README.md) has its build commands and launch arguments. The simulator is `BK Native tvOS probe` (tvOS 27.0). Its log subsystem is `com.okgodoit.billionairekart.tv`.

### Android

Needs JDK 17 and the Android SDK. Gradle comes from the committed wrapper. The two exports are enough. Android Studio also wants `apps/android/local.properties` (ignored by git) with the line `sdk.dir=/opt/homebrew/share/android-commandlinetools`.

```sh
cd apps/android
export JAVA_HOME=/opt/homebrew/opt/openjdk@17
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools

# JVM unit tests and a debug APK that uses a local server as the live game
node ../../tools/with-slot.mjs ./gradlew :app:testDebugUnitTest :app:assembleDebug -PbkLiveUrl=http://localhost:5210

# Release APK: minified and linted, and unsigned unless a key is set
node ../../tools/with-slot.mjs ./gradlew :app:assembleRelease
```

Run it in the same shell. The emulators are `BK_Native_Phone`, `BK_Native_Tablet`, and `BK_Native_TV`. Add `-no-window` to the emulator for a headless run.

```sh
$ANDROID_HOME/emulator/emulator -avd BK_Native_Phone -gpu host -no-snapshot -no-boot-anim -port 5560 &
ADB="$ANDROID_HOME/platform-tools/adb"; export ANDROID_SERIAL=emulator-5560
"$ADB" wait-for-device
"$ADB" install -r app/build/outputs/apk/debug/app-debug.apk
"$ADB" reverse tcp:5210 tcp:5210        # the emulator's localhost:5210 is now the Mac's
"$ADB" shell am start -n com.okgodoit.billionairekart/.MainActivity
"$ADB" logcat -s BKShell BKBridge BKPads BKHaptics BKShare
```

Use `adb reverse`, not `10.0.2.2`: the app and the game accept only `localhost` as a local server.

| Gradle property | Intent extra for `am start` | What it does |
|---|---|---|
| `-PbkLiveUrl=http://localhost:5210` | `--es bkLiveUrl http://localhost:5210` | Uses a local server as the live game |
| `-PbkForceBundled=true` | `--ez bkForceBundled true` | Stays on the bundled copy |
| `-PbkStartPath=/apps/shared/probe.html` | `--es bkStartPath /apps/shared/probe.html` | Opens that page, with the load timeouts off |
| (none) | `--ei bkMinWebView 999` | Shows the "Update needed" screen |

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

An unpackaged run without `--user-data-dir` uses the same save folder as an installed app. Pass an absolute folder to keep tests apart, and a second folder for a second player. The app logs to the terminal, and its lines start with `[bk]`.

| Setting | What it does |
|---|---|
| `BK_LIVE_URL=http://localhost:5210` | Uses a local server as the live game |
| `BK_FORCE_BUNDLED=1` | Stays on the bundled copy |
| `BK_START_PATH=/apps/shared/probe.html` | Opens that page, with the load timeouts off |
| `BK_EXTERNAL_DRY=1` | Logs links to the system browser instead of opening them |
| `SteamDeck=1` | Behaves as on a Steam Deck: full screen, and no window options. Packages read this one too. |

Package it, then start the package in its self-test:

```sh
node ../../tools/with-slot.mjs node scripts/package.mjs mac arm64    # or: mac universal, win x64, linux x64, linux arm64
node ../../tools/with-slot.mjs "out/Billionaire Kart-darwin-arm64/Billionaire Kart.app/Contents/MacOS/Billionaire Kart" \
  --smoke="$PWD/out/smoke.json"
```

The self-test boots the bundled copy in a hidden window with a throwaway save, prints one line of JSON, and exits 0 or 1. With a path it also writes the line there and a picture beside it. `BK_SOFTWARE_GL=1` renders without a GPU on Windows and Linux; it does not work on macOS. After an aborted launch, macOS may ask to reopen windows, and the self-test then times out. Adding `-ApplePersistenceIgnoreState YES` avoids that.

Packages go to `apps/desktop/out/`. A new module that the app loads must be added to `APP_FILES` in `scripts/package.mjs`, or the package will not contain it.

## Testing a web change inside the apps

The live copy is the quick way. A local server serves the working tree as it is, so a reload shows an uncommitted edit. It needs Postgres and the .NET 10 SDK. The ports are 5210, and 5212 for a second server. The game offers Online on those; the server's own default, 5105, is not on its list. Port 5211 belongs to `tools/net-bot.mjs`. Check that a port is free with `lsof -iTCP:5210 -sTCP:LISTEN`.

```sh
W=$(git rev-parse --show-toplevel)
createdb billionaire_kart_native                 # once; use billionaire_kart_native2 for port 5212
git rev-parse HEAD > "$W/version.txt"            # the apps ask for this file to see whether the live game is up; ignored by git
node tools/with-slot.mjs dotnet build server -v q -nologo
ASPNETCORE_ENVIRONMENT=Development \
ConnectionStrings__Kart="Host=localhost;Database=billionaire_kart_native" \
Kart__StaticRoot="$W" Kart__AdminToken=dev \
dotnet "$W/server/src/BillionaireKart.Server/bin/Debug/net10.0/BillionaireKart.Server.dll" \
  --contentRoot "$W/server/src/BillionaireKart.Server" --urls http://localhost:5210
```

Then check `http://localhost:5210/healthz` and `http://localhost:5210/version.txt`, and start an app with its local live address. Without `version.txt` the apps take the server for down and stay on the bundled copy.

1. **Live copy:** start the app with the local address. On iOS add `-BKStartMode live`.
2. **Bundled copy:** commit, rebuild the app, and force the bundled copy.
3. **No connection:** point the app at `http://localhost:5299`, where nothing listens. It must reach the title on the bundled copy, with no Online button and the save intact.
4. **Connection back:** start the server while the app is on the bundled copy, leave the app for a little over a minute, and return to the main menu. Online appears, and choosing it loads the live copy.
5. **The bridge itself:** open `/apps/shared/probe.html` with the start-path switch. It lists what the app offers, runs its checks, and has a button for every command. It is served by the local server and is never published.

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
- **A new app with an old page:** the page may never send the new command and ignores events it does not know. The app must work without an answer.
- **Unknown commands:** the app answers a request with `unsupported` and drops a notice. A request over its size limit is answered `invalid`.
- **Check everything in the app:** allowed origin, main frame only, types, ranges, and sizes.
- **Deploy the web side first.** No app may reach players before the live site has the web code it depends on.

Where each side lives:

| Side | Files |
|---|---|
| Web | `src/platform/bridge.js` (messages), `src/platform/platform.js` (`P`, what the game calls), and the feature's own module beside them |
| iPhone and iPad | `apps/apple/iOS/GameViewController.swift` (`registerCommands`), `apps/apple/Shared/BridgeHost.swift` |
| Android | `MainActivity.kt` (`caps()`, `onCommand`) and `Bridge.kt`, under `apps/android/app/src/main/kotlin/com/okgodoit/billionairekart/` |
| Desktop | `apps/desktop/main.js` (`CAPS`, `onMessage`), `apps/desktop/message.js` (size limits), `apps/desktop/preload.js` |
| Apple TV | `apps/apple/TV/Sources/GameController.m` |

A new web module also goes in `offline-shell.js`.

Extend these checks with the feature:

- `tools/platform-check.mjs`: a case with the capability and a case without it, using its stand-in app.
- The unit tests of each shell that gains it: `apps/apple/Tests/`, `apps/android/app/src/test/`, and `apps/desktop/test/`. A Swift file under test must be listed for `BillionaireKartTests` in `apps/apple/project.yml`.
- `apps/shared/probe.html`: a row in `COMMANDS`.

Then record the addition in the amendments.

Other changes that reach the apps:

- **A new track or achievement:** run `node apps/apple/scripts/gamekit.mjs` and commit what it writes. Every iOS build and CI fail until the files match. A new track, or a change to kart physics, also needs `TRIAL_FLOOR_MS` in `src/content/achievements.js` measured again with `node tools/sim.mjs --trial`.
- **The number of tracks:** each app keeps at most 256 save keys, and a ghost takes one per track and engine class, which is enough for 63 tracks. The limit is in all four save stores: `SaveStore.swift`, `SaveStore.kt`, `store.js`, and the Apple TV app's `SaveStore.m`.
- **New data in the save:** follow "Rules for data in the save" in the [amendments](native/amendments.md), so that an older bundled copy cannot lose it.

## Checks and CI

`npm test` runs these in order: `npm run test:race` (every headless rule check and the simulation), then `audio-check`, `boot-check`, `platform-check`, `pad-scroll-check`, `sign-clip-check`, `sign-sight-check`, and `bot`. It does not build or test the apps. `node tools/platform-check.mjs` took about 13 minutes here; `--only w6` runs the achievement cases alone. `BK_SOFTWARE_GL=1` in front of `platform-check` or `pad-scroll-check` renders without the GPU, as a CI runner does. In both, wait for a frame or an event, never for a length of time in which a frame should have been drawn. Run the unit tests of a shell you changed as well.

| Workflow | Runs on | What it does |
|---|---|---|
| **Apps** (`.github/workflows/apps.yml`) | Pull requests, and pushes to `main` or `claude/native-apps`, that touch `apps/`, `src/platform/`, `index.html`, `tools/build-site.mjs`, the achievements, the tracks, or the workflow. Also by hand, once the file is on `main`. | **Desktop:** unit tests, a package, and its self-test on Windows, macOS, and Linux. **Android:** unit tests, debug APK, and minified release build. **iPhone and iPad:** Game Center file check, Simulator build, and unit tests. |
| **Checks** (`.github/workflows/checks.yml`) | Pull requests to `main` and pushes to `main` | As before, plus the job `app-bridge`: the Game Center file check (blocking for the job), and `pad-scroll-check` and `platform-check` (advisory, because both fail with software rendering). |

Neither the Apps workflow nor `app-bridge` holds up a deploy of the site. Apps signs nothing and uploads nothing to a store. Its desktop packages and debug APK can be downloaded from the run page for seven days. The Apple TV app is not in CI.

As of 15 December 2026 the Apps workflow has not run on GitHub, so the Windows and Linux packages have never been started.

## Releasing

### For every store

Done in code:

- [x] App id `com.okgodoit.billionairekart`, name "Billionaire Kart", link scheme `bkart`
- [x] The stamped game copy, with the three.js license, and without `assets/bliss.jpg`

To do:

- [ ] Owner: confirm the app id, the name, and the scheme. They cannot change after the first release.
- [ ] Owner: decide the store content: the real logo pins, the Apple Park track, and the real people.
- [ ] Owner: approve the new wording. Every new string is a draft, including the achievement names and the permission prompts.
- [ ] Merge to `main` and let the site deploy before any app goes out. Until the live site has `src/platform/`, a release app tries it, gets no answer, and falls back to the bundled copy.
- [ ] A privacy policy page and a support page. They are not built. Neither is a way to delete a player's online data.
- [ ] Optional: a 1024-pixel icon master. Every app icon is enlarged from `assets/icons/icon-512.png`.

### App Store (iPhone and iPad)

Done in code:

- [x] Automatic signing with team `R73F7TNT65`. A signed Release build has been installed on the owner's iPhone.
- [x] Privacy manifest, permission texts, associated domain, and Game Center entitlement
- [x] 32 achievements and 13 leaderboards, generated into `apps/apple/iOS/BillionaireKart.gamekit`
- [x] The app link file, `.well-known/apple-app-site-association`, published with the site

To do:

- [ ] Owner: create the App Store Connect record, with the privacy answers, screenshots, and age rating.
- [ ] Owner: turn on Game Center for the version and add the achievements, each with a 1024 by 1024 image, and the leaderboards. First open the `.gamekit` file once in Xcode, because its format was worked out from Xcode itself and not from a published description. To test against it, tick GameKit Debug Mode in the scheme's Run options.
- [ ] Owner: apply the nginx step for the app link file after the merge: `ops/deploy.sh --setup` (see [ops/README.md](../ops/README.md)). Until then, links to the site open the browser.
- [ ] Archive, from `apps/apple`, with a new build number each time. This command has not been run yet:

```sh
node ../../tools/with-slot.mjs xcodebuild archive -project BillionaireKart.xcodeproj -scheme BillionaireKart-iOS \
  -configuration Release -destination "generic/platform=iOS" -archivePath build/BillionaireKart.xcarchive \
  -allowProvisioningUpdates CURRENT_PROJECT_VERSION=$(git rev-list --count HEAD)
```

### Google Play (phones, tablets, and TVs)

Done in code:

- [x] One app for all three, with the TV launcher entry and banner
- [x] The version code is the number of commits, so build from a full clone. `BK_VERSION_CODE` or `-PbkVersionCode` overrides it.
- [x] `:app:bundleRelease` stops when there is no signing key

To do:

- [ ] Owner: open a Play Console account. A new personal account must run a closed test with 12 testers for 14 days first.
- [ ] Owner: create an upload key and keep it out of the repository. Set `bkKeystore`, `bkKeystorePassword`, `bkKeyAlias`, and `bkKeyPassword` in `~/.gradle/gradle.properties`, or the variables `BK_KEYSTORE`, `BK_KEYSTORE_PASSWORD`, `BK_KEY_ALIAS`, and `BK_KEY_PASSWORD`.
- [ ] Build with `./gradlew :app:bundleRelease`. The file is `apps/android/app/build/outputs/bundle/release/app-release.aab`.
- [ ] Once the release key exists, add `.well-known/assetlinks.json` with the SHA-256 fingerprint of the key Play signs with. The form is in architecture 5.6. Never publish the debug key's fingerprint. Until then, links to the site do not open the app by themselves.

### Desktop downloads

Done in code:

- [x] Plain folders for Windows, macOS, and Linux, with the security switches set
- [x] `entitlements.mac.plist` and the hardened runtime, which notarization needs

To do:

- [ ] Owner: create a Developer ID Application certificate and an App Store Connect API key for notarization.
- [ ] Add the Developer ID signing and notarization step to `scripts/package.mjs`. Today it signs ad hoc, for this Mac only. Sign with `entitlements.mac.plist` as it is, without the extra entitlement the ad hoc build adds.
- [ ] Owner: decide where downloads live, the publisher name (now "OkGoDoIt"), and whether to sign the Windows app. It is unsigned.
- [ ] Linux: a plain folder does not start where the system blocks Chromium's sandbox, as Ubuntu 24.04 and later do. A `.deb` or an AppImage with an AppArmor profile is needed. Never ship `--no-sandbox`.
- [ ] There is no update notice, so a new Electron version reaches players only as a new download.

### Steam

- [ ] Owner: a Steamworks account ($100) and a store page.
- [ ] No Steam code exists. The contract keeps names for it.
- [ ] Decide the Steam Deck build after testing the sandbox there: native Linux, bundled copy only, or the Windows app under Proton.

### Apple TV

Never released. Install it from Xcode on the owner's own Apple TV.

## What only real hardware can verify

**iPhone and iPad**

- How each haptic effect feels, and the Vibration option, which the Simulator hides
- Motion on a second launch, tilt steering, and flick to trick
- The time from launch to title, live against bundled. It decides `BKStartMode`. The first launch after a fresh install was slow in the Simulator (17.7 seconds) and needs a profile on a phone.
- Real Game Center: sign-in, banners, the access point over the main menu, times on a board, and a change of player
- Links to the site opening the app, once the nginx step is done
- Leaving Messages in the share sheet, then sharing again
- The screen turning back to portrait after a reload during a race
- Memory pressure on older devices, battery, and Game Mode

**Play on TV (AirPlay or HDMI)**

- Whether a controller still drives the game while it is on the TV. This has no answer yet.
- Whether the TV mirrors the phone before Play on TV and after Play here, above all on iOS 26 and earlier
- Delay, frame rate, heat, and the TV's real resolution

**Controllers**

- Rumble on Xbox, DualSense, and Switch Pro controllers, on iOS and Android
- Two or more controllers: the right one rumbles
- The Gamepad API inside Android WebView with a real controller, including the B button as Back

**Android**

- Haptics on a real motor, and Android 8 to 11
- The "Update needed" screen on Android 8 and 9, where Chrome draws web pages
- A real TV: speed, memory, the remote's key codes, the home row banner, and typing a name
- Links to the site, once `assetlinks.json` is published

**Desktop**

- Windows and Linux on real machines: graphics, full screen keys, `bkart://` links, the "The game stopped." dialog, and keeping the screen on. CI covers only starting the package.
- A Steam Deck: the sandbox, its controls (and whether they appear twice), full screen, and text entry
- The camera in a signed Mac app, sleep and wake, and a network that comes back

**Apple TV**

- A signed build on a real Apple TV: the Siri Remote, a controller, sound, speed, and keeping the screen on
- Whether tvOS clears the stored ghosts
- Already known to be missing: remote swipes and text entry
