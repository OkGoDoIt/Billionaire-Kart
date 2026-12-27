# Desktop follow-up, December 16, 2026

## Steam Cloud on waking

The game now checks the current Steam player's records and time-trial ghosts when the computer wakes or Steam signals a sync. A write already in flight cannot replace newly downloaded records. The game combines them using the same rules as at launch, including when the local records are better. Replays keep the faster run. Settings, names, and online identities stay on this computer.

All 25 save and Steam unit tests passed with stand-ins, as did the local cloud platform check, including a weaker copy, a faster run, and 200 three-device trials. Real Steam sync needs the owner's account and SDK. Use the two Auto-Cloud patterns in [Steam](../native/steam.md), then [Valve's Dynamic Cloud Sync test](https://partner.steamgames.com/doc/features/cloud#dynamic_cloud_sync) with two machines. Beat different records on both and a ghost on one. After the Deck wakes, check both sets of records and the faster replay.

## Displays and continuing a cup

The downloads offer **View > Display** when several screens are connected. On Windows and Linux, press Alt, or right-click a menu in the game and choose **Display**. The window moves to the chosen display and returns to full screen if needed. Its position stays local. The names come from the system, with **Display 1**, **Display 2**, and so on as fallbacks. Native Wayland sessions control their own windows, so the Linux picker is for X11. Gaming mode remains full screen.

On a Mac, **Game > Continue Cup** follows the same availability rules as the App Store app. The desktop menu tests passed against the Apple menu in dd144303. With two synthetic screen areas, an isolated Electron 45.7.0 window moved both ways, updated its check marks, and kept the update command when the second screen went away. Check a physical second monitor, especially unplugging a TV during the full-screen animation. These are native menus. No new web screens.

## Automatic graphics on laptops

The desktop app now tells the game about power saving and heat locally, even when statistics are off. It makes no new analytics request. The Mac download uses Electron's [thermal state](https://www.electronjs.org/docs/latest/api/power-monitor) and the active power mode. Windows reads [Energy Saver](https://learn.microsoft.com/en-us/windows/win32/power/power-setting-guids) and falls back to Battery Saver. Linux checks the power profile and the machine's own [hot and critical trip points](https://docs.kernel.org/driver-api/thermal/sysfs-api.html), where available. Battery charge, fan operation, and CPU speed alone have no effect.

Three desktop power tests passed. An isolated Electron 45.7.0 window on a Mac read the active power and thermal modes and recovered from simulated heat on resume. The Windows helper check now reads Energy Saver on the manual Windows runners. Real heat and turning on a power-saving profile during play still need hardware checks.

A hot sensor or a power-saving profile can disappear while asleep. The wake check then drops the old limit. Linux looks for new thermal zones at wake and once a minute while playing. Loss of both signals and their return passed in the Linux fixture.

## Remaining platform plans

The combined desktop tests passed 152 cases with no skips, using the matching Swift menu and a stamped bundle. The earlier [desktop notes](platform-desktop.md) cover installer, input, and sharing checks.

- **Mac download.** Signing, notarization, associated links, and updating a signed download still need Developer ID. Real AirDrop, Handoff, and a second display need devices.
- **Windows.** The [direct Windows workflow](../native/windows.md#production-builds) tests and publishes unsigned x64, ARM64, and Universal installers when due. The guide and installed apps use the same release record. Builds before 3150 need one manual upgrade. The [Store package check](../native/windows.md#the-microsoft-store) is local testing only. Confirm the product type and GDK packaging route with the Store owner. Check the touch keyboard and Xbox mode with handheld controls and a windowed desktop before changing how the session is classified.
- **Linux and Steam.** Compare Linux and Proton on a Deck. Friends in the game, Steam Input layouts, Remote Play invitations, timeline events, and a friend's ghost need the SDK, device, or Steam setup. The existing game supports Join Game and board uploads through the adapter. The Linux download awaits publication.
- **Shared.** A controller alphabet for names, frame-rate choices, and moving progress by a short code are separate game changes. A profile name remains a local choice.
