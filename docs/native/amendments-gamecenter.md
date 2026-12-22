# Contract amendments: Game Center

Written on 16 December 2026. The app's side is in `apps/apple/Shared/`: `Services.swift`, `GameParty.swift`, and `GameRoom.swift`. The page's
is in `src/platform/services.js` and `src/ui/boards.js`, with cases in `tools/platform-cases/gamecenter.mjs` (`node tools/platform-check.mjs --only gamecenter`).

1. **`leaderboard.submit`** is sent for **every** finished 150cc Time Trial, not only for a new best, and whether or not anybody is signed in. A
   challenge counts the tries, and the board keeps the best. The rules about which times are honest are unchanged: finished in this page load, by a player and not
   the autopilot, not estimated, and not under the track's floor. An app whose service does not keep the best by itself must do so.
2. **`services.status`** and **`services.changed`** carry `challenges: true` when friends can be challenged now. Where available, `challengeBoards` limits the button to the listed boards.
3. **Capability `services.challenges`**, request `services.challenge {board}`: the system's own screen to challenge friends on that board. Answered at once.
4. **`services.show {view: 'leaderboard', board}`** opens among friends.
5. **`BKShell`** passes on every field of the app's `shellFields`, so a new one needs no change in `BridgeHost.swift`.
6. **One listener each** (Apple apps): `RoomWatch` takes `room.state` and tells everyone who asks, and `Invites` holds the ways to invite and the suggested name.

7. **`services.forget`** is a notice sent after a successful online deletion when the app advertises that capability. It removes any leftover retry file from earlier versions. Results already on Apple’s boards remain with Game Center.
8. **Capability `services.dashboard`**: the page shows a button on the title and main menu that sends `services.show {view: 'dashboard'}`. The app draws no badge of its own. Apps without the capability still draw theirs, so the page leaves the button out there.

## A room as a Game Center activity

- The activity is `bk.activity.friends`. Our own server runs the race, and Game Center carries only the invitation. `GKMatch` is never used.
- **The party code is the room's number.** Apple takes two equal parts of 2 to 6 with a dash, either all digits or all from
  `23456789CFGHJMPQRVWX`. Eight of our twenty letters (B, D, K, L, N, S, T, and Z) are not in it, so BC-DF is refused. The four letters read in base 20 give at
  most 159,999, which is six digits: BCDF is `000-443`. The page reads the same number (`src/core/party-code.js`).
- A party that began in the Games app has Apple's own code, such as `2MP4-9CMF`. The server keeps one room for it.
- An invitation arrives as the link that Apple itself gives to older systems, `/play?a=bk.activity.friends&c=<party code>`, and a challenge as
  `/play?go=trial&track=<id>&cc=150`. Both follow the rules of every link.
- **Who invited whom** needs no Game Center id. The inviter's `invite {room, via: 'gamecenter'}` and the friend's `room_enter {room, how: 'gamecenter'}`
  (from `a=` in the link) name the same room, each with our own player id. A Game Center id would add nothing, because Apple does not say who sent an
  invitation.
- **Game Center identity stays local.** The app checks `gamePlayerID` in memory to detect player changes. It never passes an account id or nickname to the game page, the game server, or the log. A player may choose a room name in the game.
- The activity begins with the first invitation, not with the room: Apple hears of a room only when the player invites somebody.
- The listener is registered **after** sign-in. Apple's engineers say that activities wait for that, and that registering earlier does not work
  ([forum, 813396](https://developer.apple.com/forums/thread/813396)). The plan said the opposite.
- The handler of `GKAccessPoint.trigger` is not waited for: it is reported never to be called ([forum, 797727](https://developer.apple.com/forums/thread/797727)).

## Other choices

- Each of the 13 boards backs a challenge. Submit every valid signed-in finish, even when the invitation UI is unavailable or a previous time was faster. Game Center keeps the best time and handles offline delivery. A score submitted during sign-in or on return from the background could consume a new attempt. See [Apple’s challenge guidance](https://developer.apple.com/documentation/gamekit/creating-engaging-challenges-from-leaderboards).
- Signed-out finishes remain in local records. A later sign-in never claims those times. A `/play?a=bk.activity.trial` fallback link opens the 150cc Time Trial flow when the system cannot supply a track.
- On iOS and macOS 26 and later, boards open in Apple's overlay through `GKAccessPoint`. Before that, `GKGameCenterViewController` does it as before.
- The shape of `BillionaireKart.gamekit` was checked by having Xcode 27's own models (`GameCenterResourcesCoreModels.framework`) decode it and write it back
  unchanged.

## Debug switches

With `-BKFakeGameCenter YES`:

| Argument | What it does |
|---|---|
| `-BKFakeSignIn 8` | The stand-in player signs in after 8 seconds |
| `-BKFakeActivity friends=000-443` | An invitation to the room BCDF opened the game. Any other code is a party from the Games app |
| `-BKFakeActivity trial=bk.tt150_davos` | A challenge on that board opened the game |
