# Native shells, external copy, and speech

The apps launch a shared game from private origins. The web game, installed apps, and standalone controllers each remember their own choice. The wrappers supply the ordered `BKShell.languages` array at document start. Earlier wrappers fall back to the browser list. When the game is ready it sends `app.ready` with the resolved `args.language` so app-owned menus and messages can match even if a pack failed. System permission prompts, launcher entries, and other OS-owned text still follow the operating system.

### Link behavior

- `https://billionaire-kart.okgodoit.com/play?lang=vi` opens the game. `/?lang=vi` opens the marketing site and carries the request into Play.
- `bkart://open/play?lang=es-MX&go=options` opens the installed game's options. `bkart://open/t/davos/?lang=vi` opens the driver picker for Davos. The same query can accompany an invitation, challenge, or controller code.
- The first `lang` can specify a supported locale, including script or region, or `auto` for device detection on this launch. Ignore unsupported or malformed hints. Keep the region through [speed-unit selection](units.md) even when the pack name is shorter.
- A warm link requesting a different language waits for a safe menu. The game revalidates the link and consumes the destination once after the textures and fonts reload. An explicitly requested language leaves both the saved preference and the system language list unchanged. The next normal launch uses the saved choice.
- The separate `hl` parameter for previews does not choose the recipient's language. Identity, room membership, lap times, and race versions never depend on either parameter.

Run `node tools/i18n/links.mjs` after rebuilding packs. The harness uses a temporary browser profile and an injected native bridge. Also test installed apps and physical link handling at release.

Run `node tools/pad-check.mjs --only languages` to pair a Spanish screen with Vietnamese and Spanish phones on a local relay. This builds the committed site, creates a temporary database, checks the small controller downloads, and saves screenshots. Pass `--site <build directory>` to reuse an existing build. The check covers typed codes, translated public handles, private names, steering and item IDs, disconnects, rejoining the same seat, and rematch choices.


| Distribution | Preference source | Controls outside the game |
| --- | --- | --- |
| iPhone, iPad, and Mac App Store | [Locale.preferredLocales](https://developer.apple.com/documentation/foundation/locale/preferredlocales) on OS 26 or later, preferredLanguages on earlier releases | Menu bars, load failures, About, Dock or long-press shortcuts, share actions, Live Activities, Control Center, Spotlight, Siri, device permission explanations, iOS Settings, and TV remote controls including VoiceOver |
| Personal Apple TV | Same ordered Apple preferences | Startup failure. The on-screen keyboard receives its title from the game. This build stays personal. |
| Android phones, tablets, and TVs, direct and Play | [LocaleManager](https://developer.android.com/reference/android/app/LocaleManager) starting with Android 13, configuration locales on earlier systems | App shortcuts, notifications and channels, share sheet, load errors, and updates. The generated [app language list](https://developer.android.com/guide/topics/resources/app-languages) is for system Settings. |
| Electron on Windows, Linux, Mac, and Steam Deck | [app.getPreferredSystemLanguages](https://www.electronjs.org/docs/latest/api/app#appgetpreferredsystemlanguages) | Menus and commands, display choice, system dialogs, jump lists, Dock, share actions, Mac updates and permission prompts, room notifications, and the Linux folder shortcut. System-provided roles use Electron's language. |

## Editing

### Verify Apple language delivery

The game, Apple menus, TestFlight invitation, and build notes use different resources. Verify all four. The 2992 upload had translated game packs and beta notes, but App Store Connect only reported English for both native app bundles. We reproduced this in Xcode under `/var/folders` and `/tmp`. Node resolved the module's real path while the command line still contained a symlink, so the compiler returned successfully without writing any files.

The native CLI test now exercises a linked path. The uploader builds in a private directory under the user's Library and checks the archived language packs against the manifest. It also checks each supported language in the app, shortcuts, iOS permission prompts, Settings, and widget. After processing, check the main app's `buildBundles` locales in App Store Connect against the supported languages at the source commit. Test notes alone cannot confirm this. See [Apple’s language selection guidance](https://developer.apple.com/library/archive/qa/qa1828/_index.html).

Run `node --test apps/apple/scripts/*.test.mjs` for archive, notes, and tester-count coverage. Before a manual upload use `node apps/apple/scripts/check-archive.mjs ios /path/to/build.xcarchive` or substitute `mac`. An older build with missing native resources requires a new binary.

### Update the catalogs

1. Run `node tools/i18n/native.mjs --write` to refresh `i18n/sources/native.json`, `voice.json`, and the shell authoring list in `tools/i18n/shell.json`. Run without arguments to check for drift. Add new dynamic labels to the extractor when changing how they are constructed. The source lists are sorted and deduplicated. The shell generator reuses matching game and metadata translations, then applies `i18n/locales/<tag>/native.json`. Store and voice text are separate from the executable's menu resources.
2. Keep named fields intact. Android's `{count} players here` maps to the original one/other quantity resource. Supply a plural object with all natural forms for the locale. The exporter restores indexed Android formatting arguments. For [Siri](https://developer.apple.com/videos/play/wwdc2025/244/) retain the app name token and the track parameter exactly once where present.
3. Run `node tools/i18n/native-check.mjs` to exercise edition-specific tables, non-Latin scripts, plurals, positional format arguments, shortcuts, Electron menus, and name substitution. Native builds compile tables from the current catalogs. Xcode installs localized strings before signing, Gradle adds generated Android resources, and Electron packages a small dictionary in app.asar. Build from a clean tree because the web game in each app comes from committed HEAD.
4. Test both store and direct distributions in each language. Start offline, switch language outside a race, relaunch offline, join a player in another language, and check steering, room names, mixed-script text, menu and share commands, notifications, and recovery on missing text. Run App Shortcuts Preview in Xcode. Check Settings and system permission sheets on a fresh install. Check unpacked artifacts for restricted store names, including each translated alias and recording.

For an Android Direct download, follow [the release instructions](../native-apps.md#android-download-from-the-website). The release script checks the signed APK's compiled language menu and offline language pack list against the supported languages. English is built in. The game downloads recordings on demand. The website and standalone controller packs stay out of the APK.

### Android Direct integration

Use one shared build slot to run `./gradlew --no-daemon :app:testDirectDebugUnitTest :app:testPlayDebugUnitTest :app:assembleDirectRelease -PbkGameUpdates=true` from `apps/android`. Sign with the existing Direct key. Check that `assets/site/version.txt` in the signed APK matches the committed source and that the feed's build number equals the commit count of that source.

To check the pair locally, copy the current `download/android.json` into an empty temporary directory. Run `node apps/android/scripts/release.mjs <directory>` from the repository root. This exercises the same previous-build check as a release. Compare the APK's size and SHA-256 with the feed. Retain the previous APK for the upgrade check.

On an isolated Android 13 or newer emulator, install the previous APK, disconnect the network, and install the new APK with `adb install -r`. Check that `dumpsys package` reports the new version code and the original first install time. Use a dedicated emulator serial for each command.

```sh
pkg=com.okgodoit.billionairekart
adb -s "$serial" shell cmd locale set-app-locales "$pkg" --locales vi-VN
adb -s "$serial" shell am start -W -n "$pkg/.MainActivity"
# Wait for the Vietnamese menu before opening the Spanish link.
adb -s "$serial" shell am start -W -a android.intent.action.VIEW -d 'bkart://open/play?lang=es-MX' -p "$pkg"
# Check the Spanish menu, then reopen without a link.
adb -s "$serial" shell am force-stop "$pkg"
adb -s "$serial" shell am start -W -n "$pkg/.MainActivity"
adb -s "$serial" shell cmd locale get-app-locales "$pkg"
```

Expect Vietnamese on the final launch and `vi-VN` in Android Settings throughout. This checks an offline upgrade and the private scheme. Test network delivery, actual audio playback, and the interactive installer separately. Website App Links require the separate domain association in the release instructions.

On 21 December 2026 the local Direct candidate from `f3d6b553` upgraded build 2474 to 2917 on an isolated Android 16 emulator. The original install time survived. With networking disabled, the three menus displayed Vietnamese, Spanish, and Vietnamese in order. Android's full-screen tip stayed in the device language, English. The WebView log contained a missing variations seed signature. The game started on both cold launches and handled the warm link.

The candidate predates the translated inline startup errors and later layout changes.

### Android Direct build 2949, 21 December 2026

Commit `2119bd15` pairs the signed Direct 1.0.0 APK with `download/android.json`. The source is `415b667c`, race version `0c10b5a2d366ec`. The APK is 30,499,951 bytes with SHA-256 `fb6b0cbaf30c058ad1719f9025475bb91210546306dc21178bac26bb4ac564ca`.

- All 92 Direct and 91 Play unit tests passed. The APK passed the pinned certificate, v2 and v3 signature, 16 KB alignment, package identity, and update checks. Game updates are enabled.
- Verified all 713 bundled file hashes, 19 Settings languages, 468 translated Android resource entries, 18 offline game packs, translated launch failures, and references to 27 downloadable voice cues per language.
- The offline Android 16 upgrade from 2474 retained the original install time. The menus displayed Vietnamese, Spanish, then Vietnamese as above. A warm `bkart://open/play?go=howto&lang=ar` link showed the Arabic instructions aligned with the correct thumbs.
- The download guide passed 2,422 device, version, prompt, and menu combinations on a private copy of the built website. Checks covered widths of 320, 390, 820, and 1,366 pixels. A browser download matched the feed's filename, size, and digest.

Some tiles behind the Vietnamese menu appeared darker on the SwiftShader emulator. Controls remained readable. Chromium logged first-paint timing and variations seed warnings. Check on physical hardware, including playback and the interactive upgrade. This checkpoint covers local verification. Verify the public download against the live feed after deployment.

### Android Direct build 2959, 21 December 2026

Commit `3c36deb6` pairs the signed 1.0.0 APK with its feed. The source is `a95a4858`, race version `0c10b5a2d366ec`. The APK is 30,499,951 bytes with SHA-256 `f63c98986c71d753a5afefbfd08adf8a71764ecaf901fa1dafdca48ff08b9e3a`.

The dark rectangle behind the logo and language button reproduced with SwiftShader on Android 16, including in an older release. The same menu looked clean with host graphics. Giving the full-screen gradient its own compositing layer and animating its opacity kept the shade continuous on both renderers. Check for a sharp boundary around the upper third of the menu after the fade finishes and after rotation.

- The signed build passed the same 183 unit tests, certificate, signature, alignment, package, update, asset, resource, and language checks as 2949. Game updates are enabled.
- An offline upgrade from 2949 retained the install time and Android's `vi-VN` preference. On SwiftShader, cold launch in Vietnamese, a warm Spanish link, and relaunch in Vietnamese all showed a continuous background. The Arabic touch diagram matched the controls.
- The local download guide passed all 2,422 combinations and four widths again. With the separately hosted film assets mounted, all 18 translated guides linked to the same APK and displayed its digest. Downloads in English, Spanish, and Vietnamese matched the filename, size, and SHA-256 above.

Chromium still logged first-paint timing and variations seed warnings. Physical hardware, playback, interactive installation, and the live download remain separate release checks.

### Android Direct build 2972, 21 December 2026

The [signed 1.0.0 APK and its update feed](https://github.com/OkGoDoIt/Billionaire-Kart/tree/1107cc55e44e77d2c4fe49d1466f4b05b8c19d4c/download) in `1107cc55` use source `f7a5158c` and race version `13f7981b01ccff`, matching the TestFlight registration in `444b23fa`. The APK is 30,499,951 bytes with SHA-256 `7d0e1adbb7b413a11f47e815cfaca9c52c5f368b17b39553c58b95877c31e21f`.

- All 92 Direct and 91 Play unit tests passed. The APK passed the pinned certificate, signer continuity, v2 and v3 signature, 16 KB alignment, package, and update checks. Game updates are enabled.
- Verified 713 file hashes, 19 Settings languages, 468 translated Android resource entries, translated startup errors, 18 offline packs, and 27 downloadable voice cues per translated language. The signed files include the Arabic canvas direction fix, the percentage and funding-round labels, and the right-pointing express-lane arrow.
- The offline Android 16 emulator upgraded from 2959 and retained the first install time and `vi-VN` preference. Verified the Vietnamese menu, warm Spanish link, Vietnamese relaunch, continuous gradient, and Arabic controls. Chromium logged a missing variations seed signature.
- A private copy of the website from `7aa49a2e` passed the four-width guide check and all 2,422 device and instruction combinations. All 18 translated guides displayed the matching link and digest. English, Spanish, and Vietnamese browser downloads matched the signed APK.

After deployment, repeat the [download guide check](../../tools/android-guide-check.mjs) against the public site. Verify interactive installation, rendering, and voice playback on hardware.

### Android Direct build 2985, 21 December 2026

The [signed APK and update feed](https://github.com/OkGoDoIt/Billionaire-Kart/tree/11cdd0b28dfdd4618321e7a217f704d966cb333e/download) in `11cdd0b2` replace 2972. Source `8ff810d7` carries a link's language and region through online version changes. Race version `1748d7615d4410` matches the TestFlight registration in `c2660d9c`. The APK is 30,499,951 bytes with SHA-256 `0e2f12f3d499ffbb592b290e577418834a67fabf29a5b61686484decf5e67d4d`.

- All 183 Android unit tests and the signing, alignment, package, and localization checks from 2972 passed again. The signing certificate is unchanged. Game updates are enabled.
- The Android 16 emulator upgraded offline from 2972 with the original install time and `vi-VN` preference intact. Verified the Vietnamese menu, a warm Spanish link, Vietnamese relaunch, and the Arabic touch controls. Chromium logged a missing variations seed signature.
- Compared all 713 game files with the local website built from `11cdd0b2`. The only differences were `version.txt` and the analytics build stamp in `src/core/tally.js`. All 18 game language packs matched byte for byte.
- The website carried the exact signed APK and feed. The four-width download check passed 2,422 combinations, all 18 translated guides showed the right link and digest, and browser downloads in English, Spanish, and Vietnamese matched the APK. Live delivery and physical-device testing remain separate checks.

### Android Direct build 2992, 21 December 2026

The [signed installer and update feed](https://github.com/OkGoDoIt/Billionaire-Kart/tree/f8e9eae78007d1017f9e91b024677efe29da0470/download) from `59cf0794` replace the unpublished build 2985. The language shortcut handles D-pad focus separately from the desktop menu. The only game file changed beyond the two build stamps was `src/ui/menus.js`. The 713 assets passed verification and the Store and web race version remains `1748d7615d4410`. The 30,499,951-byte APK has SHA-256 `0960f7d80b0607478f8f7ddc32a8d7bdd7a0e0fb640a567556ca0a8f5252b846`.

- All 183 Android tests passed. The offline Android 16 upgrade from 2985 retained Vietnamese and opened a Spanish link. The shortcut opened with both touch and D-pad input.
- The published folder passed 2,422 Android guide combinations and all 18 localized download checks. The English, Spanish, and Vietnamese browser downloads matched the signed file. Retest on the public URL after deployment.

### Android Direct build 3090, 22 December 2026

The [signed APK and update feed](../../download/android.json) from `924e9e44` replace 3008. Race version `09c965257ce548` is the one that was live already. The APK is 30,520,586 bytes with SHA-256 `ab6b5ecaf441b2517306960fe07a760750a1cfa5ef3e89996676da9219153e51`.

- All 183 Android unit tests and the signing, 16 KB alignment, package, and language checks passed. The signing certificate is unchanged. Game updates are enabled.
- On an Android 16 emulator in airplane mode it installed over the public 3008, kept the original install time, and opened the menu and the racer picker.
- Not checked on a physical phone.

## Outside the native resource tables

The versioned English sources are `apps/apple/AppStore/listing.md`, both GameKit exports, `docs/native/steam.md`, `apps/desktop/steam/lists.mjs`, `apps/desktop/steam/rich-presence.vdf`, and the TestFlight fallback in `apps/apple/scripts/testflight.mjs`. The extractor records their player-facing text in `i18n/sources/native.json`. Corrections belong in the source documents and versioned `i18n/locales/<tag>/` catalogs. Rerun the editing steps above and regenerate the local files after each correction. The owner's submissions, reviewer notes, privacy declarations, and approved policy are unchanged.

Run `node tools/i18n/native-proposals.mjs` to generate review files under the ignored `apps/desktop/out/i18n-proposals/<tag>/`. An optional directory argument changes the destination. The exporter never contacts a store. Roger controls all submissions. Compare the text against current owner edits and confirm edition, features, audio coverage, and language support before publication.

* Each `app-store.json` includes the shared subtitle, promotional text, keywords and both descriptions. The exporter enforces the stricter [100-byte keyword limit](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information/). Check [country availability](https://developer.apple.com/help/app-store-connect/reference/app-information/app-store-localizations/) and review Spanish for Mexico separately before using the Spain proposal there.
* `testflight-fallback.txt` is the generic note for review. For release-specific **What to Test** notes, map Apple locale codes to translated text in `apps/apple/AppStore/TestFlight/<build>.json`, including `en-US`. Each rerun fills missing locales and preserves existing tester notes. Passing explicit words updates English only. Without a file or explicit words, the script uses English commit summaries or its fallback. Run `node --test apps/apple/scripts/testflight-notes.test.mjs` to check these behaviors.
* Game Center exports are keyed by stable identifiers. Use `game-center-store.json` for the store and keep the direct edition for local review. `play-games.json` uses store names and Game Center keys for matching achievements and 150cc boards. Keep the existing Play Console identifiers. These drafts are separate from Xcode and Play Games configuration.
* `google-play.json` and `windows-store.json` reuse the App Store opening and the Steam draft's portable features. Neither claims storefront integrations. The exporter uses [Google Play language codes](https://support.google.com/googleplay/android-developer/answer/9844778?hl=en), checks [Play listing limits](https://support.google.com/googleplay/android-developer/answer/9859152), and checks [Windows Store field lengths](https://learn.microsoft.com/windows/apps/publish/publish-your-app/msix/add-and-edit-store-listing-info). Match the Windows language and market in Partner Center.
* `steam-page.json` contains the [short and full descriptions](https://partner.steamgames.com/doc/store/page/description) from the Steam draft. Review its refund joke in context before using it. The AI disclosure, content summary, and unverified system requirements are separate under `forOwnerReview`. Confirm them against the final assets and tested hardware. The store controls its own genre, tags, and feature labels.
* `steam.json` uses the store edition names. `steam-direct.json` has the original names. Both preserve Steam achievement and board API identifiers. `rich-presence.vdf` keeps the English tokens and uses the [Steamworks language code](https://partner.steamgames.com/doc/store/localization/languages). Hindi has game support only, so its presence text is supplied as a review text file. Arabic can be selected for the game but Steam itself has no Arabic UI. Recheck platform support when publishing.
* The direct Mac DMG uses one Finder image worldwide. The arrow points to the Applications alias, with the literal destination path `/Applications`. The translated drag instruction is in `mac-install.txt` for a local guide or a language-specific disk image.
* `snap.json` and `debian-description.txt` are for distribution catalog editors. Snap and Debian desktop entries include localized menu actions. The binary package retains its English control field. Its installed desktop shortcut includes translated comment and action labels. The Linux launcher uses a separate text file for the sandbox refusal before Electron is available. It honors `LC_ALL`, `LC_MESSAGES`, and `LANG` in that order.

The desktop Copy details report translates its headers. Build IDs, process exit codes, ISO times, and log lines retain their diagnostic values for support.

The standalone Linux installer has to run before it can access any game files. Its generated message table is embedded in the disabled template and the pinned public installer. Refresh both with `node tools/i18n/native.mjs --write`. The generator only replaces the marked translation section. It leaves the source URL and checksum alone. Run `shellcheck apps/desktop/linux/install.sh download/linux/install.sh`, run the desktop tests, and compare the public copy with `ops/linux-apt/prepare.py` output before publishing.

Windows Setup uses [Inno language detection](https://jrsoftware.org/ishelp/topic_languagessection.htm) and the compiler's installed translations. The shortcut and uninstall prompts use game translations even when the compiler omits the rest of that language’s dialogs. Uninstall keeps saved cups and replays. Preserve the Inno placeholders `%1` and `%n%n`. The Microsoft Store package compiles its single description into [Windows resources](https://learn.microsoft.com/en-us/windows/uwp/app-resources/compile-resources-manually-with-makepri) using the Windows SDK. Test both on Windows before release, including a silent update and uninstall with a retained save. Review screenshots and narrated media separately. Direct apps can fetch new signed-off game files through the normal updater. App Store and Play copies disable game updates. New shell features and system language resources always require a new app build. Retain earlier releases and their compatibility records.

## Announcer

`tools/gen-audio.mjs` owns the English script. `src/content/audio-manifest.js` maps 26 recorded IDs to MP3s, about 376 KiB total. The extractor checks that the names agree. The 14 non-track calls are title, three countdown numbers, go, final lap, finish, winner, first place, you win, champion, cup over, rocket start, and nice start. Twelve tracks have introductions. Apple Park and the store's Cupertino Circuit currently have no intro recording. The store replaces `track_wework-memorial.mp3` with a WeWere Memorial recording. Including both missing intros and both variants gives 29 source phrases. Use matching track names for the written and spoken versions. Music prompts call for instrumental loops.

The translated packs have 27 cues per edition. They include Apple Park in the regular edition and Cupertino Circuit in the Store edition. Each edition also selects its own memorial track name. See the [recording and review steps](../../i18n/recordings/README.md). Keep the script and pronunciation guidance in Git. Match the level and timing of the approved voice, especially the countdown. Test an audio-enabled first launch, invalid downloads, an offline relaunch, mute, and interrupted playback. The game checks the digest of a download before caching it. If the selected recording cannot play, it can use a matching voice installed on the device, then the original recording. It never sends player text to a remote speech service.
