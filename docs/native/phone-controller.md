# Phones as controllers

A phone drives a kart in a race shown on another screen: an Apple TV, an Android TV, a computer, a Steam Deck. The Join
screen shows a QR code and a four-letter code, the phone opens `/pad/#CODE`, and its thumbs drive that player.

## How it works

```
thumbs -> src/pad/phone.js -> /ws/pad on our server -> src/pad/screen.js -> src/core/input.js -> the race
```

| File | What it is |
|---|---|
| `server/…/Pads/PadRelay.cs`, `PadSocket.cs` | Pairings, places, keys, limits, and passing messages on. Knows nothing about races, rooms, players, or versions. |
| `src/pad/wire.js` | The 16 bytes a phone sends, and what makes a press count once |
| `src/pad/link.js` | The way there and back. The only file that knows it is a relay; another way would be another class with the same five calls. |
| `src/pad/phone.js` | `PadPhone`: joining, sending, coming back, wake lock, vibration. No markup. |
| `src/pad/page.js`, `styles/pad.css` | What the phone shows: one view for each thing the screen says is going on |
| `pad/index.html`, `src/pad/main.js` | The page the QR code opens, around it |
| `src/pad/app.js` | The same screen inside our own app, over the game ([amendments-couch.md](amendments-couch.md)) |
| `src/pad/screen.js` | `Phones`: the screen's side, loaded the first time the Join screen opens |
| `src/ui/join.js`, `styles/join.css` | The Join screen where phones can play too, and Join with a phone during a game |

**A phone is a device**, `phone0` to `phone3`, beside `kb1` and `pad0`. It joins, drives, pauses, works the menus, and rumbles
by the same calls a controller makes. A player on a phone gets what a touch player gets: the steering help, and tricks by
themselves unless the phone is being flicked. While no phone is paired, `input.phones` is null and none of this is loaded.

**The phone runs the game's own touch controls and input layer** (`src/ui/touch.js`, `src/core/input.js`), so flicks are the
game's, and a keyboard or a controller attached to the phone works too. It loads none of the 3D game: 101 KB as the live site
sends it, of which 32 KB is code and 47 KB the two fonts. The portraits, 196 KB, come once it has joined. The code in `src/pad/` is not part of the race version.

**When phones can play:** the game's server answers, and the game is not itself on a phone (`App.canPair`). Otherwise the
Players and Join screens are what they were before.

**Who decides what.** The screen has the last word on everything. It sends each phone a picture of what to show
(`_picture`), and the phone shows that. Names come from the screen, so both editions show their own.

- Player 1's phone presses Start, works the menus with arrows and OK, and after a race has the results screen's own first
  two buttons (Race again and Change track). If Player 1 holds a controller, that does all this, and every phone waits.
- The other phones wait. Between races, but not within a cup, everyone can change their racer, also on the results.
- Any phone can pause, resume, and leave. Leaving gives up the place, and the race goes on. The pause ignores presses for its
  first half second, because its buttons come up under the thumb on Go.
- A phone can join at any time: the pause menu has Join with a phone, and so have the results around a big screen. It is in the
  next race, or takes over the kart of a phone that has left. One player who had the screen alone, with a controller or the
  keyboard, becomes Player 1 of two, and until then the new phone drives nothing (`guest`). Within a cup a new player takes over
  a rival, points and all, and a rival takes over from a player who left.
- **Names.** A phone says what its player is called, if it knows: the name typed there for friends' rooms, or with the button
  Add your name. The Join screen, the results, and the standings use it, and the phones say who they wait for. Names go through
  the server unread, and no screen keeps them, but for a cup that waits to go on.
- While somebody at a phone has pressed something in the last ten minutes, the screen stays on.

**What the phone shows:** the player's color all over, the racer's card from the Join screen (number, place, portrait, and
name) in the middle, the race screen's item slot by the steering thumb with the item's name, and the game's two touch
controls. The item never covers the card. It is all in `card()` and `slot()` in `page.js` and the sections of the same names in
`pad.css`. The thumb's travel is the game's own (`thumbTravel()` in `touch.js`), and the track is drawn to match.

## When something drops

| What | What happens |
|---|---|
| A phone is silent for 0.5 s, or its page goes out of sight | Its kart coasts, and its pane says "Reconnecting to Player 2’s phone". |
| Silent for 3 s | The stand-in drives (the one that drives for a paused player online): 70% pace, no items. The race never pauses for it. One player alone on a TV can take over with the remote, which then has its automatic gas. |
| It comes back | It has the kart again with its first frame, in the same place, by a key it was given. No tap. After two minutes the place is free, and it takes a new one by itself. |
| A phone leaves | The stand-in has the kart for the rest of the race. If nobody else is driving, the screen goes to the main menu. |
| A controller disconnects | The race pauses, as it always has. |
| The screen reloads or drops | Same code, same phones. The phones say "Reconnecting…" meanwhile. |
| The server restarts | Everyone comes back by key, and the server makes the same pairing again from the keys. Online races are waited for first, as before. |

## Messages

One WebSocket each, `/ws/pad`, from the same origins as `/ws`, with no player cookie. Text is JSON.

| From | Message | |
|---|---|---|
| screen | `{t:"screen", key?, seats?}` | First. With a key: the same pairing again. `seats` are the places taken, for a server that has forgotten. |
| phone | `{t:"phone", code?, key?}` | First. The key gives back a place, and the code a new one. |
| server | `{t:"code", code, key, seats:[{seat,on}]}` | To the screen |
| server | `{t:"seat", seat, code, key, screen}` | To a phone |
| server | `{t:"phone", seat, on, left?, late?}` / `{t:"screen", on}` | The other end came or went. `late`: its place ran out. |
| phone | 16 bytes | What the thumbs are doing (`wire.js`). The server writes the seat into it. |
| phone | `{t:"say", m}` → `{t:"say", seat, m}` | A choice: `{racer}`, `{act}` (one of the buttons it was shown), `{resume}`, or `{name}` |
| screen | `{t:"to", seat, m}` → `{t:"game", m}` | Everything the phone may show: `_picture` in `screen.js`. Only the newest is kept. |
| screen | `{t:"fx", seat, m}` → `{t:"fx", m}` | `{r:[strong, weak, ms]}`, a rumble, or `{roster}`, the racers and their names |
| screen | `{t:"open", on}`, `{t:"drop", seat}`, `{t:"end"}` | Take new phones or not, remove one, close. The game uses only `end`. |
| phone | `{t:"leave"}` | Give the place up |
| server | `{t:"err", code}` | `no_code`, `full`, `closed`, `tries`, `gone`, `dropped`, `ended`, `expired`, `busy`. Then it closes. |

**Driving is state.** A frame goes out when something changes, at most 60 a second, with three more behind it so that a lost
packet is noticed and sent again at once, and every 150 ms otherwise. Old
frames are dropped. While the browser still holds the last two, or nothing has come back for over a second, the phone waits, and
then sends only the newest. The server keeps one frame per phone for a slow screen.

**Presses count once.** Item, pause, tricks, and menu buttons are a running count plus the last four. The screen acts on those
it has not seen. A press that could not be delivered for a second is dropped.

## Limits

| | |
|---|---|
| Phones on one screen | 4. A dropped phone's place is held for `SeatHoldSeconds` (120). |
| Screen gone | The pairing ends after `RoomIdleMinutes` (5) |
| No phone connected | The code ends after `PairingIdleMinutes` (60) |
| Wrong codes | `WrongCodesPerAddress` (40) in 10 minutes from one network, then every code is refused. There are 160,000 codes. Keys still work. |
| Screens at once | `MaxPairings` (300) |
| Sockets from one network | 100 |
| Message size and rate | 2 KB of text, exactly 16 bytes of driving, 400 messages a second |
| Keys | Good for 12 hours, signed with the server's Data Protection keys, useless once the place is given up |

The settings are in `/admin`. The code is in the address after `#`, so it is in no log.

## What phones cannot do

- **An iPhone in Safari cannot vibrate.** There is no API for it. Android vibrates, and our own app plays its haptics.
- **On an iPhone, flicks do no tricks.** Motion needs a permission prompt there, and the page does not ask, so tricks come by
  themselves.
- The wake lock and motion need a secure address. They work on the live site, not at `http://192.168…`.
- **Safari allows the wake lock only in a press,** so the page asks again with every press until it has it. A phone nobody has
  touched since the page opened can dim.
- **On Android, a slide from the side of the screen is Back.** In full screen the first such slide goes to the game, and
  brings the system's bars back for a moment. Another one in that moment ends full screen. The page asks for full screen with
  every touch that ends, because a browser allows it only then, and keeps one history entry of its own, so the next Back
  stays on the page. Three slides from the very edge within a few seconds, with no other touch between them, still leave it.

## Trying it

```sh
node tools/pad-check.mjs            # everything above, with delays; --quick leaves the delays out
node tools/pad-check.mjs --only looks --shots --out <dir>      # every screen at every size, measured in both engines, with pictures
```

By hand: start the local server (`docs/native-apps.md`), open the game, choose Quick Race and two players, and open the address
in the QR code in another window.

**On the live server** nginx must pass `/ws/pad` on. The rule is in `ops/nginx/billionaire-kart.conf` and needs
`ops/deploy.sh --setup` once.
