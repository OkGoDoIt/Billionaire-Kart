# Phones as controllers

An iPhone or Android phone can drive a kart on the website, Mac, Windows, Steam (including Steam Deck), a TV, a tablet, or another phone. Either phone app and either phone browser can drive any of those screens. Both devices need a connection to the game server.

## Playing with friends

Start **Quick Race**, or choose **Grand Prix** and a cup. Pick a racer and keep going to play alone. **Add players** opens the roster, where friends can join from the same keyboard, a gamepad, or another device. The game counts the people who join. A screen can show four karts, and the race can have eight human drivers. Player five needs another screen.

| I want to… | What to do |
|---|---|
| Share the keyboard or add a gamepad | On the Players screen, press a driving key or the gamepad’s main button. **Add a player here** lists the available controls. A touch screen has one set of touch controls. Local controls work offline. |
| Race on my own device | Open the shared link or enter the four letters under **Join a race**. You can also ask to join a nearby race. You join on your own screen once anyone in the room accepts. |
| Use my phone as a controller | Scan the QR code on a larger screen. If it has room, steer on your phone and watch your kart there. If all four spots are taken, you race on your phone. |
| Move to a different screen | In **Players**, choose **Change screen**, then the screen you want. Choose **This device** to see your kart here. If other racers use your screen, they need to move first. |
| Put the race on a spare display | Join on that device, open your player card, and choose **Use as display only**. A TV without driving controls joins as a display automatically. |
| Watch without driving | In **Players**, choose **Watch only** when nobody else needs your screen. If the race is full or already underway, you start as a spectator. Spectators take no kart or split-screen spot. |

For Quick Race, everyone sharing one screen picks a track together. With several screens, each person votes once, including each person sharing a keyboard. Each vote gives that track one chance in the draw. A cup follows its own track order. With two or more racers, choose **Off** under **AI racers** to race with just your group.

### During the race

**Show race here** brings the camera back to the controller. **Controls only** hides the view again. If the shared screen goes away, pauses, or has yet to show the race, the controller keeps the kart visible. A lost screen returning never hides the driver's view without a tap.

A device in a private room runs the race even when it only steers. It makes no picture and no sound then: a phone that scanned a screen’s code goes straight into the room, builds no scene, and leaves the music, the sounds, and its driver’s hints to that screen ([protocol](../online-protocol.md)). It makes the picture for **Show race here**, or when the screen has gone. It owns the input for each racer who joined there. The shared display renders the camera for each assigned kart, in the order people joined. A new starting grid never changes whose controls or camera go with which kart. Reloading the same tab restores the local assignments while the room still holds the seats.

`node tools/screen-check.mjs` follows one phone from the scan to the race in half a minute: how long the room takes, what each screen shows and plays, and a notch beside the page as Chrome on an iPhone has it. `--webkit` runs the phone in the engine of every iPhone browser.

The browser check is `node tools/private-check.mjs`. It starts a local server with a temporary database and drives independent pages for a shared keyboard and gamepad, a phone, a tablet, and a spectator. It decodes the invitation QR, checks each input and camera, casts five votes, and tests recovery after a display reload. Built-in drivers then complete a lap so the test can compare results on all devices and replay with the four remaining racers.

## Standalone controller pairing

To use the smaller web controller, open **Options → Driving → Phone controllers** on the screen where you want to play. It drives a local player through the paired screen and has no room membership. The rest of this document describes that controller, including the fallback for older copies of the game. A room QR joins the race. A controller QR opens the web controller.

Pairing allows ten seconds for the connection, a seat, the racer list, and the first game state from the screen. Inside the app, those ten seconds include loading the controller itself. The game stays visible until the controller is ready to show, and Back cancels the request. If the screen never answers, the phone gives up the pending place and offers **Try again** or **Enter a new code**. Once the controls are ready, a dropped connection recovers automatically during play.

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
| `src/pad/swipe.js` | The phone as a trackpad for the menus of the other screen |
| `src/pad/page.js`, `styles/pad.css` | What the phone shows: one view for each thing the screen says is going on |
| `pad/index.html`, `src/pad/main.js` | The page the QR code opens, around it |
| `src/pad/app.js` | The same screen inside our own app, over the game ([amendments-couch.md](amendments-couch.md)) |
| `src/pad/screen.js` | `Phones`: the screen's side, loaded on first pairing or when restoring a pairing |
| `src/ui/join.js`, `styles/join.css` | The Join screen where phones can play too, and the dedicated phone controller screen |

**A phone is a device**, `phone0` to `phone3`, beside `kb1` and `pad0`. It joins, drives, pauses, works the menus, and rumbles
by the same calls a controller makes. A player on a phone gets what a touch player gets: the steering help, and tricks by
themselves unless the phone is being flicked. While no phone is paired, `input.phones` is null and none of this is loaded.

**The phone runs the game's own touch controls and input layer** (`src/ui/touch.js`, `src/core/input.js`), so flicks are the
game's, and a keyboard or a controller attached to the phone works too. It loads none of the 3D game: 101 KB as the live site
sends it, of which 32 KB is code and 47 KB the two fonts. The portraits, 196 KB, come once it has joined. The code in `src/pad/` is not part of the race version.

**Availability.** `App.canPair` checks that the game server answers. Any form factor can host.

**Who decides what.** The screen has the last word on everything. It sends each phone a picture of what to show
(`_picture`), and the phone shows that. Names come from the screen, so both editions show their own.

- Player 1's phone presses Start, works the menus as a trackpad ([below](#the-menus-without-looking-down)), and after a race has the results screen's own first
  two buttons (Race again and Change track). If Player 1 holds a controller, that does all this, and every phone waits.
- The other phones wait. Between races, but not within a cup, everyone can change their racer, also on the results.
- Any phone can pause, resume, and leave. Leaving gives up the place, and the race goes on. The pause ignores presses for its
  first half second, because its buttons come up under the thumb on Go.
- A phone can join a paused local race through **Players**, **Add a player here**, then **Pair phone controller**. It is in the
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
The portrait and the name are there only once this player has picked a racer in the game on the screen: not in the main menu,
nor while the picker is open. Until then the card is the player number alone (`src/game/picked.js`, also for Play on TV).

The phone uses its own **Options → Driving → Gas pedal** setting. Left moves steering to the right and keeps
the item over the steering thumb. The phone sends its choice in the driving frame so its pane on the shared
screen teaches the right gestures. An older phone defaults to gas on the right.

## The menus without looking down

The player looks at the big screen, so nothing on the phone has to be found first. This is the same for a paired phone and for Play on TV.

- **Swipe anywhere to move.** A flick is one step, however fast it is: there is a wide gap (`FLICK`) before the second. A longer swipe
  takes the choice along in even notches, and a long one that ends fast glides up to three steps further. A touch stops the glide,
  and so does the end of the list. A thumb that rests moves nothing.
- **Tap anywhere for OK.** On the OK button a slow press counts too. A tap close to Back, Leave, or the TV panel does nothing.
- **A setting changes once per swipe** (`SWIPE_MS` in `src/ui/menus.js`), so a long one does not turn it on, off, and on again.
- A screen reader keeps swipes for itself. It finds the four directions as buttons, which are drawn nowhere.

### What the phone lets its player feel

An effect answers a question that the eyes on the big screen cannot. Anything that would only decorate is left out.

| The question | What is felt |
|---|---|
| Did it move? | A light tick for each step, at once |
| Is that the end? | A dull thud, once, and no tick for going on |
| Did OK count? Back? | A click, and a softer one |
| Is the race starting? | The countdown and the start |
| Do I have an item? Is something coming at me? | Two quick ticks; a warning |
| Is my drift charged? | A tick for each stage, and the release |
| What did I hit, and how hard? | Bumps, walls, landings, and hits, by strength |
| Is my thumb on the gas, or too far and on the brake? | A tap whenever it is on the gas: pressed, back from a flick, back from the brake. The brake is duller |
| Did the flick use the item? | A crisp click |

The effects are the game's own names ([architecture 6.2](architecture.md#62-device-effects-hapticplay-fx-k)): `kartEffect` and `raceEffect` in
`src/platform/haptics.js` choose them for a player who holds the game in their hands and for one with a phone alike. Our apps play
them their own way. In an Android browser each has a pattern of its own (`PULSES`), where stronger is longer. Vibration off
on the big screen, or in the app on the phone, silences them.

Paired, the phone plays the tick and the click itself, because the way to the screen and back would be felt as a delay. Only
the screen knows where a list ends, and says so.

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
| screen | `{t:"fx", seat, m}` → `{t:"fx", m}` | `{h:[name, strength, hard?]}`, an effect by name; `{r:[strong, weak, ms]}`, the rumble that goes along for a phone that knows no names; or `{roster}`, the racers and their names |
| screen | `{t:"open", on, limit?}`, `{t:"drop", seat}`, `{t:"end"}` | Take new phones or not, remove one, close. The limit counts phone places after other devices take their seats. Reconnecting with a valid key keeps a place. |
| phone | `{t:"leave"}` | Give the place up |
| server | `{t:"err", code}` | `no_code`, `room_code`, `full`, `closed`, `tries`, `gone`, `dropped`, `ended`, `expired`, `busy`. Then it closes. |

**Driving is state.** A frame goes out when something changes, at most 60 a second, with three more behind it so that a lost
packet is noticed and sent again at once, and every 150 ms otherwise. Old
frames are dropped. While the browser still holds the last two, or nothing has come back for over a second, the phone waits, and
then sends only the newest. The server keeps one frame per phone for a slow screen.

Byte 15 uses its high bit to center the wheel on release in Instant mode. When the phone shares statistics,
the low seven bits identify the touch steering setting (one plus the index in `src/core/steering.js`).
Zero means no setting was reported. Older phones send zero and older screens ignore this byte.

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

- **An iPhone in Safari cannot vibrate.** There is no API for it. Android vibrates, and our own app plays its haptics. The one thing
  that ticks there is a finger on a real switch (`<input type="checkbox" switch>`), so an invisible one lies over OK. Presses made
  by a script ticked as well until iOS 26.5, so swipes and the race cannot be felt.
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

By hand: start the local server (`docs/native-apps.md`), open the game, choose **Options → Driving → Phone controllers**, and open the address
in the QR code in another window.

**On the live server** nginx must pass `/ws/pad` on. The rule is in `ops/nginx/billionaire-kart.conf` and needs
`ops/deploy.sh --setup` once.
