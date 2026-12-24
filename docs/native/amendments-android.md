# Contract amendments: Android

Written on 16 December 2026. The app's side is in `apps/android/app/src/main/kotlin/`, the page's in `src/platform/power.js` and
`src/platform/back-preview.js`. The page's cases are in `tools/platform-cases/android.mjs` (`node tools/platform-check.mjs --only android`).
Everything here is new, and a page or an app without it does what it did before.

1. **Power.** Capability `gameMode` (Android 12): event `app.gameMode {mode: 'standard' | 'performance' | 'battery'}`, the mode in the phone's game
   panel. Capability `power`: event `device.power {thermal: 'nominal' | 'fair' | 'serious' | 'critical', lowPower}`. Both come after `app.hello` and at
   every change. A page that starts listening later asks with the request `device.now {}`, which answers `{mode, thermal, lowPower, form}`.
   For Battery, Battery Saver, or `serious` heat and above, the page draws 60% of the pixels and no bloom (`Gfx.thrift`) while Graphics
   is Automatic, and the app asks for 60 frames a second. Any app may send `device.power`.
2. **Frame rate.** Capability `frameRate`: the app asks the screen for its fastest rate in a race. Notice `screen.frameRate {hz: 60}`: the page cannot
   come near it, and wants an even 60 from here on. `{hz: 0}` takes that back.
3. **A folding phone.** Event `screen.form {form: 'phone' | 'tablet'}` when it is opened or closed. The page writes it into `BKShell.form`.
4. **Other sound.** Capability `audioMix`, as on iPhone: `BKShell.otherAudio` (true or false) and event `audio.otherPlaying {on}`. A call, or headphones
   that are pulled out, are the old `app.pause {reason: 'inactive'}`, with `app.resume` when the call ends or the player touches the screen.
5. **Rooms.** The app takes `room.state` (amendments-rooms.md), keeps the page going for about three minutes after the player left, and then
   asks `GET /api/rooms/news` with `wait=0` once a minute. After Android has closed the game, or the page has crashed, it starts again with `launchUrl`
   `/?go=online&room=BCDF`.
6. **The icon.** Capability `shortcuts` as in amendments-rooms.md. Capability `shortcuts.pin`, request `shortcut.pin {track, name}`: Android asks the player
   whether to put that track on the home screen. It answers `{result: 'asked'}`: nobody can know what the player said.
7. **The system's own screens.** Request `system.open {what}`, with a capability for each: `system.soundOutput` (Android 14: where the sound goes) and
   `system.bluetooth` (pair a controller). It answers `{}`.
8. **Sharing.** With a `url`, `share.open` sends the words and the link, and a picture goes only to apps that take nothing else. The optional field
   `thumb {mime, base64, name}` is a small picture for the sheet; without one it is the share's picture or the app's icon. `{result: 'copied'}` after Copy link.
9. **Back.** Capability `backPreview` (Android 14): event `app.backPreview {state: 'start' | 'move' | 'cancel', p, edge: 'left' | 'right'}`, `p` from 0 to 1, while the
   finger is on its way. The step back itself stays `app.back`.
10. **Controller lights.** Capability `padLights` (Android 12), notice `pad.light {slot, player, color}`.
11. **Links.** `/r/<CODE>` and `/pad/#<CODE>` open the app too, the latter with its fragment, as `link.open` or `launchUrl`.
12. **`BKShell.store`** is `direct` for the website's download, `play` for Google Play, and `dev` for a debug build.
13. **Play on TV.** Capabilities `externalDisplay`, `display.controller`, and `display.automatic` on phones and tablets, with the messages of 3.6.14. Built as
    [9.2.1](architecture.md) describes. `external` can be set while `using` stays `'device'` for good: over Google Cast the app waits for `display.use`.
14. **A lost picture.** Capability `graphicsLost`, with the notice `app.graphicsLost {}` of [amendments-windows.md](amendments-windows.md). The app starts
    itself again in a new process. "A lost picture" below has the rules.

## Two ways to a player

| Flavor | For | The game in it | Updates |
|---|---|---|---|
| `direct` | The download from the website | As on the website | The game by itself ([offline-updates.md](offline-updates.md)). The app around it looks once a day at `/download/android.json` on the site |
| `play` | Google Play | As on the website. With `-PbkPlayEdition=store`, the edition in `editions/store` ([app-store-edition.md](app-store-edition.md)), which also has to pass `edition-check --quick` | By the store alone, for both |

They have one app id, so on a device one takes the other's place, and they share the save. Android refuses that swap while the two
are signed with different keys, as they will be when Google Play signs its copy. The player then has to remove the one they have.

Google's libraries may be used in the `play` flavor only, in `app/src/play/`, behind `GameServices` and `StorePieces` (`Services.kt`). Neither is in there
yet: Play Games needs the ids that a Play Console account gives, and the other pieces work only in an app that Google Play installed.

## A lost picture

In a WebView the graphics code runs in the app's own process, and so does Chromium's list of pages that may not draw any more. Neither a
new page nor a new WebView gets a lost picture back, and Android reports no crash for it. A new process does. `RestartActivity` (`Restart.kt`) has a process of
its own: it ends the app's process, waits until Android has noticed, starts the game, and ends itself. It is in front all the
while, so the rules against starting a screen from the background do not apply to it.

- **When:** the page says `app.graphicsLost`, or it starts without WebGL (`app.bootFailed {reason: 'webgl'}`). The version of the game has no part in
  either: it keeps its tries, and no older one takes its place.
- **How often:** by itself at most once in ten minutes. The time is in `no_backup/restart.json`, on the disk before the process ends. If it
  cannot be written, the app does not start itself again.
- **Sooner than that,** "The game didn't load." comes up, and the page is closed. Try again starts a new process at any time. When the player comes
  back after the ten minutes, the app does it by itself.
- **Only in front of the player.** After Home, or with a dialog over the game, it waits until they are back. When they leave in the moment between
  the two processes, `RestartActivity` is gone with that (`noHistory`), and the game starts as at any launch.
- **What goes along:** the save, written to the end first. A link that no page has taken yet, or else the friends' room. The game itself offers to
  continue a cup. A TV gets the game back as at any launch.
- **What is reported:** `reloaded` with `reason: 'webgl'` for each new start, and `stopped` with the same reason for the screen. The end of the old process counts as a
  normal one (`page_ended`, `away`), although Android records `signal 9`.

## What Android decides

- **After three minutes** Android stops the page, and the connection closes. The seat stays. With the screen off and the phone lying still
  (Doze), the question once a minute is put off, so a notice can then come late.
- **An update without a question** needs Android 12, the player's one-time permission to install, and that this app put in the version that is
  running. So the first update always asks, and later ones come in while the game is off the screen.
- **First name** is an optional local choice when editing a room name. The app reads a first name from a possessive device name only
  in response to `identity.firstName`. No contacts access, automatic room name, or name on the shell snapshot.
