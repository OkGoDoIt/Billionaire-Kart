# The Linux app, and the Steam Deck

Updated on 21 December 2026. The app is the Electron one ([apps/desktop](../../apps/desktop/README.md)). Steam itself has its own page: [steam.md](steam.md).

## What there is

| File | For | Made by |
|---|---|---|
| `billionaire-kart-linux-amd64.deb` (about 130 MB) | Compatible x86-64 Debian and Ubuntu systems | `scripts/package.mjs linux x64`, then `scripts/deb.mjs x64` (on Linux) |
| `billionaire-kart-linux-x64.tar.gz` (about 150 MB) | Compatible x86-64 Linux desktops | The folder from `scripts/package.mjs linux x64`, packed |

ARM64 uses `billionaire-kart-linux-arm64.deb` and `billionaire-kart-linux-arm64.tar.gz`. See [Linux delivery](linux-channels.md) for installation, trust, and updates.

- **The .deb** puts the game in `/opt/billionaire-kart`, in the menus with five ways to play on a right-click, and installs an AppArmor
  profile. Without the profile Ubuntu 23.10 and later do not let Chromium start its sandbox, and the app never starts without it.
- **The folder** adds itself to the menu on first launch unless the .deb is installed. On a system that restricts user namespaces, including Ubuntu with its default AppArmor restriction, it can refuse startup and point to browser play. Keep those protections in place.
- AppImage and Flatpak are unavailable.

## Snap Store

The [strict Snap](snap.md) packages a separate, fixed copy of the game on amd64 and arm64. After a successful main deployment, the Snap Store workflow builds and checks both architectures, uploads them for review, and releases the pair to latest/stable. The **snap** choice in Apps runs only the builds and tests. Snapd owns the desktop launcher and all updates for this package.

## How the .deb and folder start

`billionaire-kart` is a small script (`linux/launch.sh`), and the program beside it is `billionaire-kart.bin`. The script

- leaves Steam's overlay library out, and uses X11, when Steam starts the game;
- switches the desktop's input method off in gaming mode, where it would call Steam's keyboard up again and again;
- checks that the sandbox can start, and says what to do if not. `--no-sandbox` is ignored, because the game goes online.

**Gaming mode or a desk** is told by the session, not by the maker (`form.js`): gamescope or Big Picture means full screen with
controller hints, on a Legion Go as on a Deck. Everything else is a normal window. `SteamDeck=1` on any computer tries it, where no desktop is
named: a Deck at a desk keeps its window and the desktop's keyboard. The script goes by the same rules.

## What is proven, and how

The automatic workflow builds and tests the installed game on native x86-64 and ARM64 Ubuntu runners with the host settings intact. It checks for a clean refusal of the plain folder where Ubuntu restricts namespaces. Its launch checks use software rendering.

The separate [manual Apps run](https://github.com/OkGoDoIt/Billionaire-Kart/actions/runs/50872145347) at `ab886308` retained smoke evidence. Its older test harness changes the runner's namespace policy for folder tests, so those results cannot establish compatibility with a restricted host. It covered

1. the .deb, installed with `apt`, under Ubuntu's own block, and its removal
2. the folder where nothing blocks it, and its message where something does
3. the folder inside Valve's container for native games (Steam Linux Runtime 3.0, "sniper"), started with Steam's variables, as on a desktop and as in gaming mode

`linux/check.sh` also compares the system, the processor, and the commit that each start reports, asks for five seconds of a race where one was wanted, and puts the runner's namespace policy back afterwards.

Not proven, because it needs the real thing: gaming mode itself, controllers through Steam Input, sound, sleep and wake, and
a real graphics card. That is the afternoon with a Deck, below.

## Releasing standalone Linux

The [automatic Linux workflow](../../.github/workflows/linux-apt.yml) follows the successful main website deployment and builds both CPU variants. It publishes a Linux-only GitHub release and updates the [APT repository and Linux feed](../../ops/linux-apt/README.md). Do not start the joint manual Desktop release or commit a separate feed for this route. The [Snap](snap.md#how-an-update-goes-out) follows the same deployment through its own workflow. The Steam release process is independent.

## An afternoon with a Deck

About an hour, with a Deck, a phone, and, for the last part, a second controller and a TV or monitor. It decides which Linux build goes to
Steam. No Steam account of the game's own is needed.

**Prepare (10 minutes)**

1. On the Deck: Steam button, Power, **Switch to Desktop**.
2. In a browser there, open the latest run of the Apps workflow on GitHub (signed in), download `desktop-Linux`, unpack it, and unpack the
   `.tar.gz` in it. Once there is a release, its `.tar.gz` is the same.
3. Right-click `billionaire-kart` in the folder, and choose **Add to Steam**. Back to gaming mode with the icon on the desktop.

**Play (30 minutes)**: for each line, write down yes, no, or what you saw.

| # | Do this | It should |
|---|---|---|
| 1 | Start it from the library | Show the title within about 15 seconds, full screen |
| 2 | Press A, and go through the menus with the stick | Move once for each press, with A, B, and L1 in the hints |
| 3 | Race one Grand Prix race | Steer, drift, and use items with the Deck's own controls, with sound |
| 4 | Press the Steam button in the race, then go back | Wait while you are away |
| 5 | Press the power button in the race, wait a minute, press it again | Go on where it was, with sound |
| 6 | In the `…` menu, turn on the performance overlay, level 2, for one lap on Burning Circuit | Stay near 60 frames a second. Write the number down, also with the limit at 40 |
| 7 | Online, Race with Friends, and scan the code with the phone | The phone joins. Check that no Steam alias or computer name appears in the field automatically |
| 8 | Press A on Change name | Say whether a keyboard came up. Without Steam's module it needs Steam + X |
| 9 | Quit from the main menu | Go back to the library, with no spinner left behind |
| 10 | Start it once more | Have your Grand Prix and settings still there |

**With a second controller (10 minutes)**

| # | Do this | It should |
|---|---|---|
| 11 | Connect a PlayStation or Switch controller, then choose two players | One seat for each controller, never two for one |
| 12 | Look at the hints while that controller drives | Name its own buttons |
| 13 | Connect the Deck to the TV, and race | Fill the TV, in the right shape |
| 14 | Put the Deck to sleep, change to another controller, and wake it | Still one seat for each controller, and the hints name the new one's buttons |

**If number 1 fails (10 minutes):** in the desktop, open Konsole in the folder and run `./billionaire-kart`. If it starts there and not from Steam, right-click
the game in Steam, Properties, Compatibility, and choose **Steam Linux Runtime 3.0 (sniper)**. If it still does not, try the Windows build the
same way with **Proton Experimental**. If only the Windows build starts, that one goes to Steam for the Deck
([decision D3c](architecture.md)).

**Afterwards:** in Options, **Details for support** copies what the app knows about the Deck and what happened. Paste it beside the answers.
