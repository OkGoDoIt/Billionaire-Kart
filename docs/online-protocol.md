# Online play: architecture and wire protocol

This is the contract between the game client (`src/net/`) and the server (`server/`). Design background and research are in issue #340. If the two sides disagree, this file is right; change it first.

## The model in one paragraph

Every device runs the whole race locally, as it does offline. Each kart has exactly one **owner**: the device that simulates it for real. A device steps the karts it owns from real input (or from an AI driver) and broadcasts their state 30 times a second. Every other kart on that device is a **puppet** placed from the owner's broadcasts. Anything that happens *to* a kart (a hit, a pickup, a squash) is decided by that kart's owner and nobody else: what hits you on your screen hits you. The server never simulates. It owns rooms, who is in them, the shared clock, who owns which kart, the finishing order, and ratings, and it relays everything else without looking inside.

Why not lockstep: `Math.sin` and friends differ bit for bit between Node, Chrome, and Safari, so the same race diverges within a tenth of a second (measured, #340).

## Offline must not change

Every hook in the simulation is behind `race.net` (null offline). With `race.net == null` the simulation must behave exactly as before: `npm run test:race` passes unchanged.

## Transport

One WebSocket per device: `wss://<host>/ws`. The player is identified by the `bk_player` cookie (see HTTP below). A native app's page runs on the app's own origin, where that cookie is never sent: it offers the subprotocols `bk` and `bk.<token>` instead, and the server answers `bk`.

- **Text frames** are JSON objects with a `t` field. Reliable and ordered.
- **Binary frames** are kart snapshots. The server reads only the fixed header and relays the frame unchanged to every other device in the room.
- Size limits: text 4 KB, binary 256 bytes. The server drops the connection on a larger frame or on more than 400 frames a second.
- `PROTO = 1`. The client sends it in `hello`; a server that does not support it answers `{t:"old"}` and the client must reload itself to update.
- `hello` also names the client's **race version**, and the server admits only one that the site has ("One version per race" below).

### One version per race

Everyone in a race must run the same version of the code that decides it: tracks, physics, items, kart stats, AI, and netcode. The design, with every case, is in [native/offline-updates.md](native/offline-updates.md).

- The **race version** is 14 hex digits, a fingerprint of those files. The site publishes its own in `race.txt`, and the server reads it from there every two seconds. A page works out its own from the files it has loaded (`src/core/version.js`). A change to menus, pictures, or sound does not change it.
- The server compares for equality with what the site serves **now**, so a rollback moves everyone back. While the site names no version, nothing is compared. A client that names none does not match a site that does.
- → `{t:"hello", proto, build, race, move, to}`. If `race` is not the site's (or a kept one, next section), the answer is ← `{t:"old", race: <the site's>}` and the server closes the socket. One exception: a player with a kart in a race that is still running may come back on the version that race began on.
- → `create`, `join`, or `find` from a connection that has fallen behind since its `hello` gets ← `{t:"old", race}` too. The socket stays open.
- **A race is never interrupted.** When the site's version changes, rooms in **lobby**, **track**, or **results** are told at once, and a room in **race** when it reaches **results**: every member on another version gets ← `{t:"old", race}`, and the socket stays open.
- A member who has been told keeps their seat, racer, and pick (unless the vote is canceled), but shows as `connected: false` and takes no part until they are back with the right version. While any of them is away the room's timers do not move it on, for at most `UpdateWaitSeconds` (30). After that the room goes on without them. A private cup start or shared track pick during this wait replies only to the sender with `{t:"room", room, waitingForUpdate:true}`. The choice can be retried after the update and is never queued.
- A member who comes back during a race with another version than it began on watches: `connected` stays false for them, and a stand-in keeps their kart.
- `find` never leads to a race that began on another version than the asker's: it picks another room, or opens one.

On `old` the client gets the site's version and carries on to what it was doing, with no tap. An installed app downloads the files that changed and loads them. A web page reloads at `/?go=online`, `find`, or `create`, with `&room=CODE` if it was in a room or on its way to one. It shows results for five seconds first. Told again about the version it has just loaded, it stops and says so, so it never loops.

Pages from before race versions also answer `old` by reloading, and are then current.

#### Versions kept for store builds

A store build cannot change its version, so the site keeps the versions such builds carry, each in `/v/<race version>/`, and a room with such a player runs on theirs. The rules and every case are in [native/offline-updates.md](native/offline-updates.md), "A build that may not update itself". On the wire:

- `hello` carries `move`: `"any"` (this device can load any version the site has), `"site"` (only the one the site serves now), or `"none"` (a store build). Left out, it means `"site"`.
- `hello` may carry `to`: the room code this device is headed for, or `"find"`. It only helps a device on a wrong version to be sent to the right one at once.
- The server admits the site's version, and a kept one from a device with `move` `"any"` or `"none"`.
- A room's version is that of its first member with `"none"`, otherwise the site's.
- A second `"none"` device can use its own kept version if the server finds matching race rules, tracks, racers, and private play support. Browsers still load the exact room version. The server fixes this set of compatible versions at race start for reconnects. Clients never supply a rules fingerprint.
- ← `{t:"old", race, at}`: `at` is the folder, `"/v/<race>/"`, when the version needed is a kept one. Only a device with `"any"` is ever sent one. Without `at`, it is the site's own version, as before.
- `join` and `find` give a device that needs to move its seat first (`connected: false`), then `old`. The socket stays open. The seat, the wait, and the way back are those of an update between races. Someone who comes while a race is on is told at once and can watch it.
- The wait (`UpdateWaitSeconds`) runs for each member from when they were first told, and a second connection does not start it over.
- A member who was told and whose version is the room's again before they moved (the store player left) shows as `connected: true` in the next `room`, on the same socket. The client calls its move off and stays. Should the room need another version later, they are told again.
- ← `{t:"err", code:"version"}` to `join`: this device cannot run that room’s rules. A client that sent no `move` gets `no_room`.
- → `{t:"find", stay: true}`: this device failed to load a kept version, so it is matched as `"site"` from here on.
- In a room on a kept version, the tracks and racers added to the game since are refused, not offered, and not given to CPUs.

**The server has to go on speaking to every kept version.** Until a version is off the list, changes to this protocol may only add to it. The same goes for `/ws/pad` and the messages between a screen and its phones: the screen may run a kept version, while a phone opens the site's current `/pad/`.

### Binary snapshot

Little-endian.

| Offset | Type | Field |
|---|---|---|
| 0 | u8 | `1` (snapshot) |
| 1 | u8 | slot (0 to 7) |
| 2 | u32 | step: the sender's simulation step for this sample |
| 6 | f32 | raceDistance in meters (may be negative before the line) |
| 10 | … | kart state, owned by `src/net/codec.js`; opaque to the server |

The server rejects a snapshot whose slot the sender does not own. It keeps the latest `raceDistance` and `step` per slot (for classifying unfinished karts and for sanity checks).

One snapshot per owned kart every 2 simulation steps (30 Hz).

## Clock

`server.now` is milliseconds on the server's monotonic clock. The client estimates `offset = serverNow - localNow` from `ping`/`pong`, keeping the sample with the smallest round trip (8 pings on connect, then one every 5 s). A sample that the estimate cannot be true for, by more than the two round trips allow, replaces it: a page's clock stops while its device sleeps.

A race has `startAt` (server ms). Simulation step `n` happens at `startAt + n * 1000/60`. The race's own countdown (3.6 s) is part of the simulation, so step 0 is the start of the countdown. **Online, the client always steps until it has caught up with the shared clock** (no forgiving of lost time). If it is more than 2 s behind (the tab was hidden, or it came in during the race), it first hears what happened meanwhile ("Away and back" below) and then fast-forwards without rendering. While it catches up it sends only the snapshots of the last 24 steps: no device shows a kart further back than that, and a burst for a whole field would break the limit on frames.

## HTTP

All under `/api`, JSON, same origin. The pages of the native apps may also call them, from exactly two origins: `bkapp://game` and `https://appassets.androidplatform.net`. They send no cookie; the player's token goes in the header `X-BK-Player`.

| Route | Does |
|---|---|
| `POST /api/session` | Creates the guest player if there is no valid cookie and sets `bk_player` (HttpOnly, Secure, SameSite=Lax, 400 days). Returns `{ id, handle: {title, number}, rating: {valuation, races} }`. For an app's origin it sets no cookie and adds `token`, the same value. |
| `GET /api/handle?title=6` | Occupied numbers for this title, excluding the signed-in player. This preview doesn't reserve a name. |
| `POST /api/handle` `{title, number?, avoid?}` | Saves a preset title and number and returns the updated session. Omitting the number keeps the current one if free. A collision rolls another free number, avoiding the previous roll when possible. Only a completely full title returns 409. |
| `GET /api/leaderboard?board=all\|week&limit=50` | `{ rows: [{rank, handle, valuation, current, races, me}], me: {rank, valuation} }`. On the week board `valuation` is the gain over the last 7 days; `current` is always the valuation itself (for the tier name). |
| `POST /api/handoff` `{code}` | Safari, opened from a room link, leaves the room code for the installed game. 204; 400 if it is not a room code; 404 if no such room is open (then say nothing about the installed game). Replaces any earlier code for this device and expires after HandoffMinutes. |
| `POST /api/handoff/claim` | The installed game, on start, asks for a code left by the same device. 200 `{code}` once, then 204; also 204 when nothing is waiting or the room has closed. |
| `DELETE /api/handoff` | Forgets this device's code (the player chose to race in Safari). 204. |
| `POST /api/app` | The installed game, on every launch and return to the foreground, says it is open. No body, no cookie needed. Records this device, and with a player cookie sets that player's `AppSeenAt` (written at most every 10 minutes). 204. |
| `GET /api/app` | The phone's browser asks whether the installed game has been opened by this player (cookie) or on this device within AppSeenDays. `{ app: true\|false }`. A room link then says to open the game rather than install it. |
| `GET /api/rooms/news?members=2&phase=lobby`, header `X-BK-Room: BCDF` | For an iPhone whose player is in another app, where iOS runs only a request of its own (`Web/RoomNews.cs`). Answers when somebody new takes a seat, when the race is being chosen or starts, or at once if that has happened already: `{ members, phase, again, gone }`, with `phase` as in the room. `again`: nothing in that time, 25 minutes at most, or the server restarts; ask again. `gone`: the room has closed. `&wait=<seconds>` waits no longer than that (0: answers at once), and `&only=start` is about the race alone. With the token or cookie of somebody who has a seat there, also `capacity` and `last: {n, name}`: how many have come in so far, and the latest one's typed name (null: none typed, or it is the one who asks). 404: no friends' room has that code, or whoever asks had company (`members` above the seats on their own device) and the last of it has left. 429: four are waiting from this address for this room, or 500 in all. Asking is not being in the room. While it waits it sends a space every 20 s. The code is in a header so that no log has it. |
| `GET /api/stats` | The website's numbers (`Web/Stats.cs`), counted at most every five minutes: `{ finishes, laps, hits, track, racer, records: [{track, cc, seconds, racer, handle}] }`. `track` and `racer` are the most finished. Until `FrontPageTotalsFrom` races have been finished (a setting in `/admin`, 1,000 at first), the three totals are 0 and these two are null, and the page leaves them all out. `records` has the fastest rated finish on each track raced in public. |
| `POST /api/player/delete` `{visitor}` | Deletes the caller's online data for good, in one transaction (`Web/Erase.cs`). The player is whoever the cookie names; `visitor` is the random id this device keeps for its statistics (`src/core/tally.js`), and either may be missing. Gone: the player and their rating, their shared results, and their visits and events on every device that carried the cookie. In races with other people, their row keeps the racer and the place and names nobody. 204 always, with the cookie cleared; asking again does nothing. A room they are in sees them leave, and their socket closes. The next `POST /api/session` makes a new player. |
| `GET /r/{code}` | The link Share sends for either kind of room. A public room uses the game’s standard artwork and invites anyone to join the public race without naming a host. For a friends’ room a preview gets a page with "Sam wants to race you", "Join room BCDF in Billionaire Kart.", and the picture `/r/{code}.jpg?v=…`: the host's racer in their kart, the host's name (typed, or the preset one), and the code. `v` changes with the name and the racer, and nothing else on the card ever changes. A person is sent on to `/play?room={code}`. A closed room says "That room has closed", and the game opens all the same. After 60 codes in 10 minutes that name no room, an address gets that answer to every code. |
| `GET /healthz` | `{ ok, sha, protocol, minProtocol, race, kept, rooms, players }`. `race` is the race version the site serves, or null, and `kept` lists the ones it keeps for store builds. The game shows its Online button only when this answers and its own protocol is within `minProtocol..protocol`; a build older than `minProtocol` offers a reload instead. The server accepts the current protocol and the one before it, so a cached game survives a deploy. |

An app keeps the player's token in its own store, beside the save (`billionaire-kart-v2:player`, `{"token": "…"}`, empty once the player was deleted), so a phone's backup brings the player to a new phone.

The Home Screen game uses handoff when a link opens in Safari and they have separate cookies. The native Store app uses explicit links and codes instead. It leaves these offers alone because several phones on the same network can share a key. So the handoff routes take no player cookie: "the same device" means the same network address (an IPv6 address by its /64) and the same hardware and OS version from the User-Agent (`iPhone 18_6`, `iPad 18_6`, `Android 14 Pixel 8`; anything else is a hash of the whole UA), which Safari and the installed game share. Codes wait in memory only and are lost on restart. `/api/app` uses the same device key; since iOS 17.2, adding the game to the Home Screen copies Safari's cookies into it, so the player cookie also ties the two, across networks and restarts.

A handle is `{title: int, number: int}`. The words live in the client (`src/content/handles.js`); the server stores and relays only the two numbers, so there is no free text to moderate.

### Racer names

`src/content/handles.js` is embedded in the server. Titles 0–199 keep their original IDs. The 40 new titles follow them. A custom pair uses `1000 + firstIndex * 100 + lastIndex`, except when the same words already form an authored title. In that case both pickers use the original title ID and the server rejects the alias. Keep both banks in order. Older clients show “Racer” for an unknown ID.

New rolls favor 1–99, then 100–999, then 1000–9999. The unique key covers the title and number together. During migration the player with the most rated races keeps an existing duplicate, then the earliest signup and ID break ties. Changing the number has no effect on leaderboard order.

The local roster uses the saved private name for each seat, then the last confirmed public handle for the first driver or a local preset for additional seats. A saved cup keeps its lineup, and solo play keeps “You.” Joining locally never claims a public name. A typed name never edits a public handle.

## Text messages

Client to server is marked →, server to client ←.

### Connecting

- → `{t:"hello", proto, build, race, move?, to?, clearName?}` first message. A client can send `clearName:true` to remove a nickname from a held seat before the room sees the player reconnect. Omission preserves the old name.
- ← `{t:"welcome", you: playerId, now}` or `{t:"old", race?, at?}`.
- → `{t:"ping", c: localMs}` ← `{t:"pong", c, now}`.
- ← `{t:"presence", online, waiting, racing, available, waitSeconds, waitSamples}` in the Online menu and public lobby, on change (checked once a second) and about every five seconds otherwise. Missing fields on older servers mean unknown.
  - All four counts refer to **other** players. `online` includes the menu and private rooms. `waiting` and `racing` are subsets in public rooms, respectively in a lobby or track vote, and in a race. They do not promise a free seat or a compatible version. No CPUs, spectators, players away or updating, held seats, or connections silent for over 15 seconds.
  - `available` counts compatible players at Online outside any room. In a lobby it counts only those the room could admit, or zero if full. They have not yet chosen to race.
  - `waitSeconds` is the median time to find a first rival, rounded to the nearest second (at least one). `waitSamples` counts first matches completed in the past 30 minutes on this server. Both players must use Find a Race. Invitations, reconnects, and repeat rounds add no matches. The estimate is null until at least three matches outnumber abandoned searches and other ongoing searches. History resets on restart. This is independent of the countdown to the track vote after pairing.
- A second connection of the same player closes the first with the reason `replaced`. That page stops, and says that the player is online somewhere else; only "Play here" connects it again.
- The first connection has one 10 s deadline starting at the tap, including the first screen download, session, network modules, socket retries, and `welcome`. When opening a private room from Players, that same deadline includes receiving the room code. On timeout, the game closes the socket. The hub offers Try again or Back, and Players keeps local controls available. An established connection gets 30 s to reconnect after a drop. During recovery, `Conn` closes each socket still awaiting `welcome` after 10 s (`OPEN_TIMEOUT`) and retries with back-off.
- When a visible race loses a welcomed socket, the first retry waits 0–100 ms to give the driver more of the two-second ownership window. This applies at most once per 10 s. A failed retry still backs off. A hidden page, lobby, results screen, or announced server update keeps the usual 0.5 s initial delay with jitter.
- `hello` and `ping` may also carry `drive: bool`, about who drives this device's karts: see "Ownership" below. A `pong` arrives after everything the server sent before it.

### Server updates

- ← `{t:"bye", why:"update", in: seconds}` the server is shutting down for an update and will be back shortly. `in` is the longest it will keep this connection open (whole seconds, 0 when nothing is racing). Sent to every connected device when shutdown begins, and again to any device that connects, or asks to create, join, or find a room, while it lasts. `PROTO` is unchanged: a client that ignores `bye` just sees the socket close later and reconnects, as before.

Shutdown, in order:

1. The server stops making rooms and starting races. `create`, `join`, and `find` are answered with `bye`. Rooms in **lobby**, **track**, or **results** stay where they are; their timers no longer move them on.
2. Races in progress carry on: snapshots, events, and `finish` work as usual, and a race that ends normally goes to **results** (rated as usual in a public room).
3. When no race is left, or `ShutdownDrainSeconds` after shutdown began, every socket is closed (status 1001) and the server exits. A race still running at that point ends unrated: rooms live only in memory.
4. The restarted server has no rooms. A client that was told `bye` reconnects as usual, finds it has no seat (no `room` arrives after `welcome`), and goes to the hub saying the room closed for an update. A client mid-race when its socket closes after `bye` ends the race at once and does the same.

### Rooms

- → `{t:"create", name?, party?, nearby?}` makes a private room. → `{t:"join", code, name?}` joins one. `name` is the typed name (as in `name` below), sent along so that nobody sees the player come in under another first. → `{t:"find"}` joins or creates a public room. → `{t:"leave"}`.
- ← `{t:"room", room}` the full room state, sent on join and after **every** change (rooms are small; no deltas).
- ← `{t:"err", code}` with `code` one of `no_room`, `no_race`, `full`, `version`, `bad`, `rate`.

### Private play from Grand Prix and Quick Race

Only `create` with `unified:true` opts in. Starting either mode alone never creates a room. Opening **Add players**, including from results, creates one if needed. Public rooms and existing private rooms retain their previous rules. Clients use the presence of `room.unified === true` to choose the new behavior. A fixed store build that predates `src/ui/private.js` cannot host these rules for the other players. Joining such a room from that build returns `version`. It can still create and join older groups and race publicly.

**Joining and watching**

- → `{t:"preview", code}` returns `{t:"preview", room}` once. This silent lookup leaves any existing seat or watch alone. The client proceeds directly to joining or watching without a confirmation screen. The new room includes members, settings, phase, and available screens, with no live race or last result. Older rooms return just `{code, public}` for their existing join path. A current phone pairing code returns `err` with `controller`. A missing code returns `no_room`.
- → `{t:"create", unified:true, rules?, racer?, kind?, displayOnly?, name?}` sets up the initial player and rules together. For a cup supply the chosen cup id in `rules.cup` and `mode:"cup"`. Only a direct invitation or an accepted nearby request is needed to see this group.
- → `{t:"join", code, name?, racer?, kind?, screen?, displayOnly?}` requests a kart and a place on a screen in one operation. A preferred racer that is taken falls back to an available one. `kind` describes the device (e.g. `TV`, `Mac`, `iPad`, or `phone`). A QR can include a room-specific display hint in `/r/ABCD?screen=87ba3cfab2`. Match it against `members[].screenHint` and send the chosen display’s member id. A missing or stale hint grants nothing. Older rooms use `label` when no hint is present. Only shared and dedicated screens need a visible color name.
- A phone scanning a QR with a connected non-phone or dedicated display and fewer than four drivers asks for that screen. A code, share link, approved nearby request, phone-to-phone scan, or scan from a larger device defaults to `own`. A TV without driving inputs joins as a display. If the target disappears or fills between lookup and join, `screen` triggers one retry on `own`.
- New arrivals watch automatically during a race, when the grid is full, or when a cup has no available kart. A `full` or `racing` response after lookup also switches to watching. A current viewer taking a seat asks for `own` and keeps watching on refusal. An explicit watch link bypasses seat selection entirely.
- `watch` with that code opens the same group as a viewer. `room.watchers` counts viewers separately from drivers. A failed attempt to take a seat leaves the viewer watching. A new join during racing gets `racing` and can watch instead. A person holding an existing seat reconnects directly. A spectator cannot steer, start, or vote.
- A driver can switch to watching in the lobby or at results. If other drivers still depend on this screen the server returns `screen`. Use display-only mode to free the kart and keep the other views. A viewer watching alone can still invite people or return to driving.

**Local drivers and screens**

- `members[].device` identifies the authenticated socket that controls this driver's kart. The primary member has `local:null` and `id === device`. Extra keyboard layouts, gamepads, and touch inputs share the connection. Each gets a unique member id, its own racer, and a `local` key scoped to this device. `members[].kind` describes their device. A display gets a `label` when it starts sharing or becomes display-only. Personal devices omit the label in the UI. When a held seat becomes `reclaimable`, a new driver can use it if needed. `members[].screen` identifies where they see the kart.
- → `{t:"local", key, name?, handle?, racer?}` adds or edits a local driver in the lobby or at results. A preset contains both `handle.title` and `handle.number`. Changing it keeps the kart. A paired phone’s nickname overrides it until the input changes and the client restores the seat’s saved name or sends an empty `name`. `{t:"local", key, remove:true}` removes one. Repeating an existing key never takes another seat. A reconnect restores the group. Explicitly leaving removes that device's local seats. They do not create separate accounts or ratings.
- → `{t:"screen", id, racer?, kind?}` switches an existing driver in the lobby or at results. `"own"` makes this an independent driving screen. `"display"` releases the kart, sets `displayOnly:true`, and leaves all four views available to others. Send the current `kind` with a display request. Phones and handhelds keep their kart unless the active display is now a TV or an unfolded tablet. Kept versions omit this field and retain the old behavior. Choosing another screen by id keeps the driver's own controls. Only an independent display can host others. A full, unavailable, or chained destination returns `screen` without losing the previous assignment. Only a fifth driver needs another screen. Unoccupied displays and spectators use no grid seats.
- `race.slots[].member` is the racer’s seat. `device` is its original controlling device. `owner` is the device currently responsible for simulating that kart. The server receives one stream per socket and sends each event and snapshot once to each other device. A pause applies to all of the device's local drivers. The shared view goes live after `loaded` with `showing:true` and needs that signal again on reconnect.

**Private race progression**

- `start` needs one or more connected human drivers. One human races with AI racers even if someone previously turned them off. At two or more humans the group can turn AI racers off. Only occupied driving displays count for track selection.
- A client that can start locally sends `solo:true` on a new cup’s `start`, a shared `track` confirmation, or a Quick Race `ready` with `replay:true`. At confirmation the server checks the room under the same lock used for joining and watching. With one active driver, no viewers or displays, and no other seats within the reconnect grace period, it keeps the lobby and replies `{t:"solo", code, trackId}` instead of starting a network clock. The client starts its regular local race or cup. Additional local seats, separate displays, and brief disconnects keep the race online. A driver returning after the grace period can still wait for the next race. Older clients and servers continue with a network race. This never converts a running race or a cup between rounds.
- During a local race, the lobby carries `solo: {owner, trackId, lap, laps, paused, stage, canShare, scores}`. Guests who send `wait:true` on `join` can choose racers and edit their seats. Older fixed builds that need a different game version wait as queued viewers until the lobby opens. Rules and starts wait for the owner’s `soloDone`, shared start, departure, or an expired connection. No network race, frame stream, or finish report is created. With guests present the driver sends `soloStatus` on arrival, lap changes, pause, resume, and between cup races. The driver sends `soloTrack` when the cup advances.
- A local driver opening Players mid-race can send `hold` with the current track on unified `create`. Only that driver can send `shareRace`. For a cup, `places` maps each kart to its completed finishes. Each round must be a permutation of the field. The server derives points and restricts new drivers to those karts. With `start:true` the room starts the first unfinished round (or restarts the current Quick Race). Otherwise the scores are a preview and the race stays local.
- A late invitation to a network race sends `watch` with `queue:true` and the usual seat preferences. A queued spectator sees `queued:true`, and the group sees `queuedCount`. At results the server checks seats in arrival order. Anyone without a place keeps watching. Plain `watch` requests never take a seat.
- With one display in Quick Race, `rules.pick` is `"shared"` and the track phase is untimed. → `{t:"highlight", id}` broadcasts that same message to the group and updates `room.highlight`. The first valid `{t:"track", id, pick:"shared"}` confirmation starts the race. Competing confirmations cannot start it twice. No roulette is needed. → `{t:"back"}` returns to the lobby or the preceding results.
- With more than one driving display, `rules.pick` is `"vote"`. Everyone chooses from the private track list. → `{t:"track", id, pick:"vote", local?}` casts one pick for the specified local driver or the primary member. The draw uses one ticket per submitted human pick, including duplicate tracks. A second display joining before confirmation switches to voting. The room leaves `until` null until the first valid ballot, then sets it once for `PrivateTrackPickSeconds` (45 seconds by default). Clients show only the final 20 seconds. The last ballot starts the draw immediately. If the group falls back to one display during voting, it returns to the shared selector. A late pick from the previous selector cannot start a race or cast a vote in the other mode.
- Results have no countdown. `ready` from one device advances everyone. Quick Race returns directly to the appropriate track selector. `{t:"ready", replay:true}` on one driving display repeats the previous track immediately. The room code, bindings, and roster survive. Edit racer and race rules directly from Quick Race results.
- A cup skips track selection. Each `ready` advances to the next course or returns to the lobby after the last. At results `cupState.available` lists unclaimed AI racers by id. New drivers can take one and inherit that racer's accumulated points. A taken choice resolves to the first remaining AI racer. If there is no available kart, the join returns `full`. Finished rounds keep their scores.

**Private nearby invitations**

- **Show nearby** starts on for a new device opening **Add players**. The device saves that choice for rooms it starts. Joining a room never enables discovery, even if the guest later becomes host. A guest may turn it on explicitly for the current visit to **Players**.
- A participant showing an invitation sends `{t:"near", show:true, name?}`. The server returns `{t:"nearHost", id, label}`. Each eligible network has one listing per room. Prefer the creator if they are advertising there, otherwise use another advertiser. The label follows the member’s nickname or authenticated handle. Spectators may include their own nickname with the offer. Hiding or closing the invitation sends `show:false` for that device. Its offer also ends on leaving or disconnect. A listing disappears when the last offer on that network ends or a vote or race begins. Opening a new listing creates a new id.
- `GET /api/nearby` returns `{rooms:[{id,label,mode}]}` with private, no-store caching. No session creation, socket, or identity exchange is required. A connected device can request the same listings via `{t:"near",look:true,unified:true}`. The legacy listing excludes these rooms. The label is a display name. Room codes, account IDs, the roster, and views of a live race are omitted. The usual network and crowd checks apply.
- → `{t:"near", ask:id, name?}` requests access to a listed room. The guest receives `{t:"knock",id,label,status:"pending"}` with a request id and the same cleaned nickname or authenticated handle shown to the room. Duplicate requests reuse it. The guest may send `{t:"near",cancel:id}`.
- Every participant in the room receives `{t:"knock",id,label}`, including spectators and screen-only devices, independent of their own network and discovery setting. Joining or reconnecting restores pending requests after the room state arrives. Anyone in the room may send `{t:"near",reply:id,accept:bool}`. The first valid response resolves the request for everyone.
- The guest and the room receive `knock` with the request id and final status `accepted`, `declined`, `cancelled`, or `expired`. Only the accepted guest gets `code` and proceeds directly to joining or watching. Leaving or cancelling sends `cancelled` to the room. A request expires after one minute or when its listing disappears. A stale listing gets `expired` without a request id. Matching a network never grants access on its own.

### Common room behavior and legacy private rooms

**Watching without a seat.** A viewer receives the room with `watching: true`, kart snapshots, and race events. They are absent from `members`, player counts, results, and ratings. They take no seat and cannot drive, vote, start, or hold up a round.

- → `{t:"watch"}` from Online finds a compatible public race with someone racing, even a full one. Otherwise the answer is `no_race`. It never looks in friends' rooms.
- → `{t:"watch", code}` watches that room in any phase. In a friends' lobby even the last driver can switch to watching. Watching cannot change the room's version.
- A browser on the main site with no seat can include `follow:true` in either request. When a compatible race isn't available and a matching room runs a kept version, ← `{t:"watchMove", code, race}` offers that version without reserving anything. If its `bundle.json` advertises `watchLinks:true`, only the viewer moves to `/v/<race>/?go=online&watch=<code>` and sends `watch` once there without `follow`. The link never carries `room=` (a driver's invitation). Older pages without this capability stay on the existing version error path.
- → `{t:"loaded"}` asks for the latest snapshots. Watching continues through results and later races. A reconnect asks to watch the code again. → `{t:"leave"}` ends the watch. Watching ends with `no_room` when a public room loses its last member, or `version` when a room changes to an incompatible version.
- In a friends' room, losing the last member returns viewers to the lobby with the same code and rules. They can share the invitation or take the first seat. The empty room timer starts once the last member and viewer have left.
- → `{t:"join", code, name?}` requests a driver's seat in the watched room between races. A failed request leaves the watch in place. A player who joined as a driver during a race still has a seat for the next race (`members[].spectating`), unlike a viewer.

**Parties.** Apple's Games app can begin a party, and then every friend arrives with the same code, `XXX-XXX` in its own letters (two equal halves of 2 to 6 of `0-9CFGHJMPQRVWX`). They all send `create` with it as `party`: the first opens the room, and for the others it is a `join` of that room, with the same answers. The room keeps its ordinary code too. The server forgets the party with the room, and one player can have five such rooms open at most (`rate`). A party code that is malformed is ignored, and so is the field by a server from before it.

**Legacy rooms nearby.** A friends' room can show by name to people on its host's own network, so that nobody has to pass on a code at home.

- → `{t:"near", show: bool}` reports whether this connection can advertise on its own network. One device (the internal `host`) sends this once per room and connection. It sends `false` on mobile data. A replacement device reports its network again. On the nine older registered races through build 1986, an explicit hide and mobile data share one signal. Preserve privacy through host changes in both cases. A replacement host can turn visibility off and back on to opt in. A room stays private until somebody reports a suitable network and the shared `rules.nearby` setting allows it.
- → `{t:"near", look: bool}`: the list is on my screen (Online, or Join a room), or no longer. A device on mobile data does not look.
- ← `{t:"near", rooms: [{code, name: string|null, handle, racer: id|null, members: int, phase}]}`, the oldest first: at once after `look: true`, and then when it changes, at most once a second. `name`, `handle`, and `racer` are the host's.
- Listed: private rooms with nearby enabled whose device said `show` from the same network (the same IPv4 address, or the same IPv6 /64) and is connected, or has been gone for less than `SeatHoldSeconds`. A full room is left out, and so are one that this device can never be on one version with and the one it is in. A race that is on is no reason to leave a room out: a newcomer watches it.
- With more than `NearbyRoomsMax` such rooms on one network, the answer is an empty list: that is a campus, a hotel, or a carrier. The address of a connection on a network that the big carriers keep for phones never matches anything.
- The network is kept with the connection and the room, in memory. It is never stored, logged, or sent.

Room codes are 4 letters from `BCDFGHJKLMNPQRSTVWXZ` (no vowels, so no words; no easily confused letters).

```
room = {
  code, public: bool, host: playerId | null, watching: bool,
  phase: "lobby" | "track" | "race" | "results",
  until: serverMs | null,          // when the current phase's timer runs out, if it has one
  capacity: int,                   // MaxMembersPerRoom, at least two
  full: bool,                      // no free or reclaimable seat, updated when a dropped player's hold expires
  holdMs: int,                     // how long a member's seat is kept after their connection closes
  rules: { mode: "single"|"cup", cup: id|null, cc: 50|100|150|200, level: "easy"|"normal"|"hard",
           cpus: bool, nearby: bool, pick: "vote" | "host" },
  members: [{ id, handle, name: string|null, racer: id|null, screen: id|null, showing: bool, hints: bool, ready: bool, connected: bool, spectating: bool,
              valuation: int|null, track: id|null, away: bool }],
  race: null | { n, trackId, randomPick, seed, laps, startAt,
                 slots: [{ slot, racer, member: playerId|null, level: str|null, owner: playerId }],
                 finished: [{ slot, time, rank }] },
  offer: [trackId, ...] | null,    // public rooms: the tracks on offer this vote
  cupState: null | { index, tracks: [id], totals: {racerId: points}, places: {racerId: [finish in each race, 0 = did not race]}, ended: bool },
  last: null | { trackId, results: [{ slot, racer, member, rank, time, estimated, points,
                 before: valuation|null, after: valuation|null }] }
}
```

**Seats.** A member whose connection closes keeps their seat, with `connected: false`, and a new connection from the same player gets it back with the `room` that follows `welcome`.

- In a public room the seat is held for `SeatHoldSeconds`.
- All racers have equal controls. The room keeps its code and shared rules when somebody leaves. The internal `host` identifies a device for CPU ownership and, in legacy rooms only, nearby announcements. When it leaves, drops, or goes silent for over 15 seconds, those duties pass to the longest-connected available player. During a required update the current device can retain those duties for `UpdateWaitSeconds`.
- A disconnected friend keeps their seat for `FriendsSeatHoldMinutes`, including when their phone stops the game to send an invitation. In a full room, the one gone longest (and for more than `SeatHoldSeconds`) makes way for a newcomer.
- A client that gets no `room` within 2.5 s of a `welcome` has lost its seat. If the room was private it sends `join` with the same code, once, and then its `racer` and `name`. Only `no_room` means that the room has closed. The 30 s after which a client gives up on a lost connection start again when the page is back in view or the app sends `app.resume`.

### Lobby and picks

- → `{t:"name", name}` private rooms only: the name my friends see in place of my handle. The server strips control characters, collapses spaces, trims, and cuts it to 16 characters; empty clears it. The room shows it to its members, and the server keeps it with the player's stay for the admin ([analytics.md](analytics.md), "Names"). `members[].name` is always null in a public room, and the Rich List only ever shows handles. Nearby discovery also uses the typed name for offers and requests.
- → `{t:"racer", id}` claims a racer. The server refuses one that another member holds (it just re-sends `room`).
- → `{t:"rules", rules}` from any connected racer in a private lobby. Send the changed fields. In legacy rooms the `nearby` option starts with the creator’s saved preference (default true). Private rooms created without `unified:true` normally vote. The nine retained race versions through TestFlight 1986 also offered **Host picks**. Only their host can select `pick: "host"`. In that case the host’s track alone starts the race, with a random choice at the deadline. The choice expires when the room changes version.
- → `{t:"start"}` from any connected participant driving or running a display opens the shared picker, starts a timed vote, or starts the selected cup. No spectator or host approval is required.
- → `{t:"honk"}` reminds drivers still choosing in a private multi-screen vote. Room-level `honkAt` is five seconds after the first ballot (null for rounds of six seconds or less). Each member’s `honkAt` is the next time their active screen can honk, null until all its drivers finish picking. The server advances only that screen’s cooldown by five seconds from each accepted honk and increments the room’s `honks` counter. Only devices with picks outstanding play the cue when the count increases. Reconnecting clients start from the current count. Honking cannot change picks or extend the timer.
- → `{t:"track", id}` my pick. `id` may be `"random"`. In a public room it must be one of `offer` or `"random"`.
- → `{t:"screen", id}` in a legacy private lobby or results. Use `"own"` for an independent view, your member ID to offer a split, or another member’s ID to join their offered display. The room reports `screen` as null, self, or the chosen member. A display holds four members including its owner. A refused choice returns `err` with code `screen`. Leaving or disconnecting releases the display. This never changes slot ownership.
- → `{t:"loaded", showing:true}` when the shared cameras are up. The room marks the screen owner as `showing` for this race. The guests can now hide their local view.
- → `{t:"loaded", showing:true, hints:true}`: the same, from a screen that can also show the hints of the phones that steer on it. The room says so as `members[].hints`. A phone without that word from its screen keeps its hints to itself, so older copies on either side still have them.
- A phone that only steers runs the race, since its kart is its own to drive, but makes no picture and no sound (`src/render/noview.js`, `Online#sound`). It makes the picture when its driver chooses **Show race here**, or when the screen has been gone for a second and a half.
- → `{t:"ready"}` in results: I am ready for the next race.
- → `{t:"away", on}` in a race where I have a kart: my pause menu opened (`true`) or closed (`false`). The race never stops for it: the device keeps stepping and its kart drives itself while the menu is up. The others see `members[].away` and mark that kart's name tag. It clears when the race ends or the device drops.

Public and legacy private phases

- **lobby** (legacy private rooms). Open the room, share the code, and choose racers. Any racer can start once at least two are present and everyone present has chosen a racer.
- **track**: everyone picks. Ends when all connected members have picked or the timer runs out. Dropping below two players cancels the vote. The server draws one ticket per present player who voted (three votes for A and one for B gives A a 75% chance), resolves a winning Random ticket to an available track, fills empty slots with CPUs when `rules.cpus`, assigns owners, and sends `room` with `race` set and phase `race`. The client plays the roulette from `members[].track` to `race.trackId`.
- **race**: see below.
- **results**: `last` is set. Ends when every connected member is ready or the timer runs out, then back to **track** (or the cup's next race; after a cup's last race, to **lobby**). A room with fewer than two players returns to **lobby** instead. A cup cut short this way keeps its `cupState` with `ended: true`.

Public races use fixed rules. Members can pick racers at any time outside a race. Anyone without a racer when the race starts gets a random free one.

- **Waiting for a rival.** The public **lobby** has `until: null` until two people are present. Only connected players on the room’s version count. A seat held after a drop, a device silent for over 15 seconds, and CPUs never count toward the two. A public race cannot start with fewer than two human drivers.
- **Waiting for more.** When the pair forms, the server sets `until` for the **track vote**. Allow 8 seconds, plus 4 if both joined in the last 10 seconds, plus 3 per other active player at the Online menu who can join this version, up to the number of open seats. Cap the total at `PublicWaitSeconds`. Later arrivals leave the deadline alone, except that a full room votes immediately. The vote has its own `TrackPickSeconds` timer.
- **Losing a rival.** If fewer than two remain during the countdown or vote, the room clears the deadline, offer, and votes and returns to the untimed **lobby**. A new pair, including a reconnect, gets a fresh countdown. A race already past `startAt` continues with stand-ins. After **results**, two or more present players move on to **track** as before. A lone player goes back to the untimed **lobby**.

A cup never enters **track**: `start` goes straight to its first race and results go straight to its next. In **results**, `race` is null and `last` holds the outcome.

### Race

- The server resolves the winning ballot before announcing the race. `race.randomPick` records whether Random won and `race.trackId` is the final course. Clients use both values for the reveal because another racer can have voted directly for that same course.
- `race.startAt` is `RaceStartLeadSeconds` (12 s by default) after the `room` message that announces it. After the vote result and loading, each screen fits the track flyover and any split into the remaining time. Skipping goes to the grid on that screen only. A client joining at or after `startAt` goes straight to the countdown or race. → `{t:"loaded"}` when ready; the server does not wait for it, a late client fast-forwards. ← the latest snapshot of every kart that has one, unchanged, as binary frames. At the start of a race there are none.
- If fewer than two connected drivers from the announced grid remain before `startAt` (one for unified private play), cancel the flyover and return everyone to the same lobby. Cups keep only completed rounds. Once the shared countdown begins, the race continues with stand-ins.
- Slot order is grid order. Humans start at the back, as offline.
- **Ownership.** A human's kart is owned by the device supplying that person's input. CPU karts are owned by the host (in a public room, the member connected longest). When an owner stops driving for 2 s (`OwnerSilenceSeconds`), says that it has stopped, or disconnects, the server gives its karts to the CPU owner and sends `room`. The new owner adopts each kart from its puppet state and drives it with an AI driver. When the human drives again, the server gives the kart back (and the CPU karts, to a host), and the client adopts it from its puppet state. Clients learn ownership only from `race.slots[].owner`.
- **What counts as driving.** A snapshot of a kart that the sender owns at that moment, or a `ping` with `drive: true`. Nothing else does: not a snapshot of a kart that someone else drives by now, which is the sender's old copy, and a clock ping least of all: a hidden page goes on pinging. `drive: false` in a `ping` says that the device has stopped, and someone stands in at once. `drive` in `hello` says whether the device was driving until a moment ago (it sent a snapshot in the last 2 s): after a short drop it gets its karts back on connecting, and any other connection gets none until it asks. With nobody else there to drive, the karts stay with their owner and wait.
- **A connection that has gone.** It can go silent without closing. During a race a page that has heard nothing for 0.4 s sends a `ping`, sends no more snapshots 0.3 s after that, and from 2 s of silence counts as away: it stops, says `drive: false`, and comes back as below. With nobody else driving when it was last heard, the race goes on there instead. A socket still silent after 4.4 s is dropped for a new one. Race events that waited longer than 2 s for a connection are not sent.
- **Pages from before `drive`** send a `hello` without it. For them any frame counts as driving, as it always did. A server from before `drive` ignores the field, and treats every ping as a sign of life.
- **Away and back.** A page that goes out of sight, or whose computer is going to sleep, sends `{t:"ping", c, drive:false}`. A page that returns (also after a stall or a lost connection of more than 2 s), or comes into a race under way after a reload, does this, in order:
  1. It sends a `ping` and takes no step until the `pong`, so that every `room` and snapshot from its absence has arrived. It sends `loaded` before that, and so knows where every kart is now.
  2. It fast-forwards, with every kart where its present driver has it.
  3. It asks for its own kart with `{t:"ping", c, drive:true}`, at most once a second, until the server gives it back.

  A client never takes a kart over from its own old copy: it waits until it has heard from the kart's present driver, and has shown the newest snapshot. What it shows can be a little past that snapshot: a checkpoint or finish line in between counts as it takes the kart over. Only a kart that nobody has driven yet starts from the grid. The same goes for karts that stayed with a device because nobody else was there (a lone player reloads, or the other player has left or is out of sight): the `room` still names that device as their owner, and it takes each one over from the snapshot that `loaded` brings. CPU karts then race on through the time that was missed, and the player's own kart has rolled out.
- → `{t:"ev", e}` a game event from a driver on the current grid. Spectators can receive events but cannot send them. ← `{t:"ev", e, from: playerId}` relayed to every other device in the room, in order. The server does not read `e`. Events are defined below.
- `e` may be a hint: `{k:"hint", s: slot, id, gasLeft, handling, tilt, tablet, go}`, from the phone that drives that slot to the screen that shows it. `id` is one of `start`, `reverse`, `item`, `drift`, `release`, and `trick`, or empty to take it away; the rest say how that phone is set up. The screen has the words, in its own language. It is said again every two seconds while it is up, and goes by itself five seconds after the last. A copy of the game from before hints ignores it.
- → `{t:"finish", slot, time}` from the kart's owner when it crosses the line. `time` is race seconds. ← the server adds it to `race.finished` in time order and sends `room`.
- The race ends when every slot has finished, or `finishGraceSeconds` after the first human who is still connected finishes (the kart of someone who has gone is driven on and takes its place, but does not start the countdown), or `raceMaxSeconds` after `startAt`. Unfinished karts are ranked after the finishers by latest `raceDistance`, marked `estimated`. A member who left or was disconnected at the end is ranked last among humans in a rated race.
- A device that joins mid-race gets the same `room`; it spectates (owns nothing) until the next race.

### Game events (`e`)

`e` is `{k: kind, ...}`. Karts are named by slot. Shots and hazards are named by `nid`: a string `"<slot>:<counter>"` minted by the device that creates them.

| `k` | Sent by | Fields | Receivers do |
|---|---|---|---|
| `box` | owner of the kart that broke it | `i` (index in `items.boxes`), `s` slot | mark the box broken, start that puppet's roulette visual |
| `coin` | owner of the kart that took it | `i`, `s` | hide the coin |
| `use` | user's owner | `s`, `id` (base item id) | visual and audio for the use; timers arrive in snapshots |
| `hazard` | dropper's owner | `nid`, `type`, `x,y,z`, `s` | add the hazard |
| `shot` | shooter's owner | `nid`, `type`, `s`, `x,y,z`, `vx,vy,vz`, `yaw`, `speed`, `target` (slot or -1), `phase` | add the shot and simulate it locally |
| `gone` | whoever resolved it | `nid`, `why` (`hit`, `block`, `cleared`) | remove the shot or hazard |
| `boom` | whoever triggered it | `nid` or null, `x,y,z`, `s` (owner slot), `w` (item id) | play the explosion; apply it to **owned** karts only |
| `hit` | victim's owner | `v` victim, `by` slot or -1, `w` item id or `star`/`squash`/`bailout`/`obstacle`, `kind` | feed lines, audio, stats. The victim's state arrives in snapshots. |
| `commit` | shot owner's owner | `nid`, `target`, `phase` (`hover`, `fly`) | force the Antitrust Suit's phase and target |
| `crash` | user's owner | `s` | apply Market Crash to owned karts; flash |
| `shock` | user's owner | `s`, `x,y,z` | apply PR Blitz to owned karts in range; clear local shots and hazards in range |
| `ink` | user's owner | `s`, `rank` | ink owned karts ahead of that rank |
| `steal` | thief's owner | `s`, `from`, `id`, `uses` | the victim's owner removes the item |
| `emote` | anyone | `s`, `i` | reserved; not in the first version |

Rules for every device:

1. Only test **owned** karts against boxes, coins, hazards, shots, explosions, obstacles, and other karts' stars and squashes. Puppets are never hurt locally.
2. In kart-to-kart bumps, move and bounce only owned karts, using the normal mass share.
3. Shots and hazards are simulated by everyone from their spawn event; whoever's owned kart is hit removes it and sends `gone` and `hit`. A shot whose owner's device has gone is still simulated and still expires on its own timer.
4. An event that names an unknown `nid` is ignored.
5. Random choices (item rolls, steal victims, dodge chances) are made by the owner of the kart they are for, with its local generator.

## Rating

Public races only. The server keeps `mu` and `sigma` per player (OpenSkill, Plackett-Luce; start 25 and 25/3). CPUs take part at a fixed rating per level and are never updated. The figure shown is the **valuation**, a dollar amount:

```
ordinal   = mu - 3 * sigma
valuation = round(ValuationBaseDollars * 2 ^ (ordinal / ValuationDoublingPoints))
```

The winner's valuation never falls and last place's never rises (when at least 3 karts were classified). `last.results[].before/after` carry each human's valuation around the race. Tier names for valuation ranges are client content (`src/content/valuation.js`).

The admin can void a race and count it again. A player then has the rating from after their latest race that counts, or the one they began with. A race in between that is voided changes nothing for whoever has raced since. A reset (`players.reset_at`) begins again at the start: no race from before it counts toward the rating. So the same races give the same ratings, in whatever order they were voided and counted (`Desk/RacingActs.cs`).

## Settings (typed, editable in `/admin`)

| Setting | Default |
|---|---|
| MaxRooms | 200 |
| MaxMembersPerRoom | 8 |
| NearbyRoomsMax (friends' rooms on one network before none of them show there; 0 turns it off) | 3 |
| TrackPickSeconds | 20 |
| PrivateTrackPickSeconds | 45 |
| ResultsSeconds | 25 |
| PublicWaitSeconds (maximum wait for more players after the first pair forms) | 30 |
| PublicTrackOfferCount | 3 |
| PublicCc / PublicLevel | 150 / normal |
| FinishGraceSeconds | 30 |
| RaceMaxSeconds | 480 |
| OwnerSilenceSeconds (without driving, before someone stands in) | 2 |
| SeatHoldSeconds (a public seat is held after a drop, and a full friends' room waits this long before giving it to a newcomer) | 120 |
| FriendsSeatHoldMinutes (a disconnected member keeps their place in a private room) | 20 |
| RoomIdleMinutes (empty room is removed; a public one after 5 at most) | 30 |
| HandoffMinutes (a room link opened in Safari waits for the installed game) | 10 |
| AppSeenDays (how long an opened installed game counts as installed) | 30 |
| ValuationBaseDollars / ValuationDoublingPoints | 1000000 / 2.5 |
| CpuMu easy / normal / hard, CpuSigma | 18 / 22 / 26, 1.5 |
| RaceStartLeadSeconds | 12 |
| ShutdownDrainSeconds (how long a shutdown waits for races to finish; at most 25, under systemd's `TimeoutStopSec=30`) | 25 |
| TrackMinRaceSeconds (per track; a rated finish faster than this is not rated) | none |
| Tracks, Cups, Racers (the ids the server may pick from) | the shipping lists |
