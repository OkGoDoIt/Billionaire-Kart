# Windows save preservation

The desktop download and Microsoft Store edition target one offline game per Windows user. This is local storage. It does not enable Xbox cloud saves, transfer progress between PCs, or combine online accounts.

## What the installations share

- The [Windows save code](../../apps/desktop/windows-save.js) keeps the original `%APPDATA%\Billionaire Kart\save` files in place. A package can see [a different view of AppData](https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-behind-the-scenes). The [Windows helper](../../apps/desktop/native/win/bkwin.cc) resolves the current user's [Saved Games folder](https://learn.microsoft.com/en-us/windows/win32/api/shlobj_core/nf-shlobj_core-shgetknownfolderpath) using `FOLDERID_SavedGames`. Both installations mirror progress under `OkGoDoIt\Billionaire Kart` there. No drive letter or English folder name is assumed.
- Only the main save, the cup including its completion marker, and playable time-trial ghosts are mirrored. Saves can include settings and player nicknames. The online player token, browser data, test keys, and Steam user folders stay out of the mirror. Steam, smoke tests, and development runs keep their previous storage rules.
- The Store profile lives under `%APPDATA%\Billionaire Kart\game-store`, including its own private save keys, Electron session, logs, and game cache. The installer must preserve both `save` and `game-store` and stop only the executable it installed. The Store edition leaves the direct updater, protocol registration, and keyboard shortcut settings alone.
- Use `BK_STORE=microsoft` and `BK_EDITION=store` together. Packages require the current commit and the Store edition. The Store owns both code and app updates. A local MSIX or a successful direct setup test gives no evidence of Partner Center acceptance or Store installation trust.

## Recovery behavior

A [Windows handle with exclusive sharing](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew) on `save.lock` covers the initial reads and each read, compare, and write. Windows releases the handle on exit. A leftover file is expected. Each save file is replaced atomically. The two copies can finish at different times.

- The shell returns conflicting records to the existing game merge handler. Independent histories keep higher counters, faster times, and better trophies. They do not add counters together. The latest settings and cup win. A completed cup wins a timestamp tie. There is one resumable cup, so two simultaneous campaigns cannot be kept separately.
- A failed second write is retried when the writing installation next opens or saves that key. If the mirror is unavailable, a redirected installation cannot see newer progress until repair. A pre-change download may need one launch of the updated download to seed Saved Games. No automatic migration can read a folder Windows hides from the process.
- If a file is unreadable, the app refuses replacement. A torn file is backed up as `.bad` before repair. If the helper or known folder is unavailable the original folder still works, without cross-folder synchronization or the handle lock. A busy lock that outlasts retries blocks the native write. The game's local browser storage may reconcile on restart. Do not delete either profile to troubleshoot.
- Keep the direct installer and save changes together for testing. Earlier uninstallers could delete the Store profile or terminate another copy of the game. Verify legacy upgrades separately.

## Evidence required before launch

Use disposable profiles on both x64 and ARM64. Keep production profiles untouched.

- [ ] Run the desktop Node suite after building the matching native helper. The [coexistence tests](../../apps/desktop/test/windows-save.test.js) use temporary files. The native exclusion and callback cleanup check must run without a skip on Windows.
- [ ] Seed the legacy folder with seven races, a halfway cup, a Davos ghost, and statistics off. Launch the updated download, close it, then launch the packaged Store edition offline. Check the actual resolved folders, selected executable and helper architecture, replay playback, cup resume, and settings. Repeat Store first, including an empty profile. Check x64 to native ARM64 upgrade.
- [ ] Improve a record, finish a cup, and relaunch each copy. Race two writes at the same stamp, interrupt a mirror write, and restart. Confirm no records regress and the finished cup stays finished. Test a locked or redirected folder, no disk space, and a separate Windows user. Verify name removal and absence of sign-in tokens in Saved Games.
- [ ] Replace each edition, then uninstall and reinstall each in both orders with the other open. Verify the other process, profile, saves, and update cache survive. Check the old and new versions of the installer separately. Confirm the selected protocol handler and Start shortcuts after removal.
- [ ] Verify Store updates with the actual Store-distributed game, including offline restart after license acquisition. Record the identity, commit, race compatibility entry, CPU, OS, and observed results without copying real player data. This remains an owner-controlled future check.
