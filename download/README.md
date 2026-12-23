# The newest desktop app

`mac.json` and `linux.json` tell the downloaded apps that there is a newer one (`apps/desktop/app-update.js`). Each is made by the script that makes the release, and is put here once its files can be downloaded. A missing feed leaves automatic app upgrades unavailable for that system. Standalone downloads can still be available through the platform guide.

The [Mac guide](mac/index.html) ships with the website. The [Mac publisher](../ops/mac/README.md) serves `/download/mac.json` and signed archives independently. It rebuilds when the deployed game changes. The updater uses the ZIP. Players get the notarized DMG. Keep the live feed and archives out of Git. See the [Mac release checklist](../docs/native/mac-download.md).

Windows reads the record of GitHub Actions instead, both the app and its guide ([how the app updates itself](../docs/native/windows.md#how-the-app-updates-itself)). `windows.json` and `windows-arm64.json` stay missing.
