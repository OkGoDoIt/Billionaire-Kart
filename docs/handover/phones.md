# Phone controllers and shared views

Integrated both commits from the phone controller session (3df27de8 and 89d272b4). See [phone controllers](../native/phone-controller.md) for pairing and screen selection. Pairing uses the existing relay. In private rooms, the larger screen draws a view for each guest who opted in, and the guest still drives their own kart. Each camera hides just its own label. Names wrap above the feed.

The separate phone session exercised room changes, a two-screen race, loss of the display, and independent touch and phone controls on a local server. The combined game also needs its own check because the reports and names use the same files. The controller page in an app signals startup, loads the shared save, and checks the saved statistics switch before sending a report. The store-edition check covers a pending failure and an empty web store.

Camera scanning and performance on physical devices are still device checks. Entering the code works without camera access. The listing source has matching instructions for the owner to review before submission. No store listing changes were made remotely.

The combined check used the actual server and two clients. It found that the pedal caught attempts to switch views and that touch controls covered other drivers’ panes. The touch zones now belong to the driver's pane. The room can also update a name while a race is running. The local checks compare the whole heading, camera layers, and hit targets.

After the fixes, both directions of switching views work by touch. With drawing paused on the guest, rotating the device now resizes the controls. The two-player proof checked each camera, changing names during a race, the pedal and pause target at five sizes, and returning to the guest’s screen after the host went away. The three- and four-player checks covered colored map markers, the field board, and each player’s own labels. The mobile race bot also passed both flicks and the race to the end.

The combined platform check passed. Controller layout checks passed on 2,876 Chromium and 1,368 WebKit screens. The first run missed the native hit effect during a handoff. A full-strength collision can occupy the 50 ms vibration interval, so the test now waits for a free interval and clears prior effects before sending its hit. The controller run passed, including replacement of a driver, reconnection, and choosing a mode from the phone on the main menu. Game behavior is unchanged by the test fix.
