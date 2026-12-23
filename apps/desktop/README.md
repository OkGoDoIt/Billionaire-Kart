# Billionaire Kart for Windows, macOS, and Linux

An Electron app with one window that shows the web game. It always runs the game from the computer: the stamped copy it came with, or a newer one it downloaded.

- `main.js`, `preload.js`: the window, the bridge, permissions, and links
- `load.js`, `store.js`, `links.js`, `window.js`, `downloads.js`, `message.js`, `smoke.js`: one job each, most of it tested in plain Node
- `mac.js`, `room-news.js`, `app-update.js`, `mac-update.js`: feature modules (`FEATURES` in `main.js`): the Dock, Share, and Handoff on a Mac, what calls a player back to their room, and the app's own updates
- `win-update.js`, `windows-trust.js`: how the Windows app brings its newer self ([docs/native/windows.md](../../docs/native/windows.md#how-the-app-updates-itself))
- `build-game.mjs`: makes the shipped copy in `game/`
- `scripts/`: `package.mjs` (packages into `out/`), `sign-mac.mjs` (a Mac app for players: [The Mac download](../../docs/native-apps.md#desktop-downloads)), and `icons.mjs`
- `form.js`, `pads.js`, `name.js`, `linux-entry.js`, `linux-update.js`, `linux/`: Linux and the Steam Deck ([docs/native/linux.md](../../docs/native/linux.md))
- `snap.js`, `linux/snap.mjs`, and `linux/snapcraft.yaml` package the [strict Snap](../../docs/native/snap.md) with `BK_STORE=snap`.
- `steam.js`, `steam-client.js`, `steam/`: Steam ([docs/native/steam.md](../../docs/native/steam.md))
- `test/`: unit tests

Commit first: the shipped copy is built from `HEAD`. Run `npm ci` at the repository root once, then here `npm ci && node node_modules/electron/install.js && npm run game`. Then, in this folder:

```sh
# 1. Unit tests
npm test

# 2. Run it against a local server, with a save of its own
BK_LIVE_URL=http://localhost:5210 npm start -- --user-data-dir="$HOME/.bk-desktop-a"

# 3. Package it (also: mac universal, win x64, linux x64, linux arm64)
node ../../tools/with-slot.mjs node scripts/package.mjs mac arm64
```

Debug switches, the package's self-test, signing, and releasing: [docs/native-apps.md](../../docs/native-apps.md).
