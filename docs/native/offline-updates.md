# Offline play, game updates, and one version per online race

Design of record from 15 December 2026. It replaces "live code online" (architecture sections 1, 5.1, 5.2, 5.7, and the
`live` and `liveLink` capabilities) for every app. The wire side is in [online-protocol.md](../online-protocol.md).

The owner asked for two things:

1. An installed app plays everything but online races with no connection, from the first launch on. Updates arrive by
   themselves and still work offline.
2. Everyone in an online race runs the same race rules.

## The rules in one page

- **An app always runs the game from the device.** It never loads the website as a page. Only `/api`, `/healthz`, and
  `/ws` go to the server.
- **The site is the source.** Every build of the site publishes `bundle.json`: the commit, its time, the race version, and
  the SHA-256 and size of every game file. The copy inside an app carries the same file for itself.
- **An update is the files that changed.** The app reads the site's `bundle.json`, downloads the files whose hashes it
  does not hold, checks each one, and only then names the new version in its state file. That one write is the switch.
- **A race can need another version.** A store build cannot change its version, so for a race with such a player the app
  loads that player's version, kept on the site, and goes back to its usual one afterwards.
- **A downloaded version must boot.** If it does not reach the title, the app loads the last version that booted, or else
  the copy it shipped with. Only a version whose code fails is ruled out for good; anything else gets another try.
- **A version that the site takes back does not start.** The next look at the site drops one that was waiting for the next
  launch.
- **An app keeps to its own edition.** One with altered names never takes the website's copy, and the other way round.
- **An app from a store keeps the copy it was reviewed with.** It never moves to another version. At most it takes corrections
  of that very copy, from a signed list, if it was built to ([below](#live-updates-in-a-store-app)).
- **The race version decides who can race together.** It is a fingerprint of the code that decides a race, so a change to
  a menu, a picture, or a sound does not touch it, and one to a track's paint is said not to (`tools/race-same.json`). The server compares it for equality with what the site serves now.
- **A room changes version only between races.** Members on the old version are told, update, and come back to their
  seats. The room waits for them for a short while. Everyone is moved to the version the site serves, so public
  matchmaking stays in one piece.

## Why updating first, and not streaming the website

Measured on `main`, 80 merges over 31 days: 73 changed game files. The files to download, compressed as the site sends
them, were 46 KB at the median, 224 KB at the 90th percentile, and 2.1 MB at most. Loading the website as a page costs
about 1.6 MB before any track's art. An update is smaller in almost every case, and what it fetches then works offline.
So no app streams the game, and the live-page switching is gone.

Measured at 1.5 Mbit/s with 100 ms of delay: a change to one race file and one screen takes 0.7 seconds and 70 KB, list
of files included. Every file of the game would take 148 seconds and 26 MB, but no app ever needs that, because it ships
with a complete copy.

## The race version

`tools/build-site.mjs` starts from every script in `src/race/`, `src/track/`, `src/tracks/`, and `src/net/`, and the lists of
tracks, racers, and cups, and follows their real imports. That takes in the physics, items, AI, kart stats, netcode, the
scenery modules that track files import, and three.js. `src/game/session.js` and `src/ui/online.js` are added by name,
because they set a race up. A track that is fetched only when it is wanted counts like any other.

Each of those files is published with one extra last line, which records the hash of its own content when it runs:

```js
;(globalThis.BKR??={})["src/race/kart.js"]="1a2b3c4d5e6f";
```

The builder also writes the whole list into `src/core/race-files.js`. `raceVersion()` in `src/core/version.js` is the
fingerprint of that list, provided that every race file that has run so far is the one on it. A page that loaded half its
files before a deploy and half after, fetched a track after one, or got an old file from a cache reports `mixed`, which
no site ever publishes, and the server turns it away. So does a page whose `race.js` or `kart.js` has recorded nothing:
a tab left open since before files did. The page asks again just before each online race. Files served
straight from the repository have no such line and an empty list. Their version is empty, and a development server
without `race.txt` accepts it.

A stale list is safe: the page is told it is old, and at worst shows 7a below. A web server tells files apart by time
and size, so two deploys must not be written in the same second. Real ones never are.

The server reads `race.txt` from the folder the site is served from (`Kart:SiteRoot`) every two seconds. A deploy of
the site alone, a deploy of both, and a rollback therefore need no extra step, and the two cannot disagree for longer
than that. Without the file (a site from before this change) the server checks nothing but the protocol, as before.

## On the device

| Where | iPhone, iPad | Apple TV | Android | Desktop |
|---|---|---|---|---|
| Downloads | `Application Support/game/`, not backed up | `Caches/game/` (tvOS keeps nothing else) | `noBackupFilesDir/game/` | `<user data>/game/` |
| Code | `Shared/GameVersions.swift` | the same file | `GameVersions.kt` | `versions.js` |
| Origin | `bkapp://game` | `bkapp://game` | `https://appassets.androidplatform.net` | `bkapp://game` |

```
game/state.json      {"v":1,"shipped":sha,"next":{"sha","tries","asked"}|null,"good":{"sha","tries","asked"}|null,
                      "kept":{"sha","race","started"}|null,"bad":[sha],"later":{"sha","at"}|null,
                      "newest":{"<shipped sha>":{"sha","at"}}}      (live updates only)
game/<sha>.json      that version's bundle.json, or the signed list of a live update
game/f/<sha256>      one downloaded file, named by its hash
```

A request for a path looks it up in the version's `bundle.json`, then opens the shipped file with that hash or
`f/<hash>`. No path from the network ever becomes a path on disk. The save is not in this folder, and the origin never
changes, so every version reads and writes the same save.

**Which version loads** (`pick`): `next` if it is complete and has been tried fewer than twice; else `good` if it is
complete; else the shipped copy. A download older than the shipped copy counts only when it was `asked` for (below).
When the app itself has been updated, `asked` is cleared first, so a newer shipped copy wins.

**A kept version** (`kept`) is one that Online asked for because a store player is on it. It has a place of its own and
replaces neither `next` nor `good`, so `pick` never gives it and no file of the usual version goes. `wanted` does, once: for
the `update.use` that follows the `update.get` that fetched it. Whatever loads next is the usual version again: the next
`update.use` (Online needs the site's version, or the player left Online), a launch, or a start after a crash. So the way
back asks the site for its `version.txt` at most, unless a deploy came meanwhile. The last one stays on the device, one at a
time, and the next race on it needs no download. If the shipped copy has that race version already, it is used as it is.

**The edition.** `bundle.json` names its edition (`"edition": "store"`), and the website's own has none. The app takes a list only
if its edition is that of the copy it shipped with. That holds for an update, for a kept version, and for a version that is on
the device already. Any other is a failed check. In a store build this is a safety net: the way to the site's own versions is not
in it, and `build-game.sh` refuses to put an edition into an app that follows the site.

**When it changes:** at launch; when the app comes back after ten minutes or more away and is on the title or the main
menu; and when the page asks, which it does only on the way into Online.

**When it checks:** three seconds after the title is up, on a return to the front, when the network comes back, and on
leaving a race, at most every ten minutes (one minute after a failure). While a kept version runs, it looks for what is
newer than the usual one. Never during a race: entering one stops a download where it is, and files already fetched are kept.

**When the shipped copy itself does not start,** or keeps crashing, and nothing else is left, the iPhone and iPad app looks at once,
also on a connection that costs, and loads what it finds as soon as it is complete. Otherwise the update that is needed most could
never arrive.

**What it takes by itself:** a version newer than the one running, or any different one when the running version was
itself a download (the site was rolled back). On a metered connection the Android and Apple apps leave more than 10 MB for
later. The desktop app does not: Electron 45 has no way to tell, and on a Mac the page's own `navigator.connection` knows a speed and
nothing about cost. There an update of that size comes at once.

**When the site goes back** while a newer version waits for the next launch, that one is dropped at the next check, before
anything is downloaded (`withdraw`). It stays only if it is a step on the way: newer than what runs, and older than what the site
serves now. An app that has not looked at the site since, because it was closed or had no connection, still starts it. Its first check
then fetches what the site serves, for the launch after.

**`version.txt` and `bundle.json` have to name the same commit.** A deploy between the two requests is a failed check: what is
ruled out or put aside was looked up for the first of them.

**What Online takes:** exactly what the site serves, older or newer (`asked`). Code comes first. A picture or sound that
only changed may lag: the old one stands in, and the rest is fetched later. Code and new files never lag.

**When one file fails,** the whole download ends before it is reported. A download may be silent for 30 seconds, and a file
may take ten minutes.

**Limits:** HTTPS to the game's own origin, no redirects, SHA-256 on every file, `bundle.json` at most 2 MB, 5,000 files,
20 MB a file, 300 MB in all. An answer that is not our `bundle.json`, such as a Wi-Fi sign-in page, is a failed check.

**Did it boot?** For a downloaded version the app expects `app.boot` within 10 seconds and `app.ready` within 60. At
`app.bootFailed`, a renderer crash before `app.ready`, or either limit, the one before it loads. The shipped copy has no
clock: nothing is left to fall back to. The one exception is a kept version that is the shipped copy: then the usual one is there.

**What becomes of a version that did not boot** depends on why:

- *Its code failed* (`app.bootFailed` with reason `module`), it has never booted here, and its files are intact: `bad`.
  That commit is never taken again.
- *There is no WebGL* (`app.bootFailed` with reason `webgl`), on Android and the desktop: nothing is held against the version, and no other one
  loads. The app starts itself again instead ([amendments-android.md](amendments-android.md), "A lost picture").
- *A downloaded file is damaged.* The app hashes the version's downloaded files whenever one does not boot, and removes
  those that do not match. The next check fetches them, and nothing is held against the version. A damaged picture or
  sound in a version that boots is not noticed.
- *Anything else* (a slow start, a lost process, or a version that has booted before): it is not loaded again until the
  next launch. Two in a row, and it is left alone for a day (`later`). A launch that ends before the title counts as one.
  Going Online, and Try again there, take it at once in every case.

A kept version that does not boot gives way to the usual one in the same way. One whose code fails the first time is ruled
out for good, a damaged file is fetched again, and anything else gets another try whenever the player asks.

**While nobody can see the game** nothing counts. Leaving a phone or TV app, minimizing or covering the desktop window, or
sleep stops the clock, and it starts over on return. Closing the app from there is not a failed launch. A web process the
system takes back meanwhile is started again with the same version on return. On Android the same goes for one it takes
back in front of the player (`didCrash()` is false), within the crash limit.

**Crashes after the title** reload the page three times a minute, then load the shipped copy once, then stop. Returning to
the app, or `update.use`, starts that count over. When the shipped copy has to step in, the downloaded version that kept crashing is
put aside (`keptCrashing`), like one that used up its two tries: no launch picks it, no check fetches it for a day (`later`), and
going Online takes it at once. A newer version comes at once. A damaged file is removed and fetched again, and then
nothing is held against the version.

**Changing version in a running app** also empties the web view's caches (never its storage). WebKit hands a new page the
scripts that the page before it had preloaded, whatever their headers say. Found on the Apple TV Simulator: one broken
version made the good one, and then the shipped copy, fail after it. A web page in Safari has the same trouble and cannot
empty its caches, so it asks for every script again just before it reloads (`freshFiles` in `src/core/server.js`).

**Off switch, per build:** `BK_GAME_UPDATES=NO` for the iPhone, iPad, and Apple TV apps, where the updater is then not
compiled at all; `-PbkGameUpdates=false` on Android; and `BK_GAME_UPDATES=0` when packaging the desktop app. Every desktop package
for a store (`BK_STORE`: Microsoft, Snap, and Steam, whichever names it has) has it off. Off means the
app runs its shipped copy only, deletes any download, and does not announce `updates`. The iPhone and iPad app has two more
values, `CONTENT` and `FIXES`, for [live updates in a store app](#live-updates-in-a-store-app).

## Bridge

Added (contract still version 1): capability `updates`; request `update.get {}`, answered `{result}` with `ready`,
`current`, `failed`, or `store` (only a new app from the store can help); event `update.progress {done, total}` in
bytes; notice `update.use {url?}`, which loads the version that is ready, with `url` as its launch link; and the optional
field `BKShell.player`, the `bk_player` cookie an earlier build of the app was given, so its player keeps their rating.

For the kept versions (below): capability `updates.kept`, and the optional arguments `update.get {race, at}`. With them the app
fetches the version in the site's folder `at` (`/v/<race version>/`, with a `bundle.json` of its own) in place of the one the
site serves now. The answer, the progress, and `update.use` are the same. The page sends them only to an app that has the
capability. An app answers `invalid` to a `race` that is not 8 to 64 hex digits, or an `at` that is not its folder. While a
kept version runs, `BKShell.kept` is true, and `update.use` with nothing new asked for goes back to the usual version. The
page sends that, with `?go=menu`, when the player leaves Online.

Retired in new apps: `live`, `liveLink`, `nav.goLive`, `app.liveAvailable`. `mode` stays `bundled` for a page that runs
from the device. App builds from before this change still load the website, and that keeps working.

## Player identity across origins

A page on the app's origin cannot send the site's SameSite cookie. `POST /api/session` therefore also returns the
cookie's value as `token`, only to the two app origins, and the page sends it back in `X-BK-Player`, or as a
WebSocket subprotocol. The server names exactly two extra origins: `bkapp://game` and
`https://appassets.androidplatform.net`. Neither can belong to a page in a normal browser.

## State table

"Told" means the server sent `{t:"old"}`. "Moves" means: an app fetches the update and switches; a web page reloads.
Then both carry on to what was asked for, with no extra tap.

| # | Situation | What happens | Proof |
|---|---|---|---|
| 0 | Current copy, Online pressed | Nothing extra: the check is a field in the `hello` that is sent anyway | `VersionTests`, timing in the report |
| 1a | Deploy while a room is in its lobby or picking tracks | Members are told and move. The room holds its timers for them (`UpdateWaitSeconds`, 30), then goes on | `VersionTests`, `version-check` |
| 1b | Deploy during a race | Nothing until the race ends. It is scored as usual, then as 1c | `VersionTests`, `version-check`, real apps |
| 1c | Deploy while results show, or just after 1b | Members are told, see the results for a few seconds, and move. They come back to the same results. Someone who leaves the room meanwhile moves too, to the hub | `version-check` |
| 1d | Reconnecting mid-race after a deploy | Same version as the race: the kart comes back. Any other version: the stand-in keeps driving, and the player waits in the room for the next race | `VersionTests` |
| 1f | Find a Race, or a friend's link, while a race from before the deploy runs | Find a Race takes another room. The link leads to the room, which says a race is on | `VersionTests`, `version-check` |
| 1e | The deploy also restarts the server | As before this change: races get `ShutdownDrainSeconds`, then rooms close with one line. A page that moves as well is told after it has moved | `ShutdownTests`, `version-check` |
| 2a | A friend joins with an older or newer copy | Told before they take a seat; they move, then join | `VersionTests`, `version-check` |
| 2b | The host is the one with the old copy | Same. The host keeps the room and the host's seat while moving | `VersionTests` |
| 3a | Site and server go live apart, or the site alone | The server follows the site's own file, so there is one answer | `VersionTests` |
| 3b | A page or an app catches a deploy half way | Web: the fingerprint matches nothing, and the page moves. App: a hash differs, the check fails, and the files already right are kept | unit tests, `version-check` |
| 4a | Rollback | Equality, not order: everyone moves to what the site serves. A newer version that was waiting for the next launch is dropped | unit tests, real apps |
| 4b | Store build newer than the site | Offline it stays on its own copy. Online takes the site's version | unit tests, real apps |
| 5a | Slow or dropping connection | Real progress. Each file is tried three times. A later try keeps what arrived | unit tests, real apps |
| 5b | Wi-Fi sign-in page, full disk, app sent to the back | A failed check, the same as 7a. Nothing half written is ever used | unit tests |
| 6a | Room link, cold start, old copy | Title, tap, update with progress, then straight into the room | real apps |
| 6b | The room closed meanwhile | "No room has that code." on the join screen, as for any closed room | existing screen |
| 7a | The update fails | "Couldn’t update the game", with Try again and Back. Everything offline is unaffected | real apps |
| 7b | The update's code does not run | The last good version loads, and that commit is never taken again. Online shows 7a until the next deploy | unit tests, real apps |
| 7d | The update is slow to start, loses its process, or has a damaged file | The last good version loads. The update is tried again later, and at once when the player goes Online | unit tests, real apps |
| 7e | The update starts, and then its page crashes more than three times in a minute | The shipped copy loads, and the update is put aside for a day, or until the player goes Online or a newer one is out | unit tests, real apps |
| 7f | The site answers with another edition's list | A failed check. Nothing of it is downloaded | unit tests, real apps |
| 7c | A page that has just moved is told again | It does not move a second time by itself. It shows 7a | `version-check` |
| 8a | An old open tab, or a copy from the service worker | Told, then a reload. The worker is network-first, so the reload is current. A tab that the new online module does not even load into reloads the same way | `version-check` |
| 8b | Pages from before this change send no version | Told. They already answer `old` with a reload, after which they are current. They land on the title. One that opens Online only after the deploy gets today's online module, reports `mixed`, and moves as in 8a | `VersionTests`, `version-check` |
| 9 | A build with updates off | Offline unaffected. Online as in the second state table, below | `platform-check`, symbol check in the report |
| 10a | The version changes again between races | 1a to 1c again. Each race records the version it began with | `VersionTests` |
| 10b | Several players on one device | One connection and one copy of the game, so one version. Nothing to do | none needed |

## A build that may not update itself

The App Store build is an edition of its own with other names, and it does not follow the site. The build setting decides at
compile time what is in the app (`apps/apple/project.yml`):

| `BK_GAME_UPDATES` | What the app can do |
|---|---|
| `NO` (every store build today) | Nothing: no downloading, no hashing, no state file, and no `updates` capability in the binary. It runs the copy it shipped with |
| `CONTENT` | Take corrected lines, pictures, and sounds for the very copy it shipped with |
| `FIXES` | The same, and corrected copies of scripts and style sheets that it already has |
| `YES` | Follow the site. `build-game.sh` refuses it for an edition |

Everything offline is the same in all four.

Every store build takes its value from the top of the file. This, under `settings:` of the target `BillionaireKart-iOS`, switches it
on for the iPhone and iPad app and leaves the Mac's app alone:

```yaml
      configs:
        Store Debug: &live
          BK_GAME_UPDATES: CONTENT
        Store: *live
```

A room follows its first store player's version. Browsers load that exact copy. Other store players can keep their own
files when the server has verified that the builds use the same race rules.

Below, a *store player* is someone whose copy cannot change, a *mover* is a browser or an app that can load any
version it is told to, and a *kept version* is one that the site still carries for the store builds.

(Loading the website for Online inside a store build is not an option on Apple platforms: it would show content Apple has
never reviewed.)

### Live updates in a store app

The app asks for one small signed list, made for the exact commit it was built from: `/live/store/<commit>.json`. The list names
only the files that differ from the shipped copy, by their hashes. The app lays them over its own files, and everything else stays
its own. [live-updates.md](live-updates.md) has the form of the list, and how one is made. This is the half inside the app:
`GameVersions.swift` under `LIVE_ONLY`, with the rules in `LiveLimit.swift` and the public key in `LiveKey.swift`.

**What it refuses, as a whole, before it fetches anything:** a signature that is not ours; a list for another commit, edition, or
race version; a file the app does not have; a kind of file its build does not take; a guarded file (`never` in `LiveLimit.swift`); and more than 25 scripts and
style sheets. `tools/live-limit.cases.json` is one table of cases for the app and the publisher. The code for scripts is compiled
only into `FIXES`.

**Why no script can come from a list in `CONTENT`.** `BundleSchemeHandler` serves a path from what `open` resolved. `open` goes by
the shipped list of files, in which a signed list can change only the paths that `LiveLimit.allows`. A script keeps its shipped
hash, and `have` answers a shipped hash with the file inside the app. The type of an answer follows the path that was asked for, so
a picture is a picture whatever is in it. A list on the device is checked again, signature and all, each time it is opened.

**Only the newest list counts.** The app remembers the newest one it ever accepted for its commit (`newest`), and refuses anything
older, also after a restart. An empty list takes everything back: what waits is dropped, what runs is not started again, and the
next launch has the shipped copy. A list that is gone (404) takes nothing back.

The rest is the updater above: used at the next launch or after ten minutes away, never fetched during a race, resumed where a
download was cut, tried twice, and given up for the copy before it when it does not start. It differs in a few points:

- On a connection that costs, more than 1 MB waits.
- One that waits for the next launch is dropped as soon as a newer list is accepted, even before that one is complete.
- When the store brings a new version of the app, every live update of the old one is deleted. It was made for that copy only.
- The page is not told of an updater, so in Online it stays a store player with the race version it shipped with.
- A report from the app names the commit (`build`), which is what the server's source maps go by, and the live update that ran
  (`ran`). A visit has it in `context.hw.update.ran`.
- `i18n/live.json` is `{}` in every build. In an app, the page lays its lines over the language pack, English included. It drops a
  line whose placeholders differ or that holds a markup tag, and ignores a broken file.

**The key.** `LiveKey.swift` holds a throwaway key until the real one is made. A Release or Store build with `CONTENT` or `FIXES`
does not compile while it is there.

Tests: `LiveUpdateTests.swift`, once with `BK_GAME_UPDATES=CONTENT` and once with `FIXES` on the `xcodebuild test` line, and
`tools/i18n/check.mjs` for the lines.

### A change that leaves racing as it was

Tracks hold their scenery, and the lobby and the race setup are a file each, so much of what changes in these files changes
no race. Of 51 merges that touched them in two weeks of December 2026, 13 changed only what is drawn and 20 only the lobby
or the setup, and each one still made a new race version. `tools/race-same.json` keeps such a change out of it. For each file
it names the file's own hash and the hash it counts as, which is that of the file it replaces:

```json
{ "same": { "src/tracks/davos.js": ["8c24e701aa94", "4e48baf56728"] } }
```

The builder puts the second one into `race-files.js`, and into the line that the file records when it runs. A page that has
one file from before the deploy and one from after is then as good as either. A `null` in place of a hash stands for a file
that was not there. An entry holds for one exact file: edit the file again, and it counts as itself.

`node tools/race-same.mjs --same` writes the entries. Without an option it fails when the race version is not the one on
main and nobody has said why. Never use it for a change to the simulation, to what is sent during a race, or to a track's
road, its boxes, or anything solid beside it.

### Checking compatibility across releases

`race.txt` identifies the exact files. Clients still detect mixed caches and the server still rejects unknown versions.
For each archived game, `tools/keep-versions.mjs` checks the original fingerprint and writes `rules.txt` beside it.
This second fingerprint treats specific reviewed file revisions as equivalent. For example, 2363 and 2389 differ in
touch setup, lobby controls, and mesh construction, while the code deciding the race is unchanged. A new edit to any
of those files gets a new fingerprint by default. Missing metadata allows exact matches only.

When the newest builds differ, compare their generated `src/core/race-files.js` lists and review the source changes.
Only add exact revisions to `equivalent` for changes that preserve simulation, wire behavior during a race, and the
meaning of game content. Never exclude a file or directory wholesale. Run `node tools/version-check.mjs --apple`
with the affected pair and verify both can finish on their bundled files with identical results.

### The rules

1. **The list.** The branch `store-builds` names every store build in use: the store, the app's version, the commit it was
   built from, and the race version that commit has. [store-list.mjs](../../tools/store-list.mjs) reads it, together with
   `apps/store-versions.json` on `main`, which has the lines from before the branch. A deploy builds each one again from its commit, with that commit's own
   lockfile and builder, and publishes it under `/v/<race version>/`. Snaps are the exception: every deploy releases one, so
   a deploy finds their versions itself ([snap.md](snap.md#online-play-for-snap-players)).
2. **A kept version is the normal website's copy**, with the original names. Only the store app shows altered ones. The
   edition's checks prove that both have the same race version.
3. **The server follows the site.** It reads the kept versions from the same folder as `race.txt`, every two seconds. A kept
   folder counts only if its own `race.txt` agrees with its name.
4. **A room's version** is that of its store player. With none, it is the version the site serves now. With several, it is
   that of the one who came first. The server checks the rules, available tracks and racers, and private play support.
   At the start it records which versions can race together. That decision lasts through the finish, including reconnects.
5. **Nobody changes version unless a store player is in the room** (or the site was updated, as before). Moving happens
   between races. The room holds its timers for each one who is moving (`UpdateWaitSeconds`). Until the page has left, the
   move is called off as soon as it has no point any more: the store player has gone, or this player has left the room.
6. **Find a Race** keeps store players company and leaves everyone else alone where it can. The order is below.
7. **Going back is automatic.** When the last store player has left, the room moves back to the current version. Someone who
   leaves Online on a kept version is taken back to the current one, at the main menu.
8. **A kept version has the tracks and racers of its day.** The room offers only what its version has, so a track added since
   is not picked there.

**Where Find a Race leads**, best first. Skip rooms with no active connections. Among equals, prefer a room
where you can enter the next race over having to watch one in progress, then the closest rating.

| A mover, or anyone on the current version | A store player whose version is not the current one |
|---|---|
| 1. A store player waiting alone, who is not in the middle of a race | 1. A room on their version |
| 2. A room on the current version | 2. A current room still in its lobby, the one with the fewest people |
| 3. Any other room with a store player | 3. A current room with one person in it |
| 4. A new room | 4. A new room. The next person who looks for a race is sent there |

A store player therefore never interrupts a group that is already racing together, and never waits while somebody else is
looking. A store player on the current version is matched like anyone else.

### State table for kept versions

"Current" is the version the site serves now, and K is the store player's version, which the site keeps. "Told" and "moves"
are as above. Moving to K, a web page goes to `/v/K/`, and back to `/`. An app fetches what it lacks of K, and comes back with
no download. "Real apps" here: the App Store edition on an iPhone, left behind by a deploy, with the Android, iPad, Apple TV, and
Mac apps one after the other (simulators, 16 December 2026).

| # | Situation | What happens | Proof |
|---|---|---|---|
| K0 | Nobody in the room has a copy that cannot change | As before. No kept version is ever mentioned | `VersionTests`, `KeptVersionTests` |
| K1 | A store player goes Online on K | Straight in, with nothing to do or to see | `KeptVersionTests`, `version-check`, real apps |
| K2 | The same, but the site does not keep K, or its folder is damaged | "Update needed", as before. It is true by then: a newer app is in the store | `KeptVersionTests`, `version-check` |
| K3 | The store player's version is also the current one | One version for all, and nobody moves | `KeptVersionTests` |
| K4 | A store player makes a friends' room; a mover on the current version joins | The mover gets the seat at once, moves, and is back in it. The store player sees them as reconnecting meanwhile | `KeptVersionTests`, `version-check`, real apps |
| K5 | A mover is the host, in the lobby or picking a track; a store player joins | The room changes to K. Everyone else is told and moves. The host keeps the room, the racer, and the host's seat | `KeptVersionTests`, `version-check` |
| K6 | A store player joins while a race is on | The race ends as it began. The store player waits and is told a race is on. At the results the others see them for five seconds, move, and are back at the same results. Someone who leaves the room before that stays on the current version | `KeptVersionTests`, `version-check` |
| K7 | The same in the middle of a cup | As K6. The cup's points, places, and next track are kept | `KeptVersionTests` |
| K8 | A mover joins while a race on K is on | Moves at once and watches the rest of that race | `KeptVersionTests` |
| K9 | The store player leaves between races | The room goes back to the current version: the others are told and move | `KeptVersionTests`, `version-check`, real apps |
| K10 | The store player leaves, or drops, during a race | Nobody is told before it ends. After a drop, a room that runs K already stays on it while their seat is held (`SeatHoldSeconds`, or `FriendsSeatHoldMinutes` in a friends' room). One that does not moves only once they are back | `KeptVersionTests` |
| K11 | A second store player on K or a compatible build joins | One room, each keeps its files | `KeptVersionTests`, `version-check --apple` |
| K12 | A second store player with different race rules joins by code or link | Not let in: "That room is on a different version of the game." on the join screen, with Back | `KeptVersionTests`, `version-check` |
| K13 | An app or page that can only move to the current version | In a room on K: not let in, as K12. When it is there first: the store player is not let in. Find a Race never brings the two together | `KeptVersionTests` |
| K14 | Find a Race, every combination | The two lists above | `KeptVersionTests`, `version-check`, real apps |
| K15 | The store player waits alone in public and a mover is sent there | The seat is taken at once, so the race waits for the mover, and the next person is not sent there as well | `KeptVersionTests` |
| K16 | Deploy while a room runs on K | Nothing. Its people stay on K, and the race goes on. New ones move from the new current version to K | `KeptVersionTests` |
| K17 | Deploy while a store player on the then current version is in a room | That version is on the list already, so the room stays on it and nobody moves | `KeptVersionTests` |
| K18 | Deploy that takes K off the list, with people on it | As for any deploy: told after the race. The others move to the current version, and the store player sees "Update needed" | `KeptVersionTests` |
| K19 | Rollback | Kept versions are the ones on `main`'s list, whichever commit is deployed, so they stay. That holds for a commit that is still on the host too: its release gets the `v/` of the new upload | the list: tried on a clone, with an older commit and the list on `main`. The installer: its own functions on scratch folders, with a rollback, a repeat, and a changed list |
| K20 | Server restart | As 1e. Rooms are gone. Pages on K say so at their hub, and find, create, or join from there as usual | `version-check --apple` (retained Store build returns to the hub and creates another room) |
| K21 | An old open tab whose version happens to be K | It is let in, and can race a store player without moving. It moves to the current version when it asks for anything that needs it | `KeptVersionTests` |
| K22 | An old tab on neither version opens a link to a room on K | Told K at once, so it moves once and not twice | `KeptVersionTests` |
| K23 | The kept folder is missing, a file in it is, or the connection stops | Noticed before the page leaves: it asks for every startup file first. From Find a Race, the player gets a current room instead and is not sent to a kept version again in this visit. From a friend's room, "Couldn’t update the game", with Try again and Back | `version-check`, unit tests, real apps |
| K24 | The kept version opens but does not start | The current version loads instead, and then it is as K23: strangers get a current room, and for a friend’s room it says so, with Try again. It is tried once, however it fails (broken code, a hang, or a lost process), and again only when the player asks | `version-check`, also with a stand-in for an app; unit tests; real apps for broken code |
| K25 | An old address of a kept version that is gone | Leads to the current version | `version-check` |
| K26 | A page reloads while on K | Back into the same room on K, with no tap. An app that starts over there (a crash, or closed and opened again) is on its usual version, at the title | `version-check`, unit tests, real apps |
| K27 | A mover drops while moving, or never comes | The room waits `UpdateWaitSeconds` for them, once, then goes on. The seat stays for `SeatHoldSeconds`, or `FriendsSeatHoldMinutes` in a friends' room | `KeptVersionTests` |
| K28 | The store player leaves while the others read the results, or while a mover still fetches K | The move is called off with no page load: they stay in the room, on the version they have. A mover whose page has left already arrives, is told, and goes back | `KeptVersionTests`, `version-check` |
| K29 | The mover reloads into the current version during a race on K | Told K, moves, and drives their kart again if the race is still on | `KeptVersionTests` |
| K30 | Leave Online on K | The current version loads, at its main menu | `version-check`, real apps |
| K31 | Several players on one device | One connection and one copy. Nothing to do | none needed |

### What a move costs

Measured on 16 December 2026 in Chrome at 1.5 Mbit/s with 100 ms of delay, through the site's own nginx rules, from pressing
Join to being back in the room. The two versions differed in one race file and one screen.

| On the device already | To the kept version | Back to the current one |
|---|---|---|
| Nothing | 14.6 to 16.0 s, 2.2 to 2.6 MB | 11.2 to 13.3 s, 1.7 to 2.1 MB |
| The current version, in the browser's cache only | 13.1 to 14.0 s, 1.9 to 2.2 MB | 2.4 s, 32 KB |
| The current version, kept by the service worker (anyone who has played before) | 2.7 s, 71 KB | 2.5 s, 32 KB |

Real versions lie further apart. Comparing the last month of `main`: of the 976 KB of code that a page starts with, 574 KB was
different after a week and 704 KB after four. That adds three to four seconds to the 2.7 (worked out, not measured). Every case
stays inside the 30 seconds that a room waits. Meanwhile the player sees "Updating the game" with how far it
is; after a race, once the results have been up for five seconds.

### On the web page

- A browser says `move: "any"` in its `hello`, and a copy in an app without updates `move: "none"` (`canMove` in
  `src/core/server.js`). An app that updates says `"any"` if its shell has the capability `updates.kept`. Every app
  built since has it. Older ones say `"site"`.
- Before it leaves for `/v/K/`, the page asks for every file that version starts with (`fetchKept`), behind the usual
  "Updating the game". It then opens `/v/K/?go=online&room=CODE`.
- Over there it is an ordinary copy of the game, with the same save and the same player. Its address keeps the way back into
  the room. Links it shares name the site's own address, installing it installs the game itself, and it has no service
  worker of its own.
- The site's service worker serves it. A file that the device already holds, going by the hash in the kept version's
  `bundle.json`, is not fetched again.
- It works from `/play`, where the game lives, and from `/`, which opens the game for a link such as `/?room=CODE`.

### The list and the deploy

`store-versions.json` on the branch `store-builds`, one line for each store build that people may still have:

```json
[
  {"store":"appstore","version":"1.0","commit":"<40 digits>","race":"<14 digits>","at":<when the line was made>}
]
```

A TestFlight line counts for 14 days, and the newest one for as long as it is the newest. A store's line counts until a newer
version has been on sale for half a year. `node tools/store-list.mjs` prints the ones that count today.

For TestFlight, [the uploader](../native-apps.md#before-sending-a-build-to-testflight) puts one line on the list for both Apple
platforms before uploading, straight on GitHub. The race has to be live by then: the one the site runs, or one it keeps.

The [store job](../../ops/stores/README.md) adds a line for each version it sends to App Review. By hand:
`node tools/keep-versions.mjs --add appstore 1.0 <commit>`, which writes to GitHub at once. Do it **before** the build goes to
the store. The iPhone and iPad app is `appstore` and the Mac app `macappstore`: two lines, also for the same version. Prefer one
commit for all stores. The commit has to be on GitHub, on `main` or under a tag, because the deploy builds it again. When a line
no longer counts, its players are told to update.

A deploy, by hand or from CI, runs `node tools/keep-versions.mjs <site folder>` after it has built the site. CI keeps the finished builds from one deploy to the next (`BK_KEPT_CACHE`), checks every file against its hash, and builds only what is new or damaged:

- It builds every commit on the list from nothing but that commit, and stops the deploy if one no longer comes out with the
  race version the list names.
- It puts the files that version's `bundle.json` names into `v/<race version>/`. Files that the site has too are hard links,
  on the way up (`rsync -H`) and on the host. So the folder is part of the release: it goes live, is replaced, and is
  rolled back with it.
- The list is the branch, the file at the commit being deployed, and the one on `origin/main` together, so deploying an
  older commit forgets no store build. A deploy stops when the branch cannot be read.
- The host keeps six releases and uses one again when its commit is deployed again. The installer then replaces that
  release's `v/` with the uploaded one. **The installer on the host has to know this before the first line goes on the
  list:** run `ops/site-deploy/setup.sh` once. The older one drops the uploaded `v/` without a word.
- After the list it does the same for the [Snaps that people have](snap.md#online-play-for-snap-players). One of those that
  cannot be kept is a warning on the run and does not stop the deploy. A line taken off the list counts as one of them until
  enough newer Snaps have replaced it.

**The server must go on speaking to every version on the list** (a deploy stops when its protocol number is refused), and the site must go on answering its requests. Until a
version is off the list, the wire protocol, `/api`, and `/healthz` may only gain things. So may `/ws/pad` and the messages
between a screen and its phones (`src/pad/screen.js`, `src/pad/phone.js`): a screen on a kept version runs the code of its day,
and the phones that join it open the site's current `/pad/`.

### Keeping an Apple submission playable through review

1. Record the selected build number, marketing version, source commit, and race hash from the actual archive for **each** Apple platform. Use the same game commit for the Mac and iOS. A TestFlight upload can be newer than the version selected in App Store Connect. Keep the selection registered for the entire review, including a delayed or manual release.
2. From the release commit on GitHub, register both entries with `node tools/keep-versions.mjs --add appstore <marketing-version> <commit>` and `node tools/keep-versions.mjs --add macappstore <marketing-version> <commit>`. Use the shared machine slot for each build. Run `node apps/apple/scripts/check-release.mjs` in a full checkout with the App Store Connect key to compare both actual selections with the list. Check that production has the race **before submitting**.
3. Run `node tools/version-check.mjs --apple` from the committed candidate. It rebuilds the registered Apple edition and matching browser files with their original tools. The newer site and server run locally with temporary Postgres data. Test both hosting directions, engine class and track selection in the shipped interface, reload, a website swap during a race, server restart, starting a fresh room, and WebKit. Use an unused port in 5200–5399 with `BK_PORT` for parallel runs. The full local `npm test` now includes both this check and the ordinary version check. The latter covers matchmaking, interrupted downloads, incompatible fixed builds, and stale tabs.
4. While a release is under review, ship website changes normally. Each publishing build also exercises phone controllers against the registered games in both directions. Keep old protocol fields, message meanings, route shapes, room links, controller frame layouts, allowed app origins, and the IDs for supported tracks and racers. New clients must tolerate old replies and old clients must still be able to finish a race. If a mandatory server change requires a new protocol, keep the previous handler for every listed build. Rerun the Apple test and server tests for changes to networking, item messages, votes, cups, published files, or routing. Verify spectator handoff only for archives advertising `watchLinks`. Older archives cannot accept that link.
5. Both deploy paths run `node tools/check-live-versions.mjs <uploaded-site>`. It checks the public Apple origin, current race, accepted protocol range, every retained race, manifests, and hashes of key startup and networking files. Run the same command without the argument to check production against the current registry independently. A failure here occurs **after** activation. Fix the upload or roll back via the ordinary deploy path with up-to-date `origin/main`, keeping the registry, then repeat the check. A healthy server alone does not establish joinability.
6. Test the installed build with a current phone browser after changing the selected release. Host in each direction, join by link and by code, race, disconnect, return, and start another race. Pair a phone controller, then test a cold start without network access. Check live problems, release versions, and WebSocket failures while Apple reviews the game.

Prefer a site-only rollback if the server is healthy. That path uses `--live-server` to compare the website and the registered clients with the protocol range of the service that will stay running. A full rollback must preserve every feature used by the submitted clients. For instance, a server from before `624a5e01` does not implement the shared room visibility setting and can ignore Invited only on a newer client even though both speak protocol 1.

A website-only change can leave active rooms intact. A server restart closes rooms held in memory. Avoid restarting during an active review session or race when possible, and check that the old app can open a new room after a restart. Two immutable apps with different race hashes cannot play each other. The browser can load a retained race. The Apple Store app stays on its bundled code.
