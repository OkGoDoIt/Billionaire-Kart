# The Windows app

The standalone Windows game uses Electron on Windows 10 and 11. Offer one download first. For a clear 64-bit Windows [browser hint](https://learn.microsoft.com/en-us/microsoft-edge/web-platform/how-to-detect-win11/), suggest the smaller matching EXE. Otherwise use Universal. Keep manual choices in **Other Windows downloads** for another PC. On Windows 11 on Arm, an x64 process runs under emulation and gets x64 updates until the player installs the ARM64 version.

| Processor | Installer | App and native helper | Later updates |
|---|---|---|---|
| Auto-select on the destination PC | `Billionaire-Kart-Setup-universal.exe` | Native x64 or ARM64 | The installed app’s own processor |
| Intel or AMD x64 | `Billionaire-Kart-Setup.exe` | x64 | x64 |
| Windows on Arm | `Billionaire-Kart-Setup-arm64.exe` | ARM64 | ARM64 |

## How the app updates itself

The game inside updates itself like every other download ([offline updates](offline-updates.md)). The app around it does so too:

1. Twenty seconds after a start, and then once a day, never during a race, `app-update.js` reads the record that GitHub Actions publishes after its tests: `current.json` on the `codex/windows-downloads` branch.
2. `win-update.js` takes the entry for its own processor. It makes the address itself, always under this repository’s releases. Nothing happens unless the record’s `shell`, the last build that changed the app, is newer than the installed build.
3. The installer comes into `%APPDATA%\Billionaire Kart\update` while the game goes on, and waits during a race. Its size and SHA-256 must be those of the record, and its version and file name those of the release.
4. `windows-trust.js` asks Windows about the signatures. An unsigned app takes an unsigned installer, or a signed one with a valid timestamp. A signed app takes only a signed one from its own publisher. A broken signature is refused.
5. When the player quits, the installer runs without a window. It asks nothing, needs no administrator, and never touches the save. It does not run while Windows shuts down, on a disk that is nearly full, or while another Setup is open. If the PC is turned off in the middle, Windows runs it again at the next sign-in. If the player starts the game again too early, that start goes away and the installer starts the new game.

For an unsigned app, trust rests on GitHub, as it does for the first download: whoever can publish a release here can ship a Windows program.

An app that the installer put there announces the capability `appUpdates`. Older direct downloads can never learn to update themselves. There the game shows **New version** in Options, which opens the Windows guide (`src/ui/new-version.js`), until the player has installed a newer one by hand. Copies from Steam and the Microsoft Store have no updater and no such row.

`/download/windows.json` and `/download/windows-arm64.json` stay 404. Only copies without `appUpdates` ask for them, and they would refuse an unsigned installer.

## Production builds

[Windows direct](../../.github/workflows/windows-direct.yml) checks that the completed **Checks** run came from this repository’s main branch and that the site serves its exact commit. A manual deployment of current main through `ops/deploy.sh` queues the same workflow after live verification. Other manual refs, **Apps** diagnostics, and **Desktop release** drafts use [Windows builds](../../.github/workflows/windows-builds.yml) with read-only access. They cannot publish Windows downloads.

**Most deploys build no installer.** The game updates itself, so new installers are due only when the app around it has changed, or when the ones on offer are thirty days old. `node tools/windows-publish.mjs --due <commit>` decides, and the run’s summary says why. It compares the last change to the app with the build that is really on offer, not with the last deploy. A failed build is therefore due again at every deploy, and each of those runs is red, until one passes. Until then the guide, the installed apps, and the version they show stay with the last tested build. A change to the game alone is not tried on Windows after its deploy. Start **Apps** with **windows** to do that.

Only the final publication job has write access. After both native jobs and the additional x64 test of Universal pass, [the publisher](../../tools/windows-publish.mjs) matches all three build records and file hashes to the checked-out commit. It uploads the three unsigned EXEs to a draft release tagged `windows-v<version>-<build>-<commit prefix>`, checks the uploaded digests, and publishes with the unsigned disclosure and SHA-256 table. It downloads the public files again without credentials and checks every byte count and SHA-256 before updating `current.json` on the dedicated `codex/windows-downloads` branch. No website redeploy is needed. Installed copies read that file too, so its fields keep their names.

The Windows guide reads that record when the EXE guide opens. It constructs all three URLs under this repository’s GitHub Releases path. An old, missing, or incomplete record leaves the three links embedded in the page available. Reopening the guide retries a failed lookup. A successful lookup lasts for that page visit.

Keep the fallback on a release that can update itself (build 3150 or later). Extract the three `release-windows-*` artifacts from one successful run into one directory. Run `node tools/windows-downloads.mjs <directory>` before a website PR. It checks the public files against the artifacts and refuses to replace a newer set with an older one. Run `node tools/i18n/packs.mjs` and then `node tools/windows-guide-check.mjs` to exercise both fallback and recovery.

To recover an interrupted publication, retry the failed job on the same run. It can reuse matching uploaded assets and refuses to overwrite a different file or roll the guide back.

The x64 and ARM64 Windows jobs use full Git history, build and test the stamped game, and set `BK_RELEASE=1`. Each calls `node scripts/package.mjs win <arch> --skip-game` and `node scripts/installer.mjs <arch> --release` from `apps/desktop`. This includes live multiplayer and game updates.

The ARM runner also packages x64 from the same commit and runs `node scripts/installer.mjs universal --release`. Inno stores the stamped game once and uses [IsArm64](https://jrsoftware.org/ishelp/topic_isxfunc_isarm64.htm) on the installation PC to select the app, runtime, and helper. The combined EXE must replace emulated x64 with ARM64 there, then pass a second installation check on x64 with the same SHA-256. Only then retain `release-windows-universal`. An app from this installer updates itself with its own processor’s installer.

Both runners build the first-parent revision as the earlier app, upgrade it, launch again, and uninstall. The app does its own updates there: the earlier build brings this one, if it already knows how, and this one brings a copy of itself numbered one higher. GitHub’s two names lead to the runner meanwhile, so the installed programs are exactly the ones that players get. Checks cover the installed commit, executable and helper architectures, loaded helper, production settings, save, in-progress cup, and replay. After the checks pass, `release-windows-x64` and `release-windows-arm64` each retain the tested EXE and a `windows-build-<arch>.json` record for seven days. These records identify the bytes by commit, version, build number, architecture, size, and SHA-256. The **Apps** diagnostics workflow upgrades through Setup's window, retains logs and pictures, and tests migration from emulated x64 to native ARM64. Select **windows-integration** on a branch to run these checks alongside the production installer workflow at that same commit, without signing or publishing. Its test copies use a local server and stay on the runner.

- **The installer** needs no administrator and asks one thing: a tick for a desktop shortcut. The game goes into the player's own
  `%LOCALAPPDATA%\Programs\Billionaire Kart` and the Start menu. A newer one installs over it.
- **A game that is open during an upgrade** is closed as its own X does it, and Setup waits up to twenty seconds until all of it has ended. An
  update without a window does this before Setup looks for programs in its way. By hand, Setup first asks on its own page, and the game stays open
  if the player says so. Windows' Restart Manager closes only what is left. On its own it sometimes met the game while it was ending, and gave up the
  whole update: "Some applications could not be shut down", exit code 5.
- **The uninstaller** targets only the executable in this installation and preserves the save and Store cache. The test starts an independent same-named process before uninstall and checks it survives.
- **The save** is in `%APPDATA%\Billionaire Kart\save`, the log in `logs\game.log` beside it, and crash files in `Crashpad`.
- **The native helper** (`native/win/bkwin.cc`) has the three calls that Electron lacks: the Sticky Keys shortcuts (`shortcuts.js`), the Share
  window, and the account's full name (both `windows.js`). `package.mjs` builds it for x64 or ARM and fails without it. The app goes on without it.

## First launch

Use the recommended download. Compare the installer’s name and SHA-256 against the published release details. For a signed file, also check **Properties → Digital Signatures → Details** for the expected publisher and a valid signature. If SmartScreen reports an unrecognized app with “Windows protected your PC,” select **More info** to check the file and publisher details against the official release before proceeding. A malware detection, wrong file, bad signature, or policy block needs investigation. Keep Windows protections enabled.

Microsoft describes [first-run prompts](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/publish-first-app) and [SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation). The file hash and publisher both matter. Signing identifies the publisher but cannot guarantee a warning-free first download. There is no fixed number of launches. Each unsigned build starts with a new hash.

## From build to public download

1. Match all three artifacts to the release commit and test on clean Windows PCs with SmartScreen on. Confirm the game reaches online play. Run a cup, save a replay, upgrade over a running previous build, relaunch, uninstall with progress retained, and confirm the cup and replay after reinstall. Hosted runner tests deliberately isolate the live server. They cannot verify browser or SmartScreen behavior.
2. Keep the existing setup identity `{48EA019C-F836-435E-887C-77957E43C146}` for both architectures. Each unsigned standalone download needs its actual public URL, hash, and unsigned disclosure.
3. For signed releases, sign and timestamp the final app binaries and native helper before packaging. Sign the uninstaller during Inno compilation, then each completed installer, including Universal. Check the trusted publisher, timestamp, architecture, and version on the installed files. Re-run the upgrade tests with the signed artifacts.
4. The first signed version reaches unsigned copies by the same record. From then on every version has to be signed by the same publisher, because a signed copy takes nothing else. Before that, teach `windows-artifact.ps1`, `tools/windows-publish.mjs`, and `src/site/windows-builds.js` the signed state. They accept only unsigned files today.

## The Microsoft Store

**Local test only.** The [Apps workflow](../../.github/workflows/apps.yml) has an optional x64 `microsoft-store` check. It builds the [Store edition](app-store-edition.md) with an ordinary MSIX and a test certificate. This can exercise installation and launch on the test runner. It cannot establish Partner Center eligibility, production signing, ARM64 availability, or a public listing.

Microsoft’s [PC game publishing guide](https://learn.microsoft.com/en-us/windows/apps/publish/whats-new-game-publishing) recommends **GDK Game** for Win32 games and describes **MSIXVC** packaging. The Store owner needs to confirm the existing product type, publisher identity, supported architectures, and accepted package format in Partner Center. Keep the Store link hidden until the owner verifies the exact public PC listing and installation.

The Store controls updates for its edition. It has no updater of its own. Each released Store build needs a `microsoft` line on the [list of store builds](../../tools/store-list.mjs). Before launch, test offline saves, upgrades, and uninstall in both installation orders with the actual Store package. See the [Windows save handover](../handover/windows-save-preservation.md) for the shared save, isolated profiles, and recovery limits.

## Trying it without a PC

`node scripts/windows-check.mjs installer <arch>` runs on GitHub's Windows runners alone. Its pictures of the screen and the
app's log are in the run's artifacts. The runners have no graphics card, no controller, and no second PC. What is left to try on a real one:

- Ten quick presses of Shift in a race, and the right Shift held for ten seconds: no question from Windows.
- Win+Ctrl+Shift+B in a race (it restarts the graphics driver), three times: the picture comes back.
- The download from the website, with the warning, on Windows 10 and 11.
- An update at quit, with SmartScreen and an antivirus program on: no window, no warning, and the game opens afterward with the cup and the replays. Then the same with the PC turned off right after quitting.
- A room behind Discord: the taskbar flashes, the notification comes, and pressing it brings the game back.
- Share, to Nearby sharing on a second PC. Right-click on the taskbar icon. In Change name, confirm that a first name is offered only as a choice.
- Sound output with a headset, unplugged in a race.
