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
- **A downloaded version must boot.** If it does not reach the title, the app drops it, never takes that commit again,
  and loads the last version that booted, or else the copy it shipped with.
- **The race version decides who can race together.** It is a fingerprint of the code that decides a race, so a change to
  a menu, a picture, or a sound does not touch it. The server compares it for equality with what the site serves now.
- **A room changes version only between races.** Members on the old version are told, update, and come back to their
  seats. The room waits for them for a short while.

## Why updating first, and not streaming the website

Measured on `main`, 80 merges over 31 days: 73 changed game files. The files to download, compressed as the site sends
them, were 46 KB at the median, 224 KB at the 90th percentile, and 2.1 MB at most. Loading the website as a page costs
about 1.4 MB of code before any art. An update is smaller in almost every case, and what it fetches then works offline.
So no app streams the game, and the live-page switching is gone.

## The race version

`tools/build-site.mjs` starts from the files that run a race (`RACE_ROOTS`) and follows their real imports. That takes in
the tracks, physics, items, AI, kart stats, cups, netcode, the scenery modules that track files import, and three.js.
`src/game/session.js` and `src/ui/online.js` are added by name, because they set a race up. The build stops if a file in
`src/race/`, `src/track/`, `src/tracks/`, or `src/net/` is not covered.

Each of those files is published with one extra last line, which records the hash of its own content when it runs:

```js
;(globalThis.BKR??={})["src/race/kart.js"]="1a2b3c4d5e6f";
```

`raceVersion()` in `src/core/version.js` hashes what was recorded. So the version a page reports is the version of the
code in its memory. A page that loaded half its files before a deploy and half after, or got an old file from a cache,
reports a version that no site ever published, and the server turns it away. Files served straight from the repository
have no such line. Their version is empty, and a development server without `race.txt` accepts it.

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
game/state.json      {"v":1,"shipped":sha,"next":{"sha","tries","asked"}|null,"good":{"sha","asked"}|null,"bad":[sha]}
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

**Limits:** HTTPS to the game's own origin, no redirects, SHA-256 on every file, `bundle.json` at most 2 MB, 5,000 files,
20 MB a file, 300 MB in all. An answer that is not our `bundle.json`, such as a Wi-Fi sign-in page, is a failed check.

**Did it boot?** For a downloaded version the app expects `app.boot` within 10 seconds and `app.ready` within 60.
`app.bootFailed`, a renderer crash before `app.ready`, or either limit drops the version and loads the one before it.
Leaving the app stops the clock. The shipped copy has no clock: nothing is left to fall back to.

**Off switch, per build:** `BKGameUpdates` in the iOS and tvOS `Info.plist` (build setting `BK_GAME_UPDATES`),
`-PbkGameUpdates=false` on Android, and `BK_GAME_UPDATES=0` when packaging the desktop app. Off means the app runs its
shipped copy only and deletes any download.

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
| 1c | Deploy while results show, or just after 1b | Members are told, see the results for a few seconds, and move. They come back to the same results | `version-check` |
| 1d | Reconnecting mid-race after a deploy | Same version as the race: the kart comes back. Any other version: the stand-in keeps driving, and the player watches until the next race | `VersionTests` |
| 1e | The deploy also restarts the server | As before this change: races get `ShutdownDrainSeconds`, then rooms close with one line | `ShutdownTests` |
| 2a | A friend joins with an older or newer copy | Told before they take a seat; they move, then join | `VersionTests`, `version-check` |
| 2b | The host is the one with the old copy | Same. The host keeps the room and the host's seat while moving | `VersionTests` |
| 3a | Site and server go live apart, or the site alone | The server follows the site's own file, so there is one answer | `VersionTests` |
| 3b | A page or an app catches a deploy half way | Web: the fingerprint matches nothing, and the page moves. App: a hash differs, the check fails, and the files already right are kept | unit tests, `version-check` |
| 4a | Rollback | Equality, not order: everyone moves to what the site serves | unit tests |
| 4b | Store build newer than the site | Offline it stays on its own copy. Online takes the site's version | unit tests |
| 5a | Slow or dropping connection | Real progress. Each file is tried three times. A later try keeps what arrived | unit tests, real apps |
| 5b | Wi-Fi sign-in page, full disk, app sent to the back | A failed check, the same as 7a. Nothing half written is ever used | unit tests |
| 6a | Room link, cold start, old copy | Title, tap, update with progress, then straight into the room | real apps |
| 6b | The room closed meanwhile | "No room has that code." on the join screen, as for any closed room | existing screen |
| 7a | The update fails | "Couldn’t update the game", with Try again and Back. Everything offline is unaffected | real apps |
| 7b | The update will not boot | The last good version loads, and that commit is never taken again. Online shows 7a until the next deploy | unit tests, real apps |
| 7c | A page that has just moved is told again | It does not move a second time by itself. It shows 7a | `version-check` |
| 8a | An old open tab, or a copy from the service worker | Told, then a reload. The worker is network-first, so the reload is current | `version-check` |
| 8b | Pages from before this change send no version | Told. They already answer `old` with a reload, after which they are current. They land on the title | `VersionTests` |
| 9 | A build with updates off | Offline unaffected. Online says "Update needed" once the site's race version moves on. See below | unit tests |
| 10a | The version changes again between races | 1a to 1c again. Each race records the version it began with | `VersionTests` |
| 10b | Several players on one device | One connection and one copy of the game, so one version. Nothing to do | none needed |

## A build that may not update itself

If a store forbids downloaded game code, a change to race code on the site locks that build out of online races until its
next release. About 80% of deploys change race code, so this would happen within a day. The options:

1. **Release in step.** Hold race changes on the site until the store build is out. No new code, but it ties every track
   and balance fix to store review.
2. **Keep old versions alive.** Let the server host rooms for older versions. That splits matchmaking, which the owner's
   "one pool" rules out, and it leaves those players mostly racing CPUs.
3. **Stream Online from the website.** The app loads the site for Online only. Everyone stays in one pool, but the app
   still runs downloaded code, so a rule that forbids updates may forbid this too.
4. **Tell the player to get the new app.** Honest, but a dead end for days at a time.

Recommended: keep updates on wherever the store allows them. If one does not, use option 3 in that build alone, and only
after checking that the same rule allows it. Until then option 4 is what is built, because it is the safe default and
needs nothing from the store.
