# Billionaire Kart for Android

A Kotlin app that shows the web game in Android's WebView. One app covers phones, tablets, and TVs. It always runs the game from the device: the stamped copy it came with, or a newer one it downloaded.

- `app/src/main/kotlin/`: the activity, loading, bridge, save, links, sharing, haptics, and controllers
- `app/src/direct/` and `app/src/play/`: what only the website's download and only the Google Play build has
- `app/src/debug/`: test pages and local network access, in debug builds only
- `app/src/test/`: JVM unit tests
- `scripts/`: the file that lets links open the app, and the release for the website
- `tools/`: `virtual-pad.sh` (a virtual controller for an emulator) and `make-banner.mjs` (the TV banner)

Commit first: the shipped copy is built from `HEAD`. Then, in this folder:

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@17 ANDROID_HOME=/opt/homebrew/share/android-commandlinetools

# 1. Unit tests
node ../../tools/with-slot.mjs ./gradlew :app:testDirectDebugUnitTest

# 2. Debug APK that uses a local server for online play and updates
node ../../tools/with-slot.mjs ./gradlew :app:assembleDirectDebug -PbkLiveUrl=http://localhost:5210

# 3. Install it on the running emulator
$ANDROID_HOME/platform-tools/adb install -r app/build/outputs/apk/direct/debug/app-direct-debug.apk
```

Emulators, debug switches, logs, signing, and releasing: [docs/native-apps.md](../../docs/native-apps.md).
