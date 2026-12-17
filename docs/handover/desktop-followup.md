# Desktop follow-up, December 16, 2026

## Steam Cloud on waking

The game now checks the current Steam player's records and time-trial ghosts when the computer wakes or Steam signals a sync. A write already in flight cannot replace newly downloaded records. The game combines them using the same rules as at launch, including when the local records are better. Replays keep the faster run. Settings, names, and online identities stay on this computer.

All 25 save and Steam unit tests passed with stand-ins, as did the local cloud platform check, including a weaker copy, a faster run, and 200 three-device trials. Real Steam sync needs the owner's account and SDK. Use the two Auto-Cloud patterns in [Steam](../native/steam.md), then [Valve's Dynamic Cloud Sync test](https://partner.steamgames.com/doc/features/cloud#dynamic_cloud_sync) with two machines. Beat different records on both and a ghost on one. After the Deck wakes, check both sets of records and the faster replay.

## Displays and continuing a cup

The downloads offer **View > Display** when several screens are connected. On Windows and Linux, press Alt, or right-click a menu in the game and choose **Display**. The window moves to the chosen display and returns to full screen if needed. Its position stays local. The names come from the system, with **Display 1**, **Display 2**, and so on as fallbacks. Native Wayland sessions control their own windows, so the Linux picker is for X11. Gaming mode remains full screen.

On a Mac, **Game > Continue Cup** follows the same availability rules as the App Store app. The desktop menu tests passed against the Apple menu in dd144303. With two synthetic screen areas, an isolated Electron 45.7.0 window moved both ways, updated its check marks, and kept the update command when the second screen went away. Check a physical second monitor, especially unplugging a TV during the full-screen animation. These are native menus. No new web screens.
