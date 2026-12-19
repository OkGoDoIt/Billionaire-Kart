# Website capture checklist

The racing footage, phone screenshot, and 13 course share pictures use the merged web game at `789414f1`. The 13 guide flybys and 14 guide posters use `7b278c86`, which has the same game and refreshed website media. The bridge art and driver cutouts have independent sources. Support tracks its four menu pictures in [support-shots.json](support-shots.json).

Before capturing, fetch main, confirm that the checkout contains the latest release changes, and keep local game edits out of the pictures. Use the web edition. Each tool below reserves a shared slot automatically.

| When this changes | Refresh from the repo root | Check before publishing |
| --- | --- | --- |
| Opening panorama or closing bridge illustration | `node tools/site-media.mjs bridge` | Keep both originals intact. Check the three opening and two closing sizes, an explicit Play tap with data saving on, and a cold phone visit. |
| Phone controls, touch camera, item labels, or Davos | `node tools/site-media.mjs phone` | Steering, Go, pause, and the item control are visible. The phone shot starts a normal touch race before handing the wheel to the autopilot. |
| HUD, item effects, local players, or split layout | `node tools/site-media.mjs items split` | Both posters and movies. Read the labels in all four panes. Also refresh the phone for shared HUD changes. |
| Course art, signs, or the camera | `node tools/site-media.mjs track-bliss-hills` and `node tools/track-og-shots.mjs bliss-hills` (replace the course ID) | Check the WebP poster, MP4, and 1200 × 630 JPEG individually. Watch for loading graphics, blocked signs, and a kart facing a wall. |
| Course art, layout, intro camera, or track rendering | `node tools/site-media.mjs flyby bliss-hills` (replace the ID or omit it for all tracks) | Watch `tracks/<id>/flyby.mp4` after the opening picture fades. Check each camera cut and the loop. Bliss Hills has its own three shots in `flybys()`. Refresh the course still above too. |
| Course stills, guide headline, driver art, type, or colors | `node tools/course-posters.mjs bliss-hills` (use `index` for the directory or omit for all) | Open each affected 1200 × 630 `poster.jpg`. Check the type, sticker, and driver. Inspect the driver beside the logo on the guide as well. |
| International Waters, Mars Colony, Burning Circuit, Davos, Singularity Speedway, or Crypto Cove | Also run `node tools/site-media.mjs hero` | Inspect each cut, poster, MP4, AV1, and small MP4. Silicon Valley also appears in split screen, Burning Circuit in items, and Davos on the phone. |
| Physics, driver art, or global rendering | `node tools/site-media.mjs` and `node tools/track-og-shots.mjs` | All the rows above. Adjust timing in [SHOTS](../tools/site-media.mjs) if the race has moved. |
| Quiz illustrations, driver names, karts, portraits, verdicts, or license layout | `node tools/gen-quiz.mjs --posters` | Check the quiz and all 16 license files in `quiz/`. Each social image also doubles as a downloadable picture. |
| Driver colors or kart model | `node tools/site-media.mjs karts elon` (replace the racer ID) | Transparent edges and crop on the roster. |
| Bridge panorama, wordmark, or share headline | `node tools/site-media.mjs og` | Check the main share JPEG and any page using that image, including its alternative text. |
| Menus, fonts, or shared menu styles | `node tools/support-shots.mjs --check` | Follow the [Support capture instructions](website.md) for affected pictures. |

Keep the source revision above current for full refreshes. Record any later partial refreshes separately with their files and revision. Run `node tools/gen-home.mjs`, `node tools/gen-track-pages.mjs`, and `node tools/gen-guides.mjs` after changing course names, IDs, or descriptions.
