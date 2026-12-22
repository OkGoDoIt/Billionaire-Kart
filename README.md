# Billionaire Kart

**Eight egos. One trophy.** A parody party kart racer that runs in your browser.

### [Play it now](https://billionaire-kart.okgodoit.com/)

No install. Works on a computer with a keyboard or controllers, and on a phone with touch. Add it to your home screen for full screen; tracks you have already played keep working offline.

Playing on a TV? Open **How to play → Play on TV** on iPhone, iPad, or Mac for [AirPlay and HDMI setup](support/index.html#tv). The iPhone and iPad app automatically moves the game to a compatible TV and turns your device into the controller. Tap **Play here** to show the same picture on both screens.

![Billionaire Kart gameplay](screenshots/trailer.gif)

![Jumping the price-chart crash in Crypto Cove](screenshots/race-crypto-cove.jpg)

Sixteen caricatured tech moguls race rocket karts through their own world, armed with what they actually fight with: funding rounds, viral tweets, subpoenas, antitrust suits, and market crashes. The further back you are, the better your items, so nobody is ever out of the race. Skill still wins: drift well and you leave everyone behind.

It is a parody. It is not affiliated with, or endorsed by, anyone in it.

## What is in it

- **Twelve tracks in three cups**, each with its own signature moment, soundtrack, and hazards.
- **Grand Prix, Quick Race, and Time Trial** (with a ghost of your best run in the same engine class), four engine classes (50cc, 100cc, 150cc, and 200cc), and three difficulty levels for AI racers.
- **[Add players](docs/private-play.md)** in Quick Race or Grand Prix to race with friends. Use a keyboard, gamepads, or phones. Up to eight people can race, four per screen. Share one QR code, room code, or link to race or watch.
- **Online** for public races and a chance to build your valuation on the Rich List.
- **Sixteen racers** with their own stats, signature karts, and things to say when they hit you, and a special of their own that changes how they drive.
- **Sixteen items**, weighted by position. Leaders get defense; the back of the pack gets the comeback kit.
- **Real kart-racer driving**: hop into a drift and hold it for a blue, orange, or purple mini-turbo; trick off ramps; slipstream; collect coins for top speed; nail the rocket start.
- **A different theme for every course**, with an announcer and faster music on the final lap.

| | |
|---|---|
| ![Silicon Valley Circuit](screenshots/race-silicon-valley.jpg) | ![Bliss Hills](screenshots/race-bliss-hills.jpg) |
| ![Burning Circuit](screenshots/race-burning-circuit.jpg) | ![Four-player split-screen](screenshots/split-screen.jpg) |
| ![Datacenter Dash](screenshots/race-datacenter-dash.jpg) | ![Mars Colony](screenshots/race-mars-colony.jpg) |
| ![Capitol Hill Climb](screenshots/race-capitol-hill.jpg) | ![Choosing a cup](screenshots/menu-cups.jpg) |
| ![Davos ski jump](screenshots/race-davos.jpg) | ![Jumping between yachts in International Waters](screenshots/race-international-waters.jpg) |
| ![WeWork Memorial](screenshots/race-wework-memorial.jpg) | ![Boring Tunnel GP](screenshots/race-boring-tunnel.jpg) |
| ![Racer select](screenshots/racers.jpg) | ![On a phone](screenshots/phone.jpg) |

### The grid

Every racer drives a kart of their own: a steel wedge, a rocket with a parcel strapped on, a graphics card with working fans, a stretch limo, a yacht, a beige desktop PC, a VR headset, a cloud, a Go board, and more.

![All sixteen racers in their karts](screenshots/karts.jpg)

## Controls

| | Keyboard | Controller | Touch |
|---|---|---|---|
| Steer | A D or ← → | Left stick | Slide your left thumb |
| Accelerate | W or ↑ | A or right trigger | Hold the right side |
| Drift and hop | Either Shift or Z | Right bumper or X | Steer hard over; straighten up to boost |
| Use item | Space, E, Enter, or X | Left bumper or Y | Tap the left side, or flick your right thumb up |
| Brake and reverse | S or ↓ | B or left trigger | Pull your right thumb down |
| Look behind | Q or C | Click the right stick | |
| Rescue | R | View | Pause, then Rescue kart |
| Pause | Esc | Start | Pause button |

**Sharing a keyboard.** Player 1 drives with WASD, drifts with Left Shift, uses items with Space or E, and looks behind with Q. Player 2 drives with the arrows, drifts with Right Shift or /, uses items with . or Enter, and looks behind with the comma key. Player 1 rescues with R, and Player 2 with the backslash key.

In **Options → Keyboard**, choose Solo, Player 1, or Player 2. Select a key to replace it, or choose **Add key** to give the same action another key. Press Esc to cancel. To remove an alternate, select it and choose **Remove key**. Each layout has its own reset.

On a phone, the left half steers and the right half is the pedal by default. Choose **Options → Driving → Gas pedal → Left** to swap sides. After flicking up to use an item, slide back to where you started to keep accelerating. Pull farther down to brake. Automatic accelerate and tilt steering are also in Driving. Menus work with the phone upright or on its side. Races are played on its side.

**Going faster**

- Hold drift while turning. Steering into the drift charges it faster. Let go for the boost.
- Hold accelerate just after the **2** appears in the countdown for a rocket start.
- Press drift as you leave a ramp for a trick boost when you land.
- Each coin makes you a little faster, up to ten. Getting hit costs three.
- Hold one kart’s slipstream to slingshot past. Pull clear before setting up the next pass.
- If an Antitrust Suit circles overhead, save a funding boost for its dive.

## Tracks

| Seed Round Cup | Unicorn Cup | Offshore Cup |
|---|---|---|
| **Silicon Valley Circuit** runs from Sand Hill Road through campus to the Golden Gate Bridge. | **Capitol Hill Climb** follows the Reflecting Pool before the turn back toward the Capitol. | **Davos Circuit** climbs through a summit slalom to a ski jump above the town. |
| **Bliss Hills** climbs between desktop icons. Take the update-window jump or the Minesweeper meadow. | **Burning Circuit** threads the playa camps and jumps through a ring of fire. | **International Waters** sends you across three moving yachts, deck to deck. |
| **Crypto Cove** climbs a green price chart and jumps the crash to an island landing. | **Mars Colony** sends karts over a low-gravity canyon toward the colony’s biodome. | **WeWork Memorial** races through office floors, up a stairwell, and along a hot-desk express lane. |
| **Datacenter Dash** runs between server racks and out around the coolant lake. | **Singularity Speedway** banks a rainbow road around a watchful machine. | **Boring Tunnel GP** runs past a working cutter and opens an express bore on the last lap. |

![Singularity Speedway](screenshots/race-singularity-speedway.jpg)

## Running it yourself

It is a static site: plain ES modules that run as written, three.js vendored in `vendor/`. Publishing strips comments and spacing from the code, file by file (`npm run site`).

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765. Development tools need Node and `npm install` once:

```bash
node tools/sim.mjs            # headless AI races on every track: timing, incidents, item balance
node tools/bot.mjs            # drives the real game in headless Chrome, menus to results; add --mobile for phone size
node tools/traffic.mjs                          # human-slot races: crowding, drafts, and box access
node tools/audio-check.mjs                      # actual browser audio routing and playback
node tools/track-shots.mjs silicon-valley out.jpg   # contact sheet of a whole track
node tools/frame-gaps.mjs --cold                # every long frame of a race in real Chrome, and what caused it
node tools/load-time.mjs --net 1600,150        # how long a first and a second visit wait for the title on that connection
```

## How it is built

| Folder | What lives there |
|---|---|
| `src/track` | Tracks as data: a banked 3D spline with ramps, boost pads, tunnels, bridges, and obstacles. Road, curbs, walls, and terrain are all generated from it. |
| `src/race` | The simulation: kart physics, AI drivers, items, race rules. It has no rendering, so whole races run headless for testing. |
| `src/render` | Renderer and post-processing, sky, particles, kart animation, chase camera, scenery helpers. |
| `src/models` | Procedural karts, bobblehead drivers, items, and the scenery prop library. |
| `src/tracks` | One file per track. See [docs/track-authoring.md](docs/track-authoring.md). |
| `src/ui`, `src/game`, `src/audio` | HUD, menus, touch controls, the app shell, and the audio engine. |
| `home.html`, `src/site`, `privacy`, `support` | The website around the game: the front page at `/` (the game is at `/play`), the privacy policy, and support. See [docs/website.md](docs/website.md). |
| `src/net`, `server`, `ops` | Online play: the netcode, the .NET server (rooms, ratings, admin), and hosting. See [docs/online-protocol.md](docs/online-protocol.md) and [ops/README.md](ops/README.md). |

Faces, backdrops, the icon, sampled effects, announcer lines, and the original music assets use OpenAI’s image model and ElevenLabs; their scripts and prompts are in `tools/gen-*.mjs`. The Offshore Cup’s four instrumental arrangements are scored and rendered locally by `tools/score-offshore.mjs`. Design research is in `docs/research/`.

The original single-file version of the game is preserved at the `v1-legacy` tag.
