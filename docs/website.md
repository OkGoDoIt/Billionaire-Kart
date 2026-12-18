# The website

The page at https://billionaire-kart.okgodoit.com/ is a website about the game. The game itself is at `/play`.

| Address | Is |
|---|---|
| `/` | `home.html`, the front page. Written by `tools/gen-home.mjs`, styled by `styles/site.css` and `styles/home.css`, with films and live numbers from `src/site/home.js`. |
| `/play` | `index.html`, the game. |
| `/?room=`, `/?c=`, `/?track=`, and the game's other links | The game, as before. The list is in `ops/nginx/billionaire-kart.conf`, `Program.cs` (the development server), and the first script in `home.html`. |
| `/privacy/`, `/support/` | Plain pages, written by hand. The apps and the store listings link to exactly these. Every sentence of the privacy policy has to match what the code does: change them together. |

The front page only knows about the game what the game's own lists say. **After changing a racer, a track, a cup, or an item, run `node tools/gen-home.mjs`** and commit `home.html` and `sitemap.xml`. `tools/home-check.mjs` fails until you do.

## A game already on someone's Home Screen

A copy installed before the front page existed opens `/`. The first script in `home.html` sees that it was opened as an app and goes to `/play` before anything shows. It works offline too, because the game's offline copy covers both addresses. New installs open `/?app=1`, which the server answers with the game. `id` in `manifest.webmanifest` keeps old and new installs the same app.

## Links from the page into the game

`/play?go=create` (a new room), `?go=find`, `?race=<track>`, `?racer=<id>`, and `?get=app` (the Home Screen instructions). They are read in `src/main.js`.

A visit's referrer and campaign tags would stop at the front page, so `src/site/home.js` leaves them for `src/core/tally.js` to pick up when the game opens in the same tab. The page also reports its own visits (that it was opened, which link was pressed, and how far down the reader got), and the game carries the same visit on: [analytics.md](analytics.md#the-websites-front-page).

## The game, fetched ahead of time

While someone looks at the page, `src/site/warm.js` fetches the game's startup files, so Play now opens sooner. They are only fetched, not run, and not at all for someone who asked their browser to save data. The list is the game's own (`offline-shell.js`). The title shows one track picked at random: the page picks it and leaves it in `sessionStorage` (`bk-next-track`) for `index.html`.

## Stores

`src/site/stores.js` is the one place for store links. A store with no `url` does not show. The one that suits the visitor's device comes first.

## Pictures and films

The films and track stills in `assets/site/` come from the game. In `tools/site-media.mjs`, the autopilot drives, and the clock is stepped a frame at a time so the film is smooth. `SHOTS` in that file says which race and which seconds. `scout` and `views` find new ones, `karts` cuts out each racer's kart, and `og` makes the link preview.

The opening picture (`bridge.webp`) and panorama (`bridge-wide.webp`) are the two Golden Gate illustrations. The first appears while the film starts and when it is paused. The second appears at the foot of the page, behind the browser title, and in the link preview. Keep the logo in HTML so it stays sharp across screen sizes. Run `node tools/site-media.mjs og` after changing the panorama. Each driver card pairs the portrait from the roster with a cutout of the actual kart.

The browser title fades to a race after five seconds unless the player prefers reduced motion. It accepts a tap, key, or controller immediately. Challenge links, native shells, and retained race versions keep their original title. Native bundles omit `assets/site/`, so the store edition also removes the line that enables the illustration.

The film at the top is in `home.html` itself, so it starts with the page. A browser may refuse to start it or break it off, so `src/site/home.js` asks again when the page is shown again and at the first touch. An iPhone in Low Power Mode refuses every film until it is touched: there, Safari shows `hero-small.mp4` as a moving picture instead. Someone who asked for less motion gets the still picture.
