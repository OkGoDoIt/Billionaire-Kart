# Play on TV

Updated December 22, 2026. Android is in [its own document](play-on-tv-android.md). In the iPhone and iPad app, connect through Screen Mirroring in Control Center or use a video cable. A compatible display automatically gets the game. The phone shows the same controller used for QR pairing. **Play here** returns to ordinary mirroring for this connection.

## What can stay on each screen

[Apple’s release list](https://support.apple.com/en-us/100100) shows iOS, iPadOS, macOS, and tvOS 27.3, released December 14. The simulator checks below use the installed 27.2 and 26.5 runtimes.

| What the player wants | How to do it | What stays on the device |
| --- | --- | --- |
| Friends watch while I race | On [iPhone or iPad](https://support.apple.com/en-us/102661), use Control Center → Screen Mirroring. Choose the TV by name and enter any code on the device. A browser works here too. | The same game, including the usual controls. Keep the game open. Others can see what is mirrored. |
| My phone or tablet is the controller | Connect a compatible second screen from the iPhone or iPad app. The same running game fills the TV. | Arrows and OK for menus, then steering, pedal, held item, and Pause. No second phone, code, or room required. Play here returns the game. Stop Mirroring ends sharing. |
| I want physical buttons | [Pair a gamepad](https://support.apple.com/en-us/111099) with the phone, tablet, or computer running the game. Press a button so the game sees it. Choose Use gamepad when available. | On separate screens the phone can still pause and bring the game back. A controller paired only to the TV is not input for a game on the phone. |
| We all want to drive | With friends moves the game to the TV before opening Quick Race. Guests scan the room code. Up to four karts share a screen. Add players also works in Grand Prix. | The host can drive, too. Additional phones need internet. Local gamepads can play offline. If a mirrored phone hosts, guests may need Players → Change screen. |
| I want my desktop free | [On a Mac](https://support.apple.com/guide/mac-help/mchld7e543a0/27/mac/27), share the game window, mirror, or extend and move the window to the TV. [On a supported iPad with a wired display](https://support.apple.com/guide/ipad/ipad8baf19a7/27/ipados/27), Window → Move to Display can put the full app on a second desktop. | A separate desktop can hold other windows. Keep the game active for keyboard input. The Mac app pauses local play on losing focus. Moving a window does not turn the built-in screen into a controller. |
| The picture is behind my thumbs | Watch the local screen in mirror mode, try TV Game Mode, or use HDMI. [Some USB-C iPhones lack video output](https://support.apple.com/en-us/105099). Verify the model and adapter. | A cable still allows separate controls when the app detects a compatible display. Wi-Fi and television processing vary. Measure latency on real hardware. |

### Why the game starts with instructions

[Apple’s route picker](https://developer.apple.com/documentation/avkit/avroutepickerview) chooses destinations for media playback. The live game needs Screen Mirroring. Control Center owns discovery, authorization, passcodes, and stopping. The game can explain and react to the display. It cannot silently pair a TV. On Apple TV, check [Settings → AirPlay and Apple Home → Allow Access](https://support.apple.com/guide/tv/atvb0342111f/27/tvos/27). For a missing receiver, [Apple’s checklist](https://support.apple.com/en-us/102587) includes network, updates, restarts, and restrictions.

The [UIKit connected-display guide](https://developer.apple.com/documentation/uikit/presenting-content-on-a-connected-display) describes the second-screen game pattern. The existing native app already moved its single game view to an external scene, required a pad, and left two buttons on the device. That kept saves, drivers, audio, and a running race together. We kept that path and added handset input. The [implementation notes](../native/architecture.md#92-built-now-play-on-tv-in-the-iphoneipad-app) cover both scene APIs. The paused personal tvOS project stays separate.

## What the games show

These observations come from the linked screenshots and published guides. The images show layout and instructions. They cannot establish input delay, connection reliability, or how the games feel on our devices.

### Finding the TV

[NeoBox](https://neo-box.app/guides/airplay-neo-geo-to-tv) puts **Play on TV** beside Controls in the [iPad pause menu](https://neo-box.app/assets/v22/ipad-play-on-tv.jpg). Its November 2026 guide also describes a TV button in the library. Before connection it opens instructions. Once connected it fills in and the sheet names the display. Its [phone controller](https://neo-box.app/assets/v22/airplay-phone-pad.jpg) shows a bright outline around the active button. A player can find the feature before any hardware is attached and see what changed afterward.

The [DartsOn guide](https://dartson.app/help/airplay/) shows a particularly useful [AirPlay setup sheet](https://dartson.app/_astro/external-screen--airplay-tab.DF4GUjKR_ZrMtoD.webp). One picture shows the phone and the wall display doing different jobs. The two overlapping rectangles sit directly beside **Screen Mirroring**. The sheet separates how the screen connects from what it shows. Its reconnect advice for older iOS versions describes that app’s behavior.

For Billionaire Kart, keep the setup steps together so players can read them before opening Control Center. Use the symbol and name together. [Apple’s November 2026 instructions](https://support.apple.com/en-us/102661) illustrate the [control](https://cdsassets.apple.com/live/7WUAS350/images/home/ios-26-iphone-16-pro-control-center-airplay-mirror.png) and the [list of receivers](https://cdsassets.apple.com/live/7WUAS350/images/home/ios-26-iphone-16-pro-control-center-airplay-screen-mirroring.png) separately. Those examples show iOS 26. The TV may be called “Living Room” at home. Tell players to choose their TV by name and enter any TV passcode on the device they’re holding.

### Driving without looking down

[Critter Karts](https://arxorarcade.com/games/critter-karts) is the closest racing example. Its [TV view](https://arxorarcade.com/games/img/arxor-critter-karts-on-tv.webp) shows position, lap, and a colored player label in each driver’s portion of the split screen. Its [phone view](https://arxorarcade.com/games/img/arxor-critter-karts-iphone-controller.webp) matches the driver’s color and name, repeats position and lap, and explains how to hold the phone. Huge pedals sit under the thumbs. The item sits in the wheel. The developer’s [December 2026 AirPlay guide](https://arxorarcade.com/airplay-party-games) gets the picture on the TV first, then offers multiplayer by QR code.

[Real Racing 2](https://www.macstories.net/stories/the-untapped-potential-of-dual-screen-airplay-games-apps/) took a similar approach in 2013. In the [two-screen example](https://cdn.macstories.net/002/1359036058-Racing.jpg) the road and essential race data fill a widescreen TV. The iPad carries the map and a larger readout. The reviewer praised the design but noticed occasional lag. This is a historical design reference. Its setup instructions and hardware predate current systems.

[AirConsole’s controller guidelines](https://developers.airconsole.com/smartphones-as-controllers) show how Dust Squad changes the same phone from [three broad driving and firing areas](https://cdn.images.archbee.com/L3gEEzW6h4GKdEukxKEmf-_g5ryvfDApdrbIknl0c-X-20250304-085105.png?format=webp) to [four named actions when paused](https://cdn.images.archbee.com/L3gEEzW6h4GKdEukxKEmf-22ZjglfQCph63Jnwh00DP-20250304-085124.png?format=webp). The company recommends large targets because thumbs drift while players watch the TV. Its [pairing guide](https://airconsole.zendesk.com/hc/en-us/articles/360014511400-How-to-Connect) names the two devices, then offers both a camera scan and a typed code.

## What players report

These individual experiences on different hardware suggest what to test. They tell us little about how often problems occur.

- **Discovery.** In [April 2024](https://www.reddit.com/r/Delta_Emulator/comments/1cafa2s/how_to_airplay_delta_to_an_apple_tv/), a Delta player searched inside the app for AirPlay. Even after someone explained Control Center, the player wondered whether **Screen Mirroring** was the right option. Name both AirPlay and the exact system control.
- **Timing.** In [July 2025](https://www.reddit.com/r/Delta_Emulator/comments/1lzagb4/), Delta players described experiences ranging from smooth Apple TV play to distracting lag. [Others found TV Game Mode helpful or unavailable on their AirPlay input](https://www.reddit.com/r/Delta_Emulator/comments/1c93gdf/). A [May 2024 player](https://www.reddit.com/r/Delta_Emulator/comments/1com6zi/airplay_while_playing_on_phone_screen/) wanted friends to watch on TV while keeping the live game on the phone for timing. Keep that path easy to find. A compatible HDMI connection or the TV’s Game Mode may help. Avoid promising zero delay.
- **Recovery.** [SketchParty TV reviews](https://apps.apple.com/us/app/sketchparty-tv/id500175028?see-all=reviews) include praise for family game night in 2020 and a complaint about lost connections in 2017. These older reports suggest a useful test case. Disconnect the display during a race and check that the driver can still see and control the kart.

## Design implications for Billionaire Kart

1. **One driver, one device.** Switch automatically when UIKit offers a compatible display. Ordinary mirroring is available from the phone and needs no pairing. Explain how to stop mirroring even if the game offers a separate way to bring the picture back to the device. Show a connected state only when the game can verify it.
2. **One driver with a separate controller.** Say which device runs the game and pair the controller there. A Mac can run the race with its keyboard while the TV shows it. For a second phone, point to [phone pairing](../../src/ui/join.js) and let the player enlarge the QR code. Label the four-letter fallback as a game code so it cannot be mistaken for the TV passcode.
3. **Friends sharing a screen.** Use [Add players](../private-play.md#bring-friends-in) for the room invitation. A mirrored phone still behaves like a phone. Scanning its room invite can put a friend’s kart on their own device. Explain **Change screen** and show the name to pick. Keep a separate path for people who choose **Watch only**.
4. **Driving and recovery.** Our [private-race controller](../../screenshots/private-play/phone-race.png) already shows the driver, named screen, lap, place, and **Show race here**. Keep the familiar steering and gas sides and a way back to the race. After losing the screen or opening Control Center, check for stuck gas, steering, or item inputs. Test solo and online separately because other drivers can keep racing.

## What changed in the game

- The [previous help](../../screenshots/play-on-tv/before.jpg) and [previous Options](../../screenshots/play-on-tv/options-before.jpg) had no setup path. Open [How to play](../../screenshots/play-on-tv/phone-390-howto.jpg) or [Options](../../screenshots/play-on-tv/phone-844-options.jpg) before connecting. On [Mac](../../screenshots/play-on-tv/desktop-1280-options.jpg), the TV shortcut and Full screen fit together at 1280 × 720. After connecting, [Main](../../screenshots/play-on-tv/phone-844-main.jpg) has a shortcut.
- Use [phone steps](../../screenshots/play-on-tv/phone-390-steps.jpg), [tablet steps](../../screenshots/play-on-tv/tablet-820-steps.jpg), or [Mac steps](../../screenshots/play-on-tv/desktop-1280-steps.jpg). The [connected choices](../../screenshots/play-on-tv/phone-390-ready.jpg) appear only on a native signal. [Support](../../screenshots/play-on-tv/tablet-820-support.jpg) covers setup, differences, and recovery.
- Compared at 390 × 844, concept A and the game use a 348 px panel, 20.83 px corners, and 111 px tabs with 10.76 px corners. The steps measure 17 px and 16.93 px respectively. The icons raise each tab from 44 to 64 px. The mint button in B and the game is 348 px wide with 15.27 px corners and the same mint gradient. The icon column leaves less room for text, so the title wraps at 21.67 px and the button grows to 136 px.
- On a simulated external screen, [the TV menu](../../screenshots/play-on-tv/tv-menu.jpg) has a visible selection and [the phone](../../screenshots/play-on-tv/menu.jpg) has arrows. In the [race](../../screenshots/play-on-tv/tv-race.jpg), the [phone](../../screenshots/play-on-tv/race.jpg) and [iPad](../../screenshots/play-on-tv/ipad-race.jpg) show the same driver and item. The [landscape preview](../../screenshots/play-on-tv/landscape.jpg) uses a scripted item. Unplugging [returns the paused local race](../../screenshots/play-on-tv/local.jpg).
- The store edition uses generic device names in [setup](../../screenshots/play-on-tv/store-setup.jpg) and [connected choices](../../screenshots/play-on-tv/store-ready.jpg). The regular guide uses the platform names. Both use the same symbols and layouts.

### Verification

The automatic handoff was exercised on iOS 27.0 and iPadOS 26.5 simulators. Time Trial transferred from the guide, and the same paused session resumed from the controller. A 3840×2160 external scene rendered a 3840×2160 game canvas. The phone showed the shared [menu](../../screenshots/airplay/menus.jpg) and [driving controls](../../screenshots/airplay/controller.jpg). Connecting before launch and during a race, tapping Play here, resuming locally, reconnecting, and unplugging with both thumbs held were checked separately.

Earlier manual-transfer tests follow.

On iPhone simulators running 26.5 and 27.2 and an iPad simulator running 27.2, moved the live game to a second display, drove, fired an item, paused, resumed, and unplugged with GO down. Verified the same paused session, local controls after resuming, and no stuck throttle. The Store Debug build on 27.2 also returned via Play here and moved back to the TV in the same race. On a cold start, menu controls initially waited on the background track. Sending the controller state immediately on transfer fixed the missing first press.

In a separate local-server test, a simulated host phone chose With friends. The game's QR reader decoded a screenshot of the invitation and a second phone joined the host screen. The host typed with the TV keyboard, canceled, returned to the room, and started [a split-screen race](../../screenshots/play-on-tv/friends.jpg). The [guest](../../screenshots/play-on-tv/guest.jpg) switched between the race and controls without changing the TV. The new session revision changes local input and rendering. The checked multiplayer mapping keeps the same rules group as the previous listed build, 2431.

### The first evening on a real TV

On December 22, 2026, Roger drove on a 4K TV over AirPlay from an iPad Air (5th generation, iPadOS 18.7), and a second driver joined with Chrome on an iPhone. The live records and the iPad's own log say this.

- **The window was 3840 × 2160 points**, where the simulators gave 1920 × 1080 at double density. The pixel budget of a quality tier did not count for a page that large, so even Low drew 8.3 million pixels where it allows 0.8. The first race averaged 31 frames a second, and dropping from Medium to Low took nothing off. The app now lays the page out at full HD, and the budget always counts on a TV.
- **The network was not the delay.** AirPlay measured 4 to 5 ms there and back, lost no packets, and sent 4K at about 37 Mbit/s. What is left is AirPlay's own work and the TV's. A cable and Game Mode are the ways around those.
- **All thirteen track pictures stayed empty** though their files had arrived. They were the only large pictures drawn as backgrounds. The simulators on 26.5 and 27.0 show them, so the cause inside iPadOS 18.7 is not proven. They are ordinary pictures now.
- **Hints had a fixed limit of 23 px**, one percent of that TV's height.

### What still needs hardware

The external-display simulator exercises the app’s transfer and recovery. It cannot validate AirPlay discovery, television overscan, sound routing, network delay, sustained frame rate, or physical controller input. Test Apple TV and an AirPlay smart TV, a compatible cable, a Bluetooth pad, and the older mirroring path before a store release. Include interruption by Control Center, a mid-race disconnect, and a friend joining by QR. Online opponents keep racing during an interruption.
