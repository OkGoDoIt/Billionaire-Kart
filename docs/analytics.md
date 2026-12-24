# Analytics

The game keeps its own analytics: no outside service, no cookies of its own, nothing loaded from anywhere else. The game records what happens and posts it to the game's server, which stores it in Postgres. The admin's **Analytics** page (`/admin/analytics`) reads it, and keeps the details of each event. [Problem reports](problems.md) keep the full stack and trail separately.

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
| The page | `server/.../Pages/Admin/Analytics.cshtml`, `server/.../Analytics/Queries.cs`, `wwwroot/admin/charts.js` | The figures, a visit's event list, and a CSV download. |

The file and the address say "tally" because content blockers drop requests whose address says "analytics".

Tracking runs on the live site, the local development server, and in a native app with a configured server (`hasServer` in `src/core/server.js`). A plain file server on its own has no tracker.

### Offline play in the apps

The app writes events to its web view’s local storage as they happen, including race results and problem reports. It saves the visit again when the app pauses. Each chunk holds up to 100 events so a new lap only rewrites a small part of a long session. The queue shares a budget of one million serialized characters across visits. When it fills, the oldest chunks go first to leave space for game saves. If storage is unavailable, pending events stay in memory while the game is open.

The game retries on launch, on return to the foreground, and when a connection returns or changes. If a signal never arrives, it retries after 20 seconds, then 40, doubling up to five minutes. A failed connection, rate limit, or server outage leaves the events queued. The server answers with 204 when it accepts a batch. A login page returning 200 cannot acknowledge it. Invalid batches (400, 413, or 422) are discarded.

Replay keeps the original visit, event numbers, and times. The server places each event by its age at upload (up to 30 days), ignores duplicate visit and sequence pairs, and counts an earlier visit as last seen at its last event. Turning off statistics or successfully deleting online data clears the queue.

### From arrival to racing

The top of **Overview** and **Arriving** counts visits from the first recorded page, including people who leave without playing. **First pages** and **Links and launches** break down the totals. Select a destination to follow those visits in **Journeys**. A visit belongs to one group. Each percentage uses the visits in that group. Controller-only visits, resumes, and unknown origins appear separately. Filtering on a race hides the arrival comparison because it would exclude everyone who stopped earlier.

`src/site/visits.js` records the front page, track directory, individual guides, KartBench, the quiz, driver’s licenses, How to play, the TV guide, and the download guides. The first page goes into `context.first_page`. The first game link goes into `context.entry`. They answer different questions. Each subsequent page, including returning via Back, and each game link has its own event. A second page and a game link are independent actions before opening the game. Neither is required to race. Playing again in this report means starting another race after a finish in the same visit.

The tracker hands off the visit and its event numbers through this tab’s `bk-visit` for half an hour. A reload, a separate tab, and a new external arrival start separate visits. If a same-tab tap outruns the analytics import, the next matching destination can recover the page and press once. Script blocking, closed storage, or a missing referrer can leave a gap. A website-only visit has `opened` false and does not count towards game time, races, or returning players.

A room or result QR link requires a match to the sender’s recorded QR code of that kind. It identifies how a link was issued. Someone may have copied it instead of using a camera. Other room and result links keep their general labels. The report uses existing event codes and never needs a camera image. Web redirects and preview requests do not create separate website steps. A launch link can establish an app’s first destination. Opening a link in a running game leaves the first destination intact. Older visits use the earliest recorded page or a known launch type where available, otherwise unknown.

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

One choice can send several events with different steps. Count people or visits for each choice, not events.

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
| `back` | This browser had played before: its own count says so, or its save already had races (it played before the analytics existed) | `analytics_back(context)` |

To teach the functions a new site, replace the function in a migration and run the `source`, `channel`, and `back` parts of the `UPDATE` in the `AnalyticsDepth` migration; history is read again with the new rule. Leave `country` out of it: it may have come from an address that is no longer known.

Search engines no longer pass on the words searched for. The rare referrer that still carries them is shown on the page; for Google's, its Search Console is the only source.

The native apps (iPhone, iPad, Android, and the desktop app) send `browser` `app`, may send `device` `tv` or `handheld` (Steam Deck), and add to `context`: `app` (`ios`, `ipados`, `android`, `windows`, `macos`, `linux`), `app_form`, `app_store` (`appstore`, `play`, `amazon`, `steam`, `direct`, `dev`), `app_version`, `app_build` (the app's own build number), and `bundled`. The admin's **App** and **App from** cuts read `app` and `app_store`, and **App version** reads the version and the build, as in “1.0.0 (3100)”.

An app with the `deviceInfo` capability also says what no page can see. The game asks once it is up, and never while statistics are turned off. It is kept as sent in `context.hw`, every field optional: `model` (the hardware id), `maker`, `osVersion`, `apiLevel`, `arch`, `memoryMb`, `refreshHz`, `network`, `cellular` (`5g`, `lte`), `metered`, `dataSaver`, `lowPower`, `thermal` (`nominal` to `critical`), `launchMs`, `lastExit` (`reason` and `at`: how the run before ended; the same for every visit of one opening, so count it once), `installer`, `copy` (`shipped`, `downloaded`, or `kept`: which copy of the game is running), `update` (`result` and `at` of the last background update, and `ran`: the live update that is running in an app from a store), and `emulator` (a simulator: the visit is marked `automated`). An iPhone, iPad, or Apple TV only knows the `web_process` ending. No advertising or vendor id, device name, battery level, or precise location is asked for.

### Cities

`region`, `city`, `latitude`, and `longitude` (the city's position, to a tenth of a degree) come from the visit's network address, looked up as a report arrives (`Analytics/Cities.cs`). The lookup is in a file on the server: the address is sent nowhere and is not stored. The first answer stands for the whole visit.

- The files are DB-IP's free City Lite and, for the internet provider, ASN Lite, published on the first of each month. The server fetches them by itself into `Kart:CityDirectory` (`/var/lib/billionaire-kart/cities` in production), checks twice a day for a newer one, and keeps using the old one when a fetch fails. `/healthz` says which month is in use (`cities`). Without a file, visits have a country and no city.
- Its license asks that pages showing its answers credit it: the link at the foot of the Analytics pages.
- It is an estimate. Home and office connections are usually placed in the right city or one near it; a phone on mobile data can show its carrier's city, and a VPN or Apple's Private Relay shows theirs. The neighborhood the file adds to some cities is left off, because an address does not really say that.
- Visits from before this was added have no city, because their addresses were never kept.
- Locally, set `Kart__CityDirectory` to a folder to turn it on.

### Deleting a visitor

"Delete my online data" in Options (`src/core/erase.js`, `POST /api/player/delete`) removes every visit, event, and room stay of that device, and of any other device that carried the same player's cookie. The player's id also comes out of the `with` list in other people's `race_start` events. The device then forgets its visitor id, records nothing more that visit, and is a new visitor the next time. This button can only prove one device and one player, so it leaves the person's other devices alone.

**Delete data** in the admin (on somebody's page, or on **Players**) is for someone who writes in. It deletes the whole person (see **Who is one person**): every device with its visits and events, every online player with what hangs on it, the name you gave them, and your answers about them. It works for somebody who never went online, too. It asks first, with the number of devices, online names, and visits. A player that somebody else has used since is theirs, and stays. So does a race that others were in, without saying who this was.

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
| `challenge_open` | A shared result's challenge shows on the title | `id`, `mode`, `track`, `cup`, `cc` |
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

**The finish** is the end of the last lap (`Moment.AtTheLine`). `race_end` comes with the results, up to six seconds later, and whoever leaves in between has finished all the same: `analytics_races` and every figure count the race, with the place and time at the line. What only the results tell (frame rate, hits, items) is empty then. With several players on one screen the results decide. `closed` means only that no end arrived: the player left, the game crashed, or the race is still waiting in an open tab.

**Touch steering.** Each driver’s result records the setting that actually steered the kart over the race and separately for each completed lap. Values are `classic`, `smooth`, `linear`, `fixed`, `instant`, and `grip` (No drift). Other sources use `tilt` or `other`. Changing sources or settings while driving gives `mixed` for that interval. No turn leaves the field empty. No thumb positions are sent to analytics.

In Fun and balance, Touch steering counts races with a result, one local driver, and one observed touch setting. Quits and restarts count toward usage and the finish rate. Place excludes time trials. Performance figures use completed races. Filter by track and engine class to compare lap times. Last pick counts each person who drove at least two settings in that selection once, under the last one driven. This is a preference estimate. Paired phones count under the host’s identity.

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

The admin's **On a TV** page (`Analytics/Tv.cs`) counts them like this:

- **A move that worked** is a `tv_on` without a `tv_fail` of the same `nth`, and without `again`. **A move that failed** is a `tv_fail`.
- **A controller that fails more than 35 seconds after the move began** is no failed move. The apps wait 32 seconds at most for a controller, so this one had worked: the game was thrown off the TV.
- **Disconnecting is how people stop, too.** A `tv_off` with `why` `lost` counts as the TV cutting out only in the middle of a race, or when a TV was back within two minutes.
- **Play here in the guide** comes as `game`, or without a reason from an older app. A `tv_choice` `here` in the ten seconds before tells that the player did it.
- **A time without its `tv_off`** runs to the last sign of the visit, and its end reads "not recorded".
- **Races on a TV** are those with `tv` in any of their events. Only visits whose `context` has `tv` are looked through for them.
- **App version** is `app_version`, with `app_build` in brackets where the context has it.

**Race disconnects** counts each `online_lost` in the selected period. The next connection event in the same visit must be `online_back` to count a recovery, even when the return happened just beyond the period. **Connection failures** counts unsuccessful `online_connect` events. A connection that drops and recovers during a race can have no failed attempts.

A race that resumes after a long pause stays in its original visit so its laps and finish match its start. The pause adds no play time. When a `race_start` has no matching `race_end`, the outcome is unknown, and the reports say **No result received**. The latest race of a visit heard of in the last five minutes is still going on, and is left out. Its checkpoints, laps, and last `away` event show how far the reports got. The player may have left or the last batch may never have arrived. The `analytics_races` view pairs each start with its end and calls such a race `closed`; its columns are `visit_id`, `visitor_id`, `at`, `track`, `mode`, `online`, `cc`, `level`, `players`, `racer`, `controls`, `laps`, `outcome` (`finished`, `quit`, `restart`, `closed`), `place`, `seconds`, `progress`, `rescues`, `walls`, `fps`, `race_no`, `career`, `humans`, `field`, `room`, `gap`, `slow`, `hits_taken`, `hits_given`, `pauses`, `quality`, `ended_at`, and `detail` (each local player's details, as sent).

`analytics_people` has one row per person: `person_id`, `first_visit`, `first_at`, `known_before` (it had played before the analytics first saw it), the `channel`, `source`, `country`, `region`, `city`, `device`, `platform`, and `landing` of its first visit, and `visits`, `days` (different UTC days played), `seconds`, `last_at`, and `player_id` since. The title screen's background race, spectating, and autopilot runs are not counted.

To record something new, call `track('some_name', { ... })` from the game. Names are lowercase with underscores; details are a small plain object. Nothing on the server needs to change.

## The page

`/admin/analytics` shows one **slice** of the data: a span of time (24 hours to a year), narrowed by whatever has been clicked. Everything on it is for that slice, beside the same span before it where a comparison says something.

- **People who raced** counts distinct people who started a matching race in the span, including unfinished races and races on visits that began earlier. The comparison, chart, and breakdown count each person once per span, time bucket, or row. A person can appear in several hours and still count once for the day.
- **Visits** counts visits that began in the span and shows how many distinct people made them, including anyone who stayed in the menus. The overview funnel counts each person once and follows ordered steps across matching game visits. People, Journeys, and the arrival comparison include website-only arrivals. Journeys can explicitly count visits instead. Paths follow each person’s first qualifying visit, including visits without a recorded next step.
- Clicking a track card, a bar, or a table row narrows the whole page to that value; the chips under the heading show what it is narrowed to, and their ✕ widens it again. Narrowed to one track, the page adds where its races were given up and where players placed.
- **Break it down** cuts the slice by any dimension (track, racer, mode, engine class, CPU skill, controls, device, browser, how the visitor arrived, the linking site, new or returning, and more), with the same columns for each; a heading sorts by it.
- The address holds the whole state (`?days=30&track=davos&device=phone&by=racer&sort=quit`), so a view can be bookmarked.
- Days are the owner's own, from midnight to midnight in the time zone in the settings (Los Angeles until it is changed), and so is every date and time in the admin (`Settings/OwnerTime.cs`). A range is today and the days before it: 7 days are today so far and six whole days. A year is 52 weeks. 24 hours are this hour so far and the 23 before it. A day on which the clocks change has 23 or 25 hours and is one day.
- Each comparison is with the same number of days just before, up to the same time of day. It shows only where the earlier span is wholly on record and at least 30 people or races are behind both figures. A count that rose from nothing says **New**. The heading promises a comparison only when the page has one.
- Nothing is in a warning's color before it is about 20 races, people, or tries.
- Visit counts and durations belong to the period in which a visit started. Races belong to the period in which they started. Events use their own timestamps. A quit rate is called out at 20% once a track has 20 races (`AnalyticsModel`).

Analytics opens with compact controls. A comparison stays open as you move between gameplay reports until you close it or select one of its rows, columns, or cells.

**Add filter** offers the values seen in this period within the other filters. Visit choices include website arrivals even if nobody opened the game. **Compare by** puts two dimensions side by side. For example, [compare finish rates by track and route for people who used TestFlight](https://billionaire-kart.okgodoit.com/admin/analytics?tester=yes&rows=track&cols=via&measure=finish). Select a cell to apply both filters or a heading to apply one. The same selection follows you across the gameplay reports and into the events CSV.

To see who comes back, [compare week first seen with visit week](https://billionaire-kart.okgodoit.com/admin/analytics?rows=firstweek&cols=week&measure=people). Weeks start on Monday in the owner's time zone. **First arrival** and **First campaign** keep the original visit’s referral channel and campaign when someone returns another way.

People and game visits count once per cell. A person can appear in several cells. Choosing a race dimension counts the people and visits with a matching start in the period. Both race dimensions must match the same race. Rates show the number finished or quit out of all starts. A dash means there was no matching activity. Large comparisons show up to 20 rows and 10 columns, ranked by activity. Narrow the selection to see a smaller group.

The twelve gameplay sections share a slice. [TestFlight](#testflight) shows Apple’s totals separately.

| Section | Answers |
|---|---|
| Overview | How many played, what stands out, the tracks, and the cut-by-anything table. |
| People | People and their activity in the slice. Each opens a separate history page. |
| Journeys | A funnel of any steps, in order, by visit or by person over time, compared by any kind of visit; who stopped at each step; and where visits go next, one step at a time. |
| Network | Who told whom, who plays with whom, friend groups, and who spreads the game. See below. |
| Arriving | How people arrive, who sent them, where in the world they are, how far a first visit gets, and whether loading time costs players. |
| Coming back | New and returning people, repeat visits, time per person, and returns on days that fit within the selected range. |
| Sharing | A shared result's and a room link's way from the tap to a new player who races; installs. |
| Fun and balance | Racing again by the place taken, the very first race, wins by engine class and CPU skill, and how each track, racer, item, and way of driving plays. |
| Online | Rooms, people in a race, who races whom, race disconnects and reconnects, connection failures, and whether racing online brings people back. |
| On a TV | What goes wrong when the game moves to a TV, whether it confuses people, how much it is used, and where it works. Also the guides, Game Center, app offers, and the website's guides. See below. |
| Devices | Models, system versions, connections, and internet providers; how the game runs on each model; the apps, and how they last closed. |
| Health | Errors with their versions and browsers, frame rate by device and graphics chip, loading, and what failed to load. |

### On a TV

`/admin/analytics?view=tv` covers the game on a TV from our phone and tablet apps. The card at the top says what went wrong, who may have been confused, and how much it was used, in that order. The queries and the words for each code are in `Analytics/Tv.cs`, and **Playing on a TV** above has how moves, times, and races are counted.

- **People who played on a TV** had the game on one. The share under it is of the people who raced in the phone and tablet apps.
- **What goes wrong** has a row for each reason and app, and links to its problem and the latest visits. A TV that cut out has no problem of its own. Other problems that happened while the game was on a TV are in the same list.
- **Not reported** means that an older app did not say. **Not recorded** means that the last batch never came. A visit heard of in the last two and a half minutes reads **On the TV now**.

A sign of confusion is counted only where nothing later in the visit explains it:

| Sign | Counts |
|---|---|
| Left the guide without connecting | The Play on TV guide closed with nothing chosen in it, no TV there, and none found later in the visit. Phone and tablet apps only: a browser cannot tell of a TV. |
| Asked for help | Help opened in the guide or the TV connected panel, once for each reading. |
| Sent the game back within 30 seconds | Play here, 30 seconds or less after the game arrived. |
| A TV was there and the game never moved | Visits with a TV and no move. Leaves out failed moves, and people who chose to keep mirroring. |
| Nothing pressed for 45 seconds | `tv_idle`. |
| Three or more tries | Visits with three tries within ten minutes that the player asked for, or that failed. The app reconnecting by itself does not count. |

A visit that may still be going on (heard of in the last five minutes) is left out of the first and the fourth.

**From a connected TV to racing** counts people. Whoever got to a step was at those before it, also where an event of theirs is missing. **See who stopped** opens the same steps in Journeys, without the step for the first press.

**App offers** has a row for each place and kind of device: the visits that saw the offer, how many of those pressed it, and the share. A press on a phone opens Get the App, which counts what is pressed there, so the rows are no sum. The line above them counts people, each once.

**Guides on the website** says how many people opened each guide, and how many of those only read it and opened none of its choices.

**On a TV** is also a dimension of races, for **Break it down**, **Compare by**, and **Add filter**.

### One person

`/admin/analytics/person?id=<visitor>` (or `?player=<player id>`) is everything one person has done: how they first came and who brought them, the days they played, every race in order with how they are getting on, what they play on, whom they brought, and each visit told in words (`Analytics/Story.cs`). A **person** is every browser and app known to be the same one's; see **Who is one person**.

There is no public profile page in the game. What a player has in public is their name and valuation (on the Rich List) and the results they shared, and those are what the page shows and links to. **Delete data**, here or in `/admin/players`, removes everything on this page. A ban is the person's as well: it covers every online player of theirs, and one they make later, as soon as it is known to be theirs and a page of the admin that works that out has been opened (Analytics or Players). A player that two people have used, by your word, hands a ban on to neither of them.

### Who is one person

A **visitor** is one browser or one app. Figures about people count `person_id` on the visit, which joins the visitors of one person (`Analytics/SamePerson.cs`). Joining two different people is worse than missing a match, so only what is certain joins by itself:

| What | Notes |
|---|---|
| The same online player | The player cookie, or the app's token. |
| The same browser | A cookie the server sets, `bk_browser` (a random id, not readable by the page; `browser_id` on the visit). It outlives Safari clearing a site's storage after a week without a visit, which otherwise makes a returning player a new visitor. Since iOS 17.2 the game added to the Home Screen starts with a copy of Safari's cookies, so it joins the browser it was added from. |
| The same iCloud account | `context.hw.account`, a random id of our own that the Apple apps may keep in the player's iCloud and send: the same on one person's iPhone, iPad, and Mac. It is never a Game Center id, hashed or not: App Review Guideline 4.5.3 forbids relating people by those. |
| The admin says so | Ticked in the People list, or on a person's page. Kept in `person_links`. |

Everything else is a suggestion (`Analytics/Likeness.cs`), shown in the People section and on the person's page with its reasons, and joins nothing until the admin says so. It needs a device that looks the same (screen, system, model, chip), and then counts the same provider or city, one ending where the other begins, and the same link opened. Two people who were in a room together, or played at the same moment, are never suggested. Neither are two that were in two places, or on the clocks of two time zones, within less time than the journey takes. Nor are two different devices in one home: they are as likely two people as one.

People travel. Another time zone or city rules a match out only when the two devices have nothing else in common: once they have shared a provider in one city, a carrier, or a link, it only counts against them. Half a country shares a carrier, so that alone is never enough across time zones.

The admin's word outranks the rest, both ways. **Not the same** is remembered, and nothing joins those two again by itself; **Not them** takes one browser or app out of a person, and the others stay together and keep the name. Deleting a person's data deletes these answers too.

A phone carrier's addresses can be placed cities away (a phone in one state can show as a town in the next), so on mobile data a different city says nothing against two being one person, the same carrier says a little for it, and a person is shown where their other connections are. Nor does a shared carrier make a word-of-mouth guess.

What cannot be known: a browser and an app on one iPhone share nothing until the player goes online as the same player in both or the admin combines them, and neither do two browsers on one computer. When the games are in the stores, Google Play can pass a code from the website to the app (its install referrer); Apple has nothing like it.

New queries about people count `v.person_id`, never `visitor_id`. Every Analytics tab, CSV download, and the Players page refreshes the links. Automatic matches keep test installations that a rule recognized separate from real people. A visitor that turns out to be a simulator or a test browser is left out from its first visit on.

### Testing is left out

`automated` marks visits by machines and our own testing. They are stored for review and excluded from reports and CSV downloads. `Analytics/Testing.cs` decides: a driven or headless browser, a crawler or page fetcher that names itself, a simulator, a development build of an app, the browser pane in the Claude desktop app, an app on GitHub's machines, the Internet Archive renderer with SwiftShader and an unknown time zone, and these, which say nothing of themselves:

| Who (`left_out`) | Known by |
|---|---|
| Apple's App Review (`review`) | Our iPhone or iPad app on Apple's own network, on a cable (`hw.network` is `wired`), and not from TestFlight |
| A service that opens the game in a rented browser each day (`rented`) | Linux on Leaseweb's network, with a slice of an NVIDIA L40S card (`gpu`), and a page as large as the screen |
| Safari in an iPhone simulator (`simulator`) | An iPhone with 8 or more `cores` and no HDR screen (`prefs.hdr`), and not Brave, which makes the number up |
| Facebook's look at a posted link (`crawler`) | On Facebook's network, an iPhone that tells its memory (`mem`), or Windows by name and Linux in `ua` |

The reason is kept with the visit (`left_out`), and **Not players** in the People section shows everybody left out by reason.

A rule needs something that no person's device says. A network, a VPN, Private Relay, or a rented computer is not enough: people play from all of these. Check what devices "never" do against the browser's source and this year's hardware, and ask for two independent signs. A rule that took Chrome with touch on a Mac for a disguise would have left out everybody with a touchscreen MacBook Pro (on sale since November 6, 2026; Chrome reports 16 `maxTouchPoints` there).

A new rule needs a migration that marks the visits already stored (`RealPlayers` is one).

Once one visit of a browser or app is marked, all of its visits are, earlier and later. The admin can mark anyone else (**Leave out as testing**, on their page), and take it back (**Count them**).

That word is about the person, and outranks the rules. It is kept in `person_links`, with a fixed id (`Testing.Word`) in place of a second visitor. A new browser, app, or online player that turns out to be theirs is left out as well. Somebody who is counted stays counted, whatever a rule guesses from their network or browser. Only a visit that says itself that nobody was playing (a driven browser, a simulator, or a development build) stays out even then, and takes no other visit with it. What someone who is left out does online still shows in Players, Races, Shares, the dashboard, and the Rich List.

**Not players** in the People section lists who was left out, so that nobody real is among them. The dashboard's newest players and the Players page leave out players that only tests made.

A real browser that an agent drives on somebody's computer says nothing about it, and neither does a finished app run by hand on a test machine: mark those on their page.

### Who told whom

Every link the game hands out carries a short code, `?i=` and ten letters and digits (`src/core/links.js`). A code says nothing by itself; whose it is, is only in the statistics. While statistics are turned off there are none. There are two kinds:

- **One for each sending**: a tap on Share or on a room's Share link makes a new code, and `share` and `invite` say which. So each message somebody sent can be followed to everyone who opened it.
- **One for each device**: from the first press on, the address bar (and the address a phone's own Share menu takes) carries the device's standing code, so a copied address can be traced too. It is not the visitor id, which is never shown to anyone, because that id is the proof for deleting someone's data.

`Analytics/Network.cs` builds a fresh graph for the selected range and filters. Individual history pages cache the full graph for up to a minute. Somebody was **brought** by the owner of the code in the link they came by on their first day; failing that, by whoever shared the result, whoever ran the room they joined, or whoever's screen their phone was a controller for. **Word of mouth, probably** is a guess and is marked as one everywhere: someone who came with no link, and first played from a city and provider where one of at most three others had played in the two days before. Where that friend is now, or has played since, makes no difference.

**Closeness** goes from 0 to 100 and adds up days together, races, time in friends' rooms, playing on one screen, and links opened (`Tie.Parts` has what each counts for); it fades by half for every 90 days without anything new. People who only met in a public room have no tie, as the game put them there. **Friend groups** are found by the Louvain method, so two groups with one friend in common stay two. **Pull** orders the people who spread the game most.

`room_stays` has a row for each player's time in a room, written by the server as they leave (`Rooms/RoomLog.cs`). `link_views` has a row for each time a shared result's link is asked for; an app that makes a preview asks by itself and says which app it is, and so where the link was pasted. `/admin/analytics/pair?a=&b=` is everything about two people: how close, every time they played together, the friends they share, and who stands between them when they have never met.

### Names

The admin can give anyone a name of its own (**Name this person**, on their page), for friends it wants to recognize. It shows with a star on every admin page in place of the player name, and the People section lists named people seen in the selected range. It is kept in `known_people`, and nothing the game or the website reads has it. It belongs to the person, so it follows them to another browser with the same player, stays with them when you take a device out (**Not them**), and goes when their data is deleted.

A name someone types in a friends' room is kept with that stay (`room_stays.name`, the last one when they change it). The one they use most stands in for their player name across the admin, in quotes, and their page lists them all with how often and when. The order is: the admin's own name, the typed one, the player name. Only the admin's pages read these; they go when the player's data is deleted.

### Small pictures

What can be a shape is one (`Pages/Admin/Viz.cs`, `_Twins.cshtml`): twelve weeks as twelve columns, a count of people or wins as dots, an average place as a point between 1st and 8th, two sets of figures as paired bars, closeness as two circles, and dates as dots on a line. Use these before adding a column of numbers.

### Funnels

The steps are in `Moment.All` (`Analytics/Journeys.cs`): a label and the SQL that recognizes the event. To add one, add a line. Steps are taken in order and other things may happen between them. The period's events are read once and put in order for each person or visit, so a funnel's time grows with the events. Keep it that way: a step that looks up a person's visits again makes it grow with their square, which took Overview past the 30 second limit at a few thousand visits. By visit, every step has to happen in the same visit; by person, after the preceding step and before the window ends, counted from their first visit in the span. "Came back another day" follows people by its nature.

In **Journeys**, choose **From the front page** or **Race progress** and compare by **First Play link**, **Starting track**, or **Racer card**. The visit keeps the first choice in `context.entry` across pages in the same tab. Each later click has its own `press`. No selection is inferred for old visits. A quick race skips the menu and can start before `boot`, so the overview accepts a race start at both steps.

**Race progress** counts visits reaching each milestone in order. To follow a single race, pair the visit ID and race number. **After a quick start** counts people who finish, play again, and return at least 24 hours later within the selected dates. Comparisons by person use the first matching visit in the period. In Journeys, a first page, game link, campaign, or referrer filter selects the cohort. A later return can arrive by another route. Use individual steps for the Main menu shortcut, replays, next tracks, and sharing. A saved picture and a cancelled share are separate from sharing or copying a link.

An accepted install prompt, a browser-confirmed install, a store visit, and a later launch in the installed game are separate steps. A store link cannot confirm a download. Counting a return in another browser or the app requires an existing person match.

How the figures are defined:

- **New** is a person's first visit, unless the save already had races. **Came back** is a visit a day or more after an earlier one began.
- **Day N** (Coming back) is the 24 hours beginning N days after a person's first visit began; only people far enough along to have had that day are counted.
- **Returning people** were already known on their first matching visit. **Visited more than once** counts anyone with multiple matching game visits, even if they first arrived in this period. The trend counts people once per hour, day, or week.
- **New people from links** arrived first by a link the game made: a shared result or a room link. They are among the people who played, so their share of all people says how many of the players a friend brought, and never passes 1.
- **Players who share** is of the people who finished a race in the span: those of them who sent, copied, or saved a result.
- **How people arrive**, **Who sent them**, **Tagged links**, and **Searches** count everybody who came, also those who read the website and left. **Opened the game** stands beside it, and the share that raced is of all of them. A tag of `reddit` and a visit from Reddit without one are the same source (`Sources` in `Queries.cs`).
- **Won** is out of every race started that could be won and is over. Out of the finishes alone, a race that most people quit would look easy.
- **Online races** count once each, though every player's device reports its own start: starts in one room, on one track, within a minute of each other.
- Narrowed to certain races, errors, lost pictures, failed files, and disconnects count where they happened in one of those races. Rooms and connections belong to no race, and are hidden then.
- **Loading** leaves out a visit that begins by coming back to an open game (`landing` `resume`), and the funnels take that game as loaded.
- **Raced again** counts single races on this device followed by another race in the same visit; a cup or an online room carries on by itself.

A section's queries are in `Analytics/Reports.cs`; each returns rows of one shape (`Cut`) and says what its letters hold.

To add a dimension, add a line to `Dimension.All` in `Queries.cs`: its label, whether it describes a race or a visit, and its SQL.

This design was chosen from three mockups (an answer-first brief, a filter-and-split workbench, and a picture board of tracks); it is the brief's top, the board's track cards, and the workbench's click-to-narrow table. New admin pages should reuse its pieces in `admin.css` (`.card`, `.stat`, `.bars-list`, `.pivot`, `.seg`, `.chip`) and `charts.js` (`<bk-trend>`, `<bk-spark>`).

## Asking your own questions

The admin page's **Download matching events** link gives events in the range for matching non-test visits, with the visit columns and consolidated `person_id`. For anything else, ask Postgres. `analytics_num(jsonb)` reads a detail as a number and gives NULL for anything that is not one.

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

The admin's suggested person matches exclude device observations from native apps and the Store edition before grouping visits. Other copies of the game have no statistics switch.

## Limits

Under Analytics, `/admin/settings` has your time zone and three limits: how long visits are kept (730 days), how many events one visit may store (5,000), and how many reports one network address may send in 10 minutes (1,200). A report is at most 64 KB and 100 events.

## TestFlight

[Analytics → TestFlight](https://billionaire-kart.okgodoit.com/admin/analytics?view=testflight) uses App Store Connect, independently of game visits and their filters. The chart takes the latest count in each hour, day, or week. Filters from the other sections do not change this one, and are still there when you go back. Gaps mean the Mac missed a check. There is no history before the first observation.

- **Signed up** counts external testers in Apple’s `ACCEPTED` or `INSTALLED` state. **Installed** counts testers with an installed build, once across devices and updates. Both numbers can fall when someone leaves.
- Each app tester counts once, including people in multiple groups. Exclude internal-only and revoked testers. Reserve room for pending invitations, including assigned testers waiting for an invitation.
- [Apple’s limit](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers) is 10,000 external testers shared by iOS and macOS. Available spots use the tighter of the app cap and the Friends public link limit. Link counts use current group members with the public link invitation type. Apple’s separate 30-day acceptance report can differ.
- Overview warns at 10% remaining, when the link is disabled, or after two days without an update. The checks stop while the Mac sleeps, so a shorter gap says nothing. Check the group in App Store Connect before removing a full link from any listings. The collector never changes the link.

### Exploring game activity

The TestFlight tab links to three views of the game’s own records.

- [First seen via TestFlight](https://billionaire-kart.okgodoit.com/admin/analytics?view=people&firstvia=testflight) follows people whose earliest recorded visit was through TestFlight. An earlier website arrival counts even if they never opened the game on it.
- [Everyone who used TestFlight](https://billionaire-kart.okgodoit.com/admin/analytics?view=people&tester=yes) includes all their matching activity, even on other devices or before their first TestFlight visit. Each period looks back through recorded history up to its end.
- [TestFlight visits only](https://billionaire-kart.okgodoit.com/admin/analytics?via=testflight) counts activity on visits that reported TestFlight.

The iPhone and iPad apps can report `hw.installer=testflight`. Apple builds without that signal, including the current Mac app, appear as **Apple app (source unknown)**. The older **App from** filter still groups both under Apple. These reports use the game’s existing person links and exclude automated activity. They cannot match an Apple tester to a player, distinguish internal and external testers, or see play with diagnostics off.

### Hourly checks

On the Mac with the uploader’s `~/.appstoreconnect` configuration, Node 24.14.1 from nvm, and the same SSH access as `ops/deploy.sh`, run `ops/install-testflight-counts.sh` after deploying the migration. It prints the Node that the job will run: nvm’s, or the first one on the `PATH` that starts and can run the collector. Without one, it installs nothing. Run it again when either script changes or the log says that Node no longer starts. It installs a per-user launch agent independent of the checkout. Checks run on login and hourly while awake. The Apple key stays on the Mac. Only the aggregate row goes to Postgres over SSH, as the app’s database user. A failed delivery is retried from `~/.appstoreconnect/kart-counts/` on the next successful check. An incomplete Apple response leaves the last good count in place.

Run `node apps/apple/scripts/testflight-counts.mjs` for a current count, or add `--sync` to record it. Check `~/Library/Logs/com.okgodoit.billionaire-kart.testflight.log` for failures. To stop collection, run `launchctl bootout "gui/$(id -u)/com.okgodoit.billionaire-kart.testflight"` and remove `~/Library/LaunchAgents/com.okgodoit.billionaire-kart.testflight.plist`.
