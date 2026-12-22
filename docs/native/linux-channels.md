# Linux delivery for #439

The [Linux page](https://billionaire-kart.okgodoit.com/download/linux/) offers browser play, the [Snap Store](https://snapcraft.io/billionaire-kart), and the web app. Its Debian and folder choices appear once the [release feed](https://billionaire-kart.okgodoit.com/download/linux.json) names a public GitHub release.

## Verify the signed checksums

The archive primary fingerprint is `7318 E35F DFF0 59BB DE65 B75D 4F47 D5F0 C381 558C`. Verify it through an independent trusted source. The [public certificate](../../ops/linux-apt/archive-key.gpg) is also included with each [Linux release](https://github.com/OkGoDoIt/Billionaire-Kart/releases). The owner keeps the primary secret outside GitHub.

Download the certificate, SHA256SUMS, SHA256SUMS.asc, and your chosen file into one directory. Inspect the certificate, confirm that it contains exactly the expected primary fingerprint, then verify the signed list and the files present. Stop on an unexpected fingerprint or verification error.

```sh
gpg --show-keys --fingerprint ./archive-key.gpg
gpgv --keyring "$PWD/archive-key.gpg" SHA256SUMS.asc SHA256SUMS
sha256sum --check --ignore-missing SHA256SUMS
```

Check that your exact filename appeared with an OK result. A matching hash alone checks bytes. The signature and independently identified public key authenticate the list. APT uses the same identity to authenticate its Release metadata. After installation, the game's web content can update separately over HTTPS with manifest hashes.

## Package selection

| Processor | Debian package | Folder archive |
|---|---|---|
| Intel or AMD x86-64 | `billionaire-kart-linux-amd64.deb` | `billionaire-kart-linux-x64.tar.gz` |
| ARM64 | `billionaire-kart-linux-arm64.deb` | `billionaire-kart-linux-arm64.tar.gz` |

APT selects the native Debian architecture. GitHub also has both folder archives. Ubuntu and Debian are the first .deb targets. Verify Mint separately. The extracted folder is for compatible systems with the necessary libraries, graphics support, and working Chromium sandbox. Start it through `./billionaire-kart`. If AppArmor prevents startup, the launcher stops and points to the working browser game. Keep the system's restrictions intact. Test other distributions on their default policies before adding them to the supported list.

## Signed APT

The [automatic deployment workflow](../../ops/linux-apt/README.md) follows successful main website deployments. It requires both native architectures to pass at the same live commit. There is no manual approval per release.

The [installer](../../download/linux/install.sh) pins the SHA-256 of the entire deb822 source file, including the public key. The [source template](../../apps/desktop/linux/install.sh) stays disabled. Verify the script itself before it runs. A checksum included with a replaced script cannot authenticate it. Do not pipe network responses into a shell.

- Roger owns the repository domain, release policy, signing identity, protected signing method, offline recovery, rotation, and revocation. Publish the public fingerprint through a separately authenticated channel. No private material belongs in this repo, build artifacts, or chat.
- Use a static archive with per-architecture Packages indexes for amd64 and arm64. Sign the Release metadata as InRelease, include expiry, and keep earlier packages available during upgrades. APT verifies the signed metadata, the indexes, and then the package hashes. [APT authentication](https://manpages.debian.org/stable/apt/apt-secure.8.en.html) and [Ubuntu archive verification](https://documentation.ubuntu.com/security/software-integrity/archive-verification/) describe that chain.
- Use one HTTPS source on a dedicated host and an inline repository-specific public key in Signed-By. Require APT 2.4 or later. Review the exact source for a single stanza and no overrides to authentication or freshness checks. The script creates an [APT preference](https://manpages.debian.org/stable/apt/apt_preferences.5.en.html) for the host with priority 500 for the game and −1 for other packages. Verify the actual candidates on each target with `apt-cache policy`. Check expiration, rotation overlap, and authenticated removal of the old key before rollout. [Debian source format](https://manpages.debian.org/bookworm/apt/sources.list.5.en.html) and [third-party repository guidance](https://wiki.debian.org/DebianRepository/UseThirdParty) cover key scope and pinning.
- The player runs the verified local file as their normal user. APT handles native architecture, dependencies, and upgrades. The installer asks the system for administrative privileges only for system changes. It refuses conflicting sources, uses only the selected repository for the initial game download, checks the package identity and architecture, and leaves existing sources intact on failure. Removing the game leaves an enrolled source for reinstalls. Removing the source separately opts out of future APT updates.
- The delivery workflow tests the public signed install on fresh runners for both architectures. Verify graphical install prompts and signed upgrades separately on both desktops. Check refusal of altered bytes, wrong keys, expired metadata, and an unavailable repository. Test cancellation and a repeated install with an existing source. For complete opt-out, remove only the matching `billionaire-kart.sources` and `billionaire-kart.pref` under APT's sources and preferences directories. Command stand-ins only cover script control flow.

## Snap Store

The Snap is public on latest/stable for amd64 and arm64. Each successful main website deployment [releases its own pair](snap.md#how-an-update-goes-out) after the Store's review. Roger owns the publisher account, agreements, name, interface requests, and [the login that GitHub releases with](snap.md#authorize-uploads-and-releases). The store provides [signed revision assertions](https://documentation.ubuntu.com/core/reference/assertions/snap-revision/).

The [dedicated Snap build](snap.md) uses strict confinement and the ordinary [browser-support plug](https://snapcraft.io/docs/reference/interfaces/browser-support-interface/). Only this package disables Chromium’s process sandbox. It runs the game code shipped in the revision, restricts scripts to the bundle, and leaves updates to snapd. Debian, standalone, and Steam builds keep their Chromium sandbox.

Snap progress is separate from Debian and standalone progress. A hardware GPU, physical controllers, audio, QR scanning, and a saved cup across a Store refresh have not been tested on real hardware.

## Updates and the website

The same production Debian packages are available both directly and via signed APT. When the installed game detects the dedicated APT source, it leaves app upgrades to APT. A standalone installation or extracted folder shows a newer build in Options and links to the Linux guide. A withdrawal clears the offer. Offline checks preserve the previous valid offer, and the game retains its bundled offline copy.

The Linux feed names the amd64 Debian asset for compatibility with existing clients. Linux only uses it for a notification. The guide selects the actual file by processor and install route. The feed and APT archive move together after both architectures have passed and all GitHub release assets have been checked. The Snap has its own workflow and updates through snapd, so it neither uses this feed nor waits for it.
