# 06 Android shell: Kotlin + android.webkit.WebView + Gradle (phones, tablets, Google TV, ChromeOS, other Android stores)

Research only. Nothing was built. Date of research: 14 Dec 2026.
Markers: **[V]** = verified today from the named source (web page fetched, or file read / command run on this Mac).
**[I]** = my inference or recollection, not verified today. Anything [I] that the build depends on is listed under Open questions.

Code paths are relative to the worktree `/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps`.

---

## 0. Summary of what changes the design

1. **Toolchain (Dec 2026) [V]:** AGP **9.5.3** is the latest stable (9.6 is still alpha). It needs Gradle >= 9.6.0, JDK 17, and Build Tools 36.0.0, and it supports up to API 37. The latest stable Gradle is **9.9.4** (10 Dec 2026). AGP 9.x has **built-in Kotlin**, so the `org.jetbrains.kotlin.android` plugin is not applied. AGP 9.0–9.5 bring in KGP 2.2.10 on their own. Kotlin 2.5.0 is the newest language release (2 Dec 2026). androidx.webkit **1.18.0** is the newest stable. Play needs targetSdk **36** (TV needs 34). Everything needed for compileSdk 36 is already installed.
2. **Large screens [V]:** with targetSdk 36, Android 16 ignores `screenOrientation` and `setRequestedOrientation()` on screens of sw600dp and up (tablets, foldables, ChromeOS). **Games declared with `android:appCategory="game"` are exempt.** Without that flag, locking landscape during a race does nothing on a tablet. Declare it.
3. **Predictive back [V]:** with targetSdk 36 on Android 16+, `onBackPressed` is not called and `KEYCODE_BACK` is not dispatched. Back must go through `OnBackPressedDispatcher`, and a controller's B button may become a system Back (see 4.4).
4. **The web code has app-hostile fallbacks that the bridge must replace [V, from code]:**
   - `src/ui/share.js:220-247` and `src/ui/menus.js:451`, `src/ui/online.js:619`: WebView has no `navigator.share`, and the "save the picture" path is `<a download>` of a blob URL. WebView does nothing with that unless the host has a `DownloadListener`, and blob URLs cannot be handed to DownloadManager.
   - `src/game/app.js:225-229`: `requestFullscreen` is rejected unless the host implements `onShowCustomView`.
   - `src/game/app.js:244`: `screen.orientation.lock` is unsupported in WebView.
   - `src/ui/install.js:116-160`: inside WebView, display-mode is `browser`, so the game would show its "add to Home Screen" guidance inside the app.
5. **Gamepad API inside WebView is the biggest unknown [I/risk].** MDN data marks it as "mirror" (same as Chrome). One app (AnkiDroid) shipped a WebView where `getGamepads()` returned `[null,null,null,null]` until it fixed something on the app side. Controller rumble through `vibrationActuator` on Android Chrome was prototyped behind a flag. I found no evidence it shipped. Plan a native rumble path (InputDevice vibrators), and keep a native gamepad-injection fallback ready.
6. **Challenge to decision 2 (details in section 9):** on Android, unlike iOS, the bundled copy can be served **on the live origin itself**. `WebViewAssetLoader.Builder.setDomain()` takes any domain, and `shouldInterceptRequest` sees https requests. Offline mode then shares the same localStorage, cookie, and service worker, so there is nothing to sync. The native-backed store is still needed if the contract wants it for iOS parity or for Play cloud saves.

---

## 1. The project: versions, layout, creating it without Android Studio

### 1.1 Versions (verified 14 Dec 2026)

| Thing | Use | Source |
|---|---|---|
| Android Gradle Plugin | **9.5.3** (patch releases 9.5.0–9.5.3 listed; 9.6 only up to `9.6.0-alpha09`) | [V] https://developer.android.com/build/releases/gradle-plugin ; https://developer.android.com/build/releases/agp-9-6-0-release-notes |
| AGP 9.5 compatibility | Gradle min/default **9.6.0**; SDK Build Tools **36.0.0**; JDK **17**; max API **37** | [V] same page |
| Gradle | **9.9.4**, released Dec 10 2026, dist sha256 `b2e9488498a2495d12f499d55c9a16fc48b1961ef051d384e13276e333de9f9b` | [V] https://gradle.org/releases/ |
| Kotlin | Built-in Kotlin. AGP 9.0–9.5 pull in KGP **2.2.10** as default and minimum. AGP 9.6 will default to 2.5.0. Pin with `buildscript { dependencies { classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:X") } }` if needed. Kotlin 2.5.0 released 2 Dec 2026. | [V] https://developer.android.com/build/migrate-to-built-in-kotlin ; https://kotlinlang.org/docs/releases.html |
| `kotlinOptions {}` | gone. Use `kotlin { compilerOptions { … } }`. `jvmTarget` defaults to `android.compileOptions.targetCompatibility` | [V] migrate-to-built-in-kotlin |
| androidx.webkit | **1.18.0** stable (21 Oct 2026); 1.19.0-alpha03 (2 Dec 2026). Since 1.16, minSdk 24 | [V] https://developer.android.com/jetpack/androidx/releases/webkit |
| Google code scanner | `com.google.android.gms:play-services-code-scanner:16.1.0`, minSdk 23 | [V] https://developers.google.com/ml-kit/vision/barcode-scanning/code-scanner |
| Play Games Services v2 | `com.google.android.gms:play-services-games-v2` (the docs use `:+`; pin a version from maven.google.com) | [V] https://developer.android.com/games/pgs/android/android-start |
| androidx.activity / androidx.core / core-splashscreen | current stable from maven.google.com (not checked today) | [I] |

Installed on this Mac [V, `ls`]: `/opt/homebrew/share/android-commandlinetools/` with build-tools 35.0.0 and 36.0.0, platforms android-35 and android-36, platform-tools (adb is **not on PATH**: `$ANDROID_HOME/platform-tools/adb`), emulator 37.3.10 (**not on PATH**: `$ANDROID_HOME/emulator/emulator`), ndk 27.0.12077973 (not needed), cmake 3.22.1 (not needed), and system images `android-36/google_apis/arm64-v8a` and `android-36/google-tv/arm64-v8a` (rev 4, tags `google-tv,google_apis`). OpenJDK 17.0.19 is the default `java`; `openjdk@26` is also installed. **No `gradle` on PATH.** No AVDs yet (`~/.android/avd` does not exist).

### 1.2 SDK levels

- **compileSdk 36** (installed). AGP 9.5 supports 37, but platform 37 is not installed and the brief forbids sdkmanager. Move to 37 later.
- **targetSdk 36.** [V] Play: "Starting August 31 2026: New apps and app updates must target Android 16 (API level 36) or higher … Android TV and Android XR apps … API level 34 or higher" (https://developer.android.com/google/play/requirements/target-sdk). Do **not** target 37 yet. [V] Android 17 for target 37 makes the local network permission mandatory (`ACCESS_LOCAL_NETWORK`). That would break testing against a LAN dev server and adds a runtime prompt. Target 37 also removes the large-screen opt-out (https://developer.android.com/about/versions/17/behavior-changes-17).
- **minSdk 26** (Android 8.0), recommended [I]. Why:
  - androidx.webkit 1.16+ needs 24 [V].
  - TV quality TV-PS needs minSdk ≤ 31 [V].
  - Fire OS 8 is API 30 and Fire OS 7 is API 28 [V/I].
  - 26 gives `VibrationEffect` with amplitudes.
  - Rich primitives (API 30/31), InputDevice vibrators (API 31), and MediaStore saving without a permission (API 29) are all switched on at runtime by capability.
  - Gallery save below API 29 simply isn't offered, so no `WRITE_EXTERNAL_STORAGE` is needed.
- **The real floor is the WebView version, not the API level [V, from code].** The game uses:
  - `AbortSignal.timeout` (Chromium 103): `src/ui/share.js` and 7 more places
  - `Array.prototype.at` (92) and `structuredClone` (98)
  - an import map (`index.html:36`, 89)
  - CSS `:has()` and `@container` (105; `styles/*.css`, `styles/hud.css:230`)
  - `dvh` (108)
  - `color-mix` (111; `styles/menu.css:210`)

  Set **minimum WebView major = 111** (raise it if a newer feature lands). Below that, show a native "Update Android System WebView" screen whose button opens `market://details?id=com.google.android.webview`. WebView updates through Play on API 24+ [I].

### 1.3 Minimal single-module project (no Android Studio)

Suggested location: `native/android/` in the repo. The lead picks the folder. Package name, for example `com.okgodoit.billionairekart`, is **permanent once on Play**, so the owner decides it.

```
native/android/
  settings.gradle.kts
  build.gradle.kts            (empty or plugins { … apply false })
  gradle.properties
  gradle/wrapper/gradle-wrapper.properties + gradle-wrapper.jar
  gradlew, gradlew.bat
  .gitignore                  (.gradle/ build/ local.properties *.jks *.keystore app/src/main/assets/site/)
  app/build.gradle.kts
  app/src/main/AndroidManifest.xml
  app/src/main/kotlin/…/MainActivity.kt, Bridge.kt, Haptics.kt, Pads.kt, SiteAssets.kt, …
  app/src/main/res/{mipmap-anydpi-v26/ic_launcher.xml, drawable/banner.png (320x180, TV), xml/game_mode_config.xml, xml/file_paths.xml, values/themes.xml}
```

`settings.gradle.kts`:
```kotlin
pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS); repositories { google(); mavenCentral() } }
rootProject.name = "billionaire-kart"
include(":app")
```
`build.gradle.kts` (root): `plugins { id("com.android.application") version "9.5.3" apply false }`

`app/build.gradle.kts` [I, shape only; check names against the AGP 9 "new DSL"]:
```kotlin
plugins { id("com.android.application") }          // no kotlin-android: built-in Kotlin
android {
  namespace = "com.okgodoit.billionairekart"
  compileSdk = 36
  defaultConfig { applicationId = namespace; minSdk = 26; targetSdk = 36; versionCode = 1; versionName = "1.0" }
  buildFeatures { buildConfig = true }
  flavorDimensions += "store"
  productFlavors { create("play") { dimension = "store" }; create("plain") { dimension = "store" } }  // plain = Amazon / direct APK, no Google Play services
  signingConfigs { create("release") { /* read from ~/.gradle/gradle.properties or env: BK_KEYSTORE, BK_KEY_ALIAS, passwords; never in repo */ } }
  buildTypes { release { isMinifyEnabled = true; proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"); signingConfig = signingConfigs.getByName("release") } }
  compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
  sourceSets["main"].assets.directories += layout.buildDirectory.dir("generated/site-assets").get().asFile.path   // see 1.5
}
dependencies {
  implementation("androidx.webkit:webkit:1.18.0")
  implementation("androidx.activity:activity:<stable>")     // enableEdgeToEdge, OnBackPressedDispatcher, ActivityResult
  implementation("androidx.core:core:<stable>")             // WindowInsetsControllerCompat, FileProvider
  "playImplementation"("com.google.android.gms:play-services-code-scanner:16.1.0")
  "playImplementation"("com.google.android.gms:play-services-games-v2:<pinned>")   // only once a Play Console game project exists
}
```
`gradle.properties`: `org.gradle.jvmargs=-Xmx2g`, `android.useAndroidX=true`, `org.gradle.configuration-cache=true`. Do not add `android.builtInKotlin=false`.

**Creating the wrapper on macOS arm64** [I for the commands; versions V]:
1. `brew install gradle`. This is a Homebrew core formula. It is only needed once, to generate the wrapper, and is not needed after that.
2. `cd native/android && JAVA_HOME=/opt/homebrew/opt/openjdk@17 gradle wrapper --gradle-version 9.9.4 --distribution-type bin --gradle-distribution-sha256-sum b2e9488498a2495d12f499d55c9a16fc48b1961ef051d384e13276e333de9f9b`
3. Commit `gradlew`, `gradlew.bat`, and `gradle/wrapper/*` (the jar is small and is normally committed).

Alternative with no Homebrew: write `gradle-wrapper.properties` by hand and copy `gradle-wrapper.jar` from the 9.9.4 distribution zip. More steps, same result.

Run every build with JDK 17: `export JAVA_HOME=/opt/homebrew/opt/openjdk@17`. AGP's documented JDK is 17. I did not check whether Gradle 9.9 plus AGP 9.5 runs on JDK 26, so don't rely on it. Add `local.properties` with `sdk.dir=/opt/homebrew/share/android-commandlinetools` (gitignored), or rely on `ANDROID_HOME`, which is set.

Builds are heavy, so per RULES.md wrap them: `node …/heavy.mjs "android build" -- bash -lc 'cd native/android && ./gradlew :app:assemblePlayDebug'`.

### 1.4 Debug install and launch with adb [I, standard commands]

```
ADB=$ANDROID_HOME/platform-tools/adb
./gradlew :app:assemblePlayDebug
$ADB install -r app/build/outputs/apk/play/debug/app-play-debug.apk
$ADB shell am start -n com.okgodoit.billionairekart/.MainActivity        # or: -a android.intent.action.VIEW -d "https://<host>/?room=BCDF"
$ADB logcat -v color --pid=$($ADB shell pidof com.okgodoit.billionairekart)
$ADB shell dumpsys webviewupdate | head        # installed WebView provider and version
$ADB exec-out screencap -p > shot.png
```

**Drive the WebView from the Mac for tests:** call `WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)`. Then find the socket with `$ADB shell cat /proc/net/unix | grep webview_devtools_remote` and run `$ADB forward tcp:9333 localabstract:webview_devtools_remote_<pid>`. Puppeteer or CDP from Node can then attach to `http://localhost:9333` [I]. This lets the repo's own style of headless checks run against the real app WebView: boot, menus, a race, and console errors.

### 1.5 Bundling the game copy

- A Gradle `Exec` task runs `node ../../tools/build-site.mjs <buildDir>/generated/site-assets/site` before `merge*Assets`, and that folder is added as an assets source directory. The copy is never committed. Node must be on the build machine, which it already is for CI.
- Size [V, `du`]: assets 25 MB, vendor 3.4 MB, src 3.0 MB, styles 164 KB. That is about 32 MB, mostly webp and mp3, which don't compress further. Well within Play's App Bundle limits (the earlier research notes give the 4 GB download limit).
- Stamp the bundle's commit SHA into `site/version.txt` so the shell can tell the web which build it is running.

### 1.6 Edge-to-edge and insets (API 35+) [V]

- [V] https://developer.android.com/about/versions/16/behavior-changes-16: "For apps targeting Android 16 (API level 36), `R.attr#windowOptOutEdgeToEdgeEnforcement` is deprecated and disabled." The app is always edge-to-edge.
- Plan: `ComponentActivity`, then `enableEdgeToEdge()`, then the full-screen game WebView laid out under all bars.
  - Immersive: `WindowCompat.getInsetsController(window, view).hide(WindowInsetsCompat.Type.systemBars())` with `systemBarsBehavior = BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`, re-applied in `onWindowFocusChanged(true)`.
  - Cutout: `window.attributes.layoutInDisplayCutoutMode = LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS` (API 30+; `SHORT_EDGES` on 28–29) [I].
- CSS insets: the game reads `env(safe-area-inset-*)` into `--safe-t/r/b/l` (`styles/main.css:13-16`) and has `viewport-fit=cover` (`index.html:5`). [V, search] Android docs say WebView forwards display-cutout and system-bar insets as `safe-area-inset-*` from **M136, fullscreen WebViews only** (https://developer.android.com/develop/ui/views/layout/webapps/understand-window-insets). A Capacitor guide reports wrong values below WebView 140.
  - Plan: the shell also sends `screen.insets` events in CSS px (px ÷ density) from `ViewCompat.setOnApplyWindowInsetsListener`, using `systemBars() or displayCutout()`.
  - The web module sets `--safe-*` on `documentElement.style` only when a shell is present.
  - The values matter mostly for the cutout. With bars hidden, the system bar insets are 0 except while the bars are swiped in.

### 1.7 Predictive back [V]

- [V] behavior-changes-16: with target 36 on Android 16+, "`onBackPressed` is not called and `KeyEvent.KEYCODE_BACK` is not dispatched anymore." The temporary opt-out is `android:enableOnBackInvokedCallback="false"`. Don't use it.
- Plan: keep one `OnBackPressedCallback` registered on `onBackPressedDispatcher`. **It is enabled only while the web says back has a meaning there**: a submenu, a pause menu, or a race. The web reports this with `app.setBackHandling {on}`.
  - When enabled, it posts the `app.back` event. The web treats it like its own `Escape`/`back` action (`src/core/input.js:108` already maps Escape and Backspace to `back`).
  - When disabled (title screen), the system plays the back-to-home animation and backgrounds the task. Since Android 12, Back does not finish a root launcher activity [I].
- TV-DB [V] wants Back on the top level to return to the TV home, and the plan above does that.

### 1.8 Release signing, Play App Signing, App Bundle (do not create keys now)

- Play App Signing: Google holds the app signing key and you upload with an **upload key**, a separate keystore made with `keytool -genkeypair -v -keystore upload.jks -keyalg RSA -keysize 4096 -validity 10000 -alias upload` [I]. Losing the upload key is recoverable through Play support. [V, notes] "If you lose your signing key you won't be able to register your packages" (developer verification).
- New Play apps must be **.aab** (`./gradlew :app:bundlePlayRelease` produces `app/build/outputs/bundle/playRelease/app-play-release.aab`) [V, notes]. To test the aab locally: `bundletool build-apks --bundle=… --output=x.apks --connected-device --ks=…` then `bundletool install-apks --apks=x.apks` [I]. bundletool is a jar from GitHub releases and is only needed for that test.
- The `plain` flavor (Amazon or direct APK) is signed with our own release key as an APK. Amazon re-signs apps by default unless you opt out [I], which changes the App Links fingerprint (section 3.5).
- Keystore passwords go in `~/.gradle/gradle.properties` or env, never in the repo. Keystores are gitignored (RULES.md).

### 1.9 Virtual devices on Apple silicon [V for profile names and images; I for exact flags]

Device profiles present [V, `avdmanager list device -c`]: `pixel_8`, `pixel_9`, `pixel_tablet`, `medium_tablet`, `pixel_9_pro_fold`, `resizable`, `desktop_medium`/`desktop_large` (useful as a ChromeOS stand-in), `tv_1080p`, `tv_4k`, `tv_720p`.

```
avdmanager create avd -n "BK_Native_Phone"  -k "system-images;android-36;google_apis;arm64-v8a" -d pixel_8
avdmanager create avd -n "BK_Native_Tablet" -k "system-images;android-36;google_apis;arm64-v8a" -d pixel_tablet
avdmanager create avd -n "BK_Native_TV"     -k "system-images;android-36;google-tv;arm64-v8a"   -d tv_1080p
$ANDROID_HOME/emulator/emulator -avd BK_Native_Phone -gpu host -no-snapshot -no-boot-anim -no-audio -port 5560      # windowed
$ANDROID_HOME/emulator/emulator -avd BK_Native_Phone -no-window -gpu host -no-snapshot -no-boot-anim -port 5560     # headless; fall back to -gpu swiftshader_indirect if host fails headless
$ADB -s emulator-5560 wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done'
```

- RULES.md says names must start `BK Native …`. AVD names can't contain spaces [I], so use `BK_Native_…`.
- [V] Emulator docs: `-gpu mode` (host / swiftshader_indirect), `-no-window` ("Disables graphical window display"), `-no-snapshot`, `-no-boot-anim`, `-no-audio`, and `-port` (use even ports 5554–5682; avoid ones other sessions use). [V] The same page now says "The `emulator` tool is deprecated. Instead, use the Android CLI `android emulator`". The `emulator` binary still works.
- Acceleration on macOS is Hypervisor.framework (`-accel auto`) [V].
- The `google_apis` image has **no Play Store**, so its WebView is whatever the image ships and cannot update. Check it with `dumpsys webviewupdate`. If it is below the minimum (111), get a `google_apis_playstore` image later (that needs sdkmanager; ask the lead).
- An emulator running the game is heavy. Hold a RULES.md session slot.

---

## 2. WebView facts for a WebGL2 game loaded from a remote https origin

| Topic | What to do | Status |
|---|---|---|
| Which WebView | On Android 7+ the provider is "Android System WebView" (`com.google.android.webview`), updated through Play. It shares Chromium's GPU stack and blocklists with Chrome (notes, section 4). In-app check: `WebViewCompat.getCurrentWebViewPackage(ctx)?.versionName`; on a device: `adb shell dumpsys webviewupdate`. Fire TV ships the "Amazon WebView" (Chromium-derived) [V, search]. | V/I |
| JS and DOM storage | `settings.javaScriptEnabled = true`; `domStorageEnabled = true` (off by default; localStorage needs it) | I (well known) |
| Service workers | Supported. SW-originated requests do **not** go to `WebViewClient.shouldInterceptRequest`; they go to `ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(ServiceWorkerClientCompat)`. Matters for the bundled fallback (section 9). | I |
| Cookie persistence | `CookieManager.getInstance().setAcceptCookie(true)` (default). Cookies live in the app's data dir. Call `CookieManager.getInstance().flush()` in `onPause`/`onStop` so the `bk_player` cookie (HttpOnly, 400 days, `docs/online-protocol.md:52`) survives a process kill right after first launch. Third-party cookies are irrelevant (same origin). **The app's cookie jar is separate from Chrome's, so the app starts as a new guest**: rating history is not shared with the phone's browser. | I |
| Gamepad API | MDN data says WebView "mirror"s Chrome for `getGamepads`/`playEffect` [V, BCD JSON]. A report from another app (AnkiDroid, WebView/Chrome 119) had `getGamepads()` returning nulls until the app changed something [V, forum]. Unverified how Chromium WebView routes `KeyEvent`/`MotionEvent` from gamepads. The WebView must have focus and the Activity must not consume gamepad events. **Test on a real phone with a controller first.** Fallback: shell reads `InputDevice` sources `SOURCE_GAMEPAD`/`SOURCE_JOYSTICK` in `dispatchKeyEvent`/`dispatchGenericMotionEvent` and posts `pad.state` events. The web input module (`src/core/input.js:187-280`) would need a virtual-pad source; that is a web change. | V + risk |
| Controller vibration via web | [V] Chromium "Intent to Prototype: Gamepad API vibration on Android 12+" put dual-rumble behind `chrome://flags/#enable-android-gamepad-vibration`; I found no shipping evidence. Assume `vibrationActuator` is missing or a no-op in WebView. The game already guards it (`src/core/input.js:339-346`). Use the native `pad.rumble` command (section 3.2). | V/I |
| `navigator.vibrate` | Supported in WebView. Needs a user gesture since Chromium 60 (notes, BCD). Requires the `VIBRATE` permission in the manifest (normal permission) [I]. Used for touch buzz at `src/ui/touch.js:14` and `src/core/input.js:349`. Prefer the native `haptic.play` when the shell has it. | V/I |
| getUserMedia (QR scan, `src/ui/online.js:521`) | Implement `WebChromeClient.onPermissionRequest(PermissionRequest)`. Grant only `RESOURCE_VIDEO_CAPTURE` and only when `request.origin` is ours, after the runtime `CAMERA` permission (ActivityResult `RequestPermission`). Without it the request is denied. Needs `<uses-permission CAMERA>` and `<uses-feature android:name="android.hardware.camera" android:required="false"/>`. **Recommended instead:** the native `qr.scan` with the Google code scanner, which needs **no camera permission** [V]. Then no dangerous permission, no data-safety camera line, and Play Games on PC lists `CAMERA` as unsupported [V]. Hide the web "scan" button when neither works (TV). | V |
| `navigator.share` | **Missing in WebView** [V, notes: BCD `false`, crbug 40540400]. Bridge `share.link` / `share.image` (section 3.4). | V |
| Downloads | `<a download href=blob:…>` (`src/ui/share.js:243-246`) does nothing without a `DownloadListener`, and blob URLs can't be fetched natively. Bridge `media.saveImage` with bytes. | I |
| Clipboard | `navigator.clipboard.writeText` probably works in WebView with a gesture [I]. Add `clipboard.write {text}` (ClipboardManager) as the dependable path. Android 13+ shows its own "copied" toast [I]. | I |
| Web Audio autoplay | `settings.mediaPlaybackRequiresUserGesture = false` lets the AudioContext start without a tap [I]. The game still unlocks on the title tap (`src/ui/menus.js:220`). It suspends on `visibilitychange` (`src/game/app.js:53`). | I |
| Lifecycle | Call `webView.onPause()`/`onResume()` from **`onStop`/`onStart`**, not `onPause`, so a visible but unfocused multi-window or ChromeOS window keeps running. This drives `document.hidden`, which the game uses to pause races and audio (`src/game/app.js:53-63`) [I]. Don't call `pauseTimers()`: it is process-global. Android 17 hardens background audio [V]; the game already suspends audio when hidden. | V/I |
| Wake lock | `navigator.wakeLock` is in WebView per MDN data (notes). The simpler path: `screen.keepAwake {on}` → `window.addFlags/clearFlags(FLAG_KEEP_SCREEN_ON)` from the existing hook `src/game/app.js:303-305` (`_wake`). | V/I |
| Fullscreen | [V, notes, Chromium full-screen.md] Without `onShowCustomView`, WebView "reports to the web page that fullscreen mode is not supported". The shell is always immersive, so leave `onShowCustomView` unimplemented. The capability tells the web to skip `requestFullscreen` and hide the Options fullscreen toggle (`src/ui/menus.js:621`, `src/game/app.js:122`). | V |
| Orientation | `screen.orientation.lock` is `false` in WebView [V, notes]. Native `screen.orientation {lock:'landscape'|'any'}` → `requestedOrientation = SCREEN_ORIENTATION_SENSOR_LANDSCAPE` / `SCREEN_ORIENTATION_UNSPECIFIED`, from the hook `src/game/app.js:244` (`_lockLandscape`). Works on tablets only with `appCategory="game"` (section 0.2). | V |
| Config changes | Declare `android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboard|keyboardHidden|navigation|uiMode|density|fontScale"` on the activity. Otherwise rotation, folding, attaching a keyboard or controller, or a ChromeOS window resize recreates the Activity and **reloads the game mid-race** [I, standard]. | I |
| High refresh rate | WebView's `requestAnimationFrame` follows the display (60/90/120 Hz). The game measures the display interval (`src/render/gfx.js:297`) and keeps a 60 Hz simulation. Optional `screen.frameRate {hz}` → `window.attributes.preferredDisplayModeId` (pick a 60 Hz mode of the same size), used in the game's Battery mode (section 3.8). | I |
| Hardware acceleration | On by default for any modern target. Never `setLayerType(LAYER_TYPE_SOFTWARE)`. `android:hardwareAccelerated="true"` is the default. `largeHeap` does not help: the renderer is a separate process. | I |
| Renderer crash | `WebViewClient.onRenderProcessGone(view, detail)`: return `true`, remove and `destroy()` the WebView, build a new one, reload. Log `detail.didCrash()` and `rendererPriorityAtExit()` (killed for memory vs crashed). Call `webView.setRendererPriorityPolicy(RENDERER_PRIORITY_IMPORTANT, true)`. [V] androidx.webkit 1.17 added a lint check that flags clients that don't override `onRenderProcessGone`. | V/I |
| Text size | Set `settings.textZoom = 100`, otherwise the system font scale enlarges HUD text that is laid out by vw/dvh units [I]. | I |
| Force dark | `WebSettingsCompat.setAlgorithmicDarkeningAllowed(settings, false)`, or no dark auto-inversion of the game UI [I]. | I |
| Navigation | `shouldOverrideUrlLoading`: allow our origin (and the bundle origin, if separate). Open anything else with `Intent.ACTION_VIEW` (Custom Tab on phones). **On TV never launch a browser** (TV-WB [V]); show nothing there (capability `externalLinks:false`). `setSupportMultipleWindows(false)`. `allowFileAccess=false`, `allowContentAccess=false`. | V/I |
| User agent | Append a token: `settings.userAgentString = default + " BillionaireKartApp/<ver> (android; <form>)"` so analytics (`src/game/app.js:87`) and the server can tell the app apart. The WebView UA keeps `Android <ver>; <model> Build/…; wv`, which the handoff regex `server/.../RoomHandoff.cs:96` still parses. With App Links, Android doesn't need the handoff anyway. | V (code)/I |
| WebViewAssetLoader | `WebViewAssetLoader.Builder().setDomain(d).addPathHandler("/", handler)` [V]. Path must start and end with `/` [V]. Default domain `appassets.androidplatform.net` [V]. Docs: host on "domains your organization owns or the default domain" [V, search]. MIME: androidx `MimeUtil` maps js/mjs→`text/javascript`, css, html, json, webp, png, jpg, mp3, ogg, svg, wasm [V, source]. It does **not** map **`woff2`** (2 fonts in the site) or **`webmanifest`** [V]. It falls back to `URLConnection.guessContentTypeFromName`, otherwise null. **Write our own `PathHandler`** with an explicit table (`woff2`→`font/woff2`, `webmanifest`→`application/manifest+json`, `mp3`→`audio/mpeg`, …). It must also serve `index.html` for `/` and for directory paths like `/t/<id>/`, add `Access-Control-Allow-Origin` only if needed, and answer 404 (not null) for missing files under the site. Extensions in the site [V]: js 239, webp 215, mp3 81, png 20, jpg 14, html 13, css 7, woff2 2, json 1. | V |
| Bridge mechanism | **`WebViewCompat.addWebMessageListener(webView, "BKNative", setOf(liveOrigin[, bundleOrigin]), listener)`** (guard `WebViewFeature.isFeatureSupported(WEB_MESSAGE_LISTENER)`). It injects `window.BKNative` only into frames whose origin matches the rules. `BKNative.postMessage(string|ArrayBuffer)` goes to native; replies use the `JavaScriptReplyProxy` (`replyProxy.postMessage(...)`) and arrive as `BKNative.onmessage` / `addEventListener('message')`. It is async, origin-checked per message (`sourceOrigin`, `isMainFrame`), and needs no reflection. ArrayBuffer messages since androidx.webkit 1.8 [V] carry share-card bytes without base64. **`addJavascriptInterface`**: synchronous, exposes the object to every frame and origin, and Play's Device and Network Abuse policy names "a webview with added JavaScript Interface that loads untrusted web content" as a violation [V, notes]. Don't use it. **`WebViewCompat.addDocumentStartJavaScript(webView, script, originRules)`** (`DOCUMENT_START_SCRIPT`, androidx.webkit 1.9 [V]) runs before page scripts. Use it to define `window.BKShell = {…}` synchronously, so `install.js` and the save loader know at boot that they are in the app. The newer `addJavaScriptOnEvent` (1.16, isolated worlds) is not needed. | V |

---

## 3. Native features, what each needs, and its bridge surface

Conventions:
- Web→native: `{id, cmd, args}`. Native→web reply: `{re:id, ok:true, value}` or `{re:id, ok:false, error:"unsupported"|"denied"|"cancelled"|"failed"}`. Native→web event: `{ev, data}`.
- Unknown `cmd` → `{ok:false, error:"unsupported"}`. Unknown `ev` is ignored by the web.
- Every feature sits behind a capability string in `BKShell.caps`, which keeps the contract additive.

### 3.0 Handshake (document start, synchronous)

`window.BKShell = { v:1, platform:"android", form:"phone"|"tablet"|"tv"|"chromeos"|"pc", app:{version, code, store:"play"|"plain"}, webview:"<major.minor>", mode:"live"|"bundled", bundleSha, caps:[…], launchUrl }`. There is no async handshake, so `src/platform/` decides at import time.

How `form` is computed:
- TV: `UiModeManager.currentModeType == UI_MODE_TYPE_TELEVISION`, or `hasSystemFeature(FEATURE_LEANBACK)`.
- ChromeOS: `hasSystemFeature("org.chromium.arc")` or `"org.chromium.arc.device_management"` [I].
- Play Games on PC: `hasSystemFeature("com.google.android.play.feature.HPE_EXPERIENCE")` [V].
- Tablet: smallest width ≥ 600dp.

### 3.1 Rich haptics (phone)

- APIs:
  - API 31: `VibratorManager` (`getSystemService(VibratorManager::class.java).defaultVibrator`).
  - API 26: `VibrationEffect.createOneShot(ms, amplitude)` and `createWaveform(timings, amplitudes, repeat)`. Check `Vibrator.hasAmplitudeControl()`.
  - API 30: `VibrationEffect.startComposition().addPrimitive(PRIMITIVE_CLICK|TICK|QUICK_RISE|SLOW_RISE|QUICK_FALL, scale, delayMs)`.
  - API 31: primitives `THUD`, `SPIN`, `LOW_TICK`. Check `Vibrator.areAllPrimitivesSupported(...)`.
  - API 36: envelope effects (`VibrationEffect.WaveformEnvelopeBuilder`) [I, unverified].
  - Use `VibrationAttributes` usage `USAGE_MEDIA` or `USAGE_TOUCH` so the user's haptics setting is honored [I].
- Which devices: amplitude control on most mid and high-end phones. Rich primitives mostly on Pixel 4+ and recent Samsung flagships; elsewhere the device reports them unsupported, so fall back to a waveform, then to a one-shot [I].
- Manifest: `<uses-permission android:name="android.permission.VIBRATE"/>`.
- Bridge:
  - `haptic.play {effect:"tap"|"select"|"bump"|"hit"|"boost"|"turbo1"|"turbo2"|"turbo3"|"land"|"item"|"countdown"|"go", intensity:0..1}`. Named effects keep the design in the shell, one table per platform.
  - `haptic.raw {waveform:{timings[],amplitudes[]}}`, for tuning.
  - `haptic.stop`.
  - Caps: `haptics`, plus `haptics.rich` when primitives are supported.
- UI ticks can instead use `webView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK/CONFIRM/REJECT)`. No permission, and it follows the system touch-feedback setting.

### 3.2 Controller rumble

- APIs:
  - `InputDevice.getVibratorManager()` (API 31): `vibratorIds`, and `vibrate(CombinedVibration.createParallel(effect))` or `startParallel().addVibrator(id, effect)`. Two motors map to strong and weak.
  - `InputDevice.getVibrator()` (API 16) for one motor.
  - Enumerate with `InputManager.getInputDeviceIds()` + `registerInputDeviceListener`.
- [V] Chromium notes say Android rumble relies on the controller's Linux driver exposing FF_RUMBLE. DualShock 4 and wired Xbox 360 worked. Not every controller will rumble.
- **Index mapping risk:** Gamepad API `index`/`id` ↔ `InputDevice.id`. Chromium on Android builds `Gamepad.id` from the device name [I]. Match by name and connection order, or let native also own pad input (fallback in section 2).
- Bridge:
  - `pad.rumble {pad:index|"all", strong:0..1, weak:0..1, ms}` and `pad.stop {pad}`.
  - Events: `pad.devices {list:[{name, vendorId, productId, rumble:bool, motors:n}]}` on connect and disconnect.
  - Cap: `padRumble`.
  - Hook: `src/core/input.js:318-349`. The platform module routes `rumble()` to the bridge when `padRumble` is present.

### 3.3 Immersive mode and orientation during a race

- Immersive is always on (section 1.6).
- Bridge:
  - `screen.orientation {lock:"landscape"|"any"}` (hook `_lockLandscape`, `src/game/app.js:244`; callers `src/ui/online.js:260,334,405`).
  - `screen.keepAwake {on}` (hook `_wake`).
  - `screen.immersive {on}`, rarely needed.
  - Event: `screen.insets {t,r,b,l}`.
  - Caps: `orientationLock`, `keepAwake`, `immersive`.
- Menus allow portrait (README) and races are landscape. `appCategory="game"` keeps the lock working on tablets [V]. On TV and ChromeOS, report `orientationLock` as absent.

### 3.4 Share sheet, saving an image

- Link:
  - `Intent(ACTION_SEND).setType("text/plain").putExtra(EXTRA_TEXT, url).putExtra(EXTRA_TITLE, title)`, wrapped in `Intent.createChooser(intent, null, pendingIntent.intentSender)`.
  - The chooser callback (API 22+) reports the chosen component → `shared`. If no component comes back, assume `cancelled` [I].
- Image:
  - Write the bytes to `cacheDir/share/card.jpg`.
  - `FileProvider.getUriForFile` (authority `${applicationId}.files`, `res/xml/file_paths.xml` with `<cache-path name="share" path="share/"/>`).
  - Send with `EXTRA_STREAM` + `ClipData.newRawUri` + `FLAG_GRANT_READ_URI_PERMISSION`.
- Save to gallery:
  - API 29+: `MediaStore.Images.Media.EXTERNAL_CONTENT_URI` insert with `RELATIVE_PATH = Pictures/Billionaire Kart` and `IS_PENDING` 1→0. No permission.
  - Below 29: don't offer it.
- Bridge:
  - `share.link {url, title?, text?}` → `shared|cancelled`.
  - `share.image {bytes:ArrayBuffer, mime, name, text?}` → `shared|cancelled`.
  - `media.saveImage {bytes, mime, name}` → `saved`.
  - `clipboard.write {text}` → `copied`.
  - Caps: `shareLink`, `shareImage`, `saveImage`, `clipboard`.
  - Web hooks: `src/ui/share.js:sharePrepared`, `src/ui/menus.js:451`, `src/ui/online.js:619`.
  - On TV, report none (TV-WB, no share targets) [I].

### 3.5 App Links (deep links)

- Links the game makes [V, code]:
  - room links `https://<host>/?room=XXXX` (`src/ui/online.js:34`)
  - share links `/s/<id>` (`src/ui/share.js:1-5`)
  - track links `/t/<id>/` (`src/ui/share.js:27`)
- Manifest [I, standard]. On the main activity:
  ```xml
  <intent-filter android:autoVerify="true">
    <action android:name="android.intent.action.VIEW"/>
    <category android:name="android.intent.category.DEFAULT"/><category android:name="android.intent.category.BROWSABLE"/>
    <data android:scheme="https"/><data android:host="billionaire-kart.okgodoit.com"/>
    <data android:path="/"/><data android:pathPrefix="/s/"/><data android:pathPrefix="/t/"/>
  </intent-filter>
  ```
  Path matching ignores the query, so `/` covers `?room=`. Do **not** claim `/admin` or `/api`.
- Server: `https://<host>/.well-known/assetlinks.json`, served as `application/json`, no redirect:
  ```json
  [{"relation":["delegate_permission/common.handle_all_urls"],"target":{"namespace":"android_app","package_name":"<pkg>","sha256_cert_fingerprints":["<Play app signing SHA-256>","<upload or own release key SHA-256>","<debug key SHA-256, while testing>"]}}]
  ```
  - The Play App Signing fingerprint comes from Play Console › App integrity. Until a Console exists, only our own keys can go in.
  - [V] `tools/build-site.mjs` copies only fixed FILES/DIRS (lines 11-12), so `.well-known/` must be added there or served by Caddy/ops. Apple's `apple-app-site-association` needs the same, which is a shared item with the iOS shell.
  - Android 12+ verifies on install. Without verification, links open the browser or a disambiguation sheet.
- Debug [I]:
  - `adb shell pm verify-app-links --re-verify <pkg>`
  - `adb shell pm get-app-links <pkg>`
  - force it for testing: `adb shell pm set-app-links --package <pkg> 2 billionaire-kart.okgodoit.com`, or user-select it: `adb shell pm set-app-links-user-selection --user cur --package <pkg> true <host>`
- Delivery:
  - Cold start: the shell loads the link URL itself as the first page. It is the same origin, so the web handles `?room=` as it does today.
  - Warm (`onNewIntent`): **don't reload mid-race**. Post event `link.open {url}` and let the web route it, for example asking before leaving a race.
- Caps: `deepLinks`. Command `app.launchUrl` is not needed (in `BKShell.launchUrl`).
- App shortcuts (static `res/xml/shortcuts.xml`): "Quick Race", "Time Trial", "Join a room" as https intents into the same activity. Cheap and app-only.

### 3.6 Play Games Services v2 (play flavor only)

- What it gives: automatic sign-in at launch (`PlayGamesSdk.initialize(context)` in `Application.onCreate`, then `PlayGames.getGamesSignInClient(activity).isAuthenticated()`, with a manual `signIn()`), achievements, leaderboards, and saved games (Snapshots) [I for API names; dependency V].
- Needs [V/I]:
  - a Play Console app plus a Play Games Services project
  - an OAuth credential tied to the package name and the **SHA-1 of each signing key** (debug, upload, Play signing)
  - the `APP_ID` as `<meta-data android:name="com.google.android.gms.games.APP_ID" android:value="@string/game_services_project_id"/>`
  - achievements and leaderboards created in the Console
  - tester accounts added before publishing
  - **None of it can be tested without the Console project.** Sign-in fails without a configured APP_ID. Build the code behind the cap and leave it disabled until then.
- Optional per [V]: "Level Up" is not mandatory.
- Saved games could back the native save store across devices. Recall API (link our server guest id to the Play player) is a later option [I].
- Bridge:
  - `games.status` → `{signedIn, playerName?}`
  - `games.signIn`
  - `games.unlock {key}`, `games.increment {key, n}`
  - `games.score {board:key, value}`
  - `games.show {what:"achievements"|"leaderboard", board?}`
  - Event `games.changed`. Cap `playGames`.
  - Keys are game-level names such as `first-win` or `trial:silicon-valley:150`. Native maps them to Console ids from a resource file, so the web never holds platform ids. The same keys can map to Game Center on iOS.
- Play Games on PC: Play Games Services is a supported module there [V].

### 3.7 Back button behavior

See 1.7: event `app.back`, command `app.setBackHandling {on}`, plus `app.exit` (`finishAndRemoveTask()` or `moveTaskToBack(true)`) for a "Quit" item on TV and ChromeOS, where there is no home gesture. Cap `back`.

The gamepad **B** button: Android's fallback key handling turns an unhandled `KEYCODE_BUTTON_B` into Back [I]. If WebView doesn't consume it, B in a menu triggers our callback (fine). With the callback disabled at the title, B backgrounds the app. Test it.

### 3.8 Game mode and game category [V]

- `android:appCategory="game"` on `<application>`.
- `<meta-data android:name="android.game_mode_config" android:resource="@xml/game_mode_config"/>` with `<game-mode-config android:supportsBatteryGameMode="true" android:supportsPerformanceGameMode="true"/>`. Declaring support means we must apply our own optimization [V].
- Read `GameManager.getGameMode()` (API 31+, `Context.GAME_SERVICE`) in every `onResume`. Values UNSUPPORTED/STANDARD/PERFORMANCE/BATTERY [V].
- Test with `adb shell cmd game mode [standard|performance|battery] <pkg>` [V].
- Bridge: event `app.gameMode {mode}`; cap `gameMode`. The web maps BATTERY to a lower quality tier, 60 Hz (`screen.frameRate`), and a lower DPR cap, and PERFORMANCE to the current auto. Optional `GameManager.setGameState(GameState(isLoading, mode))` (API 33) during track loads [I].

### 3.9 Android TV / Google TV [V, TV quality page]

Manifest:
- `<uses-feature android:name="android.software.leanback" android:required="false"/>`
- `<uses-feature android:name="android.hardware.touchscreen" android:required="false"/>` (TV-MT)
- `<uses-feature android:name="android.hardware.gamepad" android:required="false"/>`. TV-GP says a game whose *primary* input is a controller declares it. We support the remote too, so required=false [I]: the menus are D-pad navigable through `MENU_KEYS` (`src/core/input.js:108`). Racing with a remote is a design question.
- Activity intent-filter adds `<category android:name="android.intent.category.LEANBACK_LAUNCHER"/>` (TV-ML). `android:banner="@drawable/banner"` 320×180 containing the app name (TV-LB, TV-BN). `android:isGame="true"` on `<application>` so it shows in the Games row (TV-LG) [I: attribute name is the legacy TV one; `appCategory="game"` may suffice].

Requirements:
- TV-WB: WebView only, never launch a browser. TV-DB: Back at top level returns home. TV-DM: no Menu button needed. TV-OV: no text cut at edges; respect overscan, about a 5% margin [I]. TV-LO: landscape with no letterbox. TV-G1: App Bundles. TV-G6 (from 1 Aug 2026): 32- and 64-bit plus 16 KB pages. A pure Kotlin app has no native libs, so this is met [V, notes]. TV-PS: minSdk ≤ 31. Target ≥ 34.
- TV-ME: memory limits on low-RAM TVs (`ActivityManager.isLowRamDevice()`) apply to the whole foreground app, renderer included. A WebGL game on a 1.5–2 GB stick is a real risk. Measure on the TV emulator and a real device, and use the game's lowest quality tier on TV.

Same package as phone: Play supports the TV form factor in the same app with its own review. Separate review means a TV rejection can block the listing update; the FAQ suggests an empty submission for that artifact [V].

Text input on TV (private room names, `src/ui/online.js:547-576`): the on-screen IME appears for a focused `<input>` [I]. Room codes by QR are impossible (no camera); typing a 4-letter code with a D-pad is acceptable.

The killer TV feature is 4-player split-screen with 4 controllers, which the game already has.

### 3.10 ChromeOS and large screens

- Resizable by default. Handle `onConfigurationChanged` without recreation (section 2).
- Keyboard and mouse go straight to WebView. The existing keyboard bindings apply. Hide touch controls when there is no touch: `pointer: coarse` already decides that in the web.
- [V] the Play Games on PC list doubles as the ChromeOS-incompatible hardware list: mark every `uses-feature` `required="false"`.
- Do not lock orientation on ChromeOS or desktop windowing. Report `orientationLock` absent when `form` is `chromeos`/`pc` or in multi-window (`isInMultiWindowMode`).
- Foldables: `configChanges` + insets. The hinge is not an issue for a single full-screen surface. `pixel_9_pro_fold` and `resizable` AVD profiles exist [V].

### 3.11 Google Play Games on PC [V, pc-compatibility page]

- Detect it with `hasSystemFeature("com.google.android.play.feature.HPE_EXPERIENCE")`.
- Required: no multi-touch-only actions, no permission dialogs (except mic and notifications), and no unsupported features or permissions (CAMERA, location, etc.).
- WebView "is supported" but lacks a desktop browser.
- x86-64 ABI matters only for native libs (we have none).
- Needs Console opt-in. Low priority: the Electron Windows build covers PCs.

### 3.12 Amazon Fire TV and Appstore

- [V, notes] The Appstore left non-Amazon Android devices on 20 Aug 2025 and continues on Fire TV and Fire tablets.
- [V, search] Fire OS 8 = Android 11 (API 30) with the Chromium-derived "Amazon WebView". The WebView's Chromium version is not found. **Some 2026 Fire TV sticks run Vega OS, which is not Android**, so they can't run an APK.
- Use the `plain` flavor (no Google Play services, so no code scanner and no Play Games Services), same TV manifest entries. It needs an Amazon developer account (free [I]), which doesn't exist: prepare, don't submit.

### 3.13 Other

- Splash: `androidx.core:core-splashscreen`, kept up until the WebView's first paint (`WebViewCompat` navigation listener `onFirstContentfulPaintMillis`, 1.16 [V]) or until `app.ready` arrives from the web. Cap-free.
- In-app review: Play In-App Review API (`ReviewManagerFactory`). It only shows for Play-installed apps; `FakeReviewManager` for tests [I]. Bridge: `app.askReview`, which the web calls after, for example, a first cup win. Optional.
- Android XR and other Android hosts run phone and tablet apps as panels [I]; no work planned.

---

## 4. Android app structure (one Activity)

- `App : Application`. On a worker thread: `WebViewCompat.startUpWebView(...)` (androidx.webkit 1.16 stable [V]), or plain `WebSettings.getDefaultUserAgent(ctx)`, to warm the provider. Also `PlayGamesSdk.initialize` (play flavor, once configured).
- `MainActivity : ComponentActivity`:
  - `enableEdgeToEdge()` + immersive
  - a single WebView (built in code)
  - `SiteAssets` (the PathHandler)
  - `Bridge` (addWebMessageListener + document-start script + dispatch table)
  - `OnBackPressedCallback`
  - `onNewIntent` → `link.open`
  - `onStart`/`onStop` → `webView.onResume/onPause`, plus `CookieManager.flush()`
  - `onResume` → `app.gameMode`
  - `onRenderProcessGone` recovery
  - WebView version gate
- `<activity android:exported="true" android:launchMode="singleTask" android:screenOrientation="unspecified" android:configChanges="…" android:resizeableActivity="true">`. Use `singleTask` so App Links reuse the running game [I].
- `<application android:appCategory="game" android:isGame="true" android:banner="@drawable/banner" android:usesCleartextTraffic="false" android:dataExtractionRules="@xml/data_extraction_rules" android:fullBackupContent="@xml/backup_rules">` + game mode meta-data.
- Permissions: `INTERNET`, `VIBRATE`; `CAMERA` only if the web scanner path is kept. Nothing else.
- Debug only: a `network_security_config` allowing cleartext to the Mac's local dev server (`10.0.2.2` in the emulator) for online tests on a local server (RULES.md forbids online tests on production). Don't target 37 while doing this (local network permission).

---

## 5. Play review: what matters for this app

1. **Webview policy** [V, notes]: the Spam policy forbids "a webview of a website without permission from the website owner". We are the owner. App Links verification and the same developer name help.
2. **Limited Functionality and Content** [V, notes]: forbids thin wrappers. A full 3D game with offline play from the bundle, controllers, haptics, sharing, and Play Games clears it. Make sure the **bundled copy works on first launch in airplane mode**: a reviewer offline should see a working game, not an error page.
3. **Broken Functionality** [V, notes]: crashes, freezes, white screens. Hence the WebView version gate, renderer-crash recovery, and the offline fallback.
4. **Device and Network Abuse** [V, notes]: no `addJavascriptInterface` with untrusted content. We use the origin-restricted `addWebMessageListener`.
5. **New personal account** [V, notes]:
   - $25 fee and ID verification (about 3 business days).
   - **Closed test with ≥12 testers opted in continuously for 14 days** (accounts created after 13 Nov 2023), then "Apply for production", with review "usually … seven days or less".
   - Budget about 3–4 weeks from first upload. Recruit 15+ testers.
   - Organization accounts are exempt but need D-U-N-S.
6. **Data safety + privacy policy** [V, notes]: required for every published app ("Even developers with apps that do not collect any user data must complete this form"). A privacy policy URL is required. Declare:
   - the guest player identifier (cookie) and the gameplay, rating, and online data sent to our server
   - the first-party analytics (`src/game/app.js:87`: platform, quality, GPU string, …)
   - share-card uploads (`src/ui/share.js:208-220`)
   - the private-room display names
   - camera only if the web scanner is kept (processed on device, not collected)
   - The privacy policy page belongs on the site (shared with the iOS listing).
7. **Account deletion** [V, notes]: applies only if the app "enables account creation". A cookie guest arguably doesn't. A "reset my data" control plus a web URL removes the doubt cheaply.
8. **Target audience** [V, notes]: declare 13+ or older. Keep store art away from "youthful animation or young characters" cues. A parody of real people also needs the content-policy review handled by the other research topic.
9. **IARC content rating** questionnaire is mandatory [I].
10. **Target API 36** [V]; 16 KB pages are N/A without native code [V, notes].
11. **Developer verification** for sideloaded APKs goes global in 2027. Play App Signing apps are auto-registered [V, notes]. This matters for a direct-APK download on the site.

---

## 6. What can be done now vs needs an account

- Now, autonomously:
  - the whole project, debug and release-shaped builds (with a throwaway local key, not committed)
  - phone, tablet, and TV emulators
  - all bridge features except Play Games Services and In-App Review
  - App Links against the **debug** key, by adding its SHA-256 to `assetlinks.json` on a test deploy, or using `pm set-app-links` overrides
  - the bundled offline mode
  - Game Mode via adb
  - QR scanner (needs Play services on the image: `google_apis` has them [I])
  - DevTools-driven automated checks
- Needs the owner: Play Console ($25, ID), upload key creation (owner should hold it), Play App Signing fingerprint for `assetlinks.json`, PGS project and ids, closed testers, privacy policy text, the package name decision, and an Amazon account.

---

## 7. Bridge commands and events (Android column of the shared contract)

| Cap | Commands (web→native) | Events (native→web) |
|---|---|---|
| (always) | `app.ready`, `app.setBackHandling {on}`, `app.exit` | `app.back`, `app.pause`, `app.resume` |
| `deepLinks` | — | `link.open {url}` |
| `haptics`, `haptics.rich` | `haptic.play {effect, intensity}`, `haptic.raw {waveform}`, `haptic.stop` | — |
| `padRumble` | `pad.rumble {pad, strong, weak, ms}`, `pad.stop {pad}` | `pad.devices {list}` |
| `padInput` (fallback only) | — | `pad.state {pads:[{axes[], buttons[]}]}` at frame rate |
| `orientationLock` | `screen.orientation {lock}` | — |
| `keepAwake` | `screen.keepAwake {on}` | — |
| `immersive` | `screen.immersive {on}` | `screen.insets {t,r,b,l}` |
| `frameRate` | `screen.frameRate {hz}` | — |
| `shareLink`, `shareImage`, `saveImage`, `clipboard` | `share.link`, `share.image`, `media.saveImage`, `clipboard.write` | — |
| `qrScan` | `qr.scan` → `{text}` | — |
| `gameMode` | — | `app.gameMode {mode}` |
| `playGames` | `games.status`, `games.signIn`, `games.unlock`, `games.increment`, `games.score`, `games.show` | `games.changed` |
| `review` | `app.askReview` | — |
| `store` (if kept) | `store.get {key}`, `store.set {key, value}`, `store.remove {key}`, `store.all` | — |
| `externalLinks` | `app.openExternal {url}` (phones: Custom Tab; absent on TV) | — |

---

## 8. Checks to run first (cheap and decisive)

1. On the phone AVD:
   - Read the WebView version (`dumpsys webviewupdate`).
   - Load the live site in a bare WebView with the settings above. Confirm that WebGL2, the import map, module loading, the SW registering, the cookie persisting across a force-stop, and audio after a tap all work.
2. A real Android phone + Bluetooth controller: `navigator.getGamepads()` inside the app WebView, and `InputDevice.getVibratorManager().vibratorIds`. (Does the owner have an Android device? See Open questions.)
3. The TV AVD: boot, D-pad menus, Back at the title returns home, and memory in `dumpsys meminfo` during a race.
4. Airplane-mode first launch → bundled copy boots and races.

---

## 9. Challenges to the working decisions

**Decision 2 (bundled fallback on a separate origin + a native save store): Android can avoid the split origin entirely.**

- Evidence [V]: `WebViewAssetLoader.Builder.setDomain(String)` accepts any domain. `WebViewClient.shouldInterceptRequest` sees every https request of the page. Service worker requests are interceptable through `ServiceWorkerControllerCompat` [I]. androidx.webkit 1.15 even lets intercepted responses set cookies (`setCookiesIncludedInShouldInterceptRequest`, `WebResourceResponseCompat#setCookies`) [V].
- Design: at launch the shell decides `mode`. Live is the default.
  - Switch to bundled when: no validated network (`ConnectivityManager`), or the main-frame load fails (`onReceivedError` with `isForMainFrame`), or `onReceivedHttpError` is 5xx, or there's no first paint within about 8 s.
  - In bundled mode the shell serves `https://billionaire-kart.okgodoit.com/**` from the APK, except `/api/*` and `/ws`, and reloads the **same URL**.
- What that buys:
  - One localStorage (`billionaire-kart-v2` and its `:ghost:` keys, `src/core/save.js:2,86-110`), one `bk_player` cookie, one service worker. **No save sync, no merge rules, no double-write bugs.**
  - The web code needs no "am I bundled" branch for storage.
- The existing SW (`sw.js:48-70`) is network-first for code and cache-first for media. After the first live run, an offline launch is usually served by the SW before the fallback is needed. The bundle then covers first-launch-offline and never-visited tracks.
- Costs and risks:
  - In bundled mode the SW's network-first fetches get bundle files and `cache.put` them, overwriting newer cached code until the next live launch. Self-healing, but it means an offline session runs the bundled (older) code even if the SW had newer code. Not worse than the separate-origin design.
  - Mid-session connectivity return: the bundled code may be older than the server's `minProtocol`. The game already offers a reload (`docs/online-protocol.md:60`, `src/game/app.js:365`), and on reload the shell re-decides and goes live.
  - **It does not port to iOS.** WKWebView cannot intercept `https` (scheme handlers only take custom schemes) [I]. If the lead wants one design on every platform, the separate-origin plus store design stays.
- My recommendation:
  - Android and Electron (`protocol.handle('https')` can do the same [I]) use the same-origin fallback.
  - The `store` capability is still offered by every shell, so `src/platform/` can mirror the save to native storage. Then Android Auto Backup and Play saved games, and iOS iCloud, back it up.
  - **The source of truth on Android stays localStorage.** Native writes into localStorage only to restore after data loss, through the document-start script, before `save.js` reads.

**Decision 3 (hand-written Kotlin shell)** holds up. Nothing found argues for Capacitor. The earlier research favored a TWA, but TV-WB forbids TWA on TV [V]. A TWA also cannot carry the native features (rumble, haptics, Play Games Services, bundled offline), so the WebView shell is the right call.

**Decision 4 (bridge)**: on Android, implement it with `addWebMessageListener` + `addDocumentStartJavaScript`, never `addJavascriptInterface` (Play policy wording, origin scoping).

---

## Open questions

1. Package name (permanent on Play) and app label. Who holds the upload key?
2. Same-origin fallback on Android (section 9) vs one cross-platform separate-origin design?
3. Does the owner have an Android phone and TV device for the gamepad, rumble, and haptics checks? The emulator cannot verify real controllers or vibration.
4. Native QR scanner (no camera permission, needs Google Play services) or keep the web scanner with the CAMERA permission? Recommend native plus hiding the scan button where neither works.
5. TV: is racing with a TV remote (D-pad only) supported, or do we require a controller (`android.hardware.gamepad required="true"` on TV would hide the app from remote-only users)?
6. App identity vs browser identity: should the app offer a way to bring the browser's guest identity and rating into the app? Today they are separate players.
7. Where does `/.well-known/assetlinks.json` get served: `tools/build-site.mjs` FILES/DIRS (GitHub Pages and the site deploy) or Caddy? Shared with the iOS AASA file.
8. Emulator `google_apis` WebView version: if it is below the minimum (111), approve installing a `google_apis_playstore` image (sdkmanager).
9. Are Play Games Services achievement and leaderboard keys wanted at all, given Play's 12-tester gate? They could ship later in a shell update.
10. Should the Android shell's UA token feed the server analytics "platform" (new value "android-app")?

## Risks

1. **Gamepad API in WebView may not see controllers** without app-side work (AnkiDroid precedent). A native input fallback means a web input change. Highest risk, test first.
2. **No controller rumble through the web API.** Native rumble depends on drivers exposing FF_RUMBLE and on matching Gamepad indexes to InputDevices.
3. **TV memory and GPU**: low-RAM Google TV sticks (TV-ME limits) may kill the renderer during a race. Needs the lowest tier and renderer-crash recovery.
4. **WebView version variance**: old or unupdated WebViews (Fire OS's Amazon WebView, emulator images, devices without Play) may lack CSS or JS the game uses. Gate at 111.
5. **Insets**: `env(safe-area-inset-*)` is wrong below WebView about 140 per third-party reports. Native-supplied CSS variables are needed.
6. **Play process**: 12 testers for 14 days plus up to a week of review. A TV form-factor rejection can block listing updates. Data safety must match what the server actually stores (analytics, share uploads).
7. **App Links** fail silently with a wrong fingerprint (upload vs Play signing vs Amazon re-signing). Links then open the browser.
8. **Background audio hardening and the local network permission** arrive with target 37 (Android 17). Stay on target 36 until there is a reason to move.
9. **Build toolchain churn**: AGP 9.6 (alpha) changes the default KGP to 2.5.0 and needs Gradle 9.9.3 and Build Tools 37.0.0 (not installed). Pin AGP 9.5.3, Gradle 9.9.4, and Build Tools 36.0.0 for now.
10. **Gradle and the emulator are heavy jobs**: RULES.md limits two machine-wide. An emulator running the game holds a slot for its whole session.

## Sources (fetched 14 Dec 2026)

- AGP releases: https://developer.android.com/build/releases/gradle-plugin ; AGP 9.6 notes: https://developer.android.com/build/releases/agp-9-6-0-release-notes
- Built-in Kotlin: https://developer.android.com/build/migrate-to-built-in-kotlin
- Gradle releases: https://gradle.org/releases/ ; Kotlin releases: https://kotlinlang.org/docs/releases.html
- Target SDK: https://developer.android.com/google/play/requirements/target-sdk
- Android 16 behavior changes (target 36): https://developer.android.com/about/versions/16/behavior-changes-16
- Android 17 behavior changes (target 37): https://developer.android.com/about/versions/17/behavior-changes-17
- androidx.webkit releases: https://developer.android.com/jetpack/androidx/releases/webkit
- WebViewAssetLoader.Builder: https://developer.android.com/reference/androidx/webkit/WebViewAssetLoader.Builder ; MimeUtil source: https://raw.githubusercontent.com/androidx/androidx/androidx-main/webkit/webkit/src/main/java/androidx/webkit/internal/MimeUtil.java
- WebView insets: https://developer.android.com/develop/ui/views/layout/webapps/understand-window-insets ; Capacitor safe areas guide (third party): https://dev.to/capawesome/capacitor-edge-to-edge-safe-areas-the-complete-guide-k30
- MDN BCD GamepadHapticActuator: https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/GamepadHapticActuator.json
- Chromium Intent to Prototype, Android gamepad vibration: https://groups.google.com/a/chromium.org/g/blink-dev/c/wU9y_UEN3NI
- AnkiDroid gamepad report: https://forums.ankiweb.net/t/does-anyone-know-how-to-use-a-gamepad-javascript-with-android/38398
- TV quality: https://developer.android.com/docs/quality-guidelines/tv-app-quality
- Game Mode API: https://developer.android.com/games/optimize/adpf/gamemode/gamemode-api
- Play Games on PC compatibility: https://developer.android.com/games/playgames/pc-compatibility
- PGS v2 setup: https://developer.android.com/games/pgs/android/android-start
- Google code scanner: https://developers.google.com/ml-kit/vision/barcode-scanning/code-scanner
- Emulator command line: https://developer.android.com/studio/run/emulator-commandline
- Fire OS 8: https://developer.amazon.com/docs/fire-tv/fire-os-8 ; Fire OS overview: https://developer.amazon.com/docs/fire-tv/fire-os-overview.html
- Earlier research (Play policy quotes, closed testing, data safety, TWA vs WebView, developer verification): `/Users/roger/Repos/Billionaire-Kart/research_notes/Native app and Steam port feasibility/android_and_google_play.md`
