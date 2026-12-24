# The App Store edition

The App Store gets the same game with a few other words and pictures, and so does Google Play. The website, the downloads, and
the owner's own builds keep the originals. Nothing in the edition can bring the originals back: they are not in its files, and the app
never loads the website. [Live updates](live-updates.md) for it are made from the edition and checked for its words, and are switched off so far.

## What is changed

The owner's line (16 December 2026): whatever is Apple's stays changed, and everything else is as close to the original as
App Review is likely to accept. When in doubt, keep the original.

| Changed | Where |
|---|---|
| Everything about Apple | Apple Park is Cupertino Circuit, with its own signs and exhibits. It stays in track selection but never appears in the opening demo, menu rotation, or automatic Time Trial shortcut. Cook is Baker, with his own lines. ONE MORE THING on Datacenter Dash. |
| The racers' names | Everywhere a name shows: the roster, the robots on Singularity Speedway, two boards on Burning Circuit, and the few lines that only work with a real name |
| Companies' logos | The portraits, the drivers' marks, the flame on Besos's rocket, and on Mars Colony the letter on the headquarters and the chatbot's picture |
| WeWork Memorial's name | WeWere Memorial, on its signs, in the announcer's line, and on its leaderboard |
| Claims about real people | The Lizard (Allegedly), Jensen's wife, and JANUARY 6 with the electoral count on Capitol Hill |
| Sexual content and drugs | THE ORGY DOME and CONSENT IS SEXY on Burning Circuit, and the online title Macro Doser |
| What only makes sense on the website | The page's link preview, installing the game, Google Play, and what [Privacy](#privacy) lists |

A company's name in plain words inside a joke stays, and so do the looks that go with it: the paper clip, the start button,
the brown music player, the blue bird.

## What makes it

`node tools/build-site.mjs <out> --stamp --edition store` builds the game from the commit, then changes it as
`editions/store/` says:

| In `editions/store/` | What it does |
|---|---|
| `edition.json`, `swaps` | `{ "<path>": [["exact source text", "replacement"], …] }`. Every place the text occurs changes. Text that is no longer there stops the build and is named. |
| `files/<path>` | A whole file in place of `<path>`: pictures, sounds, and source files that are only words or only drawing. It must replace a file the game has. |
| `edition.json`, `remove` | Files and folders to leave out |
| `edition.json`, `banned` | Words the check refuses. In lower case: however it is written. With a capital: only as written or all in capitals, for names that are also ordinary words (`"Bill"`, `"Mac"`). Plurals and possessives count too. |
| `edition.json`, `allowed` | `{ "file", "text", "why" }`: one exact string that may stay |
| `edition.json`, `draws` | `{ "file", "why" }`: a race file (below) whose code, not only its words, is changed, and only in what it draws |
| `seen.json` | Pictures and spoken lines that somebody looked at and found fine, each with its hash. Written by `node tools/edition-check.mjs --seen <path>`. |

Swaps run on the source, before it is made compact, so they are written against the files in the repository. One file has
swaps or a file of its own, never both. The words of the roster are all in `src/content/racer-words.js`, which the edition
replaces whole.

Its pictures: `node tools/gen-store-portraits.mjs` paints the emblems over the logos on the portraits and
proves that nothing else in them changed. `node tools/track-thumbs.mjs --edition store [track id] …` takes the menu pictures
of the tracks with the edition's names or signs in view (Cupertino Circuit, Silicon Valley Circuit, and Burning Circuit): run
it after a sign there changes. The marks that the drivers wear and fly are drawn in
`src/models/driver-marks.js`, and the edition has its own.

An edition holds only what an app runs: no source maps, no comments (three.js keeps its license line), no service worker,
no link pages, and none of the website's own pages. `src/ui/install.js` is a short file of its own there, because an app has
nothing to install, and the track for trying out scenery (`src/tracks/_lab.js`) is left out.

The game knows which copy it is: `P.edition` (`src/platform/platform.js`) is `'store'` in the edition and `''` everywhere
else. The build writes it into `src/core/edition.js`.

## The same race version

Only equal race versions race together ([offline-updates.md](offline-updates.md)). The builder therefore takes the race
version and each race file's hash from the normal copy first, and applies the edition after. The edition's files record the
normal copy's hashes when they run, so a store build and the website from one commit report the same version, and the server
needs to know nothing about editions.

That is only honest if the edition changes nothing that decides a race, which is what the check proves. `racer-words.js`
is not part of the race version at all.

A track's scenery counts as race code: trees and pillars are solid, and drawing code puts them there.

## The check

`node tools/edition-check.mjs` builds both copies from the working tree, uncommitted edits included, and fails when the
edition

- shows a character that an iPhone draws as Apple's emoji: write U+FE0E after it
- shows a banned word in anything to read, or carries a picture or a spoken line that is neither its own nor in `seen.json`
- lacks a racer, a track, a sound, or a file, or carries one it should have left out
- would race differently: other hashes, other code in a race file once every string is emptied, other numbers in a track,
  another result in the same simulated races, or other solid scenery on any track (built in a browser)

`--quick` leaves out the races and the browser and takes seconds. `--built <folder>` checks a copy that is already built.
`npm test` runs the whole check on your own machine, because an edit to any line the edition
changes can break it. When it does: run the check, then fix the swap, or look at the picture and list it.

`banned` holds Apple's names, the racers' real names, the words of everything else that stays changed, and other stores and
game makers. It cannot judge a joke or read a picture. A new line about a real person, or a name not yet in `banned`, is for
people to notice.

## Privacy

What the edition does differently, all of it through `P.edition`:

| | In the edition | Where |
|---|---|---|
| Play statistics | On, as everywhere else, with a switch: **Share diagnostics** in Options and, on iPhone and iPad, in Settings under Billionaire Kart. Nothing asks at launch. Off means nothing is recorded or sent, and the lasting id and anything unsent are gone. | `src/core/tally.js` ([analytics.md](../analytics.md)) |
| The note that this device has the game (`POST /api/app`) | Not sent. It exists for the website's Get the app sheet. | `src/game/app.js` |
| Privacy policy and Support | Rows in Options. They open in the system's browser, never in the game. | `s_options` in `src/ui/menus.js` |
| The picture of a shared result | Does not name the website | `src/ui/share.js` |
| **Share** on the track list | Not there. A track's link names the track as the website does and opens the website's game. | `s_tracks` in `src/ui/menus.js` |
| The share sheet for a room | Its header shows the game's icon and the edition's title. By itself iOS fetches the website's title and picture for a link. | `SharedLink` in `GameViewController.swift` (`STORE_EDITION`) |
| A phone as a controller | The app carries its own `/pad/` and portraits. Scanning with the system camera opens the website’s `/pad/`, which uses the screen’s edition for portraits. Racer labels come from the screen. | `store` in `src/pad/` |

**The game runs locally.** The app's web view loads `bkapp://game` and nothing else, whatever a page asks for
(`decidePolicyFor` in `GameViewController.swift`), and a room or challenge link that opens the app is played from the app's
own files. Two kinds of shared link lead to the website, for a friend who does not have the app: a room's and a result's. A chat
app's preview of a room link shows the website's title and picture, and a result's shows the edition's own picture. The
review notes have to say so: these links open the website's edition of the game, and the app never loads it.

**What the app sends with statistics off:** a check that the server is there, and a question whether a room link opened in
Safari a moment ago is waiting for this device. Going online or sharing a result makes a player on the server.

**App Store Connect's privacy answers** must match `apps/apple/iOS/PrivacyInfo.xcprivacy`. Everything is linked to the
player, and nothing is used for tracking:

| Data type | For | What it is |
|---|---|---|
| User ID | App functionality, analytics | The online player |
| Gameplay Content | App functionality | Races, rating, and shared results |
| Device ID | Analytics | The random id of the statistics |
| Product Interaction, Performance Data | Analytics | The statistics, with how fast the game runs and how long the app takes to start |
| Crash Data, Other Diagnostic Data | App functionality, analytics | Script errors, files that did not load, and that the game's page crashed in the run before. What the game runs on ([amendment 41](amendments.md)): the device's model, its system's version, memory, and screen rate, the kind of connection, low power mode, and heat, which copy of the game is running, and what the last look for an update came to. The name of the internet provider, which the server looks up from the network address |
| Coarse Location | Analytics | The city of the network address, kept with the statistics |

**Google Play's data safety form** asks for the same in its own words. The statistics hold: Device or other IDs (a random id), App
interactions, Crash logs, Diagnostics (model, maker, Android version, memory, screen, kind of connection, heat, and
what installed the app), and Approximate location (the city).

The Google Play distribution also uses [Google Code Scanner](https://developers.google.com/ml-kit/vision/barcode-scanning/code-scanner)
when available after a camera refusal. Review [Google's SDK data disclosure](https://developers.google.com/ml-kit/android-data-disclosure)
for diagnostics, usage, and identifiers when completing Data safety. Auto-zoom is off. Neither the chosen image nor
camera frames are sent to the game server. The direct distribution does not include this SDK.
Before a Play release, include the [applicable disclosure](https://developers.google.com/ml-kit/terms) about
Google processing scanner metrics in the Play distribution. Google processes the QR on the device and
receives scanner usage and performance metrics. The app does not need permission to read the photo library.

**Permission texts** (`Info.plist`): the camera reads room and controller codes, and Photos is asked only to add a picture. iOS
asks each when it is first used. Choosing a QR screenshot uses the system picker without requesting library access. The motion text is there because Apple wants one wherever motion is read (tilt to steer,
flick for a trick); the question itself is the game's and WebKit's.

## The app

`apps/apple/project.yml` has a scheme of its own, **Billionaire Kart (App Store)**, with the same bundle id:

| Configuration | For | Sets |
|---|---|---|
| `Store` | the archive that is uploaded | `BK_EDITION=store`, `BK_GAME_UPDATES=NO` (or `CONTENT` or `FIXES`, see [live updates](live-updates.md)) |
| `Store Debug` | trying the edition, with the debug switches | the same |

The Mac app has the same two configurations, in the scheme **Billionaire Kart (Mac App Store)**. The Mac and iPad omit the in-game website command. Their native About panels link to the homepage in the system browser. The web view still loads only the bundled game.

`scripts/build-game.sh` builds the edition when `BK_EDITION` is set. It refuses one in an app that follows the website (`YES`), and
an archive also has to pass the quick check. The scheme `BillionaireKart-iOS` is unchanged.

```sh
cd apps/apple && xcodegen generate --spec project.yml
node ../../tools/with-slot.mjs xcodebuild build -project BillionaireKart.xcodeproj -scheme "Billionaire Kart (App Store)" \
  -destination "generic/platform=iOS Simulator" -derivedDataPath build/DerivedData
```

Both schemes have one bundle id, so on a device one replaces the other, and they share the save.

Android's app for Google Play has the same edition, as the flavor `play` of `apps/android` ([amendments-android.md](amendments-android.md)).

Game Center shows the names entered in App Store Connect, not names from the app. `editions/store/gameCenterResources.json`
has them with the edition's track names. `apps/apple/scripts/gamekit.mjs` writes it, and its `--check` fails when it is stale.
