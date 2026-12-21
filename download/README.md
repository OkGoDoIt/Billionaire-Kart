# The newest desktop app

`mac.json`, `windows.json`, `windows-arm64.json`, and `linux.json` tell the downloaded apps that there is a newer one (`apps/desktop/app-update.js`). Each is made by the script that makes the release, and is put here once its files can be downloaded. No file here means that nothing has been released for that system.

Windows x64 follows `windows.json`, including under emulation. Native ARM64 follows `windows-arm64.json`. Generate both from final signed installers with [feed-only mode](../docs/native/windows.md#from-build-to-public-download). Keep unsigned build records out of this directory.
