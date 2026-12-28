# Analytics

The game keeps its own analytics: no outside service, no cookies of its own, nothing loaded from anywhere else. The game records what happens and posts it to the game's server, which stores it in Postgres. The [admin](#the-admin) (`/admin`) reads it. [Problem reports](problems.md) keep the full stack and trail separately.

It is best effort on purpose. The game never waits on it and never fails because of it; an event that cannot be sent is kept in the browser and sent on a later visit; a batch that arrives twice is stored once.

## The pieces

| Piece | Where | What it does |
|---|---|---|
| The tracker | `src/core/tally.js` | `track(name, details)` queues an event; `context({...})` adds to what is known about the visit. Sends boot and problem events promptly, otherwise a batch every 10 seconds while there is something to send, once a minute otherwise (so the server knows the game is still open), and when the page is hidden. |
| The race's part | `src/game/race-tally.js` | Turns one race into `race_start`, `race_progress`, `lap`, and `race_end`. |
| The TV's part | `src/game/tv-tally.js` | Turns what an app says of a TV into `tv_found`, `tv_on`, `tv_fail`, `tv_off`, `tv_idle`, and `tv_drops`. See **Playing on a TV**. |
| The endpoint | `server/.../Web/Tally.cs` | `POST /api/tally`. Checks sizes and names, places each event in time, stores it. |
| The tables | `analytics_visits`, `analytics_events` | One row per visit, one row per event. |
| The tables | `analytics_races` (a view) | One row per race: what its start said and how its end says it went. |
| The tables | `analytics_people` (a view) | One row per person: how they first arrived and how much they have played since. |
| The tables | `analytics_zones` | Which country each time zone is in. |
| The functions | `analytics_referrer`, `analytics_channel`, `analytics_source`, `analytics_back` | What sent a visit and how it arrived, worked out in the database. |
| The tables | `room_stays`, `link_views`, `known_people`, `person_links` | Who was in a room and when, and the name they typed there; each time a shared result's link was asked for; the admin's own names for people. See **Who told whom**. |
| The admin | `server/.../Desk`, `wwwroot/admin` | Everything that is shown and can be done. See [The admin](#the-admin). |

The file and the address say "tally" because content blockers drop requests whose address says "analytics".

Tracking runs on the live site, the local development server, and in a native app with a configured server (`hasServer` in `src/core/server.js`). A plain file server on its own has no tracker.

### Offline play in the apps

The app writes events to its web view’s local storage as they happen, including race results and problem reports. It saves the visit again when the app pauses. Each chunk holds up to 100 events so a new lap only rewrites a small part of a long session. The queue shares a budget of one million serialized characters across visits. When it fills, the oldest chunks go first to leave space for game saves. If storage is unavailable, pending events stay in memory while the game is open.

The game retries on launch, on return to the foreground, and when a connection returns or changes. If a signal never arrives, it retries after 20 seconds, then 40, doubling up to five minutes. A failed connection, rate limit, or server outage leaves the events queued. The server answers with 204 when it accepts a batch. A login page returning 200 cannot acknowledge it. Invalid batches (400, 413, or 422) are discarded.

Replay keeps the original visit, event numbers, and times. The server places each event by its age at upload (up to 30 days), ignores duplicate visit and sequence pairs, and counts an earlier visit as last seen at its last event. Turning off statistics or successfully deleting online data clears the queue.

### From arrival to racing

**Growth → First page** says where people began, and [the road](#the-admin) how far they got. A visit has one beginning: a page of the website, a link, or the game itself (`Entrance.FirstStop`).

`src/site/visits.js` records the front page, track directory, individual guides, KartBench, the quiz, driver’s licenses, How to play, the TV guide, and the download guides. The first page goes into `context.first_page`. The first game link goes into `context.entry`. They answer different questions. Each subsequent page, including returning via Back, and each game link has its own event. A second page and a game link are independent actions before opening the game. Neither is required to race.

The tracker hands off the visit and its event numbers through this tab’s `bk-visit` for half an hour. A reload, a separate tab, and a new external arrival start separate visits. If a same-tab tap outruns the analytics import, the next matching destination can recover the page and press once. Script blocking, closed storage, or a missing referrer can leave a gap. A website-only visit has `opened` false and does not count towards game time, races, or returning players.

A room or result QR link requires a match to the sender’s recorded QR code of that kind. It identifies how a link was issued. Someone may have copied it instead of using a camera. Other room and result links keep their general labels. Web redirects and preview requests do not create separate website steps. A launch link can establish an app’s first destination. Opening a link in a running game leaves the first destination intact. Older visits use the earliest recorded page or a known launch type where available, otherwise unknown.

### Guides on the website

The TV guide and the download guides are pages like the others (`page` with `tvguide` or `download`), and say which of their choices were opened (`chose` in `src/site/visits.js`). Somebody with the page and no `guide_choice` read it and opened nothing. Before 22 December 2026 these pages recorded nothing.

| Guide | `choice` | `step` |
|---|---|---|
| `tv` | `wireless`, `cable` | The device whose instructions are showing, including the one selected by default: `ios`, `android`, `mac`, `chrome` (wireless), `computer` (cable) |
| `tv` | `app-controller`, `phone-controller`, `friends`, `gamepads` | |
| `linux` | `snap`, `web` | |
| `linux` | `deb`, `folder` | The file downloaded: `x64`, `arm64` |
| `windows` | `direct` (the installer), `web` (the web app) | For `direct`, the file downloaded: `universal`, `x64`, `arm64` |
| `android` | `primary` (the APK) | `apkFile` (downloaded), `permission` and `install` (the part of the guide reached), or the message the reader said they see: `settings`, `manual` (cannot find the switch), `consent`, `blocked` (Samsung’s Auto Blocker), `scan`, `send`, `identity`, `harmful`, `managed` |
| `ios` | `primary` (TestFlight), `webApp` (Add to Home Screen) | |
| `mac` | `direct` (the disk image), `apple` (TestFlight), `webapp` | For `direct`, `download` (downloaded) |
| `steam` | `webapp`, `linux` | For `linux`, `download` (downloaded) |

One choice can send several events with different steps. Count people or visits for each choice, not events. The admin shows them in the steps of a visit; anything more is a [question for Postgres](#asking-your-own-questions).

## What a visit records

A visit is one stretch of browsing and play, or a return to a game left open after 30 minutes or more off screen between races (the usual rule for a session; such a visit's `landing` is `resume`, and so is that of a page that reloaded itself for a new version). A browser or app keeps a random **visitor** id in its own storage. Several visitors can belong to one person (see **Who is one person**). When the browser has an online player's cookie, the visit also carries that player's id.

Columns on `analytics_visits`: `started_at`, `last_seen_at`, `active_seconds` (time on screen), `events` (how many were stored), `automated` (a test browser or crawler; left out of the admin's figures), `standalone` (the installed game), `build` (the commit, live site only), `platform` (`ios`, `android`, `desktop`), `browser`, `device` (`phone`, `tablet`, `desktop`), `language`, `landing` (`home`, `room`, `challenge`, `track-page`), `referrer`, `referrer_host`, `utm_source`, `utm_medium`, `utm_campaign`, `user_agent`, and `context`.

`context` is everything the game said about the visit, as JSON: the above plus `nth` (this browser's visit number), `first` (when this browser first came), `screen`, `view`, `dpr`, `touch`, `cores`, `mem`, `net`, `tz`, `tzo` (minutes ahead of UTC), `gpu`, `quality`, `quality_setting`, `music`, `sfx`, `cached` (the game's files came from the device), `share` and `room` (the shared result or room whose link brought the visit), `code` (this device's own link code) and `via` (the code in the link that brought the visit), `tv` (true once the game has been on a TV in this visit), and `progress` (`races`, `wins`, `trophies`, `bests` from the save).

Five columns say what it was played on (`Analytics/Devices.cs` and `Analytics/Cities.cs`), best effort:

| Column | What | From |
|---|---|---|
| `model` | "Samsung Galaxy S25 Ultra", "iPhone 16 Pro, 17, 17 Pro, or 18 Pro", "Windows PC" | The app's hardware id; else the model Chrome and its relatives give a page that asks; else the user agent (Firefox and others on Android). Safari never names an iPhone or iPad, so there it is every model with that screen. Display Zoom makes an iPhone look like a smaller one. |
| `system` | "iOS 27.1", "Android 16", "Windows 11" | The app; else Chrome's answer; else the user agent. Safari on a Mac and Firefox give no version worth keeping. |
| `connection` | `wifi`, `cellular`, `wired`, or `cellular?` | The app; else Chrome on Android. Safari and Firefox say nothing: a phone whose address belongs to a network the big carriers keep for phones is marked `cellular?`, probably mobile data. |
| `provider` | "Comcast Cable Communications, LLC" | Whose network the address is on, looked up as the city is. |
| `opened` | The visit got as far as the game | See above. |

Names come from `Analytics/devices.tsv`. **When new phones come out, run `node tools/gen-devices.mjs`** on a Mac with the current Xcode and commit the result; until then a new phone shows as its own id.

Four more columns are worked out by the database as each report arrives, from the fields above:

| Column | What | From |
|---|---|---|
| `country` | Two-letter country | The visit's network address (see **Cities** below); where that says nothing, the device's time zone (`tz`), through `analytics_zones`. |
| `channel` | The kind of arrival: `invite` (a room link), `share` (a shared result), `friend` (a copy of somebody's address), `pad` (a phone opened as a controller), `resume`, `campaign` (a tagged link), `page` (a track's page), `search`, `social`, `chat`, `assistant`, `portal`, `site`, `app` (the installed game), `direct` | `analytics_channel(...)` |
| `source` | The name of what sent it: the `utm_source` of a tagged link, else the site (`Google`, `Reddit`, `Hacker News`, or the host), else the app whose built-in browser it is (`Instagram`, `TikTok`). Null when nothing says. | `analytics_source(...)` |
| `context->>'out'`, `context->>'click'` | How the visitor left another app's browser, and which site's mark the link carried. See [in-app-browsers.md](in-app-browsers.md). | the page |
| `back` | This browser had played before: its own count says so, or its save already had races (it played before the analytics existed) | `analytics_back(context)` |

To teach the functions a new site, replace the function in a migration and run the `source`, `channel`, and `back` parts of the `UPDATE` in the `AnalyticsDepth` migration; history is read again with the new rule. Leave `country` out of it: it may have come from an address that is no longer known.

Search engines no longer pass on the words searched for. The rare referrer that still carries them is kept with the visit; for Google's, its Search Console is the only source.

The native apps (iPhone, iPad, Android, and the desktop app) send `browser` `app`, may send `device` `tv` or `handheld` (Steam Deck), and add to `context`: `app` (`ios`, `ipados`, `android`, `windows`, `macos`, `linux`), `app_form`, `app_store` (`appstore`, `play`, `amazon`, `steam`, `direct`, `dev`), `app_version`, `app_build` (the app's own build number), and `bundled`. The admin's **Which of our apps** and **Where the app is from** filters read `app` and `app_store`, and **App version** reads the version and the build, as in “1.0.0 (3100)”.

An app with the `deviceInfo` capability also says what no page can see. The game asks once it is up, and never while statistics are turned off. It is kept as sent in `context.hw`, every field optional: `model` (the hardware id), `maker`, `osVersion`, `apiLevel`, `arch`, `memoryMb`, `refreshHz`, `network`, `cellular` (`5g`, `lte`), `metered`, `dataSaver`, `lowPower`, `thermal` (`nominal` to `critical`), `launchMs`, `lastExit` (`reason` and `at`: how the run before ended; the same for every visit of one opening, so count it once), `installer`, `copy` (`shipped`, `downloaded`, or `kept`: which copy of the game is running), `update` (`result` and `at` of the last background update, and `ran`: the live update that is running in an app from a store), and `emulator` (a simulator: the visit is marked `automated`). An iPhone, iPad, or Apple TV only knows the `web_process` ending. No advertising or vendor id, device name, battery level, or precise location is asked for.

### Cities

`region`, `city`, `latitude`, and `longitude` (the city's position, to a tenth of a degree) come from the visit's network address, looked up as a report arrives (`Analytics/Cities.cs`). The lookup is in a file on the server: the address is sent nowhere and is not stored. The first answer stands for the whole visit.

- The files are DB-IP's free City Lite and, for the internet provider, ASN Lite, published on the first of each month. The server fetches them by itself into `Kart:CityDirectory` (`/var/lib/billionaire-kart/cities` in production), checks twice a day for a newer one, and keeps using the old one when a fetch fails. `/healthz` says which month is in use (`cities`). Without a file, visits have a country and no city.
- The files' license asks for a credit where the places are shown. It is at the end of the admin's Settings.
- It is an estimate. Home and office connections are usually placed in the right city or one near it; a phone on mobile data can show its carrier's city, and a VPN or Apple's Private Relay shows theirs. The neighborhood the file adds to some cities is left off, because an address does not really say that.
- Visits from before this was added have no city, because their addresses were never kept.
- Locally, set `Kart__CityDirectory` to a folder to turn it on.

### Deleting a visitor

"Delete my online data" in Options (`src/core/erase.js`, `POST /api/player/delete`) removes every visit, event, and room stay of that device, and of any other device that carried the same player's cookie. The player's id also comes out of the `with` list in other people's `race_start` events. The device then forgets its visitor id, records nothing more that visit, and is a new visitor the next time. This button can only prove one device and one player, so it leaves the person's other devices alone.

**Delete everything** on somebody's page in the admin is for someone who writes in. It deletes the whole person (see **Who is one person**): every device with its visits and events, every online player with what hangs on it, the name you gave them, and your answers about them. It works for somebody who never went online, too, and asks first. A player that somebody else has used since is theirs, and stays. So does a race that others were in, without saying who this was.

Nightly database dumps keep a copy for 14 days, and the host's weekly snapshots for about four weeks.

## Events

Each row of `analytics_events` has `visit_id`, `visitor_id`, `seq` (its number within the visit), `at`, `name`, and `props` (JSON).

| Name | When | Details |
|---|---|---|
| `page` | A website or phone controller page is opened (in our app too: no time is counted there, and an app opened only for that is no visit to the game) | `name` (`front`, `directory`, `guide`, `bench`, `quiz`, `license`, `support`, `tvguide`, `download`, `pad`), `back`, `track` (guide), `guide` (download: `linux`, `windows`, `android`, `ios`, `mac`, `steam`), `racer` (license), `pad` (the pairing's code) |
| `press` | A website link is pressed | `on`, `to`, `store`, `play` (leads to the game), `entry` (hero, bar, end, friends, find, install, racer, track, or the page name), `track`, `racer` |
| `section` | A section of the front page comes into view for the first time | `part` |
| `preview` | The track preview button was pressed to play | `track` |
| `guide_choice` | A choice is opened in the TV guide or a download guide on the website, by a click, a tap, the keyboard, or a link to it. Once for each choice and step in a page view | `page` (`tv`, `linux`, `windows`, `android`, `ios`, `mac`, `steam`), `choice`, `step` (see **Guides on the website**) |
| `command_copy` | A terminal command in a download guide is selected, which is also how it is copied. Once for each choice in a page view | `page` (`linux`), `choice` (`snap`, `deb`, `folder`) |
| `game_open` | The web game starts loading before the title or race | `route`, `track`, `racer` |
| `device` | The connection changes, or an app's device turns Low Power Mode on or off or runs hotter | What changed: `network`, `metered`, `lowPower`, `thermal` |
| `boot` | The game loads, sometimes after the start of a quick race | `ms` since the page began loading, `quality`, `first_byte`, `page_ready`, `files`, `kb` (fetched over the network) |
| `away`, `back` | The game leaves the screen (a tab switch, the phone locked, the page closed); it returns within 30 minutes | `screen`, `racing`, `track`, `race`, `phase`, `progress` (0–1), `race_time`, or from the front page `part` and `deep` (how far down the reader got); `after` (seconds away) |
| `screen` | A menu screen opens | `name`, `from`. Every screen, online ones included (`title`, `main`, `players`, `racers`, `setup`, `cups`, `tracks`, `pause`, `results`, `cupResults`, `options`, `howto`, `items`, `records`, `online`, `onlineRoom`, …) |
| `steering_choice` | Leaving Advanced steering with a different setting | `from`, `steering`, and `race` when paused |
| `race_start` | A race someone on this screen drives begins | `race` (this visit's race number; the race's laps and end carry the same one), `track`, `mode` (`race`, `cup`, `timetrial`), `online`, `cc`, `level`, `laps`, `players` (on this screen), `racers`, `field`, `humans`, `controls` (`touch`, `keyboard`, `pad`, or `phone`, a phone used as a controller, per player), `cup`, `cup_race`, `public`, `guide` (true for a guided web race), `action` (entry, next, or again), `challenge`, `career` (races the save had finished before), `settings` (`quality`, `steering` (on touch), `tilt`, `auto_go`, `flick`, `smart_steer`, `auto_trick`, `shake`, `map`, `portrait`), `tv` (true when the game is on a TV at that moment, and otherwise left out; the same in `race_progress`, `lap`, and `race_end`); online also `room` (its code), `with` (the other people's player ids), `host` |
| `race_progress` | GO and the first time a local driver reaches 5%, 25%, 50%, and 75% of the whole race | `race`, `track`, `percent` (0 at GO), `race_time`, `steering` (first local driver so far) |
| `grid_menu` | Used the Main menu shortcut on the starting grid | `race`, `track`, `phase`, `progress`, `race_time` |
| `lap` | A local player completes a lap | the race's fields, plus `racer`, `lap`, `steering`, `time`, `rank`, `at` (race clock) |
| `race_end` | The race finishes, or is left or restarted | the race's fields, plus `outcome` (`finished`, `quit`, `restart`), `race_time`, and for the screen's best player `rank`, `finished`, `time`, `best_lap`, `progress` (0 to 1), `gap` (seconds behind the winner; for the winner, seconds ahead of second, as a negative); totals `rescues`, `walls`, `hits_taken`, `hits_given`; `fps`, `slow_frames` (share of frames slower than 30 a second), `pauses`, `quality`; and `p`, one entry per local player with `racer`, `rank`, `finished`, `time`, `best_lap`, `lap_times`, `steering`, `lap_steering`, `progress`, `hits_given`, `hits_taken`, `drifts`, `boosts`, `coins`, `items`, `overtakes`, `top_speed`, `airtime`, `rescues`, `walls`, `tricks`, `ranks` (place at the end of each lap), `used` (items used, by id), `hit_by` and `hit_with` (hits, by item), `rating_change` (online). `drawn` is the size of the picture as the race ended, in pixels; a phone that only steered on another screen has `steers_only` in its place |
| `cup_start`, `cup_end` | A cup begins; its last race ends | `cup`, `cc`, `level`, `players`; at the end `rank`, `points`, `stars` |
| `track_share` | Used Share on the front page or guide | `on`, `track`, `how` (shared, copied, manual, or cancelled) |
| `store_open` | Opened the guide for their device from the results, the Get the app sheet, or How to Play | `on`, `store` |
| `app_offer` | A place offers the app or installing, once per place and visit. `kind` is its first choice | `on` (`results`, `sheet`, `menu`, `howto`, `options`), `kind` (`download`, `testflight`, `homescreen`, `install`), `to` (`windows`, `mac`, `linux`, `ios`, `android`) |
| `app_offer_open` | One of those choices is pressed. `kind` is the one pressed. On a phone, the button on the results or in the menu opens the sheet, whose own press is counted as `sheet` | `on`, `kind`, `to` |
| `share` | The Share button is tapped | `how` (`shared`, `copied`, `saved`, `failed`, `preparing`, `again`, `picture`: copied as a picture, `qr`: shown as a QR code on a TV or a Steam Deck), `id` (the shared link's id; a visit it brings carries the same id as its `share`), `code` (this sending's own), `via` (the app it was sent with, where an app can tell), `mode` (`track` for a track page's link), `track`, `cup`, `cc`, `rank`, `racer` |
| `challenge_open` | A shared result's challenge loads on the title, including when the player already tapped to race | `id`, `mode`, `track`, `cup`, `cc` |
| `challenge_result` | The race taken on is over | `id`, `beat` |
| `link_open` | An app is opened by a link, or handed one while it runs | `code`, `room`, `share` |
| `screenshot` | An app's player takes a picture of the game | |
| `cup_resume` | A cup that was under way goes on after the game was closed or left | `cup`, `race` (the one that starts), `cc`, `players` |
| `pad_join` | A phone takes a seat as a controller | `pad` (the pairing's code), `seat` |
| `qr` | A room's QR code is drawn | `room`, `code` |
| `install_open`, `install_prompt`, `installed` | The get-the-app sheet opens; the browser's own prompt is answered; the game is installed | `kind`, `room`, `has_app`; `outcome` |
| `online_connect` | Going online works or fails | `ok`, `ms` on initial connection or room setup, and on failure `was`, `why` (including `session_timeout`, `modules_timeout`, `socket_timeout`, or `room_timeout`), `in_room`, and `racing` |
| `online_lost`, `online_back` | A visible race loses its connection and the server welcomes it again | Loss details in [problem reports](problems.md) include `code_no` and `clean` when available, and `timeout` for a client timeout. Recovery records `after` in seconds and `racing`. |
| `room_enter` | The player is in a room | `room` (its code), `host`, `public`, `by` (`create`, `join`, `find`, `watch`), `how` (joining: `link`, `scan`, `typed`, `near`, `paste`, `gamecenter`, `back`) and the scanned `code`, `members`, `phase`, `mode` |
| `invite` | The room's Share link button is tapped, or an app's own invite button | `room`, `code`, `via` (for an app's button `gamecenter`, `shareplay`, or `steam`), `how` (`shared`, `copied`, `cancelled`, and `menu`: the system's own screen was shown, and nobody knows what was done there), `members` |
| `gl_lost`, `gl_back` | The device takes the drawing surface away (a phone short of memory, or a graphics driver that gave up); it comes back | `racing`, `track`, `quality` |
| `load_fail` | A picture, sound, or script did not load (10 a visit at most). Files that the front page only fetches ahead do not count | `tag`, `src`, `online` |
| `tv_found` | A TV becomes available to an app, once each time it is connected, and in each visit (it is the same connection when the TV was gone for less than two seconds, or went while the app was off the screen and is there again within ten seconds of the player's return) | `w`, `h`, `hz`, `link` (`cable`, `airplay`, `miracast`, `cast`, `other`), `screen`, `racing`, `launch` (it was there within five seconds of the game being up) |
| `tv_on` | The game is on the TV | `by` (`auto`, `player`), `ms` (how long the move took), `w`, `h`, `hz`, `link`, `controls` (`handset`: the phone is the controller; `pad`), `racing`, `nth` (which try of the visit this was), or `again` in place of `by`, `ms`, and `nth`: the page was loaded while the game was there already, which is no move |
| `tv_fail` | A move to the TV did not work (4 a visit at most) | `why` (`no_scene`: the system gave no second screen in time; `no_window`: the system refused the window; `no_move`: the game could not be put there; `controller`: the phone's controller did not work; `gone`: the TV went away meanwhile; `not_ready`: nothing to move to, or the page was not up; `unknown`), `by`, `ms`, `w`, `h`, `link`, `nth`. The app's steps are in [problem reports](problems.md) |
| `tv_off` | The game is back on the phone, or the page ended while it was on the TV | `why` (`play_here`: the player's button on the phone; `game`: the page asked, as Play here in the guide does; `lost`: the TV went away; `closed`: the system closed the TV's window, with the TV still there; `controller`; `background`: the system took the screen while the app was away, or the phone was locked; `page_ended`), `seconds` there, without time off the screen, `races` begun there, `finished` (races that ended there, also one that began on the phone), `first_input` (seconds until the first press or steer from the phone, a gamepad, or a keyboard; null for none), `racing`, `link`, and `steps` when it was lost or closed |
| `tv_idle` | On the TV, a menu or a paused race has waited 45 seconds with nothing pressed. Once each time on the TV | `screen`, `controls` |
| `tv_drops` | The TV was lost for the third time in one visit (once a visit) | `times`, `seconds` since the first, `link` |
| `tv_choice` | A choice in the "TV connected" panel | `to` (`handset`, `pad`, `friends`: With friends or Play together, `here`: Play here, `keep`: Keep mirroring or Keep playing on TV, `help`, `controllers`) |
| `guide_close` | The Play on TV or Play together guide closes, in a browser too | `guide` (`tv`, `together`), `from` (the screen that opened it), `tabs` (those shown, in order, eight at most; `ready` is the "TV connected" panel, and `airplay` is Wireless on Android), `seconds`, `tv` (a TV was there at some time), `did` (`moved`, `add_players`, `join`, `pair`, `controllers`, `none`) |
| `gamecenter_open` | One of Game Center's own screens is asked for | `view` (`dashboard`, `achievements`, `leaderboard`, `challenge`, `playTogether`, `addFriends`), `from`, `ok` (the app opened it), `why` when not (`offline`, `timeout`, `restricted` by Screen Time, `unavailable`, or the app's code) |
| `zoom` | Safari zoomed into the game although it may not, and it was undone (`src/platform/zoom.js`) | `scale` it was at, `back` (the page is at its own size again), `tries`, `screen`, and in a race `phase` |
| `quality_drop` | Automatic quality steps down | `from`, `to`, `track`, `attract` |
| `error` | A script error or unhandled rejection (10 a visit at most) | `message`, `where`, `stack` |

**The finish** is the end of the last lap (the view `analytics_races`). `race_end` comes with the results, up to six seconds later, and whoever leaves in between has finished all the same: `analytics_races` and every figure count the race, with the place and time at the line. What only the results tell (frame rate, hits, items) is empty then. With several players on one screen the results decide. `closed` means only that no end arrived: the player left, the game crashed, or the race is still waiting in an open tab.

**Touch steering.** Each driver’s result records the setting that actually steered the kart over the race and separately for each completed lap. Values are `classic`, `smooth`, `linear`, `fixed`, `instant`, and `grip` (No drift). Other sources use `tilt` or `other`. Changing sources or settings while driving gives `mixed` for that interval. No turn leaves the field empty. No thumb positions are sent to analytics.

In the admin, **Touch steering** is a fact of a race driven by touch, or with a phone as the controller: what the first driver’s result says, and the setting the race began with where there is no result or no turn. **Tilt** was steered by tilting, and **Mixed** changed on the way. **Wall hits in a race** and **Falls in a race** are averages of finished races, as one that was given up had less time for them. Compare the settings on one track and in one engine class. Paired phones count under the host’s identity.

**The steering test.** Every new player starts with one of the six touch steerings, picked at random, and can change it in Options (`src/game/steering-given.js`; `TESTED` there says which are handed out). Players from before keep what they have. The save remembers it as `steeringGiven`, and the first race by touch sends it as `steering_given` in the visit’s context, so whoever never steers by touch is not in the test. The server then gives a browser the cookie `bk_steering`, so a browser that lost its save, or the game on the Home Screen, starts with the same one. Automated browsers keep Classic.

In the admin, **Steering given** is a fact of a person: what they drove their first race by touch with, whatever they chose later. Compare people by it and not by **Touch steering**, as those who change their steering are not like those who stay. Split by **Touch steering** it shows who changed. Explore has two pictures ready under Racing: **Played another day, by steering given**, and **Finished first race, by steering given**. Each has a table with the people, races per person, average place, wall hits, and falls. The CSV has a few more. **Played another day** is of everybody who raced, and people who came yesterday have had less time to come back; that is the same for all six, as they are handed out at the same time. A few people for each steering say nothing yet.

### Playing on a TV

The app says in `display.changed` that a TV is there, that the game moved, and why it did not or why it came back. The page keeps only the fixed codes above, numbers, and sizes. Anything else in such a message is dropped. The name of a TV is never recorded, because it is often a person's.

- **Apps from before the reasons** (TestFlight 3090 and Android 3100) send no `link`, `by`, `ms`, `why`, or steps. Who began a move is known all the same: one that was chosen in the guide is `player`, timed from the press, and any other is `auto`, whether it worked or not. A failure is `unknown`, and `tv_off` has no `why`, also when the TV is gone: the phone may only have been locked. So `tv_drops` never comes from these.
- **One try, one record.** It ends as `tv_on` or `tv_fail`. When the app has not answered in six seconds the page gives up and records the failure, and a late answer adds nothing. Cancel is no failure: it leaves the `tv_choice`, and a `guide_close` with `did` `none`. A controller that fails after the game has arrived ends that time with a `tv_off`, and a `tv_fail` with the same `nth` follows it.
- **One time on the TV, one `tv_off`.** A page that is left, or loaded again, records it as it goes. A page that just dies cannot, so the event lies ready beside the unsent ones on the device, at most half a minute old, and the next launch sends it for the visit it belongs to. Its number is 999999. If the app kept the game on the TV, the new page then begins with `tv_on` and `again`. A visit that ends after half an hour away while the game stays on the TV (before iOS 27) ends with a `tv_off` without a `why`, and the next visit begins with `tv_on` and `again`, too.
- **A loose cable can go on and off all night.** One visit tells of 30 TVs found and 30 tries at most, and is silent about the rest.
- **Problems.** `tv_fail` and `tv_drops` go out at once, with the app's last steps in `steps` and the game's own trail in `trail`. Every other problem that the game reports has `tv` (`w`, `h`, `hz`, `link`) if it was on a TV when that happened, a crash that only the next launch can tell of included. What an app reports by itself (`app_problem`) has not.
- **What was pressed is not recorded**, only that something was.
- **A lock is no lost TV.** Locking a phone ends the picture on the TV as well, up to two seconds before the app hears that it is off the screen. So every loss waits for five seconds, and when the phone is locked or the app left in that time, it is `background`. The event keeps the time of the loss.
- **What an iPhone or iPad can say of the connection** is where the sound goes: no other sign of it can be read without a permission. AirPlay is `airplay`, and HDMI and DisplayPort are `cable`. With headphones, a USB dock, or a monitor without speakers `link` is left out, and an HDMI TV with its sound on an AirPlay speaker reads as `airplay`. It has not been checked with real adapters yet.
- **What Android can say of it** is the kind of display. Miracast includes Samsung's Smart View. Google Cast is `cast`, and a screen that another app made is `other`. `link` is left out when Android will not say. Android 8 to 10 call any second built-in panel a cable, so a few `cable` rows on those versions can be foldables.
- **`lost` on an iPhone** means that the picture ended while the game was on the phone's screen, Control Center over it or not. iOS 27 cannot tell an unplugged TV from one that the system took for something else.
- iOS never sends `no_window`, `closed`, `page_ended` as a reason, the step `refused`, `miracast`, or `cast`.

The admin (**Problems → On a TV**) counts them like this:

- **A move that worked** is a `tv_on` without a `tv_fail` of the same `nth`, and without `again`. **A move that failed** is a `tv_fail`.
- **A controller that fails more than 35 seconds after the move began** is no failed move. The apps wait 32 seconds at most for a controller, so this one had worked: the game was thrown off the TV.
- **It cut out** where the next `tv_off` came within a minute and its `why` is `lost`, `closed`, or `controller`. That is no move that worked.
- **Races on a TV** are those with `tv` in any of their events, so also one that began on the phone.
- **App version** is `app_version`, with `app_build` in brackets where the context has it.

A race that resumes after a long pause stays in its original visit so its laps and finish match its start. The pause adds no play time. When a `race_start` has no matching `race_end`, the outcome is unknown, and the admin says **Closed the game**. The latest race of a visit heard of in the last five minutes is still going on, and is in no share. Its checkpoints, laps, and last `away` event show how far the reports got. The player may have left or the last batch may never have arrived. The `analytics_races` view pairs each start with its end and calls such a race `closed`; its columns are `visit_id`, `visitor_id`, `at`, `track`, `mode`, `online`, `cc`, `level`, `players`, `racer`, `controls`, `laps`, `outcome` (`finished`, `quit`, `restart`, `closed`), `place`, `seconds`, `progress`, `rescues`, `walls`, `fps`, `race_no`, `career`, `humans`, `field`, `room`, `gap`, `slow`, `hits_taken`, `hits_given`, `pauses`, `quality`, `ended_at`, and `detail` (each local player's details, as sent).

`analytics_people` has one row per person: `person_id`, `first_visit`, `first_at`, `known_before` (it had played before the analytics first saw it), the `channel`, `source`, `country`, `region`, `city`, `device`, `platform`, and `landing` of its first visit, and `visits`, `days` (different UTC days played), `seconds`, `last_at`, and `player_id` since. The title screen's background race, spectating, and autopilot runs are not counted.

To record something new, call `track('some_name', { ... })` from the game. Names are lowercase with underscores; details are a small plain object. Nothing on the server needs to change.

## The admin

`/admin` is for one person, the owner. It shows what is on record and leaves the conclusions to them: counts first, a share only from twenty things up, and no advice.

| Place | What is there |
|---|---|
| **Today** | The day, person by person, and the days before it. |
| **Explore** | Ready pictures, and any figure by anything, split by anything else. A picture can be kept under a name, and its table downloaded. |
| **People** | Everybody, those who are here now, today's, new, back, your friends (you named or brought them, or played with them on two days), and **Not players**. |
| **Racing** | Every race, those that ended early, online and rated races, and the tracks. |
| **Growth** | Links you posted, where people came from, who brought whom, shared results, first pages, and our apps with TestFlight. |
| **Problems** | See [Problem reports](problems.md). |
| **To do** | What waits for an answer: a problem that hit several people in the last week, a crash or a failed start that is new, one that is back after it was fixed, and two people who are all but certainly one. It grows only when something happens. "I don’t know" puts such a question away for good (`unsure_pairs`): it says nothing of the two, who stay as they are, and their own pages still offer the answer. |
| **Settings** | Every [setting](../server/README.md), and the private link for agents. |

Whatever is on the screen is in its address: the list, the period (`in`), the filters (`on=phone&track=davos`), the picked thing, and what stands beside it. So any view can be kept or sent. A value is one (`phone`), either of some (`phone|tablet`), or all others (`!phone`).

### How it is made

The server reads everything on record into memory (`Desk/BookLoader.cs`) and draws every page from that one **book**. An open page hears of a newer one (`/admin/live`) and brings itself up to date.

The races run in the same process, so `Desk/DeskBooks.cs` keeps the book's share small. It is made again:

- right after you change something. A name, where somebody lives, a ban, and the state of a problem are put into the book that is there instead (`DeskBooks.PutAsync`), so nobody waits for them;
- when something happened: somebody did something, came, or left. That is 10 seconds after the last one at the earliest, and only once 30 times what the last one took has gone by, but never more than 2 minutes. A heartbeat alone is nothing new;
- when you come back after a minute or more without an open page, if something happened meanwhile;
- every 10 minutes while a page is open.

Who may be one person is looked for beside it (`Desk/Twins.cs`), and comes into the book that is there as soon as it is found.

It goes when no page was open for 5 minutes. The server's heap may have 60 percent of `MemoryMax` in `ops/systemd/billionaire-kart.service` (`HeapHardLimitPercent` in the project file), so that everything together stays under it. While more than 40 percent of that is in use, the old book goes before the next one is made, and pages wait for it. The log says when that begins, or when a load takes more than 5 seconds (`The admin's book has become large`), with its visits, milliseconds, and megabytes. Raise the limits then.

- **To add something to filter or arrange by**, add a line to `Dims.List` in `Desk/Cube.cs`. **To add a figure**, add one to `Measures.List`. Both are then in Explore, in the filters, and in the tables at once.
- **All numbers come from `Scope`** (`Desk/Scope.cs`): the period, the filters, whether you are in, what the list holds, and what is typed. Never count anything beside it, or two places will disagree. `DeskNumbersTests` checks every figure by every thing against what its link opens.
- **A place** is a file with its lists (`Desk/PeoplePlace.cs`), and what is picked has a page of its own (`Desk/PersonPage.cs`).
- **A change** is an act (`Desk/Acts.cs`). It says what it did, and has an Undo. One that cannot be taken back asks first. A change to people reaches further than its button says (a ban, or being left out, holds for whoever turns out to be them), so `Desk/Change.cs` compares what is on record before and after, and Undo puts exactly that back. Such changes wait for each other, so that none is taken for a part of another.
- **Text goes through `Markup.Of`**, which encodes everything that came from a person or a device.
- A detail that only one page needs is fetched for that page (`Desk/Preparations.cs`).
- **In the browser** (`wwwroot/admin`), `desk.js` has what presses and keys do, `page.js` puts one screen in place of another, `list.js` knows where one is in a list or a picture, `over.js` has the menus and the search, and `talk.js` asks the server and says what went wrong. What is only read may be stopped by the next press. What changes something is sent once, never stopped, and always answered, and its answer takes nothing away that was opened or typed since. `node tools/admin-check.mjs` checks that, and what happens after a deploy, without a connection, and signed out.

### What the figures say

**A number beside a link is what the link opens**: in the side bar, in the menus, on a column, and in a sentence. It is counted with the period and the filters that the link takes along. What is typed above a list narrows its figures too.

- **Days** go from midnight to midnight on your clock (**Your time zone** in Settings), and so does every time. A day on which the clocks change has 23 or 25 hours.
- **A period** counts what happened in it. A visit counts on the day it began, and also on a later one if it still went on then, so whoever plays after midnight has played that day. Its time is parted between the two. By the hour and by the day of the week it is the same: such a visit is there at the hour it began, and at 12 AM on the later day. A race has its own hour. **Days played** and **Races so far** are about all of the time.
- **People** opened the game in the period. Those who only read the website are counted apart, as **only saw the website**.
- **New** is a visit that began on the first day on which its person ever opened the game, and any later visit **came back**. A race or a report has this from its visit. In one period a person can be both. A visit that goes on after midnight is no return.
- **How far they got** is about the visits that are counted: found the website, opened the game, started a race, finished one, and raced again. **Raced again** here is a race started after a finish. The road, the steps, the filter, and the card all mean the same. **Not** one of these is somebody who played and did another one: whoever only saw the website is in a list only when it is asked for. **Raced again that day** is a figure of its own: any other race on the same day.
- **Races** are counted once, also online, where every player's device tells of its own: starts in one room, on one track, within a minute of each other. What people did in a race is counted for each of them, and those cases are called **starts**: one race with four people has four.
- **Finished** and **ended early** are out of the starts that are over. **Won** is too, without time trials.
- **How a race ended**: finished, started over, gave up, crashed (a crash is on record for it), or closed the game, which is also what is said when nothing more was heard. **Ended early** is one of the last three.
- **Several filters on races are about one race**: **Gave up** with **Davos Circuit** finds who gave up there. **Not** Davos finds a race on another track. A person's races in such a list are the ones that fit.
- **Two filters on the first day**, or one and the period of a page in **Growth**, leave the people who are in both.
- **In a bar or a column with parts**, everybody stands in the first part that fits, so that the parts add up to the number. In a grid every field is counted by itself.
- **A crash** is one that is certain or likely. A page that was never heard of again may only have been closed: that is **Disappeared**, everywhere. What an app tells afterwards of its own crash is under **The app itself**, and is no second crash.
- **A problem** is what is wrong, and **a report** is one time it happened. A problem is **new** when it was first seen in the live release, and **back again** when it was reported once more after a fix.
- **Slow** is under 40 frames a second: a race in the middle of it, and a device in the middle of its races.
- **Tries to get into online play** stand above **Online** in Racing: each time the game connected, and each time it gave up on that. A connection that was lost later is no try. A try belongs to no race, so it is not told while the list is narrowed to some races.
- **Loading time** leaves out a visit that came back to an open game.

### You

The owner makes half of all visits, and the agents who test for them make more. All of it is one person, **You**, who is in no figure and on no list until you press **Include** in the side bar. In somebody else's circle of friends You are there like anybody.

A browser or an app is yours when

- the admin is open in it,
- it has opened the **private link** once, which is on your own page and in Settings, or
- you pressed **This is me** on its page.

Whatever joins one of these later (see **Who is one person**) is yours as well. **Not mine** lets go of one. Where **This is me** (or **Yes, also me**) was said of somebody with several, **None of these are mine** lets go of all of them at once, and they are the person they were, with their name. The browser that the admin is open in is always yours, so it is not offered. **This is me** outranks an earlier **Not mine** or **Somebody else**: you are always one person. A ban on one of your online names stays on that name. The marks are rows of `person_links`, with fixed ids in place of a second visitor (`Desk/You.cs`).

An agent who tries the live site in a real browser opens the private link in it first. The link is made from the admin's secret. It never goes into a file, a commit, an issue, or a pull request.

### One person

`/admin/people/all/<visitor>` takes the id of a browser, an app, an online player, or a person. The page begins with who it is and where, how much they play, how they came, their days, and what they did last. Then come their races and friends, what broke, what they play on, and every visit. **Visits** there are the ones to the game, as in every figure, and those only to the website are said apart. **This visit step by step** tells one visit in words (`Analytics/Story.cs`) with what broke at its time, and has everything the game sent, also as a file. `/admin/people/all/<a>+<b>` is about two people: who was ahead, their races and rooms, and who stands between them.

There is no public profile page in the game. What a player has in public is their name and valuation (on the Rich List) and the results they shared. A ban is the person's: it covers every online player of theirs, and one they make later, as soon as it is known to be theirs. A player that two people have used, by your word, hands a ban on to neither of them.

### Who is one person

A **visitor** is one browser or one app. Figures about people count `person_id` on the visit, which joins the visitors of one person (`Analytics/SamePerson.cs`). Joining two different people is worse than missing a match, so only what is certain joins by itself:

| What | Notes |
|---|---|
| The same online player | The player cookie, or the app's token. |
| The same browser | A cookie the server sets, `bk_browser` (a random id, not readable by the page; `browser_id` on the visit). It outlives Safari clearing a site's storage after a week without a visit, which otherwise makes a returning player a new visitor. Since iOS 17.2 the game added to the Home Screen starts with a copy of Safari's cookies, so it joins the browser it was added from. |
| The same iCloud account | `context.hw.account`, a random id of our own that the Apple apps may keep in the player's iCloud and send: the same on one person's iPhone, iPad, and Mac. It is never a Game Center id, hashed or not: App Review Guideline 4.5.3 forbids relating people by those. |
| You say so | On a person's page, or in **To do**. Kept in `person_links`. |

Everything else is a suggestion (`Analytics/Likeness.cs`), on the person's page with its reasons, and joins nothing until you say so. It needs a device that looks the same (screen, system, model, chip), and then counts the same provider or city, one ending where the other begins, and the same link opened. Two people who were in a room together, or played at the same moment, are never suggested. Neither are two that were in two places, or on the clocks of two time zones, within less time than the journey takes. Nor are two different devices in one home: they are as likely two people as one. **To do** asks only where one of them left and the other came within 15 minutes, on the same network or by the same link, and one of them was here in the last 30 days.

People travel. Another time zone or city rules a match out only when the two devices have nothing else in common: once they have shared a provider in one city, a carrier, or a link, it only counts against them. Half a country shares a carrier, so that alone is never enough across time zones.

Your word outranks the rest, both ways. **Two people** is remembered, and nothing joins those two again by itself. **Somebody else** takes one browser or app out of a person, and the others stay together and keep the name. Deleting a person's data deletes these answers too.

A phone carrier's addresses can be placed cities away (a phone in one state can show as a town in the next), so on mobile data a different city says nothing against two being one person, the same carrier says a little for it, and a person is shown where their other connections are. Nor does a shared carrier make a word-of-mouth guess.

What cannot be known: a browser and an app on one iPhone share nothing until the player goes online as the same player in both or the admin combines them, and neither do two browsers on one computer. When the games are in the stores, Google Play can pass a code from the website to the app (its install referrer); Apple has nothing like it.

New queries about people count `v.person_id`, never `visitor_id`. The admin works the links out again whenever it reads what is on record. Automatic matches keep test installations that a rule recognized separate from real people. A visitor that turns out to be a simulator or a test browser is left out from its first visit on.

### Testing is left out

`automated` marks visits by machines and our own testing. They are stored, and in no figure. `Analytics/Testing.cs` decides: a driven or headless browser, a crawler or page fetcher that names itself, a simulator, a development build of an app, the browser pane in the Claude desktop app, an app on GitHub's machines, the Internet Archive renderer with SwiftShader and an unknown time zone, and these, which say nothing of themselves:

| Who (`left_out`) | Known by |
|---|---|
| Apple's App Review (`review`) | Our iPhone or iPad app on Apple's own network, on a cable (`hw.network` is `wired`), and not from TestFlight |
| A service that opens the game in a rented browser each day (`rented`) | Linux on Leaseweb's network, with a slice of an NVIDIA L40S card (`gpu`), and a page as large as the screen |
| Safari in an iPhone simulator (`simulator`) | An iPhone with 8 or more `cores` and no HDR screen (`prefs.hdr`), and not Brave, which makes the number up |
| Facebook's look at a posted link (`crawler`) | On Facebook's network, an iPhone that tells its memory (`mem`), or Windows by name and Linux in `ua` |

The reason is kept with the visit (`left_out`), and **People → Not players** shows everybody left out by it, so that you can see that nobody real is among them.

A rule needs something that no person's device says. A network, a VPN, Private Relay, or a rented computer is not enough: people play from all of these. Check what devices "never" do against the browser's source and this year's hardware, and ask for two independent signs. A rule that took Chrome with touch on a Mac for a disguise would have left out everybody with a touchscreen MacBook Pro (on sale since November 6, 2026; Chrome reports 16 `maxTouchPoints` there).

A new rule needs a migration that marks the visits already stored (`RealPlayers` is one).

Once one visit of a browser or app is marked, all of its visits are, earlier and later. You can leave out anyone else (**Not a player**, on their page), and take it back (**Count them**).

That word is about the person, and outranks the rules. It is kept in `person_links`, with a fixed id (`Testing.Word`) in place of a second visitor. A new browser, app, or online player that turns out to be theirs is left out as well. Somebody who is counted stays counted, whatever a rule guesses from their network or browser. Only a visit that says itself that nobody was playing (a driven browser, a simulator, or a development build) stays out even then, and takes no other visit with it.

A real browser that an agent drives says nothing about it, and neither does a finished app run by hand on a test machine: those are [You](#you), by the private link or by **This is me**.

### Who told whom

Every link the game hands out carries a short code, `?i=` and ten letters and digits (`src/core/links.js`). A code says nothing by itself; whose it is, is only in the statistics. While statistics are turned off there are none. There are two kinds:

- **One for each sending**: a tap on Share or on a room's Share link makes a new code, and `share` and `invite` say which. So each message somebody sent can be followed to everyone who opened it.
- **One for each device**: from the first press on, the address bar (and the address a phone's own Share menu takes) carries the device's standing code, so a copied address can be traced too. It is not the visitor id, which is never shown to anyone, because that id is the proof for deleting someone's data.

`Analytics/Network.cs` works out who knows whom. Somebody was **brought** by the owner of the code in the link they came by on their first day; failing that, by whoever shared the result, whoever ran the room they joined, or whoever's screen their phone was a controller for. **May know** is a guess and is marked as one everywhere: someone who came with no link, and first played from a city and provider where one of at most three others had played in the two days before. Where that friend is now, or has played since, makes no difference.

**Closeness** goes from 0 to 100 and adds up days together, races, time in friends' rooms, playing on one screen, and links opened (`Tie.Closeness`). It fades by half for every 90 days without anything new. People who only met in a public room have no tie, as the game put them there. Groups of friends are found by the Louvain method, so two groups with one friend in common stay two.

`room_stays` has a row for each player's time in a room, written by the server as they leave (`Rooms/RoomLog.cs`). `link_views` has a row for each time a shared result's link is asked for; an app that makes a preview asks by itself and says which app it is, and so where the link was pasted.

### Names

You can give anyone a name of your own, and say where they live. The name shows with a star everywhere in the admin, and whoever has one is a friend. Both are kept in `known_people`, and nothing the game or the website reads has them. They belong to the person, so they follow them to another browser with the same player, stay with them when you take a device out, and go when their data is deleted.

A name someone types in a friends' room is kept with that stay (`room_stays.name`, the last one when they change it). The one they use most is what the admin calls them. The order is: your own name for them, the typed one, their online name, and where and on what they first came ("Seattle, iPhone"). Only the admin's pages read these; they go when the player's data is deleted.

## Asking your own questions

**Explore** answers most of them, and its table can be downloaded. For anything else, ask Postgres. A visit of the owner's is told by `person_links` (`Desk/You.cs`). `analytics_num(jsonb)` reads a detail as a number and gives NULL for anything that is not one.

```sql
-- Races started per track per day
SELECT date_trunc('day', r.at) AS day, r.track, count(*)
FROM analytics_races r JOIN analytics_visits v ON v.id = r.visit_id
WHERE NOT v.automated
GROUP BY 1, 2 ORDER BY 1, 3 DESC;

-- Where people give up on a track: how far through the race they were when they quit
SELECT r.track, width_bucket(r.progress, 0, 1, 5) AS fifth, count(*)
FROM analytics_races r JOIN analytics_visits v ON v.id = r.visit_id
WHERE NOT v.automated AND r.outcome = 'quit'
GROUP BY 1, 2 ORDER BY 1, 2;

-- Do phone players on touch controls win less than controller players?
SELECT v.device, r.controls, count(*) AS races, round(avg(r.place)::numeric, 1) AS place, round(100.0 * count(*) FILTER (WHERE r.place = 1) / count(*)) AS win_percent
FROM analytics_races r JOIN analytics_visits v ON v.id = r.visit_id
WHERE NOT v.automated AND r.outcome = 'finished' AND r.mode <> 'timetrial'
GROUP BY 1, 2 ORDER BY 1, 2;

-- Frame rate by device and picture quality
SELECT v.device, e.props->>'quality' AS quality, round(avg(analytics_num(e.props->'fps'))) AS fps, count(*)
FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
WHERE NOT v.automated AND e.name = 'race_end'
GROUP BY 1, 2 ORDER BY 1, 2;

-- People who came back on a later day, by what first sent them
SELECT coalesce(source, channel) AS sent_by, count(*) AS people, round(100.0 * count(*) FILTER (WHERE days > 1) / count(*)) AS came_back_percent
FROM analytics_people WHERE NOT known_before
GROUP BY 1 ORDER BY 2 DESC;

-- Who brought whom: each new visit that came by a shared result, and the visitor who shared it
SELECT v.started_at, v.visitor_id AS new_visitor, s.visitor_id AS shared_by
FROM analytics_visits v JOIN analytics_events s ON s.name = 'share' AND s.props->>'id' = v.context->>'share'
WHERE NOT v.automated AND NOT v.back;
```

## The App Store's edition

In the App Store's edition of the game ([native/app-store-edition.md](native/app-store-edition.md)) statistics are on, as everywhere else, and the player can turn them off: **Share diagnostics** in Options. Nothing asks about it at launch. A visit's `context` has `"edition": "store"`. Off means nothing is recorded, kept, or sent, script errors included. Turning it off also drops whatever had not been sent and forgets the visitor id, so turning it on again begins a new visitor's first visit. The answer is kept in the browser's storage and in the save (`settings.statistics`), because the app keeps the save even when the web view's storage is emptied.

On iPhone and iPad, **Settings → Apps → Billionaire Kart → Share Diagnostics** controls the same switch. The Store build adds a Settings bundle and stamps the version and build number for support. The app reads `shareDiagnostics` from its own defaults before processing native crash reports. It observes changes while open and checks again before resuming. A missing preference honors an older opt-out in the save or WebKit storage. Otherwise the iOS value wins. The game and phone controller both apply it before replaying any queued visits.

With the `statistics` capability, each page waits for `statistics.changed {initial: true, on}` in response to `app.hello` before recording or replaying reports. This reads the current preference after navigation, including a change during loading. A null value means no explicit choice yet. The app sends `statistics.changed {on}` and accepts `statistics.set {on, migrate}` from Options or a one-time migration of an old opt-out. The separate `problems.sharing` notice can stop reports after deletion without changing the player's choice.

Off clears the stored visitor ID. Until the page closes or sharing resumes, it holds a copy in memory solely for **My online data**. That way a player who has just switched sharing off can still delete earlier visits. A player with only a statistics ID should delete before closing the page. Turning sharing off alone leaves earlier reports on the server. A successful deletion clears the in-memory copy too. A guest account has a separate deletion path through the same button.

The suggested person matches exclude device observations from native apps and the Store edition before grouping visits. Other copies of the game have no statistics switch.

## Limits

Settings has your time zone and three limits: how long visits are kept (730 days), how many events one visit may store (5,000), and how many reports one network address may send in 10 minutes (1,200). A report is at most 64 KB and 100 events.

## TestFlight

[Growth → Our apps → TestFlight](https://billionaire-kart.okgodoit.com/admin/growth/apps/testflight) says what App Store Connect counts, whatever the filters are, and below it who of the players was in TestFlight. The chart takes the latest count of each day. Gaps mean that the Mac missed a check.

- **Signed up** counts external testers in Apple’s `ACCEPTED` or `INSTALLED` state. **Installed** counts testers with an installed build, once across devices and updates. Both numbers can fall when someone leaves.
- Each app tester counts once, including people in multiple groups. Exclude internal-only and revoked testers. Reserve room for pending invitations, including assigned testers waiting for an invitation.
- [Apple’s limit](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers) is 10,000 external testers shared by iOS and macOS. Available spots use the tighter of the app cap and the Friends public link limit. Link counts use current group members with the public link invitation type. Apple’s separate 30-day acceptance report can differ.
- The page says when the link is off or full, and when nothing was heard for two days. The checks stop while the Mac sleeps, so a shorter gap says nothing. Check the group in App Store Connect before removing a full link from any listings. The collector never changes the link.

The iPhone and iPad apps report `hw.installer=testflight`, and the filter **TestFlight** finds those visits. Apple builds without that signal, including the current Mac app, are from **The App Store or TestFlight**. Nothing can match an Apple tester to a player, tell internal from external testers, or see play with diagnostics off.

### Hourly checks

On the Mac with the uploader’s `~/.appstoreconnect` configuration, Node 24.14.1 from nvm, and the same SSH access as `ops/deploy.sh`, run `ops/install-testflight-counts.sh` after deploying the migration. It prints the Node that the job will run: nvm’s, or the first one on the `PATH` that starts and can run the collector. Without one, it installs nothing. Run it again when either script changes or the log says that Node no longer starts. It installs a per-user launch agent independent of the checkout. Checks run on login and hourly while awake. The Apple key stays on the Mac. Only the aggregate row goes to Postgres over SSH, as the app’s database user. A failed delivery is retried from `~/.appstoreconnect/kart-counts/` on the next successful check. An incomplete Apple response leaves the last good count in place.

Run `node apps/apple/scripts/testflight-counts.mjs` for a current count, or add `--sync` to record it. Check `~/Library/Logs/com.okgodoit.billionaire-kart.testflight.log` for failures. To stop collection, run `launchctl bootout "gui/$(id -u)/com.okgodoit.billionaire-kart.testflight"` and remove `~/Library/LaunchAgents/com.okgodoit.billionaire-kart.testflight.plist`.
