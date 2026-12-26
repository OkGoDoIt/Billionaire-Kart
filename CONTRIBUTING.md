# Contributing

This repo is built by Roger and a team of AI agents. These are the working rules.

## Where things go

- The game is a static site: the files run as written, with no build step in development. Publishing makes the code compact, file by file (`tools/build-site.mjs`). `README.md` has the folder map.
- A track is one file in `src/tracks/`, plus optional props in `src/models/props-<id>.js`. Follow [docs/track-authoring.md](docs/track-authoring.md) exactly; it is the contract.
- Art and audio live under `assets/`. Generated assets must be reproducible: add the prompt to the matching script in `tools/`.
- Do not hand-edit generated files (`src/content/faces.js`, `src/content/audio-manifest.js`).

## Branches, issues, pull requests

- Work on your own branch and land through a pull request. Reference the issue number in commit messages.
- New work that is not on the issue list gets an issue first.
- **Every pull request includes screenshots** of what changed (Roger's rule). Save them under `screenshots/` on your branch and embed them with raw URLs that name the **commit** (`raw.githubusercontent.com/OkGoDoIt/Billionaire-Kart/<full sha>/screenshots/…`), never the branch: branches are deleted after they merge, and a branch URL breaks with them. `node tools/shot.mjs` and `node tools/track-shots.mjs` take them without a visible browser. The `screenshots/` folder stays in the repository but is not published to the live site.
- **When several sessions are working, one of them merges.** The others open pull requests and tell it when one is ready. It merges the ready ones together, so that they share one deploy, and waits for that deploy before the next group. Do not merge `main` into a pull request only to be current, and push in batches: every push starts the checks again.
- **After a pull request merges**, delete its branch and remove its worktree (`git worktree remove <path>`). Every worktree carries a full copy of `screenshots/`, and stale ones once filled 28 GB.
- Parody only. Brands in track art, sponsor boards, and karts are invented, never real logos or trademarks. The racer portraits are the one exception: each racer wears their own company's logo as a pin, patch, or pendant, which Roger asked for. Do not add real logos anywhere else, and present nothing as fact about a real person.

## Four heavy jobs at a time

On a shared machine, never run more than four builds, browser tests, or simulation runs at once, counting everyone's. Too many at once crashed Roger's computer. The tools below take a slot before they start (`tools/slot.mjs`) and wait when four are already running, so run them as they are and never bypass the slot. A script that opens a browser must close it, including when it fails.

## Trying the live site

Machines are left out of the statistics, but a real browser that an agent drives looks like a player. Open the owner's private link in it first: that browser is the owner's from then on, and in no figure. The link is in the admin, on the owner's own page and in Settings. It is made from the admin's secret, so never write it into a file, a commit, an issue, a pull request, or a screenshot. An app that you try by hand is marked with **This is me** on its page. See [You](docs/analytics.md#you).

Pictures of the admin show invented people only: `node tools/admin-demo.mjs`.

## Screenshots players see

When you change a screen or control, check the [website screenshot list](docs/website.md#screenshots-players-see). Run `node tools/support-shots.mjs --check` to see which support pictures need a look. Update the picture and its answer together when the controls, labels, or layout change.

## One race for everybody

People on different versions of the game race each other, and that should stay easy. The race version may change only when racing really does: a new track, a new layout, other items or driving, or another way of running an online race (Roger's rule). A repainted sign, a lobby screen, or a cleanup must not split anybody.

The build cannot tell those apart, so `node tools/race-same.mjs` asks whenever a file behind a race changed, and `npm test` runs it. Answer with `--same` (they race the same, and the race version stays) or `--changed "<why>"`, and commit `tools/race-same.json`. A track file holds both its road and its scenery: for a change you are not sure of, run `node tools/sim.mjs --quick --verbose` before and after, and compare.

## Every text in every language

The game, the website, and the apps speak English and 18 other languages. A new or changed text is finished when all of them have it, in the same pull request.

1. Write the English, and wrap whatever players can read: `t('Whole message, {name}', { name })` in the game, and the way the neighboring text does it on the website, in the apps, and on painted signs. Names, codes, and ids stay as they are.
2. Run `npm run i18n:extract`, and look through what it found.
3. Add a real translation to all 18 folders in `i18n/locales`, in the tone of the texts around it. Never leave the English in its place.
4. When a text names a button or menu of the player's device, use the words that device really shows in that language. [Matching the words on the device](docs/i18n/controls/README.md) has the ones already looked up.
5. Run `npm run i18n:check`, and `node tools/edition-check.mjs store --quick` for the words that the App Store edition may not use. Then look at the screen in a long language, a non-Latin one, and Arabic.

[The localization guide](docs/i18n/README.md#editing-copy) has the details and the tools. Admin and analytics stay in English, and the privacy policy is Roger's alone.

## Into the stores

A build in a store cannot follow the website, so what you change reaches those players in one of two ways.

- **A small repair that should not wait for the next version** has a line `Live: <what was broken>` in its commit, or in the pull request's merge message. When it touches a file behind a race, commit the answer of `race-same` in the same commit. [Live updates](docs/native/live-updates.md) has the limits. Write that line at the start of a line only when you mean it.
- **New texts go along with the next version.** Their pull request adds an entry to `apps/apple/AppStore/next.json`: what players read, and what App Review has to know, or `"review": false` when nothing of it shows in the App Store app. Without the entry, no App Store version is sent. [The store job](ops/stores/README.md) sends them.

A line `Store: now` in a commit message sends a repair to the stores without the usual waits. Use it for a game that does not start, lost progress, broken online play, or a wrong name. Look for both lines before you merge somebody else's pull request.

## Before you open a pull request

```bash
node tools/sim.mjs --quick      # every track: no FAIL lines
node tools/bot.mjs              # menus to results in a real browser: prints "bot: ok"
node tools/bot.mjs --mobile     # the same at phone size with touch
```

All three must pass, and the screenshots must have been looked at by whoever made the change.

**GitHub runs only a few minutes of checks** (`checks.yml`), on every pull request and before every deploy: `npm run test:race`, the online server's tests, and one start of the exact folder that goes live, which `tools/build-site.mjs` assembles. A file the game needs but that tool leaves out fails there. Then it publishes to GitHub Pages and to billionaire-kart.okgodoit.com (see `ops/site-deploy/README.md`). Keep it that short: **everything slower runs on your own machine.** `npm test` is the full set; before a change to racing, menus, online play, or the apps goes live, run at least the part it touches (`node tools/platform-check.mjs --only <part>`, `home-check`, `sw-check`, `net-check`, `version-check`). `more-checks.yml` and `apps.yml` start only by hand, for example for the Windows and Linux apps. The [Windows direct workflow](docs/native/windows.md#production-builds) tests and publishes unsigned x64, ARM64, and Universal downloads when the Windows app itself has changed, and installed copies update themselves from them. In a hurry, `ops/deploy.sh <commit>` deploys from a Mac in about a minute.

If you touched the HUD or the touch controls, or any text painted onto a sign, also run:

```bash
node tools/hud-check.mjs        # the HUD at fourteen screen shapes with the longest text it can show: prints "hud-check: ok"
node tools/text-check.mjs       # sign text on every track, and the longest names on every screen: nothing squashed, shortened, or cut off
```

Look for anything cut off, too: an outline, an accent, a ring, or a corner. Safari trims outlined text that moves, or lies over the race, to the bare box of its text, and Chrome never shows it. The list of outlined texts in `styles/main.css` prevents that; a new outlined text goes in it, and `text-check` fails without. To search every screen a tool visits:

```bash
node --import ./tools/crop-audit.mjs tools/bot.mjs   # any tool that opens a browser; writes /tmp/bk-crop/<tool>.json, with pictures
```

If you placed signs, boards, posters, or anything near them (trees, stands, walls), also run:

```bash
node tools/sign-clip-check.mjs  # no sign on any track buried in a wall, the ground, or another prop: prints "sign-clip-check: ok"
node tools/sign-sight-check.mjs # every sign reads whole from the racing line at racing speed: prints "sign-sight-check: ok"
```

The clip check names each buried sign with its lap position and saves a crop of it; add `--shots` for a close-up of each one as a player would see it. The sight check drives the race camera round the racing line and names each sign that is never on screen whole, unhidden, facing the road, and big enough to read for about two thirds of a second; `--shots` saves the race-camera view at its best moment beside an ID view that shows what hides it. A sign that is meant to be read some other way goes in its `ALLOW` list with a reason.

If you added scenery, props, or a whole track, also run the draw-call check:

```bash
node tools/budget.mjs                       # every track
node tools/budget.mjs --track crypto-cove   # one track
```

If you added a material, an effect, an item, a texture, or anything a race creates, repaints, or first shows after the start, also check that the race stays smooth and gives back what it takes:

```bash
node tools/frame-gaps.mjs --url "?track=<id>&r=elon&auto=1&intro=0&seed=4" --births --headless --idle 50 --warm 0 --secs done
node tools/frame-gaps.mjs --url "?track=<id>&r=elon&auto=1&intro=0&seed=4&laps=1" --headless --idle 50 --warm 0 --races 4
```

The first must print `shader programs made after a race's first two frames: 0`, and its `texture uploads after the warm-up` line should show nothing over a few milliseconds. A shader compiled during a race freezes that frame, for a tenth of a second or more the first time a player's machine meets it; an image or a big canvas sent to the graphics card mid-race does the same on a phone. The second runs four races back to back and prints what the page still holds two seconds into each, after collecting garbage: textures, geometries, and heap must not climb from race to race (three.js never frees a texture or a mesh by itself). One track again and again cannot show everything, so `node tools/tour-check.mjs` (part of `npm test`) races every track and fails if the page still holds a race that is over. `docs/track-authoring.md` has the rules that keep both true ("Staying smooth").

To time a race, run the tool in a visible window on an idle machine with `--cold` (a first-ever run), and again with `--cpu 6` (a slower processor) or `--mobile`: it lists every long frame with what the frame was doing. `--flow` walks the whole game, menus to results. It says so when the machine was busy or something else was using the graphics card; those numbers do not count.

### Draw-call budget

Phones are the slowest screens we ship to, and the renderer's cost is mostly draw calls, not triangles. `tools/budget.mjs` loads each track at Medium quality (what a phone gets), parks the player's kart at the start line and at 20, 40, 60, and 80 percent of the lap, lets the race camera settle, and reads one whole frame (shadow pass included). A track is flagged, and the tool exits 1, when any of those five views goes over:

- **800 draw calls** per frame, and
- **1.8 million triangles** per frame (the same limits as `docs/track-authoring.md`).

The numbers are tunable (`--calls`, `--tris`), not walls: if a track needs more to look right, say so in the PR and raise it deliberately. The usual fix is merging static props into one mesh or using instancing. A track with many props built by `ModelBuilder` can end `decorate` with `joinSolids(ctx.group)` (`src/render/solids.js`), which draws each prop's plain `plastic` and `glow` parts in one call; on Apple Park that took a third off the processor time of drawing a frame. Counts depend on what the camera sees, so the start line (grid, gate, and crowd all in view) and the busiest set piece matter most. Add the table the tool prints to any PR that adds scenery.

Sign text goes through `fitText` in `src/render/textures.js`, not `fillText` with a `maxWidth`, which squashes the letters.
