# Contract amendments: Linux and Steam

Written on 16 December 2026. The shell's side is in `apps/desktop/`: `form.js`, `pads.js`, `name.js`, `linux-entry.js`, `linux-update.js`, and `steam.js`.

1. **`form: 'handheld'` (3.1) goes by the session.** On Linux: `SteamGamepadUI=1`, or gamescope in `XDG_CURRENT_DESKTOP`. `SteamDeck=1` counts only when no desktop
   is named. A Deck or a Steam Machine at a desk is a `desktop`, with a window and F11. The maker of the board says nothing any more.
2. **`pads.changed` on desktop** (3.6.11), with no capability, at every `app.hello` and when Steam changes its mind: `pads` is what Steam says is behind each of
   its virtual controllers, with the virtual one's own name (`Microsoft X-Box 360 pad 2`) so that the page finds it, the real `vendor` and
   `product`, and `rumble: false`. `hide` is what not to count. The shell only says what Steam said: the page hides a real controller only while a virtual one
   (`28de:11ff`) is there, and the virtual one only beside a real one.
3. **Capability `newVersion`** (Linux): `BKShell.newVersion`, a string or null, and the event `app.newVersion {version}`. Options shows the row New version.
4. **Links:** `+bkroom BCDF` on the command line is a room. Steam adds it when a friend presses Join Game. Desktop also takes `/r/<CODE>` and `/pad/#CODE`.
5. **Steam** (only in a package with `"store": "steam"`, and only when Steam answers): `services`, `services.achievements`, `services.leaderboards`, `invite`,
   `textInput`, and `cloudSave`.
   - `services.status` says `{kind: 'steam', signedIn: true, alias}`. `achievement.progress` is not used: Steam would show a notice for each step.
   - `invite.open` answers `{result: 'cancelled'}` once Steam's own list is up, because Steam never says whom the player picked. `BKShell.invites` is empty until Steam can
     draw over the game, which it says some seconds after the start, and stays empty on Linux, where the launcher leaves the overlay out.
   - `ui.textInput` answers when Steam's keyboard is closed, not when it opens.
   - `app.pause` and `app.resume` come with `reason: 'overlay'`.
   - The save is in `save/<SteamID64>/`. The first Steam player takes over earlier progress. Each account has separate browser storage, cookies, and crash reports. Auto-Cloud takes only records and ghosts as listed in [Steam](steam.md).
   - The service alias stays local. Outside Steam, `identity.firstName` may supply a list option when the player edits their name. It never fills the field automatically.
6. **After repeated crashes on a handheld** nothing is asked (amendment 26): the game is tried once more after three seconds, and the app ends if it stops again within ten minutes.
