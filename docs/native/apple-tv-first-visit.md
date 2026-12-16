# The first visit with the Apple TV

Everything else was tried in the Simulator. This is what only the real Apple TV can show. Pairing takes about ten minutes, once. The list below takes half an hour.

## Pair it (once)

You need the Mac and the Apple TV on the same network, the TV's remote, and the Mac's Xcode.

1. **Mac:** Xcode > Settings > Apple Accounts. If your account is not there, press **+** and sign in.
2. **Apple TV:** Settings > Remotes and Devices > **Remote App and Devices**. Leave this screen open: the TV can only be paired while it shows.
3. **Mac:** Xcode > Window > **Devices and Simulators** > Devices. Choose your Apple TV under Discovered, and press **Pair**.
4. Type the six digits that the TV shows into the Mac.
5. **Mac**, in Terminal, in the repository's folder:

   ```sh
   node apps/apple/TV/scripts/install.mjs --log
   ```

   It builds the game, installs it, opens it, and shows its log. The first build takes a few minutes. If the Mac asks for your password for "codesign", type it and press **Always Allow**.
6. If the game does not open and the TV speaks of Developer Mode: **Apple TV:** Settings > Privacy and Security > **Developer Mode** > On. The TV restarts. Then run the command again.

If Xcode lists no TV at all: check that both are on the same network, and turn the TV's Wi-Fi off and on. If the command says "No Account", do step 1 again.

Leave the Terminal window open during the list below. Its log answers most questions by itself.

## The first half hour

Have ready: the remote, one controller, and two phones. The steps are in the order of what matters most.

| | Do this | Right if | Wrong? |
|---|---|---|---|
| **Remote alone** | | | |
| 1 | Press the middle of the remote once on the title | The main menu comes up, and nothing on it is chosen yet | Two steps for one press: say so |
| 2 | Look at the log for `pads: WebKit shows` | It says `"…" mapping "": hidden from the game`, or `none` | Send the line |
| 3 | Move around the menus, with clicks and with swipes | One click, one step. One flick, one step | |
| 4 | Quick Race with the remote | The kart drives by itself, Left and Right steer, Down brakes, the middle uses the item, and ramps give a trick | The kart stands still: send the log |
| 5 | Press Back in the race, then Back on the title | Pause. Then the TV's Home Screen | |
| **One controller** (Settings > Remotes and Devices > Bluetooth, if it is not paired yet) | | | |
| 6 | Connect it, and press A on the title | One step for one press, in every menu | Nothing happens at all: send the log. That needs the other way to read controllers |
| 7 | Race with it: steer, drift with **X** as well as with the shoulder button, and use items | X drifts and never pauses. The controller shakes with hits and boosts | |
| 8 | Look at its lights | Red (a PlayStation controller), or number light 1 | |
| 9 | While it lies there, click with the remote | The remote still works in the menus | |
| **Two phones** | | | |
| 10 | Multiplayer. Scan the code with both phones, and press a button on the controller | Three seats. The controller's light takes the color of its seat | |
| 11 | Race with all three | Each drives their own kart | Slow or jerky: say in which minute |
| 12 | Stay on the results for a while with only phones in hand | The screen saver does not start (set it to its shortest time first) | |
| **Leaving and coming back** | | | |
| 13 | Press Home in a race, wait a minute, and come back | The race is paused where it was | |
| 14 | Change to another user of the Apple TV (hold the TV button, then choose the person), and open the game | A fresh start for that person. Your own trophies are there again when you change back | Your trophies are gone for you too: stop, and say so first |
| 15 | Online > Race with Friends: choose your name with the remote | The TV's keyboard opens, and Done keeps the name | |

Afterwards copy the whole log from Terminal, and say what felt wrong. Step 4 and step 6 decide what is built next.

## Later

- **Put on a new version, or renew it:** `node apps/apple/TV/scripts/install.mjs`. The save stays.
- The install ends on the day that the command prints, about a year on. The game says so itself during the last two weeks.
