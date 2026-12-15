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
| The page | `server/.../Pages/Admin/Analytics.cshtml`, `server/.../Analytics/Queries.cs`, `wwwroot/admin/charts.js` | The figures, a visit's event list, and a CSV download. |

The file and the address say "tally" because content blockers drop requests whose address says "analytics".

Tracking runs only where the game has its server beside it (`SERVER_HOSTS` in `src/core/tally.js`): the live site and the local development server. On a plain file server, and in every automated check that uses one, it does nothing.

## What a visit records

A visit is one page load. The browser keeps a random **visitor** id in its own storage, so visits by the same browser can be counted as one person; the installed game on an iPhone has its own storage, so it counts as another. When the browser has an online player's cookie, the visit also carries that player's id.

Columns on `analytics_visits`: `started_at`, `last_seen_at`, `active_seconds` (time on screen), `events` (how many were stored), `automated` (a test browser or crawler; left out of the admin's figures), `standalone` (the installed game), `build` (the commit, live site only), `platform` (`ios`, `android`, `desktop`), `browser`, `device` (`phone`, `tablet`, `desktop`), `language`, `landing` (`home`, `room`, `challenge`, `track-page`), `referrer`, `referrer_host`, `utm_source`, `utm_medium`, `utm_campaign`, `user_agent`, and `context`.

`context` is everything the game said about the visit, as JSON: the above plus `nth` (this browser's visit number), `first` (when this browser first came), `screen`, `view`, `dpr`, `touch`, `cores`, `mem`, `net`, `tz`, `gpu`, `quality`, `quality_setting`, `music`, `sfx`, and `progress` (`races`, `wins`, `trophies`, `bests` from the save).

The native apps (iPhone, iPad, Android, and the desktop app) send `browser` `app`, may send `device` `tv` or `handheld` (Steam Deck), and add to `context`: `app` (`ios`, `ipados`, `android`, `windows`, `macos`, `linux`), `app_form`, `app_store` (`appstore`, `play`, `amazon`, `steam`, `direct`, `dev`), `app_version`, and `bundled`. The admin's **App** and **App from** cuts read `app` and `app_store`.

No network address is stored.

## Events

Each row of `analytics_events` has `visit_id`, `visitor_id`, `seq` (its number within the visit), `at`, `name`, and `props` (JSON).

| Name | When | Details |
|---|---|---|
| `boot` | The title screen has drawn | `ms` since the page began loading, `quality` |
| `screen` | A menu screen opens | `name`, `from`. Every screen, online ones included (`title`, `main`, `players`, `racers`, `setup`, `cups`, `tracks`, `pause`, `results`, `cupResults`, `options`, `howto`, `items`, `records`, `online`, `onlineRoom`, …) |
| `race_start` | A race someone on this screen drives begins | `race` (this visit's race number; the race's laps and end carry the same one), `track`, `mode` (`race`, `cup`, `timetrial`), `online`, `cc`, `level`, `laps`, `players` (on this screen), `racers`, `field`, `humans`, `controls` (`touch`, `keyboard`, `pad` per player), `cup`, `cup_race`, `public`, `challenge`, `settings` (`quality`, `tilt`, `auto_go`, `flick`, `smart_steer`, `auto_trick`, `shake`, `map`) |
| `lap` | A local player completes a lap | the race's fields, plus `racer`, `lap`, `time`, `rank`, `at` (race clock) |
| `race_end` | The race finishes, or is left or restarted | the race's fields, plus `outcome` (`finished`, `quit`, `restart`), `race_time`, and for the screen's best player `rank`, `finished`, `time`, `best_lap`, `progress` (0 to 1); totals `rescues`, `walls`, `hits_taken`, `hits_given`; `fps`, `slow_frames` (share of frames slower than 30 a second), `pauses`, `quality`; and `p`, one entry per local player with `racer`, `rank`, `finished`, `time`, `best_lap`, `lap_times`, `progress`, `hits_given`, `hits_taken`, `drifts`, `boosts`, `coins`, `items`, `overtakes`, `top_speed`, `airtime`, `rescues`, `walls`, `tricks`, `used` (items used, by id), `hit_by` and `hit_with` (hits, by item), `rating_change` (online) |
| `cup_start`, `cup_end` | A cup begins; its last race ends | `cup`, `cc`, `level`, `players`; at the end `rank`, `points`, `stars` |
| `share` | The Share button is tapped | `how` (`shared`, `copied`, `saved`, `failed`, `preparing`, `again`), `mode`, `track`, `cup`, `cc`, `rank`, `racer` |
| `challenge_open` | A shared result's challenge shows on the title | `id`, `mode`, `track`, `cup`, `cc` |
| `install_open`, `install_prompt`, `installed` | The get-the-app sheet opens; the browser's own prompt is answered; the game is installed | `kind`, `room`, `has_app`; `outcome` |
| `online_connect` | Going online works or fails | `ok`, `ms`, or `was`, `in_room`, `racing` |
| `room_enter` | The player is in a room | `public`, `by` (`create`, `join`, `find`), `members`, `phase`, `mode` |
| `quality_drop` | Automatic quality steps down | `from`, `to`, `track`, `attract` |
| `error` | A script error or unhandled rejection (10 a visit at most) | `message`, `where`, `stack` |

A race with a `race_start` and no `race_end` was abandoned by closing or leaving the page; its `lap` events say how far it got. The `analytics_races` view pairs each start with its end and calls such a race `closed`; its columns are `visit_id`, `visitor_id`, `at`, `track`, `mode`, `online`, `cc`, `level`, `players`, `racer`, `controls`, `laps`, `outcome` (`finished`, `quit`, `restart`, `closed`), `place`, `seconds`, `progress`, `rescues`, `walls`, and `fps`. The title screen's background race, spectating, and autopilot runs are not counted.

To record something new, call `track('some_name', { ... })` from the game. Names are lowercase with underscores; details are a small plain object. Nothing on the server needs to change.

## The page

`/admin/analytics` shows one **slice** of the data: a span of time (24 hours to a year), narrowed by whatever has been clicked. Everything on it is for that slice, beside the same span before it.

- The top says it in words: how many people played, how that compares, and what stands out (where visits are lost, the track with the most quitters, a slow device, new errors).
- Clicking a track card, a bar, or a table row narrows the whole page to that value; the chips under the heading show what it is narrowed to, and their ✕ widens it again. Narrowed to one track, the page adds where its races were given up and where players placed.
- **Break it down** cuts the slice by any dimension (track, racer, mode, engine class, CPU skill, controls, device, browser, how the visitor arrived, the linking site, new or returning, and more), with the same columns for each; a heading sorts by it.
- The address holds the whole state (`?days=30&track=davos&device=phone&by=racer&sort=quit`), so a view can be bookmarked.
- Days are UTC. A quit rate is called out at 20% once a track has 20 races (`AnalyticsModel`).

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

-- People who came back on a later day
SELECT count(*) FROM (
  SELECT visitor_id FROM analytics_visits WHERE NOT automated
  GROUP BY 1 HAVING count(DISTINCT date_trunc('day', started_at)) > 1) x;
```

## Limits

All three are settings in `/admin/settings` under Analytics: how long visits are kept (730 days), how many events one visit may store (5,000), and how many reports one network address may send in 10 minutes (1,200). A report is at most 64 KB and 100 events.
