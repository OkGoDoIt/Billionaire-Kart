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

## Stores

`src/site/stores.js` is the one place for store links. A store with no `url` does not show. The one that suits the visitor's device comes first.

## Pictures and films

All of them are the real game, in `assets/site/`, made by `tools/site-media.mjs`: the autopilot drives, and the clock is stepped a frame at a time so the film is smooth. `SHOTS` in that file says which race and which seconds. `scout` and `views` find new ones, `karts` cuts out each racer's kart, and `og` makes the link preview.
