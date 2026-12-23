# Contract amendments: rooms

Written on 16 December 2026. The page's side is in `src/platform/rooms.js`, `go.js`, `shortcuts.js`, and `links.js`; the cases are in
`tools/platform-cases/rooms.mjs` (`node tools/platform-check.mjs --only rooms`).

1. **Capability `rooms`**, notice `room.state {room}`: once right after `app.ready` with `room: null`, and then at every change. `null` means
   that the player is in no room (they left, it closed, or the connection was given up). Otherwise:

   | Field | What it is |
   |---|---|
   | `code`, `url` | The room's code, and its https address to share. Pass the address on as it is: do not build one. |
   | `public` | A race with strangers. Never show its code, and it is no reason for a notice. |
   | `host` | Legacy host flag. It grants no extra privileges in a unified room. |
   | `members`, `capacity` | How many drivers have a seat and how many may. A shared display can have zero drivers. |
   | `displayOnly` | Present and true when this device displays the race without a seat of its own. |
   | `phase` | `lobby`, `track`, `racing`, or `results` |
   | `title` | “Sam’s room” for the first connected participant in a unified room, “Room BCDF” in a legacy room, or “Public race” |
   | `joined` | The name of the last player who came in since this player did, or null. It stays until somebody else comes in, so somebody has just come in when `members` grew. |
   | `holdMs` | How long the server keeps this player's seat while the app is away. **0: nobody else is in the room and this player has invited nobody**, so it is no reason for a notice, a Live Activity, or a way back |

   A room opens with the Players screen, which shows its code, and stays open while the player races alone. So a room by itself means nothing. It
   matters once somebody else is there, driving or watching, on another device, or once this player has shared the link, shown the code big, or invited
   someone through the app. It stops mattering when the last of the others leaves. Somebody who is only away still has a seat, so they have not left. The page
   says so before a share sheet or an invite screen opens, because that can lead out of the game, and takes it back if nothing was sent (`src/platform/rooms.js`).
   The server follows the same rule for a phone that is away: `GET /api/rooms/news` answers 404 when the last friend has gone.

2. **Capability `invite`**: `BKShell.invites` is a list of `{kind, label}`, four at most. The room shows a button with each `label` beside Share
   link. A press sends the request `invite.open {kind, anchor: {x, y, w, h}}`; the answer is `{result: 'sent' | 'cancelled'}` within a minute. An
   error makes the button say "Try again". Event `invites.changed {invites}` replaces the list.
3. **Capability `suggestedName`**: `BKShell.suggestedName`, a string or null, and the event `identity.changed {suggestedName}`. The page makes it one
   line of 16 characters at most. Only legacy friends’ rooms use it automatically. Unified rooms use a typed private name or the public handle. The suggestion is never
   saved as their own, and never sent in a public room. Android and shells with game services ignore these suggestions, even before the service reports its status.
   An optional `firstName` capability supplies `identity.firstName` on opening the empty editor. Its reply, `{name: string | null}`, is
   a local choice that the player must select to use. Never suggest a Game Center or Steam alias. Players may still type any name they choose.
4. **Links with `?go=`**, as `https://<site>/play?go=…` or `bkart://open/?go=…`, cold (`launchUrl`) or warm (`link.open`): `gp`, `quick`, `trial` (optional
   `&track=<id>` and `&cc=50|100|150|200`), `cup`, `howto`, `friends`, `find`, `join`, and `online`. An id that this copy does not know is left out. In a race
   the pause menu opens; the place opens if the player then leaves the race, and is forgotten if they go on with it.
   Results of a single race, a Time Trial, or a finished cup make way at once. In a friends' room, `friends` does nothing, and every other one
   waits for two minutes at most for the player to leave.
5. **A room in a link** is `/r/BCDF`, `?room=BCDF`, or `?c=000-443`: the code as a number in base 20 (`src/core/party-code.js`). Any other `c` with a dash
   is a party from Apple's Games app, and opens or joins that party's room.
6. **Capability `shortcuts`**, notice `shortcuts.state {room, cup, track}`: `{code, title}`, `{title, race, races}`, and `{id, name, best}` (seconds or null), or null for each. Sent
   after `app.ready` and at every change. A public room is not in it, and neither is one with `holdMs: 0`.
7. **`share.open`** may also answer `{result: 'menu'}`, when a menu was shown and nobody can know what was picked (the page says nothing), and
   `{result: 'copied'}` (the button says "Link copied").
8. **The player's token** is in the app's store too: key `billionaire-kart-v2:player`, value `{"token":"…"}`, or `{"token":""}` after "Delete my data" until
   the next time online. The page reads it from `BKShell.save` first, then from its own storage, then `BKShell.player`. It is never written in a
   browser, and `#moved=` links leave it out. It must never leave the device except in the system's own backup.
9. **`share.open`** may carry `thumb: {mime, base64}`: a picture for the share sheet's own header, beside `title`. It is not sent to anybody. A shell that
   does not know it ignores it. A room is shared with `title` ("Sam wants to race you"), `url`, and `thumb`, and no `text`: the link's card says
   it all, and a text would be a second bubble beside it.
10. **Event `clipboard.pasted {text}`**, for a web view that fires no `paste` without a text field: what the player has just pasted. The page looks for a room
    in it and forgets the rest.
