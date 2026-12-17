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
- A member who has been told keeps their seat, host powers, racer, and pick, but shows as `connected: false` and takes no part until they are back with the right version. While any of them is away the room's timers do not move it on, for at most `UpdateWaitSeconds` (30). After that the room goes on without them.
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
- ← `{t:"old", race, at}`: `at` is the folder, `"/v/<race>/"`, when the version needed is a kept one. Only a device with `"any"` is ever sent one. Without `at`, it is the site's own version, as before.
- `join` and `find` give a device on another version its seat first (`connected: false`), then `old`. The socket stays open. The seat, the wait, and the way back are those of an update between races. Someone who comes while a race is on is told at once and can watch it.
- The wait (`UpdateWaitSeconds`) runs for each member from when they were first told, and a second connection does not start it over.
- A member who was told and whose version is the room's again before they moved (the store player left) shows as `connected: true` in the next `room`, on the same socket. The client calls its move off and stays. Should the room need another version later, they are told again.
- ← `{t:"err", code:"version"}` to `join`: this device and that room can never be on one version. A client that sent no `move` gets `no_room`.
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
| `POST /api/handle` `{title}` | Sets the handle's title index (0 to 199). The number is assigned by the server and never changes. |
| `GET /api/leaderboard?board=all\|week&limit=50` | `{ rows: [{rank, handle, valuation, current, races, me}], me: {rank, valuation} }`. On the week board `valuation` is the gain over the last 7 days; `current` is always the valuation itself (for the tier name). |
| `POST /api/handoff` `{code}` | Safari, opened from a room link, leaves the room code for the installed game. 204; 400 if it is not a room code; 404 if no such room is open (then say nothing about the installed game). Replaces any earlier code for this device and expires after HandoffMinutes. |
| `POST /api/handoff/claim` | The installed game, on start, asks for a code left by the same device. 200 `{code}` once, then 204; also 204 when nothing is waiting or the room has closed. |
| `DELETE /api/handoff` | Forgets this device's code (the player chose to race in Safari). 204. |
| `POST /api/app` | The installed game, on every launch and return to the foreground, says it is open. No body, no cookie needed. Records this device, and with a player cookie sets that player's `AppSeenAt` (written at most every 10 minutes). 204. |
| `GET /api/app` | The phone's browser asks whether the installed game has been opened by this player (cookie) or on this device within AppSeenDays. `{ app: true\|false }`. A room link then says to open the game rather than install it. |
| `GET /api/rooms/news?members=2&phase=lobby`, header `X-BK-Room: BCDF` | For an iPhone whose player is in another app, where iOS runs only a request of its own (`Web/RoomNews.cs`). Answers when somebody new takes a seat, when the race is being chosen or starts, or at once if that has happened already: `{ members, phase, again, gone }`, with `phase` as in the room. `again`: nothing in that time, 25 minutes at most, or the server restarts; ask again. `gone`: the room has closed. `&wait=<seconds>` waits no longer than that (0: answers at once), and `&only=start` is about the race alone. With the token or cookie of somebody who has a seat there, also `capacity` and `last: {n, name}`: how many have come in so far, and the latest one's typed name (null: none typed, or it is the one who asks). 404: no friends' room has that code. 429: four are waiting from this address for this room, or 500 in all. Asking is not being in the room. While it waits it sends a space every 20 s. The code is in a header so that no log has it. |
| `GET /api/stats` | The website's numbers (`Web/Stats.cs`), counted at most every five minutes: `{ finishes, laps, hits, track, racer, records: [{track, cc, seconds, racer, handle}] }`. `track` and `racer` are the most finished. Until `FrontPageTotalsFrom` races have been finished (a setting in `/admin`, 1,000 at first), the three totals are 0 and these two are null, and the page leaves them all out. `records` has the fastest rated finish on each track raced in public. |
| `POST /api/player/delete` `{visitor}` | Deletes the caller's online data for good, in one transaction (`Web/Erase.cs`). The player is whoever the cookie names; `visitor` is the random id this device keeps for its statistics (`src/core/tally.js`), and either may be missing. Gone: the player and their rating, their shared results, and their visits and events on every device that carried the cookie. In races with other people, their row keeps the racer and the place and names nobody. 204 always, with the cookie cleared; asking again does nothing. A room they are in sees them leave, and their socket closes. The next `POST /api/session` makes a new player. |
| `GET /r/{code}` | A friends' room's link, what Share sends. An app that makes previews gets a page with "Sam wants to race you", "Join room BCDF in Billionaire Kart.", and the picture `/r/{code}.jpg?v=…`: the host's racer in their kart, the host's name (typed, or the preset one), and the code. `v` changes with the name and the racer, and nothing else on the card ever changes. A person is sent on to `/play?room={code}`. A room that has closed, or one of strangers, says "That room has closed", and the game opens all the same. After 60 codes in 10 minutes that name no room, an address gets that answer to every code. |
| `GET /healthz` | `{ ok, sha, protocol, minProtocol, race, kept, rooms, players }`. `race` is the race version the site serves, or null, and `kept` lists the ones it keeps for store builds. The game shows its Online button only when this answers and its own protocol is within `minProtocol..protocol`; a build older than `minProtocol` offers a reload instead. The server accepts the current protocol and the one before it, so a cached game survives a deploy. |

An app keeps the player's token in its own store, beside the save (`billionaire-kart-v2:player`, `{"token": "…"}`, empty once the player was deleted), so a phone's backup brings the player to a new phone.

The handoff exists because on iPhone a link always opens in Safari, never in the Home Screen game, and the two keep separate cookies. So the handoff routes take no player cookie: "the same device" means the same network address (an IPv6 address by its /64) and the same hardware and OS version from the User-Agent (`iPhone 18_6`, `iPad 18_6`, `Android 14 Pixel 8`; anything else is a hash of the whole UA), which Safari and the installed game share. Codes wait in memory only and are lost on restart. `/api/app` uses the same device key; since iOS 17.2, adding the game to the Home Screen copies Safari's cookies into it, so the player cookie also ties the two, across networks and restarts.

A handle is `{title: int, number: int}`. The words live in the client (`src/content/handles.js`); the server stores and relays only the two numbers, so there is no free text to moderate.

## Text messages

Client to server is marked →, server to client ←.

### Connecting

- → `{t:"hello", proto, build, race, move?, to?}` first message.
- ← `{t:"welcome", you: playerId, now}` or `{t:"old", race?, at?}`.
- → `{t:"ping", c: localMs}` ← `{t:"pong", c, now}`.
- A second connection of the same player closes the first with the reason `replaced`. That page stops, and says that the player is online somewhere else; only "Play here" connects it again.
- A socket not welcomed within 10 s is closed and tried again (`Conn`, `OPEN_TIMEOUT`), with the usual back-off. The hub shows "Can’t reach the online server" when the way in (the session, then the socket) takes longer than 10 s a leg, and when a connection that dropped has not come back within 30 s.
- `hello` and `ping` may also carry `drive: bool`, about who drives this device's karts: see "Ownership" below. A `pong` arrives after everything the server sent before it.

### Server updates

- ← `{t:"bye", why:"update", in: seconds}` the server is shutting down for an update and will be back shortly. `in` is the longest it will keep this connection open (whole seconds, 0 when nothing is racing). Sent to every connected device when shutdown begins, and again to any device that connects, or asks to create, join, or find a room, while it lasts. `PROTO` is unchanged: a client that ignores `bye` just sees the socket close later and reconnects, as before.

Shutdown, in order:

1. The server stops making rooms and starting races. `create`, `join`, and `find` are answered with `bye`. Rooms in **lobby**, **track**, or **results** stay where they are; their timers no longer move them on.
2. Races in progress carry on: snapshots, events, and `finish` work as usual, and a race that ends normally goes to **results** (rated as usual in a public room).
3. When no race is left, or `ShutdownDrainSeconds` after shutdown began, every socket is closed (status 1001) and the server exits. A race still running at that point ends unrated: rooms live only in memory.
4. The restarted server has no rooms. A client that was told `bye` reconnects as usual, finds it has no seat (no `room` arrives after `welcome`), and goes to the hub saying the room closed for an update. A client mid-race when its socket closes after `bye` ends the race at once and does the same.

### Rooms

- → `{t:"create", name?, party?}` makes a private room. → `{t:"join", code, name?}` joins one. `name` is the typed name (as in `name` below), sent along so that nobody sees the player come in under another first. → `{t:"find"}` joins or creates a public room. → `{t:"leave"}`.
- ← `{t:"room", room}` the full room state, sent on join and after **every** change (rooms are small; no deltas).
- ← `{t:"err", code}` with `code` one of `no_room`, `full`, `version`, `bad`, `rate`.

**Parties.** Apple's Games app can begin a party, and then every friend arrives with the same code, `XXX-XXX` in its own letters (two equal halves of 2 to 6 of `0-9CFGHJMPQRVWX`). They all send `create` with it as `party`: the first opens the room, and for the others it is a `join` of that room, with the same answers. The room keeps its ordinary code too. The server forgets the party with the room, and one player can have five such rooms open at most (`rate`). A party code that is malformed is ignored, and so is the field by a server from before it.

**Rooms nearby.** A friends' room can show by name to people on its host's own network, so that nobody has to pass on a code at home.

- → `{t:"near", show: bool}` from the host: this room shows on the network I am connected from, or not. The client sends it once for each room it hosts and each connection, and when the player changes the switch (Rules, "Who can join"). It says `false` on mobile data. From anyone but the host it does nothing. Another host says it again. A room that nobody spoke for does not show.
- → `{t:"near", look: bool}`: the list is on my screen (Online, or Join a room), or no longer. A device on mobile data does not look.
- ← `{t:"near", rooms: [{code, name: string|null, handle, racer: id|null, members: int, phase}]}`, the oldest first: at once after `look: true`, and then when it changes, at most once a second. `name`, `handle`, and `racer` are the host's.
- Listed: private rooms whose host said `show` from the same network (the same IPv4 address, or the same IPv6 /64) and is connected, or has been gone for less than `SeatHoldSeconds`. A full room is left out, and so are one that this device can never be on one version with and the one it is in. A race that is on is no reason to leave a room out: a newcomer watches it.
- With more than `NearbyRoomsMax` such rooms on one network, the answer is an empty list: that is a campus, a hotel, or a carrier. The address of a connection on a network that the big carriers keep for phones never matches anything.
- The network is kept with the connection and the room, in memory. It is never stored, logged, or sent.

Room codes are 4 letters from `BCDFGHJKLMNPQRSTVWXZ` (no vowels, so no words; no easily confused letters).

```
room = {
  code, public: bool, host: playerId,
  phase: "lobby" | "track" | "race" | "results",
  until: serverMs | null,          // when the current phase's timer runs out, if it has one
  capacity: int,                   // MaxMembersPerRoom
  holdMs: int,                     // how long a member's seat is kept after their connection closes
  rules: { mode: "single"|"cup", cup: id|null, cc: 50|100|150|200, level: "easy"|"normal"|"hard",
           cpus: bool, pick: "vote"|"host" },
  members: [{ id, handle, name: string|null, racer: id|null, screen: id|null, showing: bool, ready: bool, connected: bool, spectating: bool,
              valuation: int|null, track: id|null, away: bool }],
  race: null | { n, trackId, seed, laps, startAt,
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
- In a private room it is held for `FriendsSeatHoldMinutes`, because a phone stops the game while its player is in another app, sending the invitation. After `SeatHoldSeconds` the room no longer waits for them: the host role goes to someone who is connected, as soon as there is anyone, and stays there. In a full room, the one gone longest (and for more than `SeatHoldSeconds`) makes way for a newcomer.
- A client that gets no `room` within 2.5 s of a `welcome` has lost its seat. If the room was private it sends `join` with the same code, once, and then its `racer` and `name`. Only `no_room` means that the room has closed. The 30 s after which a client gives up on a lost connection start again when the page is back in view or the app sends `app.resume`.

### Lobby and picks

- → `{t:"name", name}` private rooms only: the name my friends see in place of my handle. The server strips control characters, collapses spaces, trims, and cuts it to 16 characters; empty clears it. The room shows it to its members, and the server keeps it with the player's stay for the admin ([analytics.md](analytics.md), "Names"). `members[].name` is always null in a public room, and the Rich List only ever shows handles: a typed name is seen only by people you invited.
- → `{t:"racer", id}` claims a racer. The server refuses one that another member holds (it just re-sends `room`).
- → `{t:"rules", rules}` host only, lobby phase, private rooms only.
- → `{t:"start"}` host only: lobby → track (or straight to race when the host picks and has picked).
- → `{t:"track", id}` my pick. `id` may be `"random"`. In a public room it must be one of `offer` or `"random"`.
- → `{t:"screen", id}` in a private lobby or results. Use `"own"` for an independent view, your member ID to offer a split, or another member’s ID to join their offered display. The room reports `screen` as null, self, or the chosen member. A display holds four members including its owner. A refused choice returns `err` with code `screen`. Leaving or disconnecting releases the display. This never changes slot ownership.
- → `{t:"loaded", showing:true}` when the shared cameras are up. The room marks the screen owner as `showing` for this race. The guests can now hide their local view.
- → `{t:"ready"}` in results: I am ready for the next race.
- → `{t:"away", on}` in a race where I have a kart: my pause menu opened (`true`) or closed (`false`). The race never stops for it: the device keeps stepping and its kart drives itself while the menu is up. The others see `members[].away` and mark that kart's name tag. It clears when the race ends or the device drops.

Phases:

- **lobby** (private rooms): people arrive and pick racers. The host presses start. Needs every connected member to have a racer.
- **track**: everyone picks. Ends when all connected members have picked or the timer runs out. The server chooses uniformly among the picks (or the host's pick when `pick:"host"`; in a cup, the cup's next track), fills empty slots with CPUs when `rules.cpus`, assigns owners, and sends `room` with `race` set and phase `race`. The client plays the roulette from `members[].track` to `race.trackId`.
- **race**: see below.
- **results**: `last` is set. Ends when every connected member is ready or the timer runs out, then back to **track** (or the cup's next race; after a cup's last race, to **lobby**). A private room without CPUs whose race had two or more humans goes back to **lobby** instead when fewer than two members are still connected; a cup cut short this way keeps its `cupState` with `ended: true`.

Public rooms have no host powers. A new public room waits in **lobby** with `until` set (`PublicSoloWaitSeconds`; when a second person arrives it becomes `PublicWaitSeconds` from then, once; a full room goes at once), then moves to **track** by itself. Members pick racers at any time outside a race, and a member with no racer when a race starts gets a random free one.

A cup never enters **track**: `start` goes straight to its first race and results go straight to its next. In **results**, `race` is null and `last` holds the outcome.

### Race

- `race.startAt` is `RaceStartLeadSeconds` (12 s by default) after the `room` message that announces it. After the vote result and loading, each screen fits the track flyover and any split into the remaining time. Skipping goes to the grid on that screen only. A client joining at or after `startAt` goes straight to the countdown or race. → `{t:"loaded"}` when ready; the server does not wait for it, a late client fast-forwards. ← the latest snapshot of every kart that has one, unchanged, as binary frames. At the start of a race there are none.
- Slot order is grid order. Humans start at the back, as offline.
- **Ownership.** A human's kart is owned by that human. CPU karts are owned by the host (in a public room, the member connected longest). When an owner stops driving for 2 s (`OwnerSilenceSeconds`), says that it has stopped, or disconnects, the server gives its karts to the CPU owner and sends `room`. The new owner adopts each kart from its puppet state and drives it with an AI driver. When the human drives again, the server gives the kart back (and the CPU karts, to a host), and the client adopts it from its puppet state. Clients learn ownership only from `race.slots[].owner`.
- **What counts as driving.** A snapshot of a kart that the sender owns at that moment, or a `ping` with `drive: true`. Nothing else does: not a snapshot of a kart that someone else drives by now, which is the sender's old copy, and a clock ping least of all: a hidden page goes on pinging. `drive: false` in a `ping` says that the device has stopped, and someone stands in at once. `drive` in `hello` says whether the device was driving until a moment ago (it sent a snapshot in the last 2 s): after a short drop it gets its karts back on connecting, and any other connection gets none until it asks. With nobody else there to drive, the karts stay with their owner and wait.
- **A connection that has gone.** It can go silent without closing. During a race a page that has heard nothing for 0.4 s sends a `ping`, sends no more snapshots 0.3 s after that, and from 2 s of silence counts as away: it stops, says `drive: false`, and comes back as below. With nobody else driving when it was last heard, the race goes on there instead. A socket still silent after 4.4 s is dropped for a new one. Race events that waited longer than 2 s for a connection are not sent.
- **Pages from before `drive`** send a `hello` without it. For them any frame counts as driving, as it always did. A server from before `drive` ignores the field, and treats every ping as a sign of life.
- **Away and back.** A page that goes out of sight, or whose computer is going to sleep, sends `{t:"ping", c, drive:false}`. A page that returns (also after a stall or a lost connection of more than 2 s), or comes into a race under way after a reload, does this, in order:
  1. It sends a `ping` and takes no step until the `pong`, so that every `room` and snapshot from its absence has arrived. It sends `loaded` before that, and so knows where every kart is now.
  2. It fast-forwards, with every kart where its present driver has it.
  3. It asks for its own kart with `{t:"ping", c, drive:true}`, at most once a second, until the server gives it back.

  A client never takes a kart over from its own old copy: it waits until it has heard from the kart's present driver, and has shown the newest snapshot. What it shows can be a little past that snapshot: a checkpoint or finish line in between counts as it takes the kart over. Only a kart that nobody has driven yet starts from the grid. The same goes for karts that stayed with a device because nobody else was there (a lone player reloads, or the other player has left or is out of sight): the `room` still names that device as their owner, and it takes each one over from the snapshot that `loaded` brings. CPU karts then race on through the time that was missed, and the player's own kart has rolled out.
- → `{t:"ev", e}` a game event. ← `{t:"ev", e, from: playerId}` relayed to every other device in the room, in order. The server does not read `e`. Events are defined below.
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

## Settings (typed, editable in `/admin`)

| Setting | Default |
|---|---|
| MaxRooms | 200 |
| MaxMembersPerRoom | 8 |
| NearbyRoomsMax (friends' rooms on one network before none of them show there; 0 turns it off) | 3 |
| TrackPickSeconds | 20 |
| ResultsSeconds | 25 |
| PublicWaitSeconds (a second human has arrived) | 30 |
| PublicSoloWaitSeconds (alone) | 20 |
| PublicTrackOfferCount | 3 |
| PublicCc / PublicLevel | 150 / normal |
| FinishGraceSeconds | 30 |
| RaceMaxSeconds | 480 |
| OwnerSilenceSeconds (without driving, before someone stands in) | 2 |
| SeatHoldSeconds (a disconnected member keeps their place in a public room; in a private one, someone else becomes the host) | 120 |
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
