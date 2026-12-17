# The Windows app

Written on 16 December 2026. The app is the Electron one ([apps/desktop](../../apps/desktop/README.md)), for Windows 10 and 11.

## What there is

| File | Made by |
|---|---|
| `Billionaire-Kart-Setup.exe`, the download | `node scripts/package.mjs win x64`, then `node scripts/installer.mjs` (Inno Setup 6) |
| `Billionaire-Kart-x64.msix`, for the Microsoft Store | `BK_STORE=microsoft node scripts/msix.mjs x64` |

Both are made on Windows, which here means GitHub's runners: the Apps workflow makes and tries them, and the Desktop release
workflow makes the download for a release. A package made on a Mac starts too, without what the native helper does.

- **The installer** needs no administrator and asks one thing: a tick for a desktop shortcut. The game goes into the player's own
  `%LOCALAPPDATA%\Programs\Billionaire Kart` and the Start menu. A newer one installs over it.
- **The uninstaller** takes everything away but the save, and asks "Delete my progress too?", with No as its answer.
- **The save** is in `%APPDATA%\Billionaire Kart\save`, the log in `logs\game.log` beside it, and crash files in `Crashpad`.
- **The native helper** (`native/win/bkwin.cc`) has the three calls that Electron lacks: the Sticky Keys shortcuts (`shortcuts.js`), the Share
  window, and the account's full name (both `windows.js`). `package.mjs` builds it for x64 or ARM and fails without it. The app goes on without it.

## The warning

The file is not signed, so Windows shows "Windows protected your PC" when it is opened. The player presses **More info**, then
**Run anyway**. The browser may ask first whether to keep the file. Each new version starts with no reputation, so the warning comes back.
Where Smart App Control is on, as on many new Windows 11 PCs, Windows blocks the program and offers no way past it. A game that
updates itself shows no warning, because the app fetches the installer, and not a browser. Only a paid signature or the
Microsoft Store takes the warning away.

## Releasing

1. Raise `version` in `apps/desktop/package.json`, and merge.
2. Actions > **Desktop release** > Run workflow, with the tag `desktop-v<version>`. It leaves a draft that only the repository's people see.
3. Try the installer from the draft on a Windows PC. Then press **Publish release**.
4. Put `windows.json` from the release into `download/`, and the release's address for the installer into `src/site/stores.js` (`windows`).
   Deploy. The button appears on the website, and installed apps get the new version the next time the player quits.

## The Microsoft Store

Not started, and not needed for the download. It would take the warning away: Microsoft signs the app and updates it. The package holds the
store edition ([app-store-edition.md](app-store-edition.md)) and never updates its own game, so every build that goes there needs a line in
`apps/store-versions.json`, as the App Store's do, with the store name `microsoft`. CI makes it only when asked (Apps > Run workflow > `microsoft-store`).

Steps for the owner, if he wants it:

1. Open a developer account at storedeveloper.microsoft.com, as a person. It was free, with an identity check, when this was written.
2. Accept the App Developer Agreement, and reserve the name Billionaire Kart.
3. Give the three values under Product identity to the build: `BK_MSIX_NAME`, `BK_MSIX_PUBLISHER`, and `BK_MSIX_BY`.
4. Upload the package, and fill in the listing, the age rating, and the privacy address.

Two open questions for the review: Microsoft points games made for Windows to its own game package (MSIXVC) and may refuse this one, and
policies 11.2 and 11.4 are about content that names real people. Once the Store has given the app its identity, the site can hand it room links
(`/.well-known/windows-app-web-link`); the package already asks for them.

## Trying it without a PC

`node scripts/windows-check.mjs helper | installer | app | store` runs on GitHub's Windows runners alone. Its pictures of the screen and the
app's log are in the run's artifacts. The runners have no graphics card, no controller, and no second PC. What is left to try on a real one:

- Ten quick presses of Shift in a race, and the right Shift held for ten seconds: no question from Windows.
- Win+Ctrl+Shift+B in a race (it restarts the graphics driver), three times: the picture comes back.
- The download from the website, with the warning, on Windows 10 and 11.
- A room behind Discord: the taskbar flashes, the notification comes, and pressing it brings the game back.
- Share, to Nearby sharing on a second PC. Right-click on the taskbar icon. In Change name, confirm that a first name is offered only as a choice.
- Sound output with a headset, unplugged in a race.
