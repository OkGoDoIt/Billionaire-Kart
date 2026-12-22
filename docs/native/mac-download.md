# Direct Mac download

Both apps appear as **Billionaire Kart**. The download uses `com.okgodoit.billionairekart.desktop`. Its underlying filename stays `Billionaire Kart Direct.app` for existing updates and coexistence with the native `Billionaire Kart.app` (`com.okgodoit.billionairekart`). The raw display name matches the filename so Finder can use the localized name in each language. Keep the native app in place. Use a disposable Mac or account for installation checks.

The signed download keeps its save directory and uses a separate encrypted Chromium profile. It skips the legacy web cookie lookup. On a Mac with an earlier development copy, verify a normal launch does not request the old Safe Storage item. Repeat after relaunch and an update. The automated smoke profile cannot verify this. Leave the Keychain and the native app untouched.

## Check existing files first

Use a local copy of each release folder containing `mac.json`, the update ZIP, and the DMG. Keep the previous folder outside `out/release`, which the packaging script replaces. From the repository root with the desktop dependencies installed, run the following on a Mac.

```sh
node tools/with-slot.mjs node apps/desktop/scripts/check-mac-release.mjs apps/desktop/out/release /path/to/previous-release
```

Omit the last argument to inspect one release. The checker reads the local feed, checks sizes and SHA-256 for both files, extracts it to temporary storage, and mounts the DMG read-only. It checks Developer ID team R73F7TNT65, timestamps, signatures, stapled tickets, Gatekeeper, both CPU architectures including nested code, the Applications shortcut, both copies of the app, and whether the packaged updater is enabled. With two folders it also verifies that the build increases and that the candidate satisfies the older app’s signing requirements. It never signs, installs, launches, submits, publishes, or downloads either release.

A missing Developer ID Application identity or notarization access needs the Apple team owner. A TestFlight or development signature cannot qualify the download. See [Apple’s notarization guide](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution).

## Test the download players receive

1. On the test Mac, record the other app’s bundle ID, build, and signatures for both architectures if it is present. Download the published **DMG** in Safari with normal security settings. Keep the actual download URL and check the downloaded SHA-256 against `mac.json`. Use `xattr -p com.apple.quarantine "$DMG"` to confirm the browser applied quarantine. A local file copy or command-line download does not prove this path.
2. Open the disk image, drag **Billionaire Kart** to **Applications**, eject the volume, and open the installed app. Cancel any prompt to replace the other game. A normal [first-open confirmation](https://support.apple.com/en-us/102445) identifies the downloaded app and offers **Open**. An unidentified developer, unverifiable app, damage, or malicious software warning is a failure. Stop and retain the exact message. Never disable a check.
3. Play a race and reopen offline. Repeat on an Intel Mac and an Apple silicon Mac. Recheck the native app’s build and both signatures, and confirm its progress is unchanged.

## Verify an actual upgrade separately

1. Use disposable player data on an authorized test machine. Launch the older direct copy from a writable location and record its build. Save a partial cup with known standings, record a slow time trial followed by a faster one and another slower one, and change one setting. Keep the time and a recognizable point from the fastest replay. Quit and reopen to confirm the baseline.
2. Use a controlled test feed with the intended candidate. Production builds read the live website, so do not deploy a feed to test an upgrade. Use the local feed recipe below for separate test packages.
3. Check for updates and start a race. Once downloaded, Restart to Update should remain unavailable in the race and while paused. Return to the menu and restart. Confirm the new build, saved cup and standings, replay, and settings. Repeat with a normal quit and relaunch.
4. Interrupt a download, reconnect, and retry. Verify a wrong archive digest fails the offline check. For the invalid case on a fresh copy of the older test install, point the private test feed to a correctly hashed ZIP with an invalid app signature. Confirm no restart is offered, no invalid app runs, and the older build and saved data reopen intact. The offline digest check and the live signature rejection are separate tests. Record each result independently of the offline checks.

See [Electron’s updater](https://www.electronjs.org/docs/latest/api/auto-updater) and [Apple’s disk image checks](https://developer.apple.com/library/archive/technotes/tn2206/).

## Preparing test and release files

The Apple team owner controls [Developer ID Application](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/) and notarization access. Use a full checkout. Check existing access first and keep credentials out of source, shell history, and logs. No signing change is needed for the read-only checks above.

The owner can validate the saved profile with `xcrun notarytool history --keychain-profile billionaire-kart`. If it is missing, the owner can use `xcrun notarytool store-credentials billionaire-kart` interactively on the signing Mac. Enter credentials only at Apple’s local prompts. Team R73F7TNT65 should validate. A working profile does not attest to any particular app.

With a local Developer ID Application identity in `BK_MAC_IDENTITY`, use `node ../../tools/with-slot.mjs node scripts/package.mjs mac universal --sign-only` from `apps/desktop` to build and sign locally. This mode stops before any notary submission. For a branded disk image, point `BK_DMGBUILD` at the absolute executable path of `dmgbuild==1.6.7` in a separate Python environment. Install the root Playwright dependencies and Chromium. Without the optional tool the packager makes a plain disk image with an Applications link.

Once authorized, the packaging entry point is `node ../../tools/with-slot.mjs node scripts/package.mjs mac universal` from `apps/desktop`. The release process uses the owner's `BK_MAC_IDENTITY` and an existing notarytool Keychain profile (`BK_NOTARY_PROFILE`, default `billionaire-kart`). With Developer ID, this command **signs and submits to Apple for notarization**. Preserve each output folder before building another copy.

For a separate local update test, package two increasing commits using an authorized identity, with `BK_APP_FEED=http://localhost:<port>/mac.json` and `BK_RELEASE_URL=http://localhost:<port>` for each. Serve only the newer folder on loopback and check the older app against it. Test feeds mark a package as a test copy. Never ship those files or count a development signature as a tested Developer ID upgrade. The offline release checker requires the real HTTPS feed and production flags.

## Website handoff

The Apple notary service must accept the signed app ZIP. Staple the app, validate the ticket, and rebuild the update ZIP around that copy. A ZIP cannot itself be stapled. Package that same app in a signed DMG, have Apple accept it, then staple and validate the image. Only then calculate final hashes and sizes. The checker must exit successfully before the release is offered. See [Apple’s workflow](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow).

The `download/mac/` page keeps **Play in browser** first. It reads `download/mac.json` from the site. The top level points to the updater ZIP. Its `dmg` object contains `url`, `sha256`, and `size` for the installer. Only the DMG is offered to players. The [Mac publisher](../../ops/mac/README.md) sets `BK_RELEASE_URL` to the canonical site’s `/download/mac-builds/<build>/` URL. It verifies both public files before activating the feed and automatic app updates. No test or pre-notarization feed belongs in the site.

The **Join TestFlight** button opens its own installation steps. The Apple section uses a dated availability snapshot independent of the direct feed. Refresh it from the native owner’s verified public destinations before publication, and remove withdrawn invitations immediately. The beta expires automatically on the recorded date. The direct download and beta each show their own macOS requirement.

In [mac.js](../../download/mac/mac.js), keep `storePlanned` true only while the native team is working on a Mac App Store release. Set it to false if plans change. When a verified Mac listing becomes public, update `availability.store` with the native owner’s snapshot. The page then hides the announcement and offers the store guide in the Apple slot. The guide ships with the regular website deployment. Check the public page after it deploys.
