# Log: the crash when a race loads (branch `claude/race-memory`)

## Where it stands (16 December 2026, 3:50 PM Pacific)

- **Goal:** the iPhone app must not die while a race is being built. Roger: "we got through to the part where we selected the track and then when the race started the entire game crashed and restarted, at least for me." It was an online race on Datacenter Dash, iPhone 17, App Store edition from TestFlight (build 1550). His friend, in Safari, raced on.
- **Cause:** very likely memory. Not proven on his phone, which kept no report. The code is shared, so the website has the same weakness.
- **Checks (a) to (d) pass; every track is under 1.5 GB offline (highest 1,419 MB); online Datacenter Dash is not: 1,511 to 1,580 MB (2,491 before the fix).** Nothing that players see changed. Ready for Roger to decide; no pull request opened.
- **Next step:** Roger decides whether to ship as is. If the online peak must come down first: find what the online start keeps in the JavaScript heap that the offline one does not (see the last entry). Then `npm test`, a pull request, and `apps/store-versions.json` (Left to do, 6 and 7).

## Left to do

1. Online: a friends' room on a local server, the vote, then Datacenter Dash. Measure the peak.
2. Three races in a row, and Davos, which was never measured.
3. Every sign texture on the other 11 tracks against the old build. Only Datacenter Dash (77 textures) and Apple Park (195) were compared, in Chrome.
4. Signs that are repainted during a race, split screen with 2 and 4 panes, a lost and restored WebGL context, and coming back from the background.
5. No black flash between the title and the race, on a phone and a computer (`src/ui/wipe.js` covers the gap).
6. `npm test`, then a pull request. Wait for `app-bridge` before merging.
7. The race version changes, because track files changed: every TestFlight or store build in use must be in `apps/store-versions.json` first.
8. After it ships, if there is time: a check with a memory budget for each track, and coming back into a running online race by itself after a restart (the server already holds the seat).

## What was measured

This Mac's WebKit at phone size (874 x 402 at 3x), title and then a race, offline, one run each. Megabytes at the peak of the page's process. Repeated runs differ by about 200 MB, and a Mac clears garbage later than a phone, so the numbers are good for before and after, not as a phone's true peak. Reported limits for a page on an iPhone: 1.5 to 2 GB.

| Track | Before | After |
|---|---|---|
| Apple Park | 2,585 | 1,496 |
| Datacenter Dash | 2,153 (other runs: 2,377; online 2,491) | 1,442 |
| Mars Colony | 2,133 | 1,329 |
| Capitol Hill | 1,908 | 1,295 |
| Silicon Valley | 1,888 | 1,090 |
| Burning Circuit | 1,732 | 1,408 |
| Singularity Speedway | 1,683 | 1,136 |
| Bliss Hills | 1,495 | 1,279 |
| Boring Tunnel | 1,474 | 1,006 |
| Crypto Cove | 1,460 | 1,190 |
| WeWork Memorial | not measured | 1,068 |
| International Waters | not measured | 965 |
| Davos | not measured | 1,166 (1,059 with `?q=medium`) |

Apple Park and Datacenter Dash are under 1.5 GB, but not comfortably.

## What was done, and why

1. **The old scene goes first** (`src/render/raceview.js`, `gfx.js`, `src/ui/online.js`, `src/ui/wipe.js`), and its memory is waited for. Alone this did not lower the peak: 1,350 to 828 MB before the build, but still about 2.4 GB during it. The new race by itself needed 1.5 GB.
2. **Textures go to the graphics card in steps** (`src/render/paint-queue.js`).
3. **A canvas is given up (width 0) once it is on the card, and painted again if it is needed** (`src/render/canvasmem.js`, `textures.js`). This is what brought the peak down: each 2048 x 2048 sign sheet kept about 50 MB beside its copy on the card.
4. **One 256-pixel texture on Datacenter Dash** no longer makes about 250 MB of garbage.

Half-size sheets on phones were neither needed nor tried. If they ever are, compare the sign text at race distance first.

## Good to know

- The iOS Simulator does not charge graphics memory to the page's process, so its figures look harmless. Measure in the Mac's own WebKit.
- WebKit also ends every page after the GPU process has crashed three times in a short time, which looks the same. Not ruled out.
- The new smoke textures of #486 are too small to matter.
- Two textures on Datacenter Dash differ after a forced context loss in the old build as well.

## Checks (newest last)

- 16 Dec: merged `origin/claude/bug-fixes-1` (no conflict; `src/ui/online.js` read: `_onTurn` is gone on both sides, the staged start is intact).
- 16 Dec: (a) `npm run test:race` passes; `boot-check` passes (race running after 4.1 s, split screen ok).
- 16 Dec: (b) title to race, Chrome, a screenshot every 33 ms: phone 874 x 402 at 3x with touch (Datacenter Dash) and desktop 1280 x 720 (Apple Park). No dark frame (at most 1% of a frame near black, the wipe's own tiles); the wipe stays covered while the race is built (0.9 s and 1.3 s here) and opens on a whole scene with the track card. No page errors.
- 16 Dec: (c) every texture of all 13 tracks, read back from the graphics card at 48 x 48, this branch against the same code without the fix (`claude/bug-fixes-1` at 6423aab7), Chrome at phone size. Identical on 12 tracks (47 to 195 textures each). After a lost and restored context the new build differs exactly where the old one does too (Silicon Valley 1, Crypto Cove 1, Singularity Speedway 2, Datacenter Dash 2, the last plus its live LED counter ticking). One real difference: International Waters' foam (256 x 64) is painted with `Math.random`, so each painting is a new speckle (9%); harmless, and every other repaintable texture uses a fixed seed inside its painter, so it comes back the same.
- 16 Dec: (d) split screen, Chrome: 2 players (Datacenter Dash, Apple Park) and 4 players (Datacenter Dash, International Waters) match the build without the fix, before and after a lost and restored context; the 4 panes come back whole, signs included. Every texture sent to the card again mid-race (as a repaint does): unchanged except the live signs (LED screens, the hiring/layoffs sign), which change by design. Hidden and frozen for 6 s, then back: a race that was running is paused with its menu, Resume carries on, every texture as before (1 and 4 players). No page errors anywhere.
- 16 Dec: (e) the Mac's WebKit at phone size, title then race, peak of the page's process: Davos 1,166 MB, Apple Park 1,392, Datacenter Dash 1,419 (all Medium, the default here). No page errors.
- 16 Dec: (e) four races in a row in one page, no reload (Datacenter Dash, Apple Park, Mars Colony, Datacenter Dash): peaks 1,418, 1,342, 1,405, 1,155 MB; nothing builds up; back at the main menu after 9 s the page holds 746 MB. No page errors.
- 16 Dec: (e) online, local server (a port 52xx is taken as a development server, no code change), a friends' room with a second player in Chrome, the vote, Datacenter Dash: peaks 1,580, 1,511, 1,575 MB (offline, same page and server: 1,408 and 1,389). The peak is not in the build: staging ends near 1,380 MB, then the process grows by about 200 MB within 100 ms of the reveal and drops by 240 MB at once, which looks like uncollected garbage. On the card and in canvases the two starts hold the same at that moment (276 MB of textures, 17 to 20 canvases), and nothing new is sent or compiled after the build, so the extra online is JavaScript heap. A 120 ms pause under the cover after the warm-up did not help (1,540 and 1,558) and was taken out. No page errors.
- 16 Dec: loading Datacenter Dash, from the press to the race on screen, four runs each, this Mac's WebKit at phone size: 1,842 ms before, 2,115 ms after. Reviewed and opened as a pull request, on top of #499.

## 18 December 2026 — kart buffers (#591)

The phone logged a noncritical memory warning. To measure the change locally, start Burning Circuit from the title in Medium at 874 × 402, DPR 3, with Bezos, Murdoch, Holmes, Demis, Cook, Bill, Sam, and Dario. Sum the attribute and index array byte lengths once per distinct `kart surfaces` geometry in the scene. Sharing exact vertices within each part and storing the rigid joint, weight, and paint flag as bytes reduced this from 42,059,520 to 7,070,025 bytes for the same 146,040 triangles. Across all 16 drivers every expanded triangle corner matched the old attributes exactly.

In Mac WebKit, the median sampled peak WebContent RSS dropped from 1,096 to 977 MiB. Three fresh launches per version, polling every 120 ms from race start through 1.1 seconds after staging. These figures do not measure the phone or the separate GPU process. Four consecutive starts in both Chrome and WebKit held the same geometry counts. The grid also came back after forced WebGL context loss in Chrome with one and two players. Run `node tools/canvas-memory-check.mjs` to check sharing, sharp edges, color seams, and joint ownership.
