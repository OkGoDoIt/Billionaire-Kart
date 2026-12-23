# Billionaire Kart on the Snap Store

The [Snap Store workflow](https://github.com/OkGoDoIt/Billionaire-Kart/actions/workflows/snap-store.yml) follows successful production deployments from `main`. It builds the standard Linux edition on native Ubuntu 24.04 runners for amd64 and arm64. Each runner reviews, installs, and drives the game offline. A separate job checks that both packages match their test reports and the deployed commit, uploads the pair for Store review, and releases both to **latest/stable**. Nobody has to approve or release anything. A newer main commit supersedes an older run, and the job checks the live website again after packaging.

**Apps → Run workflow → snap** exercises the same two builds on any branch. It saves the packages, smoke reports, and screenshots for seven days and never contacts the Store as the publisher. Neither workflow delays website deployment.

## Install the published game

Choose **Install → Snap Store** on the [Linux page](https://billionaire-kart.okgodoit.com/download/linux/) or open the [Snap Store listing](https://snapcraft.io/billionaire-kart). On a system with snapd, the Store selects the matching amd64 or arm64 package and handles updates.

```sh
sudo snap install billionaire-kart
snap run billionaire-kart
```

## Test an unpublished package

On a clean Ubuntu desktop, check that `snap debug confinement` returns `strict`. From the directory containing the downloaded package for this machine, run

```sh
sudo snap install --dangerous ./billionaire-kart_*_"$(dpkg --print-architecture)".snap
snap run billionaire-kart
```

Use [local installation](https://forum.snapcraft.io/t/snap-install-modes/26389) only with a trusted build. The local package has no Store signature or automatic Store refresh. Keep the default host security settings.

## Confinement and game code

Use strict confinement with the default `browser-support` plug. Its `allow-sandbox` attribute defaults to false and the plug connects automatically. The privileged setting that needs publisher vetting is **true**. [Canonical describes both paths](https://snapcraft.io/docs/reference/interfaces/browser-support-interface/). [Collabora’s review](https://forum.snapcraft.io/t/collabora-office-browser-support-with-allow-sandbox-true/54211) explains why the extra privileges apply to the whole app.

Only the Snap command includes `--no-sandbox`. [Electron recommends against this in production](https://www.electronjs.org/docs/latest/tutorial/sandbox#disabling-chromiums-sandbox-testing-only). A compromised renderer could access the game's files and connected interfaces, including its network access. Snap’s boundary surrounds the entire app. It does not isolate renderers from each other or from the app’s private data.

- The exception requires the Snap build, the executable in the Snap mount, and a successful `snapctl is-connected browser-support` check. The ordinary folder, Debian, and Steam builds retain Chromium's process sandbox. No host security settings change.
- The Snap serves only the game in the installed revision at `bkapp://game`. Both download updaters are off. A Content Security Policy permits local scripts and hashes the inline startup code. The game can use HTTPS and secure WebSockets to the game server. Site pages open in the system browser. The existing context isolation, disabled Node integration, sender checks, Electron fuses, and debugger restrictions remain.
- The server sees a fixed game version, so the website [keeps the race versions that Snap players have](#online-play-for-snap-players). Game updates and Electron security updates both arrive as new revisions.
- The [GNOME extension](https://documentation.ubuntu.com/snapcraft/stable/reference/extensions/gnome-extension/) supplies the desktop and graphics stack. The app uses [private shared memory](https://snapcraft.io/docs/reference/interfaces/shared-memory-interface/), audio playback, and screen inhibition. There is no home, microphone, raw input, or network listener plug.
- Progress lives in `$SNAP_USER_COMMON/save` and result pictures in `$SNAP_USER_COMMON/Downloads`, under `~/snap/billionaire-kart/common` on a normal install. [Snap shares this directory across revisions](https://snapcraft.io/docs/reference/development/environment-variables/). The Debian and folder installations have their own saves. A full removal can remove Snap data. See [snapshot and restore](https://snapcraft.io/docs/how-to-guides/manage-snaps/create-data-snapshots/).

The [gamepad](https://snapcraft.io/docs/reference/interfaces/joystick-interface/) and [camera](https://snapcraft.io/docs/reference/interfaces/camera-interface/) are optional. If disconnected, enable them in the desktop's app permissions or connect the desired one. A player can type a room code without a camera.

```sh
sudo snap connect billionaire-kart:joystick
sudo snap connect billionaire-kart:camera
```

## What other games ship

These observations come from the package manifests and launchers of stable amd64 Store revisions inspected on December 21, 2026. The links identify the products. The public listings omit the launch flags. Each archive was checked against the Store download digest and inspected without running the app.

| Snap | What the package does |
|---|---|
| [Interstellar Armada](https://snapcraft.io/interstellar-armada), revision 13 | The closest match. A [JavaScript and WebGL 3D game](https://github.com/nkrisztian89/interstellar-armada) with multiplayer and gamepads. Its strict Snap uses ordinary `browser-support` and starts its Electron binary with `--no-sandbox` in `command.sh`. |
| [HexGL webapp](https://snapcraft.io/fcole90-hexgl-webapp), revision 46 | A Three.js WebGL racer. Uses strict confinement and explicitly sets `allow-sandbox: false`. Its old launcher opens an HTTP site, so it offers no model for offline play. |
| [Chess Master](https://snapcraft.io/chess-master), revision 2 | A core24 Electron game. Uses the GNOME and GPU launchers, ordinary `browser-support`, and `--no-sandbox`. |
| [GeForce NOW Electron](https://snapcraft.io/geforcenow-electron), revision 17 | The unofficial streaming client uses plain `browser-support` and adds `--no-sandbox` in its launcher. |
| [CrazyGames](https://snapcraft.io/crazygames), revision 1 | An unofficial web game wrapper. Its `command.sh` uses `--no-sandbox` with standard `browser-support`. |
| [Stick Man Game](https://snapcraft.io/stick-man-game), revision 2 | A different approach. Its launcher passes the installed HTML file to `xdg-open`. |
| [Wuziqi](https://snapcraft.io/wuziqi), revision 1 | Launches a local index page with `webapp-launcher` and declares `allow-sandbox: false`. |
| [Twine](https://snapcraft.io/twinejs), revision 128 | Its strict package explicitly sets `allow-sandbox: false` and starts Electron with `--no-sandbox`. |
| [Infinity Arcade](https://snapcraft.io/infinity-arcade), revision 16 | The Electron frontend uses `--no-sandbox` and plain `browser-support` with a separate local game backend. |

The [electron-builder defaults](https://www.electron.build/docs/snap/) follow the same sandbox choice. We keep our existing Electron Packager and [wrap the prebuilt app with Snapcraft](https://documentation.ubuntu.com/snapcraft/stable/how-to/integrations/craft-an-electron-app/). To repeat the inspection on amd64, use an empty directory. The Store may have published a newer revision.

```sh
snap download interstellar-armada --channel=stable
unsquashfs -cat interstellar-armada_*.snap meta/snap.yaml
unsquashfs -cat interstellar-armada_*.snap command.sh
```

## Why this approach

**Publisher review.** [Snapd's implementation](https://github.com/canonical/snapd/blob/master/interfaces/builtin/browser_support.go) distinguishes the ordinary plug from the additional namespace, capability, and syscall rules. The latter need separate approval for connection and automatic connection. [Growser's maintainer](https://forum.snapcraft.io/t/request-browser-support-with-allow-sandbox-and-a-suid-chrome-sandbox-for-growser/53254) opted for the ordinary plug and removed the setuid helper after review. The [Beeper thread](https://forum.snapcraft.io/t/trying-to-post-beeper-to-snapstore-need-allow-sandbox-true/22893) describes a similar recommendation. There are genuine exceptions. [Zoom needed a specific link-handling fix](https://forum.snapcraft.io/t/please-allow-the-shipping-of-a-suid-binary-for-chrome-sandbox-and-browser-support-sandboxing-for-zoom-client/32328), and [Vivaldi is a general-purpose browser](https://forum.snapcraft.io/t/request-for-human-review-for-vivaldi-snap-release-candidate/40511). Both received approval. Avoid a background service here. [Combining a daemon with browser support](https://forum.snapcraft.io/t/browser-support-with-daemon-needing-manual-review/10410) raises a separate review issue.

**Renderer isolation.** [Linux users distinguish host isolation from tab isolation](https://www.reddit.com/r/linux/comments/1jnykfm/) and [the StreamLain discussion](https://forum.snapcraft.io/t/request-browser-support-allow-sandbox-and-auto-connect-of-browser-support-password-manager-service-and-tpm-for-streamlain/54274) explains the importance of isolating untrusted web embeds from credentials. Our renderer has no web embeds. Revisit the decision before adding remote scripts, mods, embedded sign-in, or general browsing. [Electron's security checklist](https://www.electronjs.org/docs/latest/tutorial/security/) covers the independent protections. A CSP cannot contain a native renderer exploit.

**Host support.** Target machines where `snap debug confinement` prints `strict`. A strict package alone cannot prove that every distribution enforces the same policy. [Solus documented partial enforcement after dropping kernel patches](https://getsol.us/2024/07/15/dropping-apparmor-kernel-patches/). The launch check verifies snapd's connection and the package identity. It cannot attest to the host's kernel. Use the browser or a sandboxed Debian installation on a host with partial confinement.

**Other designs considered**

| Approach | What decided it |
|---|---|
| Keep the Chromium sandbox with fewer flags | [Chromium needs a process isolation mechanism](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/content/browser/zygote_host/zygote_host_impl_linux.cc). On Ubuntu 24.04.4 ARM64 with snapd 2.78 and Electron 45.7, the normal executable, `--disable-setuid-sandbox` alone, and `--disable-gpu-sandbox` alone all failed in Chromium's credentials setup under the ordinary plug. Leave [Ubuntu's user namespace restrictions](https://ubuntu.com/blog/whats-new-in-security-for-ubuntu-24-04-lts) on. |
| Launch the system browser | A useful fallback for the live site. A file URL loses the app bridge, saves, and native menus. A [loopback web server](https://forum.snapcraft.io/t/simplest-approach-to-wrapping-pwa-app/22176) adds a listener and lifecycle management. |
| Use Flatpak's [Zypak](https://github.com/refi64/zypak) | Zypak relies on Flatpak's process spawning service. Snapd does not provide that API. |
| Switch to [WebKit](https://forum.snapcraft.io/t/initial-epiphany-snap-manual-review/9741) or a [Wayland kiosk](https://forum.snapcraft.io/t/the-quest-for-building-a-plain-wayland-electron-kiosk/26739) | Both are possible packaging projects. The former needs a new bridge and renderer testing. The latter targets a dedicated display. Neither preserves this desktop app unchanged. |

## What to test on Linux

- **Graphics.** [Snap users report driver-specific Wayland issues](https://github.com/brave/brave-browser/issues/60035) and [Electron packagers have hit GNOME startup failures](https://github.com/electron-userland/electron-builder/issues/9452). Keep the core24 GNOME graphics provider. Electron looks for the Vulkan loader beside its binary on graphics recovery. Link it after [GPU cleanup](https://github.com/canonical/gpu-snap/blob/main/bin/gpu-2404-cleanup) and check it from inside the installed Snap. In the ARM64 VM, Vulkan started with the link and failed without it. Forced SwiftShader crashed there. The Snap uses Mesa software GL for the automated test and when no GPU device exists. [Chromium deprecated automatic SwiftShader fallback](https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md). Software rendering proves frames are drawn and says little about playable frame rates.
- **Controllers.** [A RetroArch user](https://www.reddit.com/r/linux4noobs/comments/se9cy9/) needed changes to Snap permissions. [Interstellar Armada got joystick and hardware observation in 2022](https://forum.snapcraft.io/t/auto-connect-joystick-hardware-observe-for-interstellar-armada/29295). With only the joystick plug added to the default connections, a virtual Xbox controller changed volume in our game on Ubuntu ARM64. The test user had access to the virtual input device. Test real USB and Bluetooth pads separately. [Automatic joystick access](https://forum.snapcraft.io/t/auto-connection-request-joystick-for-blutfest/50980) can be requested later if desired.
- **Files.** [Users can lose ordinary Downloads access when the home plug is absent](https://www.reddit.com/r/linuxquestions/comments/1bjyn6w/). Keep the shared Snap directory across refreshes, and test restoring saved settings after removal. Don't promise transfer from another package.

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
node ../../tools/with-slot.mjs linux/pack-snap.sh "out/snap-$arch"
node ../../tools/with-slot.mjs linux/check-snap.sh out/snap-"$arch"/billionaire-kart_*.snap
```

The check runs [Canonical's review tools](https://snapcraft.io/review-tools), installs the local file, validates its desktop entry and connections, disconnects the network plug, and draws the menu and the start of a WebGL 2 race using software rendering. It restores the network connection on exit.

The Ubuntu 24.04.4 ARM64 VM drew the [menu](../../screenshots/linux-snap/smoke-snap.png) and the [race](../../screenshots/linux-snap/smoke-snap.race.png). The game, GPU, and renderer processes ran with enforcing AppArmor profiles and seccomp filters. Removing the browser-support connection prevented launch. A saved volume change survived a local upgrade. After removal, reinstallation, and `snap restore` of the automatic snapshot, the save matched its earlier checksum.

## Authorize uploads and releases

The GitHub environment [snap-store](https://github.com/OkGoDoIt/Billionaire-Kart/settings/environments) accepts only the `main` branch. On a publisher machine with [Snapcraft](https://ubuntu.com/docs/snapcraft/9/how-to/set-up-snapcraft/) and the GitHub CLI signed into the repository administrator account, run this once and again when the credential expires.

```sh
bash ops/snap/authorize.sh
```

Enter Ubuntu One credentials only at the [Snapcraft prompt](https://ubuntu.com/docs/snapcraft/9/how-to/publishing/authenticate/). Even if already logged into Snapcraft, exporting a separate login requires authentication. The helper verifies the branch restriction and requests only [read, push, and release permissions](https://dashboard.snapcraft.io/docs/reference/v1/macaroon.html#reference) for `billionaire-kart`, with releases limited to the stable channel. It checks the new login, sends the export to [GitHub as an encrypted environment secret](https://cli.github.com/manual/gh_secret_set) named `SNAPCRAFT_STORE_CREDENTIALS`, and removes the temporary file. The credential expires after one year. It cannot edit the listing, use another channel, or touch another snap.

A credential from before automatic releases can upload only. The job then stays green, uploads the pair, and says in a notice and in its summary that nothing was released. Running the helper again fixes that, and it restarts the last job so that the waiting pair goes out. A restarted job uses the scripts of its own commit and stops if the website has moved on, so otherwise the next deployment releases its own pair.

## How an update goes out

Every successful deployment of `main` is a release. [upload.sh](../../ops/snap/upload.sh) gets both packages from the same workflow run and is the only step that receives the secret.

1. It [uploads](https://ubuntu.com/docs/snapcraft/9/reference/commands/upload/) each package and waits for the Store's automatic review. The run summary shows the game version, commit, race ID, and Store revision of each architecture.
2. When both revisions exist, it reads what is public. If either architecture already has a newer build, it stops there.
3. It [releases](https://documentation.ubuntu.com/snapcraft/stable/how-to/publishing/manage-revisions-and-releases/) amd64 and arm64 to latest/stable. Computers with the game pick it up at their next refresh, usually within a day.

A failed job is safe to run again. It skips a revision that was uploaded or released before, even when the command that did it reported a failure. If Canonical holds or rejects an upload, read [the review decision](https://dashboard.snapcraft.io/snaps/billionaire-kart/) first. A changed package needs a new build number. `snapcraft status billionaire-kart` shows what is public.

To take a bad release back, revert it on `main`. The next deployment releases a higher build. For something urgent, release the previous pair by hand from a signed-in publisher machine with `snapcraft release billionaire-kart <revision> stable`, once for each architecture. The next deployment replaces it.

After a change to the package itself, check both architectures, a hardware GPU, controllers, audio, the camera, a friends' room, and progress after an update. The [listing](https://snapcraft.io/billionaire-kart/listing) holds the icon, support contact, license, description, and screenshots.

## Online play for Snap players

A Snap cannot change its game between refreshes, and everyone in an online race needs [the same race version](offline-updates.md). No Snap goes on the [list of store builds](../../tools/store-list.mjs), because nobody could say when one is out of use. Each deployment finds them by itself with [snap-versions.mjs](../../tools/snap-versions.mjs) and keeps the race version of

- the Snap on latest/stable, from the [public Store API](https://api.snapcraft.io/docs/info.html), whose commit is under the Linux release tag `linux-v<version>`
- the website that is live, because its Snap may be released while the deployment is on its way
- earlier ones that the live website still keeps for Snaps, because computers refresh at different times: the four newest, up to twelve in all if the website replaced them less than a day ago, and the one that was public before for a day after the next came out

If the Store or the tag does not answer, the deployment goes on, keeps everything the live website has, and shows a warning on the run. `/healthz` lists the kept versions.
