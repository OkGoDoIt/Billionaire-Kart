# 03 · Game events for haptics, rumble, achievements, leaderboards, and status text

Worktree read: `/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps` (branch `claude/native-apps`, level with main).
All paths below are relative to it. "Verified" = read in the code or a cited source. "Inferred" = my reasoning, not checked on a device.

---

## 0. The one place everything hangs off (verified)

- Simulation events are pushed into per-kart and per-race arrays: `Kart.emit` (`src/race/kart.js:149`), `Race.emit` (`src/race/race.js:68`).
- They are drained once per drawn frame by `RaceView.events()` (`src/render/raceview.js:248-334`), which does particles/camera, then forwards each to `onEvent('kart', e, k)` / `onEvent('race', e)`.
- That lands in **`RaceSession._onEvent(kind, e, kart)`** (`src/game/session.js:152-210`), which already fans out to: the tally (`this.tally?.event`, line 153), the HUD (`hud.onKartEvent`, line 158), the driving guide (163-168), **rumble (172-182)**, route cues (184), audio (`app.audio.kartEvent/raceEvent`, 185, 208).
- Local player index: `kart.playerIndex` (`p` at session.js:160); HUD exists only for local karts (`this.hudOf`), so `hud` truthy == "this kart is driven on this screen". Online remote karts are `k.puppet` / `k.human` and never get a HUD or rumble.
- **Recommendation:** the bridge's haptic/achievement/status taps go in exactly this function (plus `app.js:_finishRace`, `gpNext`, and `online.js` results), next to the existing `app.input.rumble` calls. Nothing in `src/race/` needs to change, which keeps the online lockstep sim untouched (cross-play safe by construction).

## 1. Per-player event inventory (verified, with code locations)

Kart events (`k.emit`), payload in `e.data`:

| Event | Emitted at | Payload | Today: rumble (session.js) | Today: HUD / audio |
|---|---|---|---|---|
| `bump` (kart-kart contact) | race.js:145 (both karts), race.js:184 (static obstacle) | `{v, other, obstacle?}` | `rumble(p, .4, .3, 90)` l.180 | audio `bump` vol by v |
| `wall` | kart.js:462 (wall normal), kart.js:583 (edge) | `{v, side, hard}`; throttled by `wallT > 0.25` | `rumble(p, min(1,v/14), .3, 140)` l.177 | audio `wall` |
| item box pickup | race event `boxBreak` items.js:115 + kart `roulette` items.js:116 | `{box, kart}` | none | `item_box`, `roulette` |
| item ready (roulette done / steal / give) | `itemReady` items.js:100, 281, 283 | item id | none | HUD pop; audio `item_ready` |
| item use | kart `itemUse` items.js:175 + race `itemUse` items.js:176 | id / `{kart,id}` | none directly (boost items arrive as `boost`) | HUD shout `ITEMS[id].use`; audio `USE_SOUND` |
| item gone / robbed | `itemGone` items.js:127,177,227,273,331,499; `robbed` items.js:273 | — / thief | none | HUD `ROBBED!`; audio `steal` |
| shield block | `shieldBlock` items.js:330 | item id | none | `BLOCKED!` |
| incoming shot warning | `incoming` items.js:354, 437, 448 | shot | none | HUD warn; audio `warning` |
| antitrust hover / strike | race `blueArrive` items.js:448, `blueStrike` 484, `blueHit` 495 | `{shot,target}` | none | feed line session.js:200-205 |
| antitrust escaped | `dodged` 'antitrust' items.js:494; 'crash' items.js:218 | string | none | `CASE DISMISSED!` |
| being hit | `hit` kart.js:227 (single path `hurt()`) | `{kind: spin|tumble|squash|zap, from}` | `rumble(p, 1, tumble?1:.8, tumble?520:380)` + hit-stop l.175 | audio hit/hit_big/zap |
| hit absorbed (Bill special) | `absorbed` kart.js:216 | `{kind,from}` | none | `COVERED!` |
| who hit whom | race `kartHit` race.js:128,134; items.js:239,305,319,382 | `{by, victim, with}` | none (attacker gets camera kick raceview.js:322) | feed lines, `hitmark` sound |
| coins | `coin` kart.js:195; `dropCoins` kart.js:225 | n | none | audio `coin` |
| inked | `inked` items.js:258 | user | none | `SMEARED!` |
| boost (any) | `boost` kart.js:179-180; kinds `pad`, `mini`, `trick`, `draft`, `start`, `mushroom` (item), from `boost()` | kind | `rumble(p, .25, .6, 180)` l.179 | camera punch per kind |
| drift hop / start | `hop` kart.js:332, `driftStart` kart.js:351 | dir | none | audio `hop` |
| drift spark tier | `driftTier` kart.js:360 | 0..3 (blue, orange, purple: `TIER_FX` raceview.js:27) | `rumble(p, .1, .5, 70)` if >0, l.181 | audio `tier1-3` |
| mini-turbo release | `miniTurbo` kart.js:237 (after `boost('mini')` at 236) | tier 1..3 | `rumble(p, .2+.15t, .5, 90+40t)` l.176 | `miniturbo`, `mt_pop` |
| ramp trick | `trick` kart.js:558; `trickLand` kart.js:486 (then `boost('trick')`) | — | trick: none; landing boost: boost rumble | `TRICK!` |
| landing | `land` kart.js:485 | impact m/s | `rumble(p, .5, .2, 110)` if impact > 9, l.178 | `land`, `thud` > 12 |
| off-road | **no event**: continuous state `kart.surface` (`SURFACES` in src/track/track.js:13-26 carries `offroad` and a `rumble` 0..0.5 field; tracks add their own, e.g. international-waters.js:37) | — | none (only the visual body shake, kartview.js:219) | engine `rumble` noise loop audio.js:307 |
| slipstream | `draft` kart.js:738 | — | via `boost` | `SLIPSTREAM!` |
| rocket start / stall | `rocketStart` kart.js:769 (quality 1 or .7), `burnout` kart.js:770 | quality | via `boost('start')` | `ROCKET START!` / `ENGINE STALLED!` |
| rescue (fell off) | `rescue` kart.js:683, `rescued` kart.js:708 | — | none | audio `rescue` |
| sputter (Holmes special) | `sputter` kart.js:279 | — | none | `POWER LOSS!` |
| bailout ends | `bulletEnd` kart.js:806 | — | none | — |
| lap | `lap` kart.js:676 (lap number; >1 means a lap was completed; `lapTimes` filled at 671) | lap | none | `LAP n`, audio |
| final lap | `finalLap` race.js:216 | — | none | red edge flash |
| position change | `rankUp` / `rankDown` race.js:202 (`stats.overtakes++` on up) | new rank | none | rank number animation hud.js:251; `rank_first` voice |
| finish | `finish` race.js:214 (kart: finishRank; race: kart) | rank | **`stopRumble(p)`** l.173 + slow-mo | `WINNER!/FINISH!`, crowd |
| shortcut | `shortcut` ai.js:185 | — | AI only, not players | — |

Race-wide events: `count` 3/2/1 (race.js:80), `go` (race.js:82), `done` (225/236), `lightning`, `shock`, `explosion`, `ink`, `steal` (items.js:275), `boxBack`, `coinTaken`, `hazardSpawn/Gone`, `shotSpawn/Bounce/Blocked/Gone`, `bombLand`, `obstacleHit`.

Per-race kart stats (`kart.stats`, kart.js:127): `hitsGiven, hitsTaken, drifts` (released mini-turbos), `boosts, coins, items, topSpeed` (m/s), `overtakes, airtime` (s). Plus per-player tally in `src/game/race-tally.js:23`: `rescues, walls, tricks, used{item:n}, hit_by{}, hit_with{}`; `kart.lapTimes`, `kart.bestLap`, `kart.finishTime`.

Session state not from events: `session.phase` ('intro'|'countdown'|'racing', session.js:111), `race.state` ('countdown'|'racing'|'done'), `session.paused`, `session.menuOpen` (online pause).

### How rumble is produced today (verified)

- `Input.rumble(player, strong, weak, ms)` `src/core/input.js:334-350`. Device = `this.assign[player]`.
  - `assign` set per race in session.js:84: one local player → `['any']`; split-screen → each player's chosen device (`'kb1'`, `'kb2'`, `'pad0'..'pad3'`, `'touch'`).
  - `'any'`: plays on **every** connected pad 0-3. `'padN'`: only pad N. Keyboard players: nothing.
  - Uses `navigator.getGamepads()[i].vibrationActuator.playEffect('dual-rumble', {duration, strongMagnitude, weakMagnitude})`. Per-pad deadline in `motorPulses`; a new pulse replaces the old one; `_endPulse` (304-325) explicitly `reset()`s or plays a zero effect because some drivers latch motors (that is what `tools/rumble-check.mjs` guards: independent per pad, stop on pause/dispose/pagehide/disconnect/blur).
  - Phone: only when `dev === 'any' && this.touch.active && strong > 0.5` → `navigator.vibrate(min(60, ms/3))`. So a touch player feels: every `hit` (60 ms), `wall` only if v > 7 (≤ 46 ms), purple `miniTurbo` (tier 3 strong .65 → 60 ms). Nothing else.
  - Guards: no rumble while window blurred/hidden (input.js:158-161, 335). Stopped on finish (session.js:173), pause (326, 331), dispose (334).
- Touch UI buzzes, separate: `src/ui/touch.js:14` `buzz(ms)` → `navigator.vibrate`: brake engaged 30 ms (l.74), pedal touch-down 8 ms (l.79), item use 12 ms if holding one (l.103).
- Event ordering quirk: a mini-turbo emits `boost` (kind 'mini') then `miniTurbo`; the `boost` rumble is immediately replaced by the `miniTurbo` one. Same for `trickLand` (boost then trickLand). Fine, but a native vocabulary should ignore `boost` with kind `mini`/`trick` and use the specific event.
- Split-screen: touch controls exist only for one player (session.js:89 `n === 1 && isTouchDevice()`), so phone vibration is solo-only. Online is always one local player.
- **No setting toggles rumble or vibration today** (Options, menus.js:601-646; save settings save.js:4 have `shake` for camera only).

### What platforms actually do with today's code (sources)

- **iOS/iPadOS WKWebView: no haptics at all today.** `navigator.vibrate` does not exist in WebKit on iOS (well known; inferred from absence), and `Gamepad.vibrationActuator` is reported not to work on iOS/iPadOS/visionOS even though macOS Safari supports it: WebKit bug 263022 "Gamepad.vibrationActuator does not work on iOS" (https://bugs.webkit.org/show_bug.cgi?id=263022) and bug 288839 (https://bugs.webkit.org/show_bug.cgi?id=288839). Status as of iOS 27 not confirmed → **iPhone/iPad/Apple TV need native `GCController.haptics` for pad rumble and Core Haptics for the phone.** Biggest single "app-only" haptic win.
- **Android WebView:** `navigator.vibrate` works in Chromium WebView (inferred: needs `android.permission.VIBRATE` in the app manifest). Gamepad `dual-rumble` on Android: MDN lists WebView support, but the Chromium Android implementation goes through VibratorManager (Android 12+) and was flag-gated at prototype (https://groups.google.com/a/chromium.org/g/blink-dev/c/wU9y_UEN3NI); caniuse disagrees on version (https://caniuse.com/mdn-api_gamepadhapticactuator_playeffect). Treat as unreliable; native `InputDevice.getVibratorManager()` (API 31) is the dependable path.
- **Electron (Chromium):** dual-rumble via Gamepad API works on Windows/macOS/Linux as in Chrome (inferred; same engine). Steam Deck under Steam Input presents a virtual XInput-style pad; rumble passthrough is Steam's (inferred, test on device). No phone, so no touch vibration.

## 2. Haptic vocabulary (proposal)

Design rules: the **web side stays the one place that decides** what an event feels like and who gets it (it already knows `assign[player]` and touch state). It sends a named effect plus 0..1 parameters; each shell renders it with its own API. Pads in browsers keep using today's Gamepad path; a shell that announces `haptics.pad` takes over pad rumble (needed on iOS/tvOS); a shell that announces `haptics.touch` replaces `navigator.vibrate`.

Message (additive, capability-gated): `{ t: 'haptic', fx: '<name>', to: 'touch' | 'pad', pad?: <Gamepad.index>, padId?: <Gamepad.id>, k?: 0..1 }` where `k` is the effect's scale (severity, tier, speed). Unknown `fx` → shell ignores it. Old shell without the capability → web falls back to today's code path.

Columns: CH = Core Haptics (`CHHapticEvent` `.hapticTransient` / `.hapticContinuous`, parameters `.hapticIntensity`, `.hapticSharpness`; continuous needs `duration`). AV = Android `VibrationEffect` (prefer `VibrationEffect.startComposition().addPrimitive(PRIMITIVE_*, scale, delayMs)` when `Vibrator.areAllPrimitivesSupported(...)`; else `createOneShot(ms, amplitude 1-255)` / `createWaveform(timings, amplitudes, -1)`; check `hasAmplitudeControl()`). Pad = dual-rumble `strong` (low-frequency motor) / `weak` (high-frequency) / ms; on iOS via `GCController.haptics.createEngine(withLocality: .default)` + CH pattern, on Android via controller `VibratorManager` ids (usually two vibrators: low and high frequency). Web vib = `navigator.vibrate(ms)` fallback. Values for pads match today's numbers so console feel does not change.

| # | fx | Trigger (session.js `_onEvent`) | CH (intensity / sharpness / duration) | Android | Pad strong / weak / ms | Web vib | Goes to |
|---|---|---|---|---|---|---|---|
| 1 | `tap` | touch pedal down, item tap, brake (touch.js:74/79/103) | transient .35 / .9 | `PRIMITIVE_TICK` 0.5 (fallback oneShot 10 ms, amp 80) | none | 8-12 ms (today) | touch only |
| 2 | `count` | race `count` (k = 0.4) and `go` (k = 1) | transient .4/.6; go: transient 1/.7 + continuous .5/.3 120 ms | count `PRIMITIVE_CLICK` .4; go `PRIMITIVE_CLICK` 1 + `QUICK_FALL` .6 | count 0/.25/60; go .4/.4/140 | go 40 ms | every local player |
| 3 | `itemGet` | kart `itemReady` | two transients .5/1, 70 ms apart | `PRIMITIVE_TICK` .6 ×2 (delay 70) | 0/.3/60 | none | touch; pad optional (off by default to avoid noise) |
| 4 | `spark` | `driftTier` > 0, k = tier/3 | transient (.3+.3k)/.8 | `PRIMITIVE_TICK` .3+.4k | .1/.5/70 (today) | none | pad + touch |
| 5 | `turbo` | `miniTurbo`, k = tier/3 | transient (.5+.4k)/.6 + continuous .6/.4 (90+120k) ms decaying | `PRIMITIVE_QUICK_RISE` .5+.4k | (.2+.15·tier)/.5/(90+40·tier) (today) | 60 ms at tier 3 | pad + touch |
| 6 | `boost` | `boost` kinds pad, draft, start, mushroom (skip mini, trick) | continuous .6/.3 180 ms, intensity curve 1→.3 | oneShot 120 ms amp 150 / `PRIMITIVE_SLOW_RISE` .6 | .25/.6/180 (today) | none | pad + touch |
| 7 | `bump` | `bump`, k = min(1, v/10) | transient (.4+.4k)/.5 | `PRIMITIVE_CLICK` .3+.5k | .4/.3/90 (today) | none | pad + touch |
| 8 | `wall` | `wall`, k = min(1, v/14) | transient (.4+.6k)/.7; `hard` adds continuous .5/.2 80 ms | `PRIMITIVE_CLICK` (hard: `PRIMITIVE_THUD`) scale k | k/.3/140 (today) | 46 ms if v>7 (today) | pad + touch |
| 9 | `land` | `land` impact > 9, k = clamp((impact−9)/9) | transient (.5+.5k)/.15 (low "thud") | `PRIMITIVE_THUD` .4+.6k (fallback `LOW_TICK`) | .5/.2/110 (today) | none | pad + touch |
| 10 | `hit` | own `hit`; k = 1 for tumble/squash, .7 spin, .4 zap | transient 1/.5, then continuous .8·k/.2 for 380 ms (520 tumble) with decaying intensity curve | `PRIMITIVE_THUD` 1 + waveform 300 ms falling amps | 1/(k=1?1:.8)/(k=1?520:380) (today) | 60 ms (today) | pad + touch |
| 11 | `warning` | kart `incoming`; race `blueArrive`/`blueStrike` for own kart | 2 transients .45/1, 120 ms apart (strike: 3, 80 ms) | `PRIMITIVE_TICK` .7 ×2 | 0/.35/80 ×2 | 20,60,20 pattern | pad + touch |
| 12 | `finish` | kart `finish`; k = 1 if rank 1 (not TT), .6 podium, .3 else | 3 rising transients (.4, .6, .9·k) /.5 over 300 ms | `PRIMITIVE_CLICK` ×3 rising scale | win: .3/.6/200 then stop; else none (today stops) | win 30,60,30 | pad + touch |
| 13 (optional) | `surface` | continuous while `kart.surface.rumble > 0` and grounded and speed > 5; k = rumble·speed/25 | `CHHapticAdvancedPatternPlayer` continuous .25k/.1, updated with `sendParameters` `.hapticIntensityControl` at ~10 Hz | skip (no cheap continuous amplitude modulation; would drain battery) | k·.3 / 0 / refreshed 150 ms pulses | none | pad (and iPhone if it feels good) |

Not mapped (deliberately quiet): coins, item use, hop, rank changes, lap, rescue (the kart is lifted; a hit already fired), menu focus moves on pads.

**Who gets each effect.** Pad player → their own pad only (`assign[p] === 'padN'`), all pads when solo (`'any'`, as today). Touch player → the device itself. Keyboard players → nothing. Apple TV: pad only (the Siri Remote has no haptic motor, inferred). iPad: Core Haptics `CHHapticEngine.capabilitiesForHardware().supportsHaptics` is false on iPads (inferred from Apple docs), so the shell should not announce `haptics.touch` there; same for Android devices where `Vibrator.hasVibrator()` is false.

**Pad identity across the bridge (risk).** The web knows `Gamepad.index` + `Gamepad.id`; the shell knows `GCController` objects / Android `InputDevice` ids. There is no shared key. Proposal: the shell's capability announcement includes a list of its pads `{ n: <native slot>, name, vendor/product }` and the web matches by `Gamepad.id` string + connection order; when ambiguous (two identical pads), fall back to "rumble all pads" only for solo. Must be tested with two identical controllers.

**Settings toggle.** Add one boolean `settings.rumble` (default true) to `DEFAULTS.settings` (src/core/save.js:4) and a row "Vibration · On/Off" in `s_options` (menus.js:641-644) next to "Camera shake". Per the repo rule, show the row only when something on this device can vibrate (a shell announcing `haptics.*`, `navigator.vibrate` on a touch device, or a connected pad exposing `vibrationActuator`). Also obey the OS: iOS `UIAccessibility`/system haptics switch is respected by Core Haptics automatically only for `UIFeedbackGenerator`; the shell should check `CHHapticEngine` play errors and not retry. Player-facing string (for review): **"Vibration"** with values **"On" / "Off"**.

## 3. Progress already stored, and candidate achievements

### The save (verified, `src/core/save.js`)

One localStorage key `billionaire-kart-v2`:
- `settings` (l.4), `last` racer picks/cc/cup/track (l.5).
- `trophies['<cupId>:<cc>'] = { rank, points, stars }` (best result per cup per class; `recordCup` l.94; stars from `cupStars` cups.js:29: 3 = all wins 60 pts, 2 = ≥54, 1 = won).
- `best['<trackId>:<cc>']` and Time Trial `best['<trackId>:tt:<cc>']` = `{ race, lap, racer }` (`recordRace` l.84, key from `trialKey` l.77; written in app.js:456).
- `stats = { races, wins, coins, hitsGiven, hitsTaken }` (l.8). `races` and `wins` count **offline** finishes only (TT counts as a race, never a win); coins/hits are summed from every local player (app.js:460-462).
- `drivingGuide` lesson counters (per device). `online.name`.
- Ghosts: separate keys `billionaire-kart-v2:ghost:<track>:<cc>` (save.js:100-101), written only for a new TT best (app.js:459).
- **Online races write nothing to the save** (app.js:325). Valuation lives on the server (`this.me.rating.valuation`, online.js:67/279; per race `last.results[].before/after`, online.js:822-833; doc docs/online-protocol.md:175).
- Analytics already sees most of this (`_describeVisit` app.js:84-93, `race_end` race-tally.js:66-87) — not a store the game reads back.

### Important save-format finding

`cleanSave` (save.js:62-77) rebuilds the save from known sections and `cleanSettings` copies only keys present in `DEFAULTS`. **Any new section (`achievements`) or new setting (`rumble`) is silently deleted the next time an older build writes the save.** With "live first, bundled fallback", an older bundled copy running offline will write the save → it would wipe newer data. Fix before adding anything: make `cleanSave` carry unknown top-level sections and unknown settings keys through untouched (bounded size), or keep achievements under their own key like ghosts. This must ship to the web *before* any shell bundles a copy.

### Where to award

A small web module (e.g. `src/platform/achievements.js` or inside the platform module) that:
- listens in `RaceSession._onEvent` (per local kart, per race counters it can derive from `kart.stats` and the tally),
- checks at `app._finishRace` (app.js:448), `gpNext` (app.js:500), challenge `verdict` (challenge.js:46, used in menus.js:538), and online results (`online.js` `s_onlineResults` 813 / `raceDone`),
- re-checks save-derived ones on boot (so existing players get credit retroactively),
- records unlocked ids in the save (web players can see them too — optional), and sends `{t:'achievement', id, progress?}` to a shell that announces `achievements` (Game Center `GKAchievement(identifier:)` `percentComplete` + `GKAchievement.report`; Steam `ISteamUserStats::SetAchievement` + `StoreStats`; Play Games `AchievementsClient.unlock/increment`).
- In split-screen, award for any local player (one save, one platform account).
- Do not award in attract mode or autopilot (`config.quiet`/`config.auto`, same guard as the tally at session.js:107).

### Candidate achievements (drafts for the owner — all names and lines are new player-facing strings)

Legend: **S** = from the existing save (retroactive), **R** = from one race's events/stats (no new stored data), **O** = online, from server results, **N** = needs a small new cumulative counter in the save.

| id | Src | Exact trigger | Name | Description |
|---|---|---|---|---|
| `first_race` | S | `stats.races >= 1` | Pre-Seed | Finish your first race. Most startups never get this far. |
| `first_win` | S | `stats.wins >= 1` | Product-Market Fit | Win a race. Say it was the plan all along. |
| `wins_25` | S | `stats.wins >= 25` | Serial Founder | Win 25 races. Exit, repeat. |
| `races_100` | S | `stats.races >= 100` | Burn Rate | Finish 100 races. Somebody else is paying for the tires. |
| `coins_1000` | S | `stats.coins >= 1000` | Liquidity Event | Bank 1,000 coins across all your races. |
| `takeovers_100` | S | `stats.hitsGiven >= 100` | Hostile Takeover | Land 100 hits on rivals. Call each one a merger. |
| `lawsuits_100` | S | `stats.hitsTaken >= 100` | Lawyered Up | Weather 100 hits. Your legal team bills by the hour. |
| `cup_seed` | S | any `trophies['seed:*'].rank === 1` | Seed Round Closed | Win the Seed Round Cup. |
| `cup_unicorn` | S | any `trophies['unicorn:*'].rank === 1` | Valued at a Billion | Win the Unicorn Cup. Nobody can explain why. |
| `cup_offshore` | S | any `trophies['offshore:*'].rank === 1` | Offshore Account | Win the Offshore Cup. Your accountant would rather not discuss it. |
| `three_stars` | S | any trophy `stars === 3` | Flawless Quarter | Win every race of a cup. |
| `cups_200` | S | `rank === 1` for all three cups at `:200` | Too Rich to Be Told No | Win every cup at 200cc. |
| `trial_every_track` | S | a `best['<id>:tt:<cc>'].race` exists for every id in `TRACKS` (any cc) | Ghost Writer | Set a Time Trial time on every track. |
| `beat_ghost` | R | TT finish where `trialBest != null` and the new time is lower (the `trial === 'best'` case, menus.js:528-531) | Previous Record Holder: You | Beat your own ghost in Time Trial. |
| `rocket_start` | R | kart `rocketStart` with `e.data >= 1` | Liftoff | Nail a perfect rocket start. |
| `stalled` | R | kart `burnout` | Failure to Launch | Rev too early and stall on the grid. |
| `purple_sparks` | R | kart `miniTurbo` with `e.data === 3` | Hockey Stick | Hold a drift until the sparks turn purple. |
| `clean_audit` | R | own `finish` rank 1, not TT, `kart.stats.hitsTaken === 0` | Clean Audit | Win a race without taking a single hit. |
| `monopoly` | R | rank 1 at every `lap` event with `e.data > 1` and finish rank 1 | Monopoly | Lead at the end of every lap and win. |
| `case_dismissed` | R | kart `dodged` with `e.data === 'antitrust'` | Case Dismissed | Beat an Antitrust Suit with a funding boost. |
| `perfectly_legal` | R | race `steal` with `by` a local kart | Perfectly Legal | Steal a rival’s item with Insider Trading. |
| `too_big_to_fail` | R | race `kartHit` with `with === 'bailout'` and `by` local | Too Big to Fail | Flatten a rival with a Government Bailout. |
| `spin_doctor` | R | ≥ 3 `kartHit` with `with === 'pr'` and the same local `by` within one race step (one `shock`) | Spin Doctor | Spin three rivals with one PR Blitz. |
| `hypergrowth` | R | `kart.stats.overtakes >= 7` at finish | Hypergrowth | Pass seven rivals in one race. |
| `cloud_native` | R | `kart.stats.airtime >= 10` at finish | Cloud Native | Spend ten seconds in the air in one race. |
| `strategic_review` | R | tally `rescues >= 3` for one kart in one race | Strategic Review | Get fished out three times in one race. |
| `long_term_thinking` | R | own finish rank == field size (≥ 4), offline | Long-Term Thinking | Finish dead last. Call it a long-term bet. |
| `challenge_beaten` | R | `verdict(...).beat === true` on the results screen | Called Their Bluff | Beat a friend’s challenge. |
| `board_meeting` | R | a finished race with `race.players.length >= 2` | Board Meeting | Finish a split-screen race with friends. |
| `going_public` | O | first online race reaching results with own row | Going Public | Finish an online race. |
| `unicorn_status` | O | own `after >= 1_000_000_000` in a public race (`tierOf` 'unicorn') | Unicorn Status | Reach a billion-dollar valuation online. |
| `diversified` | N | raced (finished) with all 16 racers; needs `stats.racers` set | Diversified Portfolio | Finish a race with every racer. |

Voice check: lines reuse the game's own vocabulary (Records screen "hostile takeovers" menus.js:959, item lines in items.js:10-27, cup blurbs cups.js:5-7, headline buckets snark.js) and make no claim about any real person. `Too Big to Fail` duplicates an item shout and an online tier name (valuation.js:31) — the owner may prefer a distinct name.

## 4. Leaderboards and "what is this player doing" status

### Comparable numbers that exist today

1. **Time Trial best race time per track per class**: `save.best['<track>:tt:<cc>'].race` (seconds, float). Same rules for everyone (no rivals, no items in TT: `count = 0` at session.js:43; steering assist off in TT, session.js:48). 13 tracks (`TRACKS` tracks.js:18) × 4 classes (50/100/150/200) = 52 boards. Recommendation: one board per track at one class (150cc, the online class `PublicCc`) = 13 boards, or two classes if the owner wants. Game Center's per-app leaderboard cap should be checked (I believe 100, unverified).
2. **Time Trial best lap** per track: `best[...].lap` — cheap secondary board.
3. **Online valuation**: already a cross-platform server board ("Rich List", `GET /api/leaderboard?board=all|week`, online.js:863-892, docs/online-protocol.md:54). Server-authoritative, so it is the only cheat-resistant one.
4. Not worth a board: cup points (cap 60, saturates), race finish times (depend on random field), per-race stats.

Cross-play note: Game Center, Steam, and Play Games boards each see only their own platform. Web players and the other platforms are invisible to them. The one board everybody shares is the server's. If a cross-platform Time Trial board is wanted later, it belongs on the game's own server (ghost upload included), with platform boards as mirrors. Platform boards accept client-reported scores; there is no verification (inferred: acceptable at this scale, but cap obviously impossible times, e.g. below the server's `TrackMinRaceSeconds` setting).

App-only extra: ghosts are small (≤ 4000 samples × 4 numbers, ghost.js:5-6). Steam can attach a file to a leaderboard entry (`ISteamUserStats::AttachLeaderboardUGC`), so "race the world record ghost" is possible on Steam only; on other platforms it would need the game's server. Write down as a later idea, not first scope.

Submit hook: `app._finishRace` right after `recordRace` (app.js:456-459) when `cfg.mode === 'timetrial'` and `saved.newBestRace` (send the best, not every run). Also send all existing bests once on first launch with the capability (retroactive).

### Status strings ("what is this player doing")

Who knows the state (verified):
- Screen: `menus.screen.spec.name` (menus.js:112 already tracks every change); names `title, main, players, join, racers, setup, cups, tracks, pause, flick, results, cupResults, options, keyboard, pad, howto, items, records` and online `online, onlineName, onlineJoin, onlineRoom, onlinePublic, onlineRacers, onlineRules, onlineTrack, onlineResults, onlineBoard, onlinePause`.
- Racing: `app.session` (not `app.attract`), `session.config.mode` ('race'|'timetrial'), `session.def.name` (track name, e.g. tracks/silicon-valley.js:63), `race.laps`, local `kart.lap` (clamp to laps), `kart.rank`, `race.karts.length`, `session.net` (online), `app.gp` (`cup.name`, `index`, `tracks.length`; app.js:395), `race.players.length` (split-screen).
- Online room: `online.room.phase` ('lobby'|'track'|'race'|'results', online.js:287-318), `room.public`, `room.members.length`, rules `room.rules.mode`.

Proposed strings (player-facing, for review; Oxford comma rule applies if lists appear):

| State | String |
|---|---|
| title / main / setup screens | In the menus |
| racer select | Picking a racer |
| racing (offline single race) | Racing {track} · Lap {lap} of {laps} · {rank}{suffix} |
| cup | {cup} · Race {n} of {count} · {track} |
| time trial | Time Trial · {track} · Lap {lap} of {laps} |
| split-screen | add " · {players} players" |
| paused | Paused · {track} |
| results | Looking at the results |
| online lobby (public) | Online · Waiting for racers ({members} of 8) |
| online lobby (private) | Online · In a private room |
| online track vote | Online · Picking a track |
| online race | Online · Racing {track} · {rank}{suffix} |

Rules: never put the room code or a handle in a status (privacy) except in a platform's dedicated join field. Steam rich presence: `steam_display` token + `%track%`-style substitutions via a localization file, and `connect` = `?room=CODE` for "Join Game" from the friends list (`ISteamFriends::SetRichPresence`; app-only feature; private rooms only, by player choice). Throttle updates to state changes plus lap/rank changes at most every few seconds (rank flips often, race.js:202). Rate limits for rich presence exist (inferred), so do not send per frame.

Bridge: `{t:'status', state:'menu'|'racing'|'lobby'|..., text:'<rendered string>', fields:{track, lap, laps, rank, mode, online, joinable}}` — shells that need tokens (Steam) use `fields`; others show `text`.

## 5. Share card and native share / photos / clip hooks

Verified flow:
- Button: `Menus.shareButton(result)` menus.js:183-201; used on race/TT results (menus.js:525-536) and cup results `cupShare` (menus.js:202-207). Prepares as soon as the screen opens because Safari needs the tap's user activation.
- `prepareShare(result, {base})` share.js:191-197 picks words (`cardWords` l.80, headlines from snark.js), makes a 12-char id, draws the card.
- `drawCard` share.js:93-161 → 1200×630 canvas; `pack()` share.js:171-178 → JPEG `Blob` + `File` named `billionaire-kart-<track>.jpg`.
- `sharePrepared(p)` share.js:220-245: with a server (`base` set when `onlineState` ok) → upload (`/api/session` then `POST /api/shares`, share.js:200-216) and `navigator.share({url})`, else clipboard copy; without a server → `navigator.share({files})` or a download link. Returns 'shared'|'cancelled'|'copied'|'saved'|'preparing'|'again'|'failed'; the button shows "Link copied", "Picture saved", etc. (menus.js:192).

Native hooks (proposal):
- **Share sheet:** in `sharePrepared`, if the shell announces `share`, send `{t:'share', url, title: p.words.title, text: p.words.head, image: <base64 JPEG or a blob URL the shell fetches>}` instead of `navigator.share`. iOS `UIActivityViewController` (link + image), Android `Intent.ACTION_SEND` with `EXTRA_TEXT` and a `FileProvider` `content://` image, Electron macOS `ShareMenu` / Windows/Linux: copy link + save image. Needed because Android WebView has no Web Share (inferred: known WebView gap) and the user activation timing is moot in a shell. Keep the upload path unchanged (same origin, cookie).
- **Save to Photos:** new button only where the shell announces `photos.save`: iOS `PHPhotoLibrary` add-only (`NSPhotoLibraryAddUsageDescription`), Android `MediaStore.Images` insert (no permission on API 29+), desktop Electron `dialog.showSaveDialog`. The JPEG already exists as `p.ready.blob`. Player-facing string for review: **"Save picture"** → result "Saved to Photos" (iOS/Android) / "Picture saved" (desktop, existing string).
- **Finish clip:** nothing in the game records video today (no `captureStream`/`MediaRecorder`, verified by grep). Options: (a) iOS/iPadOS: ReplayKit rolling clip buffer `RPScreenRecorder.shared().startClipBuffering` at race start (session start / `go`), `exportClip(to:duration:)` on `finish` (cap 15 s, iOS 15+; https://developer.apple.com/documentation/replaykit/rpscreenrecorder/exportclip(to:duration:completionhandler:) ; WWDC21 10101). Captures the whole app including HUD; the system shows its own consent prompt. (b) macOS: ScreenCaptureKit `SCClipBufferingOutput` (same 15 s cap, but that is in a native app, Electron would need its own module). (c) Everywhere else: web-side `canvas.captureStream()` + `MediaRecorder` on the WebGL canvas (no HUD, which is HTML; costs CPU/GPU every race). Hooks: start buffering on `go` (race event), export ~8 s on the local kart's `finish` event (session.js:173), offer "Share clip" on results. This is the most expensive feature here; recommend iOS-only first.

## Challenges to the working decisions

1. **Decision 2 (one save across live and bundled):** `cleanSave`/`cleanSettings` (save.js:39-77) drop unknown sections and keys. An older bundled copy writing the shared native-backed save would erase anything a newer live build added (achievements, a `rumble` setting). Precondition for the bundled fallback: make the save cleaner pass unknown data through (and ship that to the web first). Evidence: save.js:64-75.
2. **Decision 5 (haptics through the bridge) is right but incomplete for pads:** on iOS/iPadOS/tvOS the WKWebView Gamepad `vibrationActuator` is reported broken (WebKit bugs 263022, 288839), so controller rumble must also go native (`GCController.haptics`), not only phone haptics. That makes "which web pad is which native pad" a real bridge problem (no shared id) that the contract must solve.

## Open questions

- Which Time Trial class(es) get platform leaderboards (150cc only, or all four)? Is a cross-platform Time Trial board on the game's own server wanted?
- Should achievements also be visible to web players (an in-game list), or only on platforms with a system UI?
- Achievement names and lines: owner approval; is "Too Big to Fail" OK reusing an item shout and online tier name?
- Steam "Join Game" through rich presence `connect`: allowed for private rooms?
- Clip sharing: worth the cost? iOS-only first?
- Does the `surface` continuous effect feel good or just drain battery? Needs a device test.
- Does Android WebView's Gamepad `dual-rumble` work on Android 15/16 phones with common pads, or must the shell always own controller rumble?

## Risks

- Save version skew between live and bundled code (above) can silently delete progress.
- Pad mapping mismatch between web `Gamepad.index` and native controllers → rumble on the wrong player's pad in split-screen.
- Latched motors: native pad rumble must replicate today's explicit stop on pause/blur/background/disconnect (`tools/rumble-check.mjs` behavior); add a shell-side stop on `pagehide`/app backgrounding.
- Haptic spam: `bump`, `wall`, `spark` can fire many times a second; the shell should coalesce (drop a weaker effect while a stronger one is playing, as `motorPulses` does today).
- Client-reported leaderboard scores are forgeable; platform boards split players by platform.
- Status updates on every rank change can hit platform rate limits; throttle.
- Online races do not touch the save today, so any online-derived achievement needs its own hook in online.js and must not double count when a race is rejoined.
