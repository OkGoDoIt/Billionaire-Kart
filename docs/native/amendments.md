# Amendments after the foundation wave

Written by the lead on 14 December 2026, after packages W1, S1, W2, A1, D1, and E1 merged. Where this file differs
from `architecture.md` or `lead-decisions.md`, this file wins. Every later package reads it.

## State of the branch

`claude/native-apps` holds: the save passthrough (W1), the stamped bundle and association file (S1), the web platform
core under `src/platform/` with the probe page `apps/shared/probe.html` and `tools/platform-check.mjs` (W2), and the
cores of the three shells under `apps/apple/`, `apps/android/`, and `apps/desktop/`. `main` was merged in after that
(the analytics work of 14 December). Each shell boots the real game live and bundled, keeps one save across both
copies, passes the probe page, and reaches an online lobby against the local server.

Not built yet, and stubbed on the web side: `src/platform/links.js`, `haptics.js`, `services.js`, `achievements.js`,
`src/content/achievements.js`, `src/ui/bring.js`, and `importMoved` in `store.js`.

## Contract changes (section 3 and 5)

1. **`store.set` for a key the app does not hold (3.6.1).** The app writes it whatever `base` says. Nothing can be
   lost, and a refusal could not be reported: there is no stored value to send back. iOS and desktop already do this.
   Android follows the old wording and changes back, with a unit test.
2. **A link that arrives while the bundled copy is showing (5.2).** For a room link (`?room=`) or a `?go=online` link,
   when the page's last reported screen is `title` or `main` (or it has reported none): the app checks the live origin
   first. If it answers, the app loads the live copy with the link as `launchUrl`. If not, the bundled page gets
   `link.open` as before. Never during a race or on any other screen. iOS does this; Android and desktop match it.
3. **A live load that fails after the check passed (5.2).** The app sets `liveAvailable` false and tells the page, then
   checks again after 1, 5, and 15 minutes; the count resets on `app.ready` from a live page. All three shells.
4. **Crash recovery has an end (5.2).** At most three reloads a minute, then the bundled copy once, then no more
   reloads until the app returns to the foreground or is relaunched. All three shells.
5. **Message sizes (3.2).** Limits are per command. `share.open` and `media.saveImage` may carry up to 4 MB. A request
   over its limit that has an `id` is answered `invalid`; it is never dropped in silence. All three shells.
6. **User-agent token (4.5).** Exactly ` BillionaireKart/<shellVersion> (<os>; <form>)` on every shell.
7. **`P.state` is called every frame during a race.** It must return before any `JSON.stringify` when it is handed the
   same object as last time. W3 adds that fast path.
8. **`P.share` and `P.saveImage`.** The game's Share buttons each keep their own browser path, unchanged. They call
   `P.share` only when `P.has('share')`, and `P.saveImage` only when `P.has('saveImage')`.
9. **Desktop pictures.** The desktop app saves a downloaded picture straight to the Downloads folder with a free file
   name and no dialog, so "Picture saved" is true. Desktop does not offer the `saveImage` capability.
10. **The link handler is registered early.** The page starts listening for `link.open` before `app.hello` is
    answered, so a link that arrives during boot is not lost (W3).

## Rules for data in the save (4.3), for W5 and W6

- A new setting is a plain value (boolean, number, or a string of 200 characters or fewer) with a default in
  `DEFAULTS.settings`. An older copy keeps unknown settings only when they are plain values.
- Anything a player must never lose (an unlocked achievement, a per-racer count) is a positive number under a new
  key in `stats`. Those survive every copy of the game and the merge.
- A field added inside one best time or one trophy is not durable: an older copy that sets a new record drops it.
- Sizes are characters of JSON. All unknown data in one save shares 256 K. Names in `RETIRED` are never reused.

## Findings to fix in later packages

- **TV:** the title says "TAP TO START" and D-pad Center does not start the game. W5 owns the keys, W4a the words.
- **iPad, portrait:** the friends-room screen looks left-aligned. W4a looks at it.
- **Android:** the "Update needed" screen's three strings are DRAFT for the owner.
- **Admin analytics:** `main` now classes every installed visit as arriving by "The installed game". App visits fall
  in the same class, and the "Installed" and "App" cuts tell them apart. No change needed.

## Working conditions

- Xcode has no signed-in Apple account on this Mac. Signed device builds fail until the owner signs in. Simulator
  builds and unsigned Release builds work.
- The owner is away, so no access dialog gets answered. Agents drive simulators with `simctl` and debug hooks, Android
  with `adb` and the devtools socket, and the desktop app over CDP.
- Commit trailers name the model that did the work.
- The shared local server on port 5210 serves this worktree. Builders run their own on 5212 when they need to stop
  and start one.

---------------------------------------------------------------------------------------------------------------------

# Amendments after the features wave

Written by the lead on 15 December 2026, after packages W3, W4a, W4b, W5, W6, A2, A3, A4, D2, D3, E2, and C1 merged
and `main` was merged in again. This part wins over everything above it.

## State of the branch

Every package of section 12 that this build keeps is merged. The stubs named in the first part are real files now.
Xcode is signed in to the owner's team, so signed device builds work for the lead. A signed Release build has run
`codesign --verify` clean and is installed on the owner's iPhone.

## Contract changes

11. **`nav.goLive` can carry a link (3.6.2, 5.2).** `nav.goLive {then, url?}`. `url` is a game link the page was
    handed (`link.open` or `launchUrl`) and could not follow on the bundled copy. A shell that understands it announces
    the capability `liveLink`. The shell checks `url` exactly as it checks a link from outside (live origin or the
    production origin, a path the game knows), checks the live origin, and loads the live copy with `url` as
    `launchUrl`. If the live origin does not answer, it sends `app.liveAvailable {available:false}` as today. The same
    guard as before applies: only from a bundled page whose last reported screen is `title` or `main`. The page
    (`src/platform/links.js`) uses it for a room or challenge link when `P.mode === 'bundled'`, `P.liveAvailable`, and
    `P.has('liveLink')`: it returns to the main menu first, then sends the notice. Without the capability, or with the
    live origin down, the page shows the existing "Can't reach the online server" screen.
12. **Haptics (3.6.10, 6.2).** `haptic.play` takes an optional `hard: true` (a wall hit). The page sends
    `haptic.stop {}` on pause, blur, `pagehide`, hidden, and quit.
13. **`padRumble` is announced whenever the shell can drive a pad's motors,** whether or not a pad is connected. The
    page decides from the connected pads. iOS and Android do this.
14. **`display.changed` carries `using`** (`'device'` or `'external'`), and the page keeps it as `P.display.using`.
    "Play on TV" is offered only while `using` is `'device'`.
15. **Achievements and boards (7.1, 7.2).** The table has 32 rows (990 points). Every app records unlocks and racer
    counts in the save (`stats['ach:<id>']`, `stats['racer:<id>']`); only sending needs `services`, its sub-capability,
    and a signed-in player. When the app reports a sign-out the page forgets what it has sent, so the next player gets
    everything the save holds. The page sends Time Trial times in milliseconds; the iOS app converts to hundredths.
    `apps/apple/scripts/gamekit.mjs --check` runs before every iOS build and in the Apps workflow.
16. **Android links (5.6).** A link opens once: only on a new launch, never from Recents or a restored activity.
    `launchUrl` leaves the snapshot as soon as `app.ready` arrives. `share.open` answers `shared` when the player picks
    a target. Known gap: the App Link filter also claims `/s/<id>.jpg`.
17. **Play on TV on iOS (9.2).** On iOS 27 the scene accessory stays off until the player picks Play on TV, so
    mirroring keeps working. Unplugging sends `app.pause {reason:'overlay'}`, then `app.resume` only when the phone's
    scene is in the foreground.
18. **Desktop.** `window.changed` follows every `app.hello`. The smoke test is a command-line switch with a JSON
    result.

## Lead decisions for the last wave

- **Game Center sign-in sheet:** presented on the title or the main menu, never anywhere else.
- **Apple TV:** the probe passed. A sideload-only tvOS app is built under `apps/apple/TV/` (package T1). It is never
  archived, uploaded, or added to a CI upload lane.
- **TV remote alone:** menus work with a remote; racing with a remote alone is not designed in this build. The race
  hint on a TV names the controller, never keyboard keys.
- **Steam Deck text entry** stays as the game's own name field until Steam exists (no `textInput` capability yet).

## Known items for the last wave

- Web: no touch overlay while `P.display.using` is `'external'`; the pause card says "phone" on tablets; the race
  hint on a TV shows key names.
- iOS and Android have not been run end to end with the web code of W3, W4b, and W6 (links, Back, pause, share, save
  picture, Vibration row, achievements).
- Nothing in `.github/workflows/apps.yml` has run on GitHub yet. Windows and Linux packages have never been started.
