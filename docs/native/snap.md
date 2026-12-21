# Billionaire Kart on the Snap Store

The Snap has its own Linux build for amd64 and arm64. Use **Apps → Run workflow → snap** to build both on native Ubuntu 24.04 runners. The two artifacts contain the packages, their smoke reports, and screenshots. The workflow has read-only repository permissions and no Store credentials. Roger owns Store uploads and releases.

## Confinement and game code

Use strict confinement with the default `browser-support` plug. Its `allow-sandbox` attribute defaults to false and the plug connects automatically. The privileged setting that needs publisher vetting is **true**. [Canonical describes both paths](https://snapcraft.io/docs/reference/interfaces/browser-support-interface/). [Collabora’s review](https://forum.snapcraft.io/t/collabora-office-browser-support-with-allow-sandbox-true/54211) explains why the extra privileges apply to the whole app.

Only the Snap command includes `--no-sandbox`. [Electron recommends against this in production](https://www.electronjs.org/docs/latest/tutorial/sandbox#disabling-chromiums-sandbox-testing-only). A compromised renderer could access the game's files and connected interfaces, including its network access. Snap’s boundary surrounds the entire app. It does not isolate renderers from each other or from the app’s private data.

- The exception requires the Snap build, the executable in the Snap mount, and a successful `snapctl is-connected browser-support` check. The ordinary folder, Debian, and Steam builds retain Chromium's process sandbox. No host security settings change.
- The Snap serves only the game in the installed revision at `bkapp://game`. Both download updaters are off. A Content Security Policy permits local scripts and hashes the inline startup code. The game can use HTTPS and secure WebSockets to the game server. Site pages open in the system browser. The existing context isolation, disabled Node integration, sender checks, Electron fuses, and debugger restrictions remain.
- The server sees a fixed game version. When an online room needs incompatible race code, the player needs a compatible Snap refresh. Publish new revisions for game compatibility and Electron security updates.
- The [GNOME extension](https://documentation.ubuntu.com/snapcraft/stable/reference/extensions/gnome-extension/) supplies the desktop and graphics stack. The app uses [private shared memory](https://snapcraft.io/docs/reference/interfaces/shared-memory-interface/), audio playback, and screen inhibition. There is no home, microphone, raw input, or network listener plug.
- Progress lives in `$SNAP_USER_COMMON/save` and result pictures in `$SNAP_USER_COMMON/Downloads`, under `~/snap/billionaire-kart/common` on a normal install. [Snap shares this directory across revisions](https://snapcraft.io/docs/reference/development/environment-variables/). The Debian and folder installations have their own saves. A full removal can remove Snap data. See [snapshot and restore](https://snapcraft.io/docs/how-to-guides/manage-snaps/create-data-snapshots/).

The [gamepad](https://snapcraft.io/docs/reference/interfaces/joystick-interface/) and [camera](https://snapcraft.io/docs/reference/interfaces/camera-interface/) are optional. If disconnected, enable them in the desktop's app permissions or connect the desired one. A player can type a room code without a camera.

```sh
sudo snap connect billionaire-kart:joystick
sudo snap connect billionaire-kart:camera
```

## What other games ship

I checked the manifests and launchers in these stable amd64 Store revisions on December 21, 2026. A listing alone doesn't show those settings.

| Snap | What the package does |
|---|---|
| [HexGL webapp](https://snapcraft.io/fcole90-hexgl-webapp), revision 46 | A Three.js WebGL racer. Uses strict confinement and explicitly sets `allow-sandbox: false`. Its old launcher opens an HTTP site, so it offers no model for offline play. |
| [Chess Master](https://snapcraft.io/chess-master), revision 2 | A core24 Electron game. Uses the GNOME and GPU launchers, ordinary `browser-support`, and `--no-sandbox`. |
| [GeForce NOW Electron](https://snapcraft.io/geforcenow-electron), revision 17 | The unofficial streaming client uses plain `browser-support` and adds `--no-sandbox` in its launcher. |
| [Twine](https://snapcraft.io/twinejs), revision 128 | Its strict package explicitly sets `allow-sandbox: false` and starts Electron with `--no-sandbox`. |
| [Infinity Arcade](https://snapcraft.io/infinity-arcade), revision 16 | The Electron frontend uses `--no-sandbox` and plain `browser-support` with a separate local game backend. |

The [electron-builder defaults](https://www.electron.build/docs/snap/) follow the same sandbox choice. We keep our existing Electron Packager and [wrap the prebuilt app with Snapcraft](https://documentation.ubuntu.com/snapcraft/stable/how-to/integrations/craft-an-electron-app/). To inspect another package without running it, use `snap download <name>`, then `unsquashfs -cat <file.snap> meta/snap.yaml` and read the file named by `command` if it's a script.

## Local build and checks

Use a fresh Ubuntu 24.04 VM with strict snapd confinement, Node 22.12 or newer, npm, Git, Make, Xvfb, xauth, and desktop-file-utils. Start at the repository root with a full checkout. Use `x64` for amd64 or `arm64` for arm64. The project generator also runs on a Mac. Run the final packaging and install on matching Ubuntu hardware. The host build flag below lets Snapcraft install build dependencies in the disposable VM.

```sh
sudo snap install snapcraft --classic
sudo snap install review-tools
npm ci --ignore-scripts
cd apps/desktop
npm ci
arch=x64
BK_STORE=snap node ../../tools/with-slot.mjs node scripts/package.mjs linux "$arch"
npm test
(cd "out/snap-$arch" && sudo /snap/bin/snapcraft pack --destructive-mode)
linux/check-snap.sh out/snap-"$arch"/billionaire-kart_*.snap
```

The check runs [Canonical's review tools](https://snapcraft.io/review-tools), installs the local file, checks its desktop entry and connections, and draws the title and the start of a WebGL 2 race using software rendering. Local `--dangerous` permits an unsigned local file. The app still runs under strict confinement. Store signatures arrive with a Store install.

## Publisher steps

Use the two packages from the same tested commit. Check the publisher and the reserved name with `snapcraft whoami` and `snapcraft names`. Confirm the listing title, icon, support contact, proprietary license, description, screenshots, and Games category on [the publisher dashboard](https://dashboard.snapcraft.io/).

```sh
snapcraft upload billionaire-kart_<version>_amd64.snap
snapcraft upload billionaire-kart_<version>_arm64.snap
snapcraft revisions billionaire-kart
```

Each upload gets its own revision and the Store makes the actual review decision. When ready, [release each approved revision](https://documentation.ubuntu.com/snapcraft/stable/how-to/publishing/manage-revisions-and-releases/) with `snapcraft release billionaire-kart <revision> stable` and check `snapcraft status billionaire-kart`. Verify `sudo snap install billionaire-kart` on a clean machine before adding a public link. Check both architectures, a hardware GPU, controllers, audio, the camera, a friends' room, and progress after an update.
