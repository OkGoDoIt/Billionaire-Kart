# Contract amendments: Windows, and what every desktop app shares

Written on 16 December 2026. [windows.md](windows.md) has the rest.

1. **Capability `graphicsLost`**, notice `app.graphicsLost {}`: the page's picture has been gone for eight seconds that somebody could see
   (`src/platform/graphics.js`). The desktop app loads the page again. If Chromium has given up on the graphics card, which it does after the third
   dead graphics process in a few minutes, the app starts itself again, at most every ten minutes; sooner than that it asks (`graphics.js`).
   A second loss within two minutes no longer ends WebGL for the page (`disableDomainBlockingFor3DAPIs`). After two dead graphics processes in
   one run, the next start draws another way: OpenGL on Windows, Vulkan on Linux, for a week or until Electron changes.
   A page that could not start because there is no WebGL is not held against the version of the game.
2. **A page or an app that has to start again goes back to the friends' room** the player was in, with `launchUrl`.
3. **Capability `details`**, request `app.details {}`, answered `{text}`: what the app and the computer are, how the last run ended, and the last 40 lines of
   the app's log. Options has "Details for support", which adds the graphics card and the controllers, and copies it all.
   The log is `logs/game.log` in the app's data folder, with one older file, 512 KB each. It holds no room code, name, link, or home folder. Crash files
   are beside it. Nothing is sent.
4. **Sound output** (`src/audio/output.js`) has no message: the desktop app lets its own page read the names of the outputs, and nothing else of the
   microphone's permission. The choice is in this computer's storage (`bk-sound-out`), not in the save.
5. **`share.open` on Windows** shows a menu at the button: Copy Link, Copy Picture, and Share…, which opens Windows' own window. It answers `copied`, `menu`
   (a picture was copied), `shared` with `via`, or `cancelled`. Windows does not always say that its window was closed, so two seconds with the game in front
   again count as cancelled. Without the helper there is no `share`, and the page copies the link as before.
6. **`rooms`** on Windows and Linux (`attention.js`): the taskbar flashes, with a notification. Rules: `room-news.js`.
7. **`shortcuts`** on Windows is the jump list. When the app quits, the way back to the room goes, and Continue Cup stays.
8. **`BKShell.units`** on Windows is read while the window opens, for 800 ms at most.
9. **`BKShell.store`** may be `microsoft`.
