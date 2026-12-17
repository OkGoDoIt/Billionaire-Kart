# Platform follow-up, December 17, 2026

See the [first integration](platform-release.md), the [Android audit](android-followup.md), and the [desktop audit](desktop-followup.md). The game already had room previews, nearby rooms, phone pairing, shared screens, cup recovery, controller lights, sharing, and sound output options. The second pass checked what happens across an interruption, with several inputs, and with system settings changed while playing.

## Heat and power

**Graphics → Automatic** listens before the title race. Low Power Mode, Battery Saver, or serious or critical heat draws the race at 77% on each axis, about 59% as many pixels, without bloom. Menu text, simulation, and network timing are unchanged. When both reasons clear, the temporary reduction ends. Existing adaptation to sustained frame drops still applies. A choice of Low, Medium, High, or Ultra takes precedence over these temporary settings. No setting is written to the save by a change in power.

| Platform | Where the signal comes from |
| --- | --- |
| iPhone, iPad, native Mac | System power mode and thermal state. Changes take effect during play. |
| Android | Thermal callbacks, Battery Saver, and the game panel. Performance mode saves the cost of bloom but keeps resolution. It gives the screen another chance to run at full speed after a 60 Hz fallback. |
| Mac download | Active power mode and Electron thermal notifications. |
| Windows | Energy Saver with a Battery Saver fallback. No temperature is guessed from CPU speed. |
| Linux and Steam Deck | Power-saver profile and the operating system's hot and critical thresholds where the system exposes them. |
| Browser | Frame timing still drives automatic quality. Low charge, a 30 Hz cap, and a busy CPU do not establish a heat warning. |

The page asks for current readings when it returns to the foreground and when a native app wakes without a change in page visibility. The desktop downloads report the new readings together so a change from heat to power saving during sleep keeps the lower resolution. A startup or resume reply must not overwrite a more recent change. Existing diagnostics have their own opt-out. The new controls require no analytics, permission, or network request.

## A controller and no keyboard

[Compare the layouts](../../screenshots/pr-controller-keys/). In a friends’ room, choose **Change name** using a controller. If the system keyboard is unavailable, use the directional controls and confirm to type. **Done** saves the name. **Cancel** or Back discards it. A room change also discards an unfinished edit. Touch and mouse can use the keys too. Normal text entry stays available. Names suggested by the operating system are a local choice, and the game never supplies a Game Center alias as a room name.

The optional flag `pads.changed.pads[].lowBattery` identifies discharging controllers at 15% or less. The game shows a warning on race setup screens for the correct joined player. No interruption in a race. No controller identifier or battery level is sent to the server.

## Checks and further work

- Run `node tools/platform-check.mjs --only controllers` for name entry and battery changes, `--only apple` and `--only android` for live quality changes, and `--only cloud` for progress arriving from another machine.
- Verify sustained heat and power changes, hardware haptics, controller batteries, system invitations, and cloud progress on real devices. A test double can establish rendering behavior, not battery life or temperature.
- Keep the physical iPhone online Datacenter Dash check and rematch, drift smoke, and personal music on the device list. Store submissions and releases remain with the owner.
- Other original ideas still open include handheld-specific Windows layouts, a desktop frame-rate selector, foldable layouts, accessibility with real screen readers, and Game Center friends’ times. A temporary cross-platform save code would require a decision on sending a save to the server. Do not implement it as part of existing room pairing.
- Before a second public store release with changed race code, plan how the newer app can race an older installed store app. The website can already serve older registered races. Two fixed apps still need matching versions.
