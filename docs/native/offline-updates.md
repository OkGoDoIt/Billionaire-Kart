# Offline play, game updates, and one version per online race

Design of record from 15 December 2026. It replaces "live code online" (architecture sections 1, 5.1, 5.2, 5.7, and the
`live` and `liveLink` capabilities) for every app. The wire side is in [online-protocol.md](../online-protocol.md).

The owner asked for two things:

1. An installed app plays everything but online races with no connection, from the first launch on. Updates arrive by
   themselves and still work offline.
2. Everyone in an online race runs the same version of the race code.

## The rules in one page

- **An app always runs the game from the device.** It never loads the website as a page. Only `/api`, `/healthz`, and
  `/ws` go to the server.
- **The site is the source.** Every build of the site publishes `bundle.json`: the commit, its time, the race version, and
  the SHA-256 and size of every game file. The copy inside an app carries the same file for itself.
- **An update is the files that changed.** The app reads the site's `bundle.json`, downloads the files whose hashes it
  does not hold, checks each one, and only then names the new version in its state file. That one write is the switch.
- **A downloaded version must boot.** If it does not reach the title, the app loads the last version that booted, or else
  the copy it shipped with. Only a version whose code fails is ruled out for good; anything else gets another try.
- **The race version decides who can race together.** It is a fingerprint of the code that decides a race, so a change to
  a menu, a picture, or a sound does not touch it. The server compares it for equality with what the site serves now.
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
                      "bad":[sha],"later":{"sha","at"}|null}
game/<sha>.json      that version's bundle.json
game/f/<sha256>      one downloaded file, named by its hash
```

A request for a path looks it up in the version's `bundle.json`, then opens the shipped file with that hash or
`f/<hash>`. No path from the network ever becomes a path on disk. The save is not in this folder, and the origin never
changes, so every version reads and writes the same save.

**Which version loads** (`pick`): `next` if it is complete and has been tried fewer than twice; else `good` if it is
complete; else the shipped copy. A download older than the shipped copy counts only when it was `asked` for (below).
When the app itself has been updated, `asked` is cleared first, so a newer shipped copy wins.

**When it changes:** at launch; when the app comes back after ten minutes or more away and is on the title or the main
menu; and when the page asks, which it does only on the way into Online.

**When it checks:** three seconds after the title is up, on a return to the front, when the network comes back, and on
leaving a race, at most every ten minutes (one minute after a failure). Never during a race: entering one stops a
download where it is, and files already fetched are kept.

**What it takes by itself:** a version newer than the one running, or any different one when the running version was
itself a download (the site was rolled back). On a metered connection it leaves more than 10 MB for later.

**What Online takes:** exactly what the site serves, older or newer (`asked`). Code comes first. A picture or sound that
only changed may lag: the old one stands in, and the rest is fetched later. Code and new files never lag.

**When one file fails,** the whole download ends before it is reported. A download may be silent for 30 seconds, and a file
may take ten minutes.

**Limits:** HTTPS to the game's own origin, no redirects, SHA-256 on every file, `bundle.json` at most 2 MB, 5,000 files,
20 MB a file, 300 MB in all. An answer that is not our `bundle.json`, such as a Wi-Fi sign-in page, is a failed check.

**Did it boot?** For a downloaded version the app expects `app.boot` within 10 seconds and `app.ready` within 60. At
`app.bootFailed`, a renderer crash before `app.ready`, or either limit, the one before it loads. The shipped copy has no
clock: nothing is left to fall back to.

**What becomes of a version that did not boot** depends on why:

- *Its code failed* (`app.bootFailed` with reason `module`), it has never booted here, and its files are intact: `bad`.
  That commit is never taken again.
- *A downloaded file is damaged.* The app hashes the version's downloaded files whenever one does not boot, and removes
  those that do not match. The next check fetches them, and nothing is held against the version. A damaged picture or
  sound in a version that boots is not noticed.
- *Anything else* (a slow start, a lost process, or a version that has booted before): it is not loaded again until the
  next launch. Two in a row, and it is left alone for a day (`later`). A launch that ends before the title counts as one.
  Going Online, and Try again there, take it at once in every case.

**While nobody can see the game** nothing counts. Leaving a phone or TV app, minimizing or covering the desktop window, or
sleep stops the clock, and it starts over on return. Closing the app from there is not a failed launch. A web process the
system takes back meanwhile is started again with the same version on return. On Android the same goes for one it takes
back in front of the player (`didCrash()` is false), within the crash limit.

**Crashes after the title** reload the page three times a minute, then load the shipped copy once, then stop. Returning to
the app, or `update.use`, starts that count over.

**Changing version in a running app** also empties the web view's caches (never its storage). WebKit hands a new page the
scripts that the page before it had preloaded, whatever their headers say. Found on the Apple TV Simulator: one broken
version made the good one, and then the shipped copy, fail after it. A web page in Safari has the same trouble and cannot
empty its caches, so it asks for every script again just before it reloads (`freshFiles` in `src/core/server.js`).

**Off switch, per build:** `BK_GAME_UPDATES=NO` for the iPhone, iPad, and Apple TV apps, where the updater is then not
compiled at all; `-PbkGameUpdates=false` on Android; and `BK_GAME_UPDATES=0` when packaging the desktop app. Off means the
app runs its shipped copy only, deletes any download, and does not announce `updates`.

## Bridge

Added (contract still version 1): capability `updates`; request `update.get {}`, answered `{result}` with `ready`,
`current`, `failed`, or `store` (only a new app from the store can help); event `update.progress {done, total}` in
bytes; notice `update.use {url?}`, which loads the version that is ready, with `url` as its launch link; and the optional
field `BKShell.player`, the `bk_player` cookie an earlier build of the app was given, so its player keeps their rating.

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
| 4a | Rollback | Equality, not order: everyone moves to what the site serves | unit tests |
| 4b | Store build newer than the site | Offline it stays on its own copy. Online takes the site's version | unit tests, real apps |
| 5a | Slow or dropping connection | Real progress. Each file is tried three times. A later try keeps what arrived | unit tests, real apps |
| 5b | Wi-Fi sign-in page, full disk, app sent to the back | A failed check, the same as 7a. Nothing half written is ever used | unit tests |
| 6a | Room link, cold start, old copy | Title, tap, update with progress, then straight into the room | real apps |
| 6b | The room closed meanwhile | "No room has that code." on the join screen, as for any closed room | existing screen |
| 7a | The update fails | "Couldn’t update the game", with Try again and Back. Everything offline is unaffected | real apps |
| 7b | The update's code does not run | The last good version loads, and that commit is never taken again. Online shows 7a until the next deploy | unit tests, real apps |
| 7d | The update is slow to start, loses its process, or has a damaged file | The last good version loads. The update is tried again later, and at once when the player goes Online | unit tests, real apps |
| 7c | A page that has just moved is told again | It does not move a second time by itself. It shows 7a | `version-check` |
| 8a | An old open tab, or a copy from the service worker | Told, then a reload. The worker is network-first, so the reload is current. A tab that the new online module does not even load into reloads the same way | `version-check` |
| 8b | Pages from before this change send no version | Told. They already answer `old` with a reload, after which they are current. They land on the title. One that opens Online only after the deploy gets today's online module, reports `mixed`, and moves as in 8a | `VersionTests`, `version-check` |
| 9 | A build with updates off | Offline unaffected. Online says "Update needed" once the site's race version moves on. See below | `platform-check`, symbol check in the report |
| 10a | The version changes again between races | 1a to 1c again. Each race records the version it began with | `VersionTests` |
| 10b | Several players on one device | One connection and one copy of the game, so one version. Nothing to do | none needed |

## A build that may not update itself

The first App Store version may ship without automatic updates, as an edition of its own with other names and fewer
tracks. The build setting leaves the updater out of the iPhone and iPad app altogether: no downloading, no hashing, no state file, and
no `updates` capability in the binary. The app then runs the copy it shipped with, and everything offline is
unaffected.

Online is another matter. About 80% of deploys change race code, so such a build falls behind the site within a day, and
the owner's rule is that everyone in a race runs the same version. What is built today is the safe default: the server
turns the old version away, and the app says "Update needed". The options:

1. **Say so, and stop there** (built). Honest, but a dead end for days at a time.
2. **Release in step.** Hold race changes on the site until the store build is out. No code, but every track and balance
   fix waits for store review.
3. **Let only equal versions meet.** Rooms take the version of whoever opens them, and nobody changes version. Small,
   but a store player could race only other store players and CPUs.
4. **Rooms that run the store version** (recommended, not built). The site keeps the race files of the version the
   current store build carries. A room with a store player runs on that version, and everyone who can change version
   loads it first. All other rooms use the current version.

Loading the website for Online inside a store build is not an option on Apple platforms: it would show content Apple
has never reviewed.

### Option 4 in detail

It holds, with one condition: **an edition must not differ in the files that decide a race.** If the store edition changed
`src/content/racers.js` or left out track modules, its race version would never match any site version. Every browser that
joined a store player would then have to load the edition itself, altered names included. So what makes an edition
different (names, pictures, which tracks and racers are listed) has to live in files outside the race version, for
example an `edition.js` that the lists are filtered through. Then a store build and the site at the same commit have the
same race version.

- **On the site.** A deploy also publishes each kept version under `/v/<race version>/`: that version's complete copy with
  its own `bundle.json`. Files that did not change are hard links, so a kept version costs a few megabytes on disk. The
  owner, or the release script, names the versions to keep. A short list in `/admin` fits, because a version must stay as
  long as its store build is in use.
- **A browser** told `{t:"old", race, at:"/v/<race>/"}` opens that folder with `?go=online&room=CODE`, plays, and returns to
  `/` when it leaves Online. The origin is the same, so the save, the player, and the service worker carry on. It
  costs one page load, about 1.6 MB when nothing is cached and far less when most files are unchanged.
- **An updating app** does what it does for a rollback (`asked`), with the folder's `bundle.json`. Most files are on the
  device already. It goes back to the current version through its normal check.
- **In a friends' room** the room takes the store version when a store player joins, between races only, with the
  same wait as for a deploy. It goes back when the last store player has left.
- **In public matchmaking** a store player is placed first in an open room that already runs their version. Otherwise they
  open one. Others are sent to a waiting store player only when no current room has company, so most players never
  change version, and a store player is not left alone while anyone is looking for a race.
- **How many versions.** The one in the store and the one before it, because people update over days. Beyond that the
  answer is "Update needed", which by then is true and can be acted on.
- **Two store versions in one room** cannot be solved by loading files, because neither device can change. The second
  player is told that the room runs another version.
- **Racers and tracks the edition lacks.** The store build names what it has in its `hello`. The room offers only what every
  member has: tracks on the ballot, racers in the picker, and CPU racers. A racer whose name differs is the same
  id on the wire, so each device shows its own name for it.

**What it needs from today's design, and has:** the server compares versions in one place per room (`Room.Present`) and
already pins a race to the version it began on. `{t:"old"}` already names the version to move to. The apps already take
any version the site names, older ones included, and files are found by content. **Rough size:** about a third of this
change. The server part is the largest (a version per room, matchmaking, and the shared content lists, perhaps 200 lines
and their tests). The site builder, the deploy scripts, the page, and each app's updater need a few dozen lines each.
Splitting the edition's content out of the race files comes first, and it belongs to the edition work.
