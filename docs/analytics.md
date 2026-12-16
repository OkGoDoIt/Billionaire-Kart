# Analytics

The game keeps its own analytics: no outside service, no cookies of its own, nothing loaded from anywhere else. The game records what happens and posts it to the game's server, which stores it in Postgres. The admin's **Analytics** page (`/admin/analytics`) reads it, and everything is kept as sent so new questions can be asked of old data.

It is best effort on purpose. The game never waits on it and never fails because of it; an event that cannot be sent is kept in the browser and sent on a later visit; a batch that arrives twice is stored once.

## The pieces

| Piece | Where | What it does |
|---|---|---|
| The tracker | `src/core/tally.js` | `track(name, details)` queues an event; `context({...})` adds to what is known about the visit. Sends a batch every 10 seconds while there is something to send, once a minute otherwise (so the server knows the game is still open), and when the page is hidden. |
| The race's part | `src/game/race-tally.js` | Turns one race into `race_start`, `lap`, and `race_end`. |
| The endpoint | `server/.../Web/Tally.cs` | `POST /api/tally`. Checks sizes and names, places each event in time, stores it. |
| The tables | `analytics_visits`, `analytics_events` | One row per visit (a page load), one row per event. |
| The tables | `analytics_races` (a view) | One row per race: what its start said and how its end says it went. |
| The tables | `analytics_people` (a view) | One row per browser: how it first arrived and how much it has played since. |
| The tables | `analytics_zones` | Which country each time zone is in. |
| The functions | `analytics_referrer`, `analytics_channel`, `analytics_source`, `analytics_back` | What sent a visit and how it arrived, worked out in the database. |
| The page | `server/.../Pages/Admin/Analytics.cshtml`, `server/.../Analytics/Queries.cs`, `wwwroot/admin/charts.js` | The figures, a visit's event list, and a CSV download. |

The file and the address say "tally" because content blockers drop requests whose address says "analytics".

Tracking runs only where the game has its server beside it (`hasServer` in `src/core/server.js`): the live site and the local development server. On a plain file server, and in every automated check that uses one, it does nothing.

## What a visit records

A visit is one stretch of play: a page load, or a return to a game left open after 30 minutes or more off screen (the usual rule for a session; such a visit's `landing` is `resume`, and so is that of a page that reloaded itself for a new version). The browser keeps a random **visitor** id in its own storage, so visits by the same browser can be counted as one person; the installed game on an iPhone has its own storage, so it counts as another. When the browser has an online player's cookie, the visit also carries that player's id.

Columns on `analytics_visits`: `started_at`, `last_seen_at`, `active_seconds` (time on screen), `events` (how many were stored), `automated` (a test browser or crawler; left out of the admin's figures), `standalone` (the installed game), `build` (the commit, live site only), `platform` (`ios`, `android`, `desktop`), `browser`, `device` (`phone`, `tablet`, `desktop`), `language`, `landing` (`home`, `room`, `challenge`, `track-page`), `referrer`, `referrer_host`, `utm_source`, `utm_medium`, `utm_campaign`, `user_agent`, and `context`.

`context` is everything the game said about the visit, as JSON: the above plus `nth` (this browser's visit number), `first` (when this browser first came), `screen`, `view`, `dpr`, `touch`, `cores`, `mem`, `net`, `tz`, `tzo` (minutes ahead of UTC), `gpu`, `quality`, `quality_setting`, `music`, `sfx`, `cached` (the game's files came from the device), `share` and `room` (the shared result or room whose link brought the visit), and `progress` (`races`, `wins`, `trophies`, `bests` from the save).

Four more columns are worked out by the database as each report arrives, from the fields above:

| Column | What | From |
|---|---|---|
| `country` | Two-letter country | The visit's network address (see **Cities** below); where that says nothing, the device's time zone (`tz`), through `analytics_zones`. |
| `channel` | The kind of arrival: `invite` (a room link), `share` (a shared result), `resume`, `campaign` (a tagged link), `page` (a track's page), `search`, `social`, `chat`, `assistant`, `portal`, `site`, `app` (the installed game), `direct` | `analytics_channel(...)` |
| `source` | The name of what sent it: the `utm_source` of a tagged link, else the site (`Google`, `Reddit`, `Hacker News`, or the host), else the app whose built-in browser it is (`Instagram`, `TikTok`). Null when nothing says. | `analytics_source(...)` |
| `back` | This browser had played before: its own count says so, or its save already had races (it played before the analytics existed) | `analytics_back(context)` |

To teach the functions a new site, replace the function in a migration and run the `source`, `channel`, and `back` parts of the `UPDATE` in the `AnalyticsDepth` migration; history is read again with the new rule. Leave `country` out of it: it may have come from an address that is no longer known.

Search engines no longer pass on the words searched for. The rare referrer that still carries them is shown on the page; for Google's, its Search Console is the only source.

The native apps (iPhone, iPad, Android, and the desktop app) send `browser` `app`, may send `device` `tv` or `handheld` (Steam Deck), and add to `context`: `app` (`ios`, `ipados`, `android`, `windows`, `macos`, `linux`), `app_form`, `app_store` (`appstore`, `play`, `amazon`, `steam`, `direct`, `dev`), `app_version`, and `bundled`. The admin's **App** and **App from** cuts read `app` and `app_store`.

### Cities

`region`, `city`, `latitude`, and `longitude` (the city's position, to a tenth of a degree) come from the visit's network address, looked up as a report arrives (`Analytics/Cities.cs`). The lookup is in a file on the server: the address is sent nowhere and is not stored. The first answer stands for the whole visit.

- The file is DB-IP's free City Lite, published on the first of each month. The server fetches it by itself into `Kart:CityDirectory` (`/var/lib/billionaire-kart/cities` in production), checks twice a day for a newer one, and keeps using the old one when a fetch fails. `/healthz` says which month is in use (`cities`). Without a file, visits have a country and no city.
- Its license asks that pages showing its answers credit it: the link at the foot of the Analytics pages.
- It is an estimate. Home and office connections are usually placed in the right city or one near it; a phone on mobile data can show its carrier's city, and a VPN or Apple's Private Relay shows theirs. The neighborhood the file adds to some cities is left off, because an address does not really say that.
- Visits from before this was added have no city, because their addresses were never kept.
- Locally, set `Kart__CityDirectory` to a folder to turn it on.

### Deleting a visitor

"Delete my online data" in Options (`src/core/erase.js`, `POST /api/player/delete`) removes every visit and event of that device, and of any other device that carried the same player's cookie. The player's id also comes out of the `with` list in other people's `race_start` events. The device then forgets its visitor id, records nothing more that visit, and is a new visitor the next time. Nightly database dumps keep a copy for 14 days, and the host's weekly snapshots for about four weeks.

## Events

Each row of `analytics_events` has `visit_id`, `visitor_id`, `seq` (its number within the visit), `at`, `name`, and `props` (JSON).

| Name | When | Details |
|---|---|---|
| `boot` | The title screen has drawn | `ms` since the page began loading, `quality`, `first_byte`, `page_ready`, `files`, `kb` (fetched over the network) |
| `away`, `back` | The game leaves the screen (a tab switch, the phone locked, the page closed); it returns within 30 minutes | `screen`, `racing`, `track`; `after` (seconds away) |
| `screen` | A menu screen opens | `name`, `from`. Every screen, online ones included (`title`, `main`, `players`, `racers`, `setup`, `cups`, `tracks`, `pause`, `results`, `cupResults`, `options`, `howto`, `items`, `records`, `online`, `onlineRoom`, …) |
| `race_start` | A race someone on this screen drives begins | `race` (this visit's race number; the race's laps and end carry the same one), `track`, `mode` (`race`, `cup`, `timetrial`), `online`, `cc`, `level`, `laps`, `players` (on this screen), `racers`, `field`, `humans`, `controls` (`touch`, `keyboard`, `pad`, or `phone`, a phone used as a controller, per player), `cup`, `cup_race`, `public`, `challenge`, `career` (races the save had finished before), `settings` (`quality`, `tilt`, `auto_go`, `flick`, `smart_steer`, `auto_trick`, `shake`, `map`, `portrait`); online also `room` (its code), `with` (the other people's player ids), `host` |
| `lap` | A local player completes a lap | the race's fields, plus `racer`, `lap`, `time`, `rank`, `at` (race clock) |
| `race_end` | The race finishes, or is left or restarted | the race's fields, plus `outcome` (`finished`, `quit`, `restart`), `race_time`, and for the screen's best player `rank`, `finished`, `time`, `best_lap`, `progress` (0 to 1), `gap` (seconds behind the winner; for the winner, seconds ahead of second, as a negative); totals `rescues`, `walls`, `hits_taken`, `hits_given`; `fps`, `slow_frames` (share of frames slower than 30 a second), `pauses`, `quality`; and `p`, one entry per local player with `racer`, `rank`, `finished`, `time`, `best_lap`, `lap_times`, `progress`, `hits_given`, `hits_taken`, `drifts`, `boosts`, `coins`, `items`, `overtakes`, `top_speed`, `airtime`, `rescues`, `walls`, `tricks`, `ranks` (place at the end of each lap), `used` (items used, by id), `hit_by` and `hit_with` (hits, by item), `rating_change` (online) |
| `cup_start`, `cup_end` | A cup begins; its last race ends | `cup`, `cc`, `level`, `players`; at the end `rank`, `points`, `stars` |
| `share` | The Share button is tapped | `how` (`shared`, `copied`, `saved`, `failed`, `preparing`, `again`), `id` (the shared link's id; a visit it brings carries the same id as its `share`), `mode`, `track`, `cup`, `cc`, `rank`, `racer` |
| `challenge_open` | A shared result's challenge shows on the title | `id`, `mode`, `track`, `cup`, `cc` |
| `install_open`, `install_prompt`, `installed` | The get-the-app sheet opens; the browser's own prompt is answered; the game is installed | `kind`, `room`, `has_app`; `outcome` |
| `online_connect` | Going online works or fails | `ok`, `ms`, or `was`, `in_room`, `racing` |
| `room_enter` | The player is in a room | `room` (its code), `host`, `public`, `by` (`create`, `join`, `find`), `members`, `phase`, `mode` |
| `invite` | The room's Share link button is tapped | `room`, `how` (`shared`, `copied`, `cancelled`), `members` |
| `gl_lost`, `gl_back` | The device takes the drawing surface away (a phone short of memory); it comes back | `racing`, `track`, `quality` |
| `load_fail` | A picture, sound, or script did not load (10 a visit at most) | `tag`, `src`, `online` |
| `quality_drop` | Automatic quality steps down | `from`, `to`, `track`, `attract` |
| `error` | A script error or unhandled rejection (10 a visit at most) | `message`, `where`, `stack` |

A race with a `race_start` and no `race_end` was abandoned by closing or leaving the page; its `lap` events say how far it got. The `analytics_races` view pairs each start with its end and calls such a race `closed`; its columns are `visit_id`, `visitor_id`, `at`, `track`, `mode`, `online`, `cc`, `level`, `players`, `racer`, `controls`, `laps`, `outcome` (`finished`, `quit`, `restart`, `closed`), `place`, `seconds`, `progress`, `rescues`, `walls`, `fps`, `race_no`, `career`, `humans`, `field`, `room`, `gap`, `slow`, `hits_taken`, `hits_given`, `pauses`, `quality`, `ended_at`, and `detail` (each local player's details, as sent).

`analytics_people` has one row per browser: `visitor_id`, `first_visit`, `first_at`, `known_before` (it had played before the analytics first saw it), the `channel`, `source`, `country`, `region`, `city`, `device`, `platform`, and `landing` of its first visit, and `visits`, `days` (different UTC days played), `seconds`, `last_at`, and `player_id` since. The title screen's background race, spectating, and autopilot runs are not counted.

To record something new, call `track('some_name', { ... })` from the game. Names are lowercase with underscores; details are a small plain object. Nothing on the server needs to change.

## The page

`/admin/analytics` shows one **slice** of the data: a span of time (24 hours to a year), narrowed by whatever has been clicked. Everything on it is for that slice, beside the same span before it.

- The top says it in words: how many people played, how that compares, and what stands out (where visits are lost, the track with the most quitters, a slow device, new errors).
- Clicking a track card, a bar, or a table row narrows the whole page to that value; the chips under the heading show what it is narrowed to, and their ✕ widens it again. Narrowed to one track, the page adds where its races were given up and where players placed.
- **Break it down** cuts the slice by any dimension (track, racer, mode, engine class, CPU skill, controls, device, browser, how the visitor arrived, the linking site, new or returning, and more), with the same columns for each; a heading sorts by it.
- The address holds the whole state (`?days=30&track=davos&device=phone&by=racer&sort=quit`), so a view can be bookmarked.
- Days are UTC. A quit rate is called out at 20% once a track has 20 races (`AnalyticsModel`).

The page has seven sections, each looking at the same slice (the address's `view`):

| Section | Answers |
|---|---|
| Overview | How many played, what stands out, the tracks, and the cut-by-anything table. |
| Arriving | How people arrive, who sent them, where in the world they are, how far a first visit gets, and whether loading time costs players. |
| Coming back | People in a day, a week, and a month; who is new, still playing, or back; the share of new people who play again on day 1, 3, 7, 14, and 30; how often and when people play. |
| Sharing | A shared result's and a room link's way from the tap to a new player who races; new players per player; installs. |
| Fun and balance | Racing again by the place taken, the very first race, wins by engine class and CPU skill, and how each track, racer, item, and way of driving plays. |
| Online | Rooms, people in a race, who races whom, and whether racing online brings people back. |
| Health | Errors with their versions and browsers, frame rate by device and graphics chip, loading, and what failed to load. |

How the figures are defined:

- **New** is a browser's first visit, unless its save already had races. **Came back** is a visit a day or more after an earlier one began.
- **Day N** (Coming back) is the 24 hours beginning N days after a person's first visit began; only people far enough along to have had that day are counted.
- **Still playing** and **back after a break** compare a week (or, for a span of a week or less, a day) with the one before it.
- **New players per player** is the new people who arrived by a link the game made (a shared result or a room link) and raced, for each person who played. Above 1, the game grows by itself.
- **Raced again** counts single races on this device followed by another race in the same visit; a cup or an online room carries on by itself.
- The comparison figures under some tiles (70% of first visits reaching a race, 10 to 15% back on day 1, a day's share of the month at 8 to 20%, 99.9% of visits without an error) are what web-game portals and mobile-game reports publish; they are a yardstick, not a target. Their sources are in the pull request that added them.

A section's queries are in `Analytics/Reports.cs`; each returns rows of one shape (`Cut`) and says what its letters hold.

To add a dimension, add a line to `Dimension.All` in `Queries.cs`: its label, whether it describes a race or a visit, and its SQL.

This design was chosen from three mockups (an answer-first brief, a filter-and-split workbench, and a picture board of tracks); it is the brief's top, the board's track cards, and the workbench's click-to-narrow table. New admin pages should reuse its pieces in `admin.css` (`.card`, `.stat`, `.bars-list`, `.pivot`, `.seg`, `.chip`) and `charts.js` (`<bk-trend>`, `<bk-spark>`).

## Asking your own questions

The admin page's **Download every event (CSV)** link gives every event in the range with its visit's columns. For anything else, ask Postgres. `analytics_num(jsonb)` reads a detail as a number and gives NULL for anything that is not one.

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

In the App Store's edition of the game ([native/app-store-edition.md](native/app-store-edition.md)) statistics are on, as everywhere else, and the player can turn them off: **Share play statistics** in Options. Nothing asks about it at launch. A visit's `context` has `"edition": "store"`. Off means nothing is recorded, kept, or sent, script errors included. Turning it off also drops whatever had not been sent and forgets the visitor id, so turning it on again begins a new visitor's first visit. The answer is kept in the browser's storage and in the save (`settings.statistics`), because the app keeps the save even when the web view's storage is emptied.

What was sent before stays on the server under the old visitor id. Every other copy of the game has no switch.

## Limits

All three are settings in `/admin/settings` under Analytics: how long visits are kept (730 days), how many events one visit may store (5,000), and how many reports one network address may send in 10 minutes (1,200). A report is at most 64 KB and 100 events.
