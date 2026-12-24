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

To see what the app does without a picture, run this in the page (`chrome://inspect`). The app starts itself again after eight seconds. A second
time within ten minutes it shows Try again.

```js
const gl = BK.gfx.renderer.getContext(), lose = gl.getExtension('WEBGL_lose_context');
lose.restoreContext = () => {};   // the page asks for the picture back
lose.loseContext();
```

For a start without WebGL, put `_ --disable-webgl --disable-webgl2` in `/data/local/tmp/webview-command-line` on the emulator, and remove the file afterwards.

Emulators, debug switches, logs, signing, and releasing: [docs/native-apps.md](../../docs/native-apps.md).

## Google Play Games achievements

From the root of the repository on a Mac, build the artwork from the game's models and pack it for Play Console.
The first command draws the same badges used by Game Center. It writes only to the Android build directory.

```sh
node tools/with-slot.mjs node apps/apple/scripts/achievement-art.mjs --sheet --out apps/android/app/build/badges
node apps/android/scripts/playgames.mjs --icons apps/android/app/build/badges
```

Open `apps/android/app/build/badges/achievements-sheet.jpg` to review the badges in circles.
In `apps/android/app/build/playgames/`, `achievements.zip` contains the [Play Games import](https://developer.android.com/games/pgs/integrate-achievements)
with each achievement mapped to its 512-pixel PNG. The separate `leaderboards.txt` lists the boards in track order.
Omit `--icons` for a text-only export. Neither command contacts Play Console. The owner handles store approval and publication.
