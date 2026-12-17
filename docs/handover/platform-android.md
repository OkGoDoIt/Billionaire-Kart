# Android integration, December 16, 2026

The Android branch incorporates the current game through #506 and the Android work through f7d0431d. Use it after the shared rooms work. It leaves room links, seat handling, phone pairing, the online player in the save, and the server to that group. The shell consumes the common messages. It has no separate room protocol.

## What changed

- The first bridge snapshot carries the save, the launch link, the sound state, and any pending problems and trail. Reading a previous exit can add a report before a bridge exists. Only changes after that read request another snapshot. Turning off statistics still clears the queue and trail.
- A call or a covered window that predates the page still pauses it. Returning to an ongoing race restores its display and Wi-Fi requests. Silent app installation waits until the player leaves the title or main menu with no private room open.
- Players can connect a Bluetooth controller before choosing the player count, even offline. Sound output is in Options. Add to Home Screen reuses the track picker so a tap chooses the shortcut without starting a race. The buttons appear only when Android offers the corresponding action.
- The debug Play service is a stand-in. Only the room name editor offers a device first name. The player chooses whether to use it. An account alias or device name never fills the room or controller name automatically. A room news request carries the room code and, if available, the game's existing player token in headers.

## Local checks

Both offline JVM suites passed against a local origin, 82 Direct tests and 81 Play tests. Both debug builds identify themselves as development builds. Only Direct enables game updates. The Android platform cases passed with an isolated page and a stand-in shell. They exercise power, heat, fold events, Back, controller and sound actions, pinning a different track by touch, and a race falling back to 60 Hz. The service worker check also passed, including a cold offline launch. These checks used synthetic data.

The [portrait phone comparison](../../screenshots/pr-android/controls-390.jpg) has the earlier screens above the new screens. The [landscape phone](../../screenshots/pr-android/controls-844.jpg), [tablet](../../screenshots/pr-android/controls-1024.jpg), and [desktop](../../screenshots/pr-android/controls-1280.jpg) comparisons put the new screens on the right. All four sizes were rendered, inspected, and exercised with taps, clicks, and scrolling. A long track name initially ran off its button. It now fits in all four. [Choosing a shortcut](../../screenshots/pr-android/choose-track.jpg) uses the existing track grid.

## Still to verify

Test a real phone folding during a race, music during a call, Bluetooth disconnect and reconnect, room notifications after the game leaves the screen, and recovery after process death. The emulator examples from the earlier Android branch predate this integration. No device installation or live update was attempted here.

The owner still needs to set up the Play account and choose signing keys. The link check reports no registered release fingerprints. Verified app links and an actual update between two signed packages remain untested. See the [Android release steps](../native-apps.md#android-download-from-the-website) and [Android bridge contract](../native/amendments-android.md).
