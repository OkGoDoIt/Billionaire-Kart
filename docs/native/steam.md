# Steam

Written on 16 December 2026. The code is ready as far as it can be without an account, and has been tried only against a pretend Steam. What is left is
the owner's: one decision, two agreements, and $100.

## First, a decision: which names go to Steam?

The game exists in two editions with the same races: the original, as on the website, and the one made for the App Store, with altered names and no logos
([app-store-edition.md](app-store-edition.md)). Steam can have either.

| | Altered names | Original names |
|---|---|---|
| Valve's agreement | You promise that you have the rights to everything in the game. Easy to say. | The same promise, about the names, faces, and logos of real people and companies |
| If somebody complains | Nothing to point at | The game can be taken down, and it is the account that is marked |
| Players | See other names than on the website, and can still race with everybody | See what the website shows |
| Work | None: `BK_EDITION=store` | None |
| Updates | Every update is an upload to Steam. An older copy can go on playing online through the [list of store builds](../../tools/store-list.mjs) | The same: a package for Steam never updates its own game, because Valve wants Steam to do that |

**Recommended: altered names,** as in the App Store. It can be changed later in one direction only: a page that was approved with the plain edition can ask for
more, and a game that was taken down cannot easily come back. Every picture and text on the page has to show the same edition as the game.

Valve also asks what was made with AI. The portraits, the voices, and some of the art were, so the answer is yes, "pre-generated", with a short description.
The draft is below.

## What the game does on Steam

| | What the player sees |
|---|---|
| **Join Game** | A friend in a friends' room has Join Game beside their name. It also works while the game is closed. |
| **Invite Steam friends** | A button in the room, on Windows. On Linux and the Deck, friends are invited from Steam's own list. |
| **Under the player's name** | "Racing a Grand Prix", "In a room with friends". All seven lines are in `apps/desktop/steam/rich-presence.vdf`. |
| **Achievements and Time Trial boards** | The game's own 32 and 13 |
| **The name field in a room** | Starts with the name they chose in the game. Steam’s alias stays local. |
| **Steam's keyboard** | Comes up over a text field when a controller opened it |
| **Saves** | One for each Steam player on a computer, and the same one on every computer, through Steam Cloud |

If Steam is not running, the game plays on without all of it. Not built: friends in the game's own Online screen, Remote Play Together's button, and a Mac version for Steam.

## What to do, in order

### A. Free, to try it (about an hour)

1. Read and accept Valve's [SDK Access Agreement](https://partner.steamgames.com/documentation/sdk_access_agreement), and download the Steamworks SDK. It names no fee.
   If the download asks for a partner account, do B first.
2. Unpack it, and put its `sdk` folder at `apps/desktop/steam_sdk`, so that `apps/desktop/steam_sdk/redistributable_bin` exists. Git ignores it, and it must never be
   committed: the repository is public.
3. On the Mac, with Steam running and signed in:

   ```sh
   cd apps/desktop && npm ci && node node_modules/electron/install.js && npm run game
   node scripts/steam.mjs
   BK_STEAM=480 npm start -- --user-data-dir="$HOME/.bk-steam"
   ```

   480 is Valve's public test app, so friends see "Spacewar". The log should say `steam: signed in`.
4. Open Online, Race with Friends. On a second computer with a second Steam account that is your friend, start the same. Its friends list shows Join Game.
   Press it: both are in one room. Also try it with the second game open, and in a race.
   Achievements and boards cannot be tried here. They need an app of our own.

### B. The account ($100 for each game)

5. Sign up at [partner.steamgames.com](https://partner.steamgames.com) with your legal name or company, sign the two agreements, and pay the $100. Valve gives it back only to a game that has earned $1,000, so for a free game it is spent.
6. Give the bank account and the tax form, and prove who you are. Valve checks this for up to 30 days.
7. Steam gives the game a number, the App ID. Everything below needs it.

### C. Set it up in Steamworks (an afternoon)

8. **Installation, General:** two launch options. Windows: `Billionaire Kart.exe`. Linux: `billionaire-kart`. No arguments.
   **Installation, Linux Runtime:** Steam Linux Runtime 3.0 (sniper). That is the one our checks run in.
9. **Stats & Achievements:** `node apps/desktop/steam/lists.mjs store` prints what to type for the altered names, and `original` in place of `store` for the original
   ones: API name, name, and description. Run it from the commit that the game is built from. Each needs a square picture, 256 pixels. The
   ones made for Game Center can be used (`apps/apple/AppStore/achievements` shows them), and Steam makes the gray ones itself.
10. **Leaderboards:** the same command prints them. Ascending, milliseconds. Both editions send to the same boards, and only the names that players see differ: with the
    altered names, look for Cupertino Circuit and WeWere Memorial.
11. **Community, Rich Presence Localization:** upload `apps/desktop/steam/rich-presence.vdf`.
12. **Cloud** needs 30 MB and 300 files for each player. Add exactly these two patterns for Steam Auto-Cloud.

    | Root | Subdirectory | Pattern | OS |
    |---|---|---|---|
    | WinAppDataRoaming | `Billionaire Kart/save/{64BitSteamID}` | `records.json` | All |
    | WinAppDataRoaming | `Billionaire Kart/save/{64BitSteamID}` | `billionaire-kart-v2~ghost~*.json` | All |

    For both entries override WinAppDataRoaming on Linux with LinuxXdgDataHome, with Replace Path on and `billionaire-kart/save/{64BitSteamID}`.
    Only trophies, best times, counters, and ghosts travel. A wildcard for all JSON would include the online player token, preferences, and name. Keep these local.
13. **Publish** these settings. Until then, nothing of it works.

### Try Steam Cloud on two computers

It needs the App ID, a test save, and one Steam account on both. Valve describes its own [tests for Auto-Cloud and Dynamic Cloud Sync](https://partner.steamgames.com/doc/features/cloud#dynamic_cloud_sync).

1. Set a record on the Deck and put it to sleep. On the second computer, improve another record, beat a ghost on the same track and engine class, and quit. Wait for Steam to finish.
2. Wake the Deck. Both records and the faster ghost should be there at once, and again after a restart. Then do the same with a slower ghost: the faster one stays.
3. The room name, the cup in progress, the volume, and the display settings stay what they were on each computer.
4. Change to a second Steam account. Nothing of the first player's is there.

### D. Build and upload

14. ```sh
    cd apps/desktop
    export BK_STORE=steam BK_STEAM_APP_ID=<the App ID> BK_EDITION=store      # leave BK_EDITION out for the original names
    npm run game
    node ../../tools/with-slot.mjs node scripts/package.mjs win x64 --skip-game
    node ../../tools/with-slot.mjs node scripts/package.mjs linux x64 --skip-game
    ```

    Make the Windows package on Windows: only there does it get the native helper (Sticky Keys, Share, and Energy Saver).
    With the altered names, also `node tools/keep-versions.mjs --add steam <version>`, commit, and deploy the site before the release.
15. Upload both folders in `apps/desktop/out/` with Valve's `steamcmd`, each as its own depot, and sign in there yourself.
16. Install it from Steam on Windows and on a Deck, and go through [the afternoon with a Deck](linux.md#an-afternoon-with-a-deck) once more. This time number 8 brings up
    Steam's keyboard, and number 7 your Steam name.

### E. The page, the review, and the release

17. Fill in the page from the draft below, and send it for review (1 to 5 days). Then publish it as "Coming soon".
18. It has to be up for two weeks, and at least 21 days have to pass after the $100. Send the build for review meanwhile (1 to 5 days).
19. Press release.

**The shortest time** from B to the release is about three weeks, and two months is a better guess, because of the tax check. **The cost** is $100. Valve keeps 30% of
what is sold, which is nothing for a free game.

## The store page (draft)

For the altered names. No real person, no company, no link, and no other store may be in it.

| Field | Text |
|---|---|
| Name | Billionaire Kart |
| Short description | A parody kart racer about the people who own everything except good judgment. Pick a mogul, grab an item, and settle it on the track: solo, with four on one screen, or online with friends. |
| Genre, and tags | Racing, Casual. Kart racing, party game, parody, satire, split screen, local multiplayer, online multiplayer, controller, funny, arcade |
| Features | Single-player, Online PvP, Shared/Split Screen PvP, Remote Play Together, Full controller support, Steam Achievements, Steam Leaderboards, Steam Cloud |
| Languages | English: interface, audio, and subtitles |
| Website | Leave empty with the altered names: the website shows the other edition |
| Support | BillionaireKart@betechie.com |
| Price | Free. A price can be set later only with Valve's help. |

**About this game**

> Eight egos. One trophy. No refunds.
>
> Billionaire Kart is a parody kart racer about the people who own everything except good judgment. Pick a mogul, grab an item, and settle it on the track.
>
> **Race**
> - 16 racers, each with their own kart, stats, and special
> - 13 tracks, from a startup campus to a Mars colony and a tax haven at sea
> - Three Grand Prix cups, Quick Race, and Time Trial against your own ghost
> - Drift for a boost, and tuck in behind a rival to slingshot past
>
> **Fight dirty**
> - Slow the leader with an Antitrust Suit
> - Spin everyone nearby with a PR Blitz
> - Steal a rival's item with Insider Trading
> - Too big to fail? Flatten the field with a Government Bailout
>
> **Play together**
> - Two to four players on one screen
> - No controller? A phone can be one: scan the code and drive
> - Race with up to seven friends online in a private room
> - Find a public race, and watch your valuation rise or collapse
>
> A parody. Every character is a fictional caricature. Not affiliated with, or endorsed by, anyone.

**System requirements**

| | Windows | Linux and Steam Deck |
|---|---|---|
| System | Windows 10, 64-bit | Ubuntu 22.04, SteamOS 3, or newer |
| Memory | 4 GB | 4 GB |
| Graphics | Any with OpenGL ES 3.0 or Direct3D 11 | Any with OpenGL 4.1 or Vulkan |
| Storage | 500 MB | 500 MB |
| Network | For online races | For online races |

The memory and graphics lines are careful guesses. Nobody has tried the game on a weak computer.

**AI, for the content survey:** "The characters' portraits, their voices, and some pictures and sounds were made with AI tools during development, and chosen and edited by the developer. Nothing is generated
while the game runs." The owner should check that this is complete and true.

**Content:** cartoon collisions, and jokes about money, lawsuits, politics, and taxes. No blood, no nudity, no gambling, and no purchases.

### Pictures

Exact sizes in pixels. Only the game's title may stand on them, and on the hero nothing at all.

| Picture | Size | Where it shows |
|---|---|---|
| Header capsule | 920 × 430 | Top of the page, and recommendations |
| Small capsule | 462 × 174 | Search. The title should nearly fill it: it is also shown at 120 × 45. |
| Main capsule | 1232 × 706 | Steam's front page |
| Vertical capsule | 748 × 896 | Sales |
| Library capsule | 600 × 900 | The player's library |
| Library header | 920 × 430 | The library's recent games. The header capsule can be used. |
| Library hero | 3840 × 1240 | Top of the game's page in the library. No words. What matters stays in the middle 860 × 380. |
| Library logo | 1280 wide or 720 high, PNG, transparent | Over the hero |
| Screenshots | At least five, 1920 × 1080 or larger, 16:9 | Only play: no menus, no added words. Mark four as fit for all ages. |
| Page background | 1438 × 810 | Optional |
| Achievements | 32 of 256 × 256 | |
| Trailer | 1920 × 1080 | Not demanded, but a page without one looks unfinished. The films in `assets/site/` show the original names. |

Screenshots of the right edition: `BK_EDITION=store npm run game`, then start the app with a window of 1920 × 1080.

## How it is built

`apps/desktop/steam.js` is everything the game does with Steam. It speaks only to the functions listed at the top of `steam-client.js`, which calls Valve's library
through steamworks-ffi-node 0.12.0 (MIT, one main author, young). `test/steam-standin.js` has the same functions without Steam: the tests use it, and `BK_STEAM=standin npm start`
shows the game with it. If the library ever has to go, only `steam-client.js` is written again.

**`steam-client.js` has never run.** It was written from Valve's public pages and the library's source. The most likely places for trouble are the three notices that the
library has no function for: the friend who joins (337), the closed keyboard (738), and the files that Steam Cloud changed (1333). Step A shows the first one.

`BK_STORE=steam` puts `"store": "steam"` and the App ID into the package, and the libraries into `resources/steam/` (`scripts/steam.mjs`). No other package contains any of it.
