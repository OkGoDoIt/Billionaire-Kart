# Billionaire Kart for Android

A Kotlin app that shows the web game in Android's WebView. One app covers phones, tablets, and TVs. It always runs the game from the device: the stamped copy it came with, or a newer one it downloaded.

- `app/src/main/kotlin/`: the activity, loading, bridge, save, links, sharing, haptics, and controllers
- `app/src/debug/`: test pages and local network access, in debug builds only
- `app/src/test/`: JVM unit tests
- `tools/`: `virtual-pad.sh` (a virtual controller for an emulator) and `make-banner.mjs` (the TV banner)

Commit first: the shipped copy is built from `HEAD`. Then, in this folder:

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@17 ANDROID_HOME=/opt/homebrew/share/android-commandlinetools

# 1. Unit tests
node ../../tools/with-slot.mjs ./gradlew :app:testDebugUnitTest

# 2. Debug APK that uses a local server for online play and updates
node ../../tools/with-slot.mjs ./gradlew :app:assembleDebug -PbkLiveUrl=http://localhost:5210

# 3. Install it on the running emulator
$ANDROID_HOME/platform-tools/adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Emulators, debug switches, logs, signing, and releasing: [docs/native-apps.md](../../docs/native-apps.md).
