# The Linux app, and the Steam Deck

Written on 16 December 2026. The app is the Electron one ([apps/desktop](../../apps/desktop/README.md)). Steam itself has its own page: [steam.md](steam.md).

## What there is

| File | For | Made by |
|---|---|---|
| `billionaire-kart-linux-amd64.deb` (about 130 MB) | Ubuntu 22.04 and later, Debian 12 and later, Linux Mint, and their relatives | `scripts/package.mjs linux x64`, then `scripts/deb.mjs x64` (on Linux) |
| `billionaire-kart-linux-x64.tar.gz` (about 150 MB) | Steam Deck and every other Linux | The folder from `scripts/package.mjs linux x64`, packed |

The same two exist for `arm64`.

- **The .deb** puts the game in `/opt/billionaire-kart`, in the menus with five ways to play on a right-click, and installs an AppArmor
  profile. Without the profile Ubuntu 23.10 and later do not let Chromium start its sandbox, and the app never starts without it.
- **The folder** runs from anywhere. It puts itself in the menus the first time it runs, unless the .deb is installed. On Ubuntu it cannot
  start, and says where to get the installer.
- **No AppImage:** it meets the same block on Ubuntu, and cannot bring a profile. **No Flatpak:** Flathub takes no submissions made with AI.

## How it starts

`billionaire-kart` is a small script (`linux/launch.sh`), and the program beside it is `billionaire-kart.bin`. The script

- leaves Steam's overlay library out, and uses X11, when Steam starts the game;
- switches the desktop's input method off in gaming mode, where it would call Steam's keyboard up again and again;
- checks that the sandbox can start, and says what to do if not. `--no-sandbox` is ignored, because the game goes online.

**Gaming mode or a desk** is told by the session, not by the maker (`form.js`): gamescope or Big Picture means full screen with
controller hints, on a Legion Go as on a Deck. Everything else is a normal window. `SteamDeck=1` on any computer tries it.

## What is proven, and how

The job "Desktop (Linux)" of the Apps workflow runs `linux/check.sh` on Ubuntu 26.04, and the release workflow runs it on 24.04. Each start is
the app's self-test, with the sandbox on:

1. the .deb, installed with `apt`, under Ubuntu's own block, and its removal
2. the folder where nothing blocks it, and its message where something does
3. the folder inside Valve's container for native games (Steam Linux Runtime 3.0, "sniper"), started with Steam's variables, as on a desktop and as in gaming mode

Not proven, because it needs the real thing: gaming mode itself, controllers through Steam Input, sound, sleep and wake, and
a real graphics card. That is the afternoon with a Deck, below.

## Releasing

1. Raise `version` in `apps/desktop/package.json`, commit, and merge to `main`.
2. Run **Desktop release** by hand in Actions with the matching tag, such as `desktop-v1.0.1`. The workflow builds, checks, and makes
   a **draft** release. Nobody but the owner sees it.
3. Owner: open the draft on GitHub, try the files, and press **Publish release**.
4. Take `linux.json` from the release, commit it as `download/linux.json`, and deploy. From then on, apps from an earlier release show
   **New version** in Options. Never do this before step 3: the file names an address that does not answer until then.
5. The first time only: in `src/site/stores.js`, set the two addresses of the `linux` line, which are written above it. The website's
   first button on a Linux computer is then **Download for Linux**. They stay the same for every later release.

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

**If number 1 fails (10 minutes):** in the desktop, open Konsole in the folder and run `./billionaire-kart`. If it starts there and not from Steam, right-click
the game in Steam, Properties, Compatibility, and choose **Steam Linux Runtime 3.0 (sniper)**. If it still does not, try the Windows build the
same way with **Proton Experimental**. If only the Windows build starts, that one goes to Steam for the Deck
([decision D3c](architecture.md)).

**Afterwards:** in Options, **Details for support** copies what the app knows about the Deck and what happened. Paste it beside the answers.
