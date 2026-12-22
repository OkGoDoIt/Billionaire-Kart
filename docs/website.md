# The website

The page at https://billionaire-kart.okgodoit.com/ is a website about the game. The game itself is at `/play`.

| Address | Is |
|---|---|
| `/` | `home.html`, the front page. Written by `tools/gen-home.mjs`, styled by `styles/site.css` and `styles/home.css`, with films and live numbers from `src/site/home.js`. |
| `/play` | `index.html`, the game. |
| `/quiz/`, `/quiz/<driver>/` | Which billionaire are you? and the 16 driver’s licenses. |
| `/tracks/`, `/tracks/<id>/` | The track directory and individual guides, written by `tools/gen-guides.mjs`. |
| `/tracks/kartbench/` | A playable joke about self-driving karts and a traffic cone. |
| `/t/<id>/` | The short race link, which opens the driver picker on that track. |
| `/?room=`, `/?c=`, `/?track=`, and the game's other links | The game, as before. The list is in `ops/nginx/billionaire-kart.conf`, `Program.cs` (the development server), and the first script in `home.html`. |
| `/privacy/`, `/support/` | Plain pages, written by hand. The apps and the store listings link to exactly these. Flag any privacy concerns to Roger. Only change the policy with his explicit approval of that specific edit. |

The front page only knows about the game what the game's own lists say. **After changing a racer, a track, a cup, or an item, run `node tools/gen-home.mjs`** and commit `home.html`, `sitemap.xml`, and `llms.txt`. `tools/home-check.mjs` fails until you do.

## Driver quiz

The quiz starts at the lineup and in the navigation bar. Each answer links to a fragment on the same page. Back changes the last answer. The four choices lead to one of 16 public license pages. Only that final address goes in the share sheet, with its own preview image. The quiz belongs in the sitemap. The individual results have `noindex`.

Edit the questions, punchlines, and course pairings in `tools/quiz-copy.mjs`. Keep each fork tied to the answer above it. Edit the plate names and layout in `tools/gen-quiz.mjs` and `quiz/quiz.css`. Run `node tools/gen-quiz.mjs --posters` to write the pages and pictures, then `node tools/home-check.mjs`. The quiz stays out of the apps.

## Track grid and motion

The landing page and chat previews use the same lines from `tools/track-copy.mjs`. After editing them, run `node tools/gen-home.mjs` and `node tools/gen-track-pages.mjs`. The game supplies the opening jokes. Extra punchlines stay on the web.

Each track’s Share button sends its own `/t/<id>/` link or copies it when native sharing is unavailable. Tap the picture, title, description, or Race it to start racing on the web. The round play button starts and stops the preview. Track guide opens the guide. Sharing from the guide itself sends the guide with its own illustrated poster. Keep these redirects out of the sitemap. Only index pages with content of their own. Check the [website media list](site-media.md) when gameplay or artwork changes.

Tracks outside the cups go under **Bonus tracks**, with the gold star and a sky-blue heading. Use the same 16:9 previews and grid as the cups. The mystery box follows the last playable track, beside it when a column is free or below a completed row. It announces more tracks, so it has no play button or race link. When every track belongs to a cup, the section disappears.

Keep the full portrait visible down to the badge or pendant. The outlines in `src/ui/portrait-clips.js` follow the 320 × 320 source portraits. Update the matching outline when replacing a portrait. On hover or keyboard focus, the portrait grows straight up from its bottom center, past the top edge. The border glows in the racer's color. Keep the kart, name, and quote still.

Hover or focus an item to reveal what it does. Select it to open its expanded entry on Support. Keep the icon and punchline in place. The checkers, cup emblems, and mystery box move once as they come into view. With reduced motion, keep the color and focus cues and leave the art still.

## Track guides

The game logo, small driver in a kart, and Race now link identify the game. Let the rest of the page belong to the setting. Each publication has its own layout, artwork, and interactions. Use the joke inventories to find the in-game references and the website’s additions.

| Courses | Inventory | Page source |
| --- | --- | --- |
| Silicon Valley, Bliss Hills, Capitol Hill, Singularity, and Apple Park | [Roadside jokes](course-jokes-special.md) | [Special editions](../tools/courses-special.mjs) |
| Crypto Cove, Datacenter Dash, WeWork, and Boring Tunnel | [Commercial breaks](course-jokes-business.md) | [Business pages](../tools/courses-business.mjs) |
| International Waters, Davos, Burning Circuit, and Mars Colony | [Travel notes](course-jokes-resorts.md) | [Travel pages](../tools/courses-resorts.mjs) |

When a track changes, check `tools/course-data.mjs` against the actual road and update the numbered directions. The map and `tracks/pit-wall.txt` use those control points. Check that the numbers are legible in both. Update `tools/course-editorial.mjs` for headlines and `tools/course-stories.mjs` for the interactive illustrations. The matching CSS and JS live in `tracks/`.

Run `node tools/gen-guides.mjs` after editing the sources. Also run `node tools/gen-home.mjs` for changes to the topic, catalog, or sitemap. Commit the generated pages and text. For pictures, films, and posters see [the media checklist](site-media.md). The game’s offline bundle excludes the whole `tracks/` directory.

`node tools/home-check.mjs` checks the generated output, opens a guide from the front page on a phone, and checks the selected race and the reduced-motion fallback. Inspect each affected guide on phone, tablet, and desktop. Try the joke, the video controls, the share link, and Race now.

On iPhone, check that the opening picture fades into a moving flyby without a tap. If Safari refuses video autoplay, it can play the same silent MP4 as an animated image. Check two different shots, since the opening frame can look much like the still. Tap the picture to pause, scroll away, and come back. It should stay paused. With Reduce Motion or data saving enabled, check that the flyby stays unloaded until tapped.

## A game already on someone's Home Screen

A copy installed before the front page existed opens `/`. The first script in `home.html` sees that it was opened as an app and goes to `/play` before anything shows. It works offline too, because the game's offline copy covers both addresses. New installs open `/?app=1`, which the server answers with the game. `id` in `manifest.webmanifest` keeps old and new installs the same app.

## Links from the page into the game

`/play?go=create` (a new room), `?go=find`, `?race=<track>`, `?racer=<id>`, and `?get=app` (the Home Screen instructions). They are read in `src/main.js`.

The front-page racer card and the license’s “Race as” button both link to `/play?race=<track>&racer=<id>&quick=1`. They use `driverRaceUrl` in `tools/quiz-copy.mjs` to start the web race at the lights with the license’s driver and course. The player keeps that driver through replays and later courses. A missing or retired driver ID on a link with `racer=` falls back to the picker.

The track cards and guide buttons link to `/play?race=<track>&quick=1`. On the web the game loads that course and the grid together, skips the flyby, and starts the countdown. `src/game/guide-race.js` picks a driver for each setting, or anyone on the roster for a course without a clear match. The field uses 150cc, easy opponents, steering help, and fresh hints. A saved motion preference requires a sensor sample before it takes effect. Entry never requests sensor access, full screen, or an install.

The gold shortcut to Main menu shows racer portraits and the current racer and track counts so a player who skipped the menu knows there is more to play. Let the first countdown number land, bring the button in once, and hold it still through GO. After 2.5 seconds of driving on desktop and tablet, the button slides beside Pause and shrinks with its portraits and counts intact. It stays available while the window has room. On phones, the portraits tuck in and the button lifts away as before. Pause freezes the timer and the slide. Reduced motion skips the animations. On an upright phone, a pickup gets the item slot back immediately.

Normal `?race=` links, shared race links, and links delivered to an installed native app open the picker. OS link routing depends on the browser and installation. On Android, Chrome can also identify a related installed app. A failed handoff returns to the same web race. See [post-race.md](post-race.md) for the finish actions.

A visit's referrer and campaign tags would stop at the front page, so `src/site/home.js` leaves them for `src/core/tally.js` to pick up when the game opens in the same tab. The page also reports its own visits (that it was opened, which link was pressed, and how far down the reader got), and the game carries the same visit on: [analytics.md](analytics.md#the-websites-front-page).

## The game, fetched ahead of time

While someone looks at the page, `src/site/warm.js` fetches the game's startup files, so Play now opens sooner. They are only fetched, not run, and not at all for someone who asked their browser to save data. The list is the game's own (`offline-shell.js`). The title shows one track picked at random: the page picks it and leaves it in `sessionStorage` (`bk-next-track`) for `index.html`.

The game’s full-size loading picture waits for a focus, hover, or press on a game link. A course guide preloads the selected track’s own panorama when it has one. Hovering, focusing, or touching a racer or track card also fetches that card’s game URL and panorama, even if a different title track has already loaded. Leave the original splash in the offline game.

## Platform guides and downloads

Play now always opens the browser game. The gold button opens the matching public guide. Without a match, phones and tablets use the game's Home Screen instructions at `/play?get=app`. Computers can install the web app when their browser supplies an install prompt. Other guides remain available below the buttons. With one alternative the link opens it directly. With several, use the approved Play on another device dialog (C). Its light buttons share the website’s dark type, hover lift, and keyboard focus outline. Without scripting, the same choices open inline. Race with friends starts a private Quick Race. The separate help links open the matching illustrated steps under `/download/tv/`. Use `#friends` for invitations, `#gamepads` for local controllers, `#phone-controller` for pairing another phone, and `#app-controller` for the iPhone or iPad app on a TV. Changing tabs updates the shareable address without adding a Back step.

For the website, publish a ready guide as `download/<id>/index.html`. The supported folders are `ios` (iPhone and iPad), `android`, `windows`, `linux`, `steam` (including Steam Deck), and `tv`. Keep private previews outside the public folders. Run `node tools/gen-home.mjs` and commit the regenerated `home.html` and `sitemap.xml` along with the guide. The site builder refreshes the homepage, guide pickers, and sitemap from the same available guides. Only the public guide addresses belong in the sitemap. Leave out installers, feeds, and links that start a download. Update feeds and store listings don't enable a guide.

Edit the [Mac guide](https://billionaire-kart.okgodoit.com/download/mac/) in `download/mac/`. It ships with the site. Only the signed downloads and feed are published separately. The canonical Mac URL in `tools/home-downloads.mjs` keeps mirrors pointing to the domain with the feed. The same file owns the guide labels. The default action is Download for. Use `action: 'Install on'` for web apps or `action: 'Play on'` for instructions such as casting to a TV. Recheck the action and hint when a native build becomes available. Test with `node tools/home-check.mjs`.

On macOS, either gold Download for Mac link opens the guide at `#dmg`. Only a regular click or keyboard activation in the same tab sets `bk-mac-dmg-intent` in session storage. The guide consumes that timestamp once, within 30 seconds, and uses its current release feed to start the download. A shared link or blocked storage still opens the instructions with a manual download link. The Mac option on other devices opens the general guide.

`src/platform/browser.js` identifies the platform from browser hints and the user agent. Desktop-mode iPads can report a Mac with multiple touch points. A generic Linux browser cannot distinguish a Steam Deck from a PC. Leave version checks, CPU selection, store availability, and individual downloads to each guide.

Inside the game, `realApp()` in `src/ui/install.js` decides whether the device in hand has a real app. Where it does, the app comes first and Add to Home Screen (Install web app on a computer) right after it: in the Get the app sheet, in How to Play, and behind the main menu and Options buttons. Room links keep only Add to Home Screen, which carries the room, and in-app browsers keep the steps that lead out of them. After a race started from the website, a white button beside Race again says Download for Windows, Mac, or Linux, or Get the app on a phone or tablet. It stays away offline, in an installed copy, and for a month after someone followed it. All of them open that device's guide at its app steps (`#install`, or `#dmg` on a Mac), so new downloads, stores, and betas only need a change to the guide. `src/site/stores.js` holds only the verified App Store and Google Play pages for the QR code below.

Each platform guide has a 1200 × 630 link preview. Edit its title and description in the page head. Keep the game and platform in the title and the platform in the description. Run `node tools/site-media.mjs guide-cards` after changing the bridge artwork or platform names and colors. This writes `assets/site/og-<id>.jpg` without changing the homepage picture. Run `node tools/gen-home.mjs` to update the static Open Graph and Twitter tags between the share markers, the canonical links, and the sitemap.

Load `../guide-layout.css` after the platform stylesheet. Keep the guide and the introduction aligned. When two install choices are available, pair them below Play in browser. Steps follow a single reading direction. Short sequences can run across the guide when the entire sequence fits in one row. Otherwise, keep them in a numbered list and use the extra space for an illustration or action. On small screens keep the illustration next to its instruction. Check the open guide after rotating, switching methods, and expanding extra help.

To offer the same platforms inside a guide, put `<select id="platform" aria-label="Choose a platform" hidden></select>` in its header and load `../../src/site/guide-picker.js` as a module. The site build fills the options, selects this guide, and keeps the Mac address absolute. The picker stays hidden in an unbuilt page or when there is no alternative. Use a 44 px control and check the packaged site after rotating or using Back.

The site build adds `src/site/mobile-qr.js` and its stylesheet to the iOS and Android guides. On computers with a mouse or trackpad and no touch screen, the QR code and Copy link appear after `main .actions`. Keep the normal buttons available. Scanning opens the public guide with no query or fragment so the phone gets its own instructions. For a single direct store offer, use a visible `a#primary` in the actions with exactly the verified URL from `src/site/stores.js`. Both the QR code and Copy link will then use that URL. Leave setup steps and beta access on the guide.

## Pictures and films

The films and track stills in `assets/site/` come from the game. In `tools/site-media.mjs`, the autopilot drives, and the clock is stepped a frame at a time so the film is smooth. `SHOTS` in that file says which race and which seconds. `scout` and `views` find new ones, `karts` cuts out each racer's kart, and `og` makes the link preview.

The closing picture (`assets/site/bridge.webp`) and panorama (`assets/bridge-wide.webp`) are the landing page’s Golden Gate illustrations. The first appears at the foot of the page. The panorama opens the landing page and the game, returns when the film is paused, and appears in the link preview. Keep the logo in HTML so it stays sharp across screen sizes. Run `node tools/site-media.mjs og` after changing the panorama. Each driver card pairs the portrait from the roster with a cutout of the actual kart.

After updating either bridge illustration, run `node tools/site-media.mjs bridge`. The landing page uses `cover-*.webp` and `podium-*.webp` in `assets/site/`. The preload and the first picture must use the same source set and sizes. A browser that reports data saving or a 2G connection waits for a tap before downloading video. The game uses the original panorama in landscape and a separate four-racer composition (`assets/bridge-portrait.webp`) in portrait.

The landing page begins fading into gameplay after one second. In the browser game, the start lights reveal the title over the live race in one fade. A tap, key, or controller press carries the logo into the menu. With reduced motion, the panorama stays on the title and the menu backdrop holds still. Challenge links keep their original title. The panorama ships in the game and the offline startup cache.

The film at the top is in `home.html` itself, so it starts with the page. A browser may refuse to start it or break it off, so `src/site/home.js` asks again when the page is shown again and at the first touch. An iPhone in Low Power Mode refuses every film until it is touched: there, Safari shows `hero-small.mp4` as a moving picture instead. Someone who asked for less motion gets the still picture.

## Screenshots players see

| Published picture | Review when this changes | How to refresh |
| --- | --- | --- |
| [Item guide](../support/index.html#items) | Items added, renamed, removed, or changed | Uses the game’s own images. Check each tip against [items.js](../src/race/items.js). The support check compares names, icons, and the in-game descriptions. Keep a practical hint visible below each game line and save the longer advice for the expandable row. In the landing page generator, `pitch` supplies the joke and `effect` explains what the item does on hover or keyboard focus. Keep tips and tricks on Support. Run `node tools/gen-home.mjs` after changing either landing page line. |
| [Quiz and licenses](../quiz/index.html) | Driver art, roster, portraits, plates, license copy, or quiz design | Run `node tools/gen-quiz.mjs --posters`. Inspect the quiz, a short and a long verdict, and the two founders on phones and in the 1200 × 630 images. |
| [Main menu](../support/menu.jpg) | Quick Race, Grand Prix, Online, nearby races, or Join a race | Support capture below |
| [Add players](../support/players.jpg) | Racer picker, private races, shared screens, or the Players button | Support capture below |
| [Phone controllers](../support/controller.jpg) | Phone controllers menu, pairing roles, or button labels | Support capture below |
| [Touch controls](../support/touch.jpg) | How to play, steering or pedal gestures, default touch settings, or tricks | Support capture below |
| Landing page phone, split screen, items, trailer, and track previews | Driving controls, HUD, camera, splits, racer or track art | See the shot list in [site-media.mjs](../tools/site-media.mjs). Run `node tools/site-media.mjs phone` or substitute the affected shot name. |

The support page uses real menu crops from a phone at 390 × 844. The list of selectors and watched files lives in [support-shots.mjs](../tools/support-shots.mjs). Shared menu styles and fonts affect all four. For a new screenshot, add its image tag, selectors, source files, and capture step together. Keep player names, live counts, links, and scannable codes outside the crop.

1. Run `node tools/support-shots.mjs --check`. CI runs the same check. Changed inputs produce a reminder naming the affected images. Missing, unlisted, or altered pictures fail the check. Changes elsewhere in a watched file can cause a reminder even when the picture still matches.
2. Commit the game changes on a branch containing both the latest merged main and the multiplayer and menu changes in the actual release candidate. Check the release branch with the person preparing the build first. Main alone can lag behind it. Run `node tools/support-shots.mjs --capture` from the repo. It fetches main, checks ancestry, builds the committed site, checks its version, and runs it against a temporary local Postgres database. It uses the same .NET and Playwright setup as the game checks and needs port 5360 free.
3. Inspect each picture individually and check the answers, links, and crops on the support page. Commit the JPEGs, HTML, and generated [capture record](support-shots.json) together. The record identifies the exact game commit and fingerprints the sources and images. Repeat the check before merging.

The pictures in `screenshots/` are evidence for individual pull requests. Leave them as they were when the change was made.
