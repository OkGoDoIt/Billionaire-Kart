# Phones as controllers

A phone drives a kart in a race shown on another screen: an Apple TV, an Android TV, a computer, a Steam Deck. The
screen shows a QR code and a four-letter code, the phone opens `/pad/#CODE`, and its thumbs drive that player. This is
the connection, the pairing, and the input. The look is not built: `pad/index.html` is a plain test page.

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
| `src/pad/controls.js` | The three ways to hold it: `thumbs` (the game's `src/ui/touch.js`), `wheel` (tilt), and `buttons` (two halves) |
| `src/pad/screen.js` | `Phones`: the screen's side, loaded the first time `app.openPhones()` is called |
| `pad/index.html`, `src/pad/test-page.js`, `src/pad/test-panel.js` | The plain phone page, and the plain panel that `?phones=1` shows in the game |

**A phone is a device**, `phone0` to `phone3`, beside `kb1` and `pad0`. It joins on the Join screen, drives, pauses, works
the menus, and rumbles by the same calls a controller makes. A player on a phone gets what a touch player gets: the
steering help, and tricks by themselves unless the phone is being flicked. Solo play takes any paired phone, as it takes any
controller. While no phone is paired, `input.phones` is null and none of this is loaded.

**The phone runs the game's own input layer** (`src/core/input.js`), so tilt and flicks are the game's, and a keyboard or a
controller attached to the phone works too. It loads none of the 3D game: 22 files, 80 KB
compressed as the live site sends them, of which the two fonts are 47 KB. The code in `src/pad/` is not part of the race version.

## When something drops

| What | What happens |
|---|---|
| A phone is silent for 0.5 s, or its page goes out of sight | Its kart coasts. `phones.list()` says `quiet`. |
| Silent for 3 s | The stand-in drives (the one that drives for a paused player online): 70% pace, no items. `away`. |
| It comes back | It has the kart again with its first frame, in the same place, by a key it was given. No tap. |
| Nobody at all is left driving for 10 s | The race pauses, with the notice for a lost controller |
| A phone leaves, or its place runs out | The race pauses in the same way. The next phone to join takes the place. |
| The screen reloads or drops | Same code, same phones. The phones show that the screen is away. |
| The server restarts | Everyone comes back by key, and the server makes the same pairing again from the keys. Online races are waited for first, as before. |

## Messages

One WebSocket each, `/ws/pad`, from the same origins as `/ws`, with no player cookie. Text is JSON.

| From | Message | |
|---|---|---|
| screen | `{t:"screen", key?, seats?}` | First. With a key: the same pairing again. `seats` are the places taken, for a server that has forgotten. |
| phone | `{t:"phone", code?, key?}` | First. The key gives back a place, and the code a new one. |
| server | `{t:"code", code, key, seats:[{seat,on}]}` | To the screen |
| server | `{t:"seat", seat, code, key, screen}` | To a phone |
| server | `{t:"phone", seat, on, left?}` / `{t:"screen", on}` | The other end came or went |
| phone | 16 bytes | What the thumbs are doing (`wire.js`). The server writes the seat into it. |
| screen | `{t:"to", seat, m}` → `{t:"game", m}` | Everything the phone may show: `_picture` in `screen.js`. Only the newest is kept. |
| screen | `{t:"fx", seat, m}` → `{t:"fx", m}` | A moment: `{r:[strong, weak, ms]}` or `{hit:{img, say}}` |
| screen | `{t:"open", on}`, `{t:"drop", seat}`, `{t:"end"}` | Take new phones or not, remove one, close |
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

- **An iPhone in Safari cannot vibrate.** There is no API for it. `phone.canFeel` is false there. Android vibrates, and
  our own app plays its haptics.
- Tilt, flicks, and the wake lock need a secure address. They work on the live site, not at `http://192.168…`.
- iPhones ask before sharing motion, and only from a tap: call `phone.tilt()` from a button.

## Trying it

```sh
node tools/pad-check.mjs            # everything above, with delays; --quick leaves the delays out
```

By hand: start the local server (`docs/native-apps.md`), open the game with `?phones=1`, and open the address in the QR code in
another window. For a real phone on the same network, open the game at the Mac's own address, listen on it
(`--urls http://0.0.0.0:5210`), and allow it with `Kart__AllowedOrigins=http://192.168.1.5:5210`.

**On the live server** nginx must pass `/ws/pad` on. The rule is in `ops/nginx/billionaire-kart.conf` and needs
`ops/deploy.sh --setup` once.
