# Phones as controllers

An iPhone or Android phone can drive a kart on the website, Mac, Windows, Steam (including Steam Deck), a TV, a tablet, or another phone. Either phone app and either phone browser can drive any of those screens. Both devices need a connection to the game server.

## Which path do I take?

| I want to… | Start here | What changes |
|---|---|---|
| Use my phone instead of a gamepad | On the main menu choose **Pair a phone as a controller**. On a phone or tablet look under **Phone controllers**. | Scan with the system camera to open the small web controller. Or open **Phone controllers** in the app or the web game on the phone, choose **Use this phone as a controller**, and scan or type the four letters. The phone works the menus and drives Player 1 in any mode, including Time Trial and public matchmaking. Nobody joins the race as an extra player. |
| Race together locally | Choose Grand Prix or Quick Race and the player count. On the join screen, scan once per phone, press a controller button or driving key, or choose **Play by touch** on the screen itself. | Each person gets a separate kart. Start uses the actual players present, up to four including the person using touch. |
| Join friends online | Follow the room link, scan the room QR, or enter its code in **Join with a code**. | You get your own seat and race on your device. The host stays in control of their own kart. |
| Drive my room kart on a nearby screen | Anyone in a friends’ room can choose **Screen · This device** and offer **Split screen here**. Choose their named screen in your own screen menu. | Your device still drives your kart. Your view appears alongside theirs when the race loads. Up to four people can share each display. Others can offer a different display or play separately. |

### Changing your mind

- Choose your screen in the lobby or between races. Nothing changes your racer, score, or room membership. A full screen stays visible but cannot be chosen. A failed switch preserves the last accepted choice. Screen size changes the order of choices, never your selection.
- During a race, **Show race here** restores your view immediately. **Controls only** hides it again. Everyone else keeps the same layout until the next race. A display that has not loaded the race, is away, or disconnects cannot leave you without a view.
- A private room member runs the race locally even when showing controls only. Their kart is still theirs. A paired controller uses the much smaller controller page and has no room membership. Public races allow that kind of pairing only.
- A code never changes roles by itself. A room QR opens the room and a controller QR opens the web controller. The in-game scanner explains a mismatch, and typing a room code into the controller offers a separate action to join as a racer.
- Pairing is optional. The game keeps local controls available offline. Leaving a solo controller does not end the race. Disconnect paired phones from the main menu before using that device to drive a different screen.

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
| `src/pad/screen.js` | `Phones`: the screen's side, loaded on first pairing or when restoring a pairing |
| `src/ui/join.js`, `styles/join.css` | The Join screen where phones can play too, and Join with a phone during a game |

**A phone is a device**, `phone0` to `phone3`, beside `kb1` and `pad0`. It joins, drives, pauses, works the menus, and rumbles
by the same calls a controller makes. A player on a phone gets what a touch player gets: the steering help, and tricks by
themselves unless the phone is being flicked. While no phone is paired, `input.phones` is null and none of this is loaded.

**The phone runs the game's own touch controls and input layer** (`src/ui/touch.js`, `src/core/input.js`), so flicks are the
game's, and a keyboard or a controller attached to the phone works too. It loads none of the 3D game: 101 KB as the live site
sends it, of which 32 KB is code and 47 KB the two fonts. The portraits, 196 KB, come once it has joined. The code in `src/pad/` is not part of the race version.

**Availability.** `App.canPair` checks that the game server answers. Any form factor can host.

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
name) in the middle, the race screen's item slot by the steering thumb with the item's name and description, and the game's two touch
controls. On small screens the description can temporarily overlap the portrait to stay readable above the thumbs. It is all in `card()` and `slot()` in `page.js` and the sections of the same names in
`pad.css`. The thumb's travel is the game's own (`thumbTravel()` in `touch.js`), and the track is drawn to match.

The phone uses its own **Options → Driving → Gas pedal** setting. Left moves steering to the right and keeps
the item over the steering thumb. The phone sends its choice in the driving frame so its pane on the shared
screen teaches the right gestures. An older phone defaults to gas on the right.

## When something drops

| What | What happens |
|---|---|
| A phone is silent for 0.5 s, or its page goes out of sight | Its kart coasts, and its pane says "Reconnecting to Player 2’s phone". |
| Silent for 3 s | The stand-in drives (the one that drives for a paused player online): 70% pace, no items. The race never pauses for it. One player alone on a TV can take over with the remote, which then has its automatic gas. |
| It comes back | It has the kart again with its first frame, in the same place, by a key it was given. No tap. After two minutes the place is free, and it takes a new one by itself. |
| A phone leaves | In solo play the screen’s own controls still work. In split screen a stand-in drives until a replacement joins or everyone leaves. |
| A controller disconnects | The race pauses, as it always has. |
| The screen reloads or drops | Same code, same phones. The phones say "Reconnecting…" meanwhile. |
| The server restarts | Everyone comes back by key, and the server makes the same pairing again from the keys. Online races are waited for first, as before. |

## Messages

One WebSocket each, `/ws/pad`, from the same origins as `/ws`, with no player cookie. Text is JSON.

| From | Message | |
|---|---|---|
| screen | `{t:"screen", key?, seats?, limit?}` | First. With a key: the same pairing again. `seats` are the places taken, for a server that has forgotten. |
| phone | `{t:"phone", code?, key?}` | First. The key gives back a place, and the code a new one. |
| server | `{t:"code", code, key, seats:[{seat,on}]}` | To the screen |
| server | `{t:"seat", seat, code, key, screen}` | To a phone |
| server | `{t:"phone", seat, on, left?, late?}` / `{t:"screen", on}` | The other end came or went. `late`: its place ran out. |
| phone | 16 bytes | What the thumbs are doing (`wire.js`). The server writes the seat into it. |
| phone | `{t:"say", m}` → `{t:"say", seat, m}` | A choice: `{racer}`, `{act}` (one of the buttons it was shown), `{resume}`, or `{name}` |
| screen | `{t:"to", seat, m}` → `{t:"game", m}` | Everything the phone may show: `_picture` in `screen.js`. Only the newest is kept. |
| screen | `{t:"fx", seat, m}` → `{t:"fx", m}` | `{r:[strong, weak, ms]}`, a rumble, or `{roster}`, the racers and their names |
| screen | `{t:"open", on, limit?}`, `{t:"drop", seat}`, `{t:"end"}` | Take new phones or not, remove one, close. The limit counts phone places after other devices take their seats. Reconnecting with a valid key keeps a place. |
| phone | `{t:"leave"}` | Give the place up |
| server | `{t:"err", code}` | `no_code`, `room_code`, `full`, `closed`, `tries`, `gone`, `dropped`, `ended`, `expired`, `busy`. Then it closes. |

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
| Screen gone | The pairing ends after `RoomIdleMinutes` (30) |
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
