# Two Mac apps that fit a Mac

Written on 16 December 2026, for the Mac App Store app (`apps/apple/Mac/`) and the Mac app to download (`apps/desktop/`).

- **The Dock calls the player back (capability `rooms`).** Both apps read `room.state` under the same rules (`RoomNews.swift`, `room-news.js`),
  and only while the game does not have the keyboard. A friend who comes in: one bounce, and a number on the icon, which is how many
  friends are in the room. The room goes to the track or starts racing: it bounces until the player is back. Strangers in a public
  room are no news, the start of its race is. No notifications: the Dock does it without asking for anything, and the number shows
  without the permission that Electron's documentation asks for (seen on macOS 27).
- **Share starts with Copy Link (3.6.5).** The App Store app answers `copied`, `shared`, or `cancelled`. The download shows a menu with Copy Link
  and the system's Share menu beneath it, and answers `copied` or `menu`, because Electron does not say what was picked there. A picture
  is a file in a temporary folder, and its link is in the words. The App Store app shows the link's `title` and
  `thumb` above the menu, and sends neither.
- **Behind other windows the picture holds still.** `src/platform/quiet.js`, in every app with the capability `window`. From half a second after
  `app.pause {reason: 'blur'}` until `app.resume {reason: 'blur'}`, the race behind the menus, the turntable, and the flyover stand
  still, and nothing is drawn but four pictures a second. Never in a race online, nor while a result is still to be saved. The frame loop goes on, so
  nothing has to start again when the player is back.
- **`identity.firstName`** supplies an optional first name when a player opens Change name. The player must choose or type a name before it goes to the room. A service alias never supplies this choice.
- **`keyboard.layout { keys }`**, from the App Store app: at `app.hello` and when the player picks another keyboard. Where the letters are not Latin,
  the Latin ones that the Mac types with. No capability: a page that does not know it ignores it.
- **`pad.offer`** becomes a Handoff activity with the page's address: the player's own iPhone and iPad offer it.
- **The download's menu bar is made once** and its items change in place, so a menu that is open stays open.
- **The app keeps itself up to date** (`apps/desktop/app-update.js`, `mac-update.js`). `/download/mac.json` and `linux.json` on our site (Windows reads the record of GitHub Actions instead, [windows.md](windows.md)):
  `{ version, build, url, sha256, size, name, pub_date }`. `build` is the commit count and all that is compared. Looked at 20 seconds after launch, then
  once a day, never in a race. 404 is "nothing released". The update is put in place when the player quits. Only Developer ID releases look for updates from the site. Locally signed test packages can use an explicit localhost feed.
- **Feature modules of the desktop app** are listed in `FEATURES` in `main.js`. Each has `attach(kit)`.
