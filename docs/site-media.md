# Website capture checklist

Last capture of the racing footage, phone screenshot, and 13 course share pictures used the merged web game at `789414f1`. The bridge art and driver cutouts have independent sources. Support tracks its four menu pictures in [support-shots.json](support-shots.json).

Before capturing, fetch main, confirm that the checkout contains the latest release changes, and keep local game edits out of the pictures. Use the web edition. Each tool below reserves a shared slot automatically.

| When this changes | Refresh from the repo root | Check before publishing |
| --- | --- | --- |
| Phone controls, touch camera, item labels, or Davos | `node tools/site-media.mjs phone` | Steering, Go, pause, and the item control are visible. The phone shot starts a normal touch race before handing the wheel to the autopilot. |
| HUD, item effects, local players, or split layout | `node tools/site-media.mjs items split` | Both posters and movies. Read the labels in all four panes. Also refresh the phone for shared HUD changes. |
| Course art, signs, or the camera | `node tools/site-media.mjs track-bliss-hills` and `node tools/track-og-shots.mjs bliss-hills` (replace the course ID) | Check the WebP poster, MP4, and 1200 × 630 JPEG individually. Watch for loading graphics, blocked signs, and a kart facing a wall. |
| International Waters, Mars Colony, Burning Circuit, Davos, Singularity Speedway, or Crypto Cove | Also run `node tools/site-media.mjs hero` | Inspect each cut, poster, MP4, AV1, and small MP4. Silicon Valley also appears in split screen, Burning Circuit in items, and Davos on the phone. |
| Physics, driver art, or global rendering | `node tools/site-media.mjs` and `node tools/track-og-shots.mjs` | All the rows above. Adjust timing in [SHOTS](../tools/site-media.mjs) if the race has moved. |
| Driver colors or kart model | `node tools/site-media.mjs karts elon` (replace the racer ID) | Transparent edges and crop on the roster. |
| Bridge panorama, wordmark, or share headline | `node tools/site-media.mjs og` | Check the main share JPEG and any page using that image, including its alternative text. |
| Menus, fonts, or shared menu styles | `node tools/support-shots.mjs --check` | Follow the [Support capture instructions](website.md) for affected pictures. |

Keep the source revision above current for full refreshes. Record any later partial refreshes separately with their files and revision. Run `node tools/gen-home.mjs` and `node tools/gen-track-pages.mjs` after changing course names, IDs, or descriptions.
