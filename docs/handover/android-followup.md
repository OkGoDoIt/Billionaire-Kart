# Android platform follow-up

The audit follows the original Android plan. See [the first integration](platform-android.md) and [Android messages](../native/amendments-android.md).

## Fixes

1. The online player is mirrored in the native save. Android backs up its save folder. A hardware transfer still needs checking.
2. The second consecutive unresponsive callback recovers a foreground game. Memory-limiter exits are classified. Try both on a device.
3. Heat and Battery Saver now register independently. The thermal callback updates the running race without waiting for a pause. The game panel mode is checked on regaining focus. Real heat, power, and refresh rates need a phone.
4. A fold updates the form, orientation, insets, and display request. A race on a real foldable is still needed.
5. The web engine and saved data start in parallel. Individual save entries cache their JSON. Cold-start timing needs real hardware.

## Original feature list

1. Friends’ rooms now have a fallback if Android loses the activity while the player sends an invitation. A fresh invitation takes priority. The app schedules room news before the foreground service can die, cancels stale replies, and clears the old room and guest on return. A server restart no longer looks like guests left and rejoined.
2. Nearby rooms and the remembered **Invited only** choice use the shared room implementation.
3. A starting or reloaded page hears the current music and pause state at `app.hello`. Android drops obsolete audio events from before that handshake and repeats outstanding pauses at `app.ready`. Backgrounding has its own pause. A call, unplugged headphones, and lost window focus share the inactive pause until the last reason clears. On a phone, start a podcast during launch, return to the game mid-call, and unplug headphones while racing. Check that the game waits for the call to end or for a fresh press after unplugging.
4. Race display and Wi-Fi requests need latency and frame measurements.
5. Sharing sends a link first, with an alternate image intent and a Copy link action. A separate Send picture action and real receiver checks remain.
6. App link filters and signing checks exist. When Android passes a card image to the app, it hands the picture to a browser. Key enrollment, verified links, and a fallback link-settings row remain open.
7. Long-press shortcuts, track pinning, and a themed icon are implemented.
8. A device first name is available only by explicit choice in the editor.

## Other ideas

Phone controllers, Direct updates, system pickers, Back previews, and controller lights are present. Android 12 and newer now send the game a local low-battery flag on `pads.changed` only for controllers reporting 15% or less while discharging. No new permissions or server data.

The [Play Games export](../../apps/android/README.md#google-play-games-achievements) now accepts artwork. Checked 32 distinct 512-pixel PNGs, their mappings, 990 points, and 13 board names. Play Games sign-in, scores, and the actual Play update, review, and install flow await a Play account. A hinge layout, phone-to-iPhone transfer, larger text and TalkBack support, a widget, and video capture remain open.

## Checks

Both debug APKs passed local builds and archive checks at 20d851af. Direct passed 87 JVM tests and Play passed 86. A simulated 120 Hz display dropped to a 60 Hz request under heat and stayed there until both heat and Battery Saver cleared. Tests covered controller readings, invitation recovery, server restarts, and picture links. Check physical controllers, launcher, background service, and notifications on a device.

After the audio recovery changes, both debug variants compiled and passed the JVM suites again (87 Direct and 86 Play, none skipped). Those tests cover audio focus rules. The WebView handshake, interruptions, and actual speaker output still need a phone.
