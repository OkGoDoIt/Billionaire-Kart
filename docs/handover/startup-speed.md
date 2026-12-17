# Cold start and first race, December 17

A production visit in iOS build 1914 reported a 13.9 s game boot. The page was ready at 0.94 s. One visit cannot establish a typical duration.

## What held up the menu

The title constructed a whole race and baked sky reflections before letting the phone display its track preview. Shader compilation then waited for one mesh group at a time. The menu can now accept input over the preview while the demo prepares. Leaving cancels that demo. Textures and shader compilation overlap, and mesh uploads stay bounded. Race audio waits for a real race and only the selected track announcement is loaded.

## Measurements

One clean install each on new iPhone 16 Pro simulators with iOS 27.2, Store Debug, Capitol Hill, on a shared Mac. Native readiness uses the shell clock. The other rows use the page clock. The menu observer waited for the main menu and removal of the boot screen. Random grids, host load, and driver caches can affect the results.

| Milestone | d4a15ade | 0548af5b |
| --- | ---: | ---: |
| Native app ready | 8.78 s | 3.21 s |
| Main menu visible | 10.12 s | 4.62 s |
| Moving demo | 30.41 s | 20.85 s |
| Recovery after forced graphics loss | 2.77 s | 2.60 s |

The reflection bake itself fell from 3.77 s to 55 ms once its programs were ready. A subsequent change in 282e4e77 used the actual fullscreen passes for preparation. In desktop Chrome, first visible frame shader links went from ten to zero in two paired trials. This moves compilation off that frame. It does not eliminate the programs.

In a fixed pickup view per course, hiding and restoring the boxes cost a total of 72 extra draw calls before and 26 after across 13 courses. That count measures just the boxes. The same 65 camera samples together used 5,356 and 5,131 total calls, respectively, with no WebGL errors.

The phone images in `screenshots/pr-startup-speed` are the fifth periodic capture from each simulator run, about 30 and 28 seconds into the respective pages. They show the preview and the moving demo. The tablet images compare the same pickup view. For physical-device timing, compare the new build's iOS boot events to 1914 and separate cold installs from repeat visits where possible.
