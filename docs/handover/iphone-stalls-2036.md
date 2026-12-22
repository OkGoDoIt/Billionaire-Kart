# Store build 2036 responsiveness (#546)

## What blocked the menu

The title and main menu share a TV demo. Its recorded step marks entry. An expensive stretch from scenery to karts includes the scenery marker, the entire decoration pass and, for multiple players only, simplification. The five-second watchdog measures extra time between ticks. It cannot measure one frame, establish memory pressure, or assign the delay to the last label.

On a cold Bliss Hills sky the first two fullscreen draws waited synchronously for two programs. In a simulator run, 904 of 1,099 ms in scenery was spent inside two WebGL program-log calls (560 and 344 ms). Those calls exposed a wait for the shader results. Even with cached programs, track, scenery, and the grid were built in one turn. There was no opportunity for the menu to handle a tap between them.

The sky now uses the same program for both projections. Staged loads start it with Three's async compiler where parallel linking is available and wait for the dome before warming the scene. Other renderers draw synchronously. The demo gives the menu time between track, decoration passes on the three measured courses, and individual karts. Eight milliseconds is a checkpoint budget. A single piece can still exceed it. A live race still constructs the course and grid together. No simulation, camera, watchdog, permission, or protocol rules changed.

## Paired Store shell test

Built 1.0.0 (2036) from 58c0197e and the fix at 63becc70 using the Store scheme for iPhone 16 Pro Simulator, iOS 27.2, Medium. The game code on main at b9abbb0c matched the baseline apart from stamps. Test copies had an inline probe before startup, outbound telemetry disabled, and sessionStorage key bk-next-track set to bliss-hills. A track query would bypass the title. Record requestAnimationFrame from startup, flight-log writes, WebGL calls, prepareTitle, and warmScene using performance.now(). Request the same solo race 900 ms after both the menu and demo are ready. Times below are rounded milliseconds, one launch per cell. Use a different low-order digit of the sky shader's 1484.0 constant in each test copy to force a new compile, then relaunch unchanged. Other caches were warm.

| Measurement | 2036 cold sky | Fixed cold sky | 2036 relaunch | Fixed relaunch |
| --- | ---: | ---: | ---: | ---: |
| Worst frame gap through menu and demo | 1,798 | 364 | 764 | 384 |
| First frame observing main menu | 4,756 | 3,184 | 3,690 | 3,201 |
| Track to scenery | 159 | 165 | 151 | 172 |
| Scenery to karts | 1,099 | 234 | 150 | 261 |
| Karts to shaders | 233 | 239 | 193 | 258 |
| Scene warmup | 1,164 | 1,043 | 1,172 | 986 |
| Race request to first frame out of staging | 1,729 | 1,728 | 1,741 | 1,744 |
| Worst gap during that race load | 489 | 496 | 468 | 466 |

Phase elapsed times include yields. The menu measurement is the first observed screen state, and race readiness precedes the starting lights. Peak simulator WebContent RSS sampled once a second across each pair was about 961 and 988 MiB respectively. This measures neither physical device memory nor GPU allocations. The first baseline on a fresh simulator had a 2,840 ms gap, with 4,752 ms of title preparation and 14,888 ms of elapsed scene warmup. That run has no matched fresh-cache comparison. A shared Mac and small sample limit all estimates. The full reported delay was not reproduced.

## Browser cross-checks

- Run `node tools/frame-gaps.mjs --flow --mobile --headless --idle 50 --warm 0` for the ordinary flow. Its session summary missed an earlier 867 ms gap. Start frame recording before construction for this investigation.
- WebKit at 667 × 375, DPR 2, Medium, bundled phone bridge stand-in, two loads per version. Bliss Hills with a warm sky had worst gaps of 521/431 ms before. With a new sky program on each load they were 858/716 ms. The fix measured 121 ms with a new program and 161 ms on relaunch. Apple Park measured 738/781 to 261/191 ms and Singularity Speedway 366/361 to 107/89 ms. Finishing the demo can take longer, particularly at Apple Park.
- In the first cold WebKit scenery pass, resource sampling and trail writing took less than the 1 ms timer resolution. The sky took 326 ms including 319 ms in program logs, grass 20, stands 27, arch and turbines 15, farm 11, gags 25, computers and fences 9, scatter 9, boards and balloons 17, batch flushes 4, atlas under 1, restart sky 4, and joinSolids 6. In Chrome at 6× CPU slowdown, the measured JS heap grew from 26 to 39 MB through scenery and to 163 MB through karts. V8 collection totaled about 144 ms across both navigations. The large texture uploads came in warmup. These checks cannot exclude storage, collection, or GPU waits on the reported phone.
- WebKit with the stamped Store bundles, same dimensions. Hold the end of prepareTitle until 500 ms after main, then have Playwright send a touchscreen tap on Time Trial at the scenery marker. In two loads per version the first frame with racer selection followed that marker by 386/332 ms before and 151/108 ms after. In two additional loads, time from the host sending the tap to the next animation frame *after* that screen was observed was 530/453 ms before and 264/189 ms after. This allows a paint opportunity and includes input dispatch. It is a proxy for screen presentation.
- Chrome across four consecutive solo Bliss Hills starts per version with different grids. Frame-sampled JS heap peaked at 369 MB before and 359 MB after. After explicit collections it ranged from 334–343 MB before and 332–338 MB after. Each had one race root and two restore hooks.
- Run `node tools/platform-check.mjs --only title` for cancellation. Pause after installing the sky, background and resume, tap Time Trial, and let the abandoned build continue. It must stay disposed. Repeated identical grids held one scene, two restore hooks, eight karts, 161 geometries, and 92 textures.

## Separate native hang

MetricKit gives a payload interval. Its end cannot tie a hang to a visit. System offsets from the first path of a potentially aggregated call tree do not identify the blocked thread. The app now records the interval start, per-thread flag when available, stack count, whether a thread was attributed, and how often the selected path branched. Follow the most sampled child at each fork, still capped at 24 offset lines. Even that path may be unrelated to the main thread.

Manual join-key entry with a stubbed destination, scanner cancellation, retry, simulated denial, and an actual simulator app switch produced no matching hang. The page trail writes asynchronously. The native run-state file uses a synchronous queue, but no trace implicated it. Game Center presentation, camera prompts on hardware, and an SE 2 on 27.3 remain unverified. Collect a matching Organizer tree with system symbols or an Instruments Hangs and Time Profiler trace showing the main thread and waits. For the long delay, capture a cold SE 2 WebContent trace with frame, input, and WebGL timestamps across preview, construction, and warmup.

### Follow-up audit (#550)

A prompt, app switch, or other interruption can drive the scene inactive and active again. Previously the run-state write waited synchronously behind the whole trail queue. Entering the background also waited for all pending game saves, including file and directory syncs. Neither wait requires the camera to open.

In a standalone Mac Swift probe using the production storage methods, hold each queue separately for 1.5 seconds, issue inactive and background state changes with a save pending, and measure until the caller returns. One sample per case, in milliseconds.

| Queue held | Previous caller time | New caller time | New completion time |
| --- | ---: | ---: | ---: |
| Problem log | 1,575.63 | 0.09 | 1,575.50 |
| Game save | 1,575.54 | 0.04 | 1,578.25 |

This intentionally creates a queue backlog. It measures the storage calls alone, excluding UIKit, and gives no evidence that storage was slow on the reported phone. The iOS shell now requests background time to finish ordered writes. If the request is denied it still drains progress and pending scores synchronously to protect player data. Explicit erasure, statistics opt-out, and Mac termination also retain durability barriers.

Save encoding, Game Center score writes, and encoding the delayed WebKit document-start script run on serial queues. Preparing a reload with pending changes still takes a fresh snapshot immediately. A synthetic 20 MiB save took 20–22 ms to encode and interpolate on the Mac over three runs. Normal saves can be much smaller. Foreground audio logging now reuses the answer already needed for mixing.

Regression coverage includes a stalled disk queue and a reload racing a deferred script in the Apple unit suites. On iOS 27.2 Simulator, a debug shell with stand-in Game Center and camera responses switched to Settings and back twice, exercised manual code entry and scanner retry, and restored the latest of two writes after a page reload. No matching native hang was captured. Real camera authorization, the Game Center overlay, and device storage latency still need a physical trace to assign a cause.

### Bundled files (#591, #550)

On December 18 the production reports included a 1,018 ms native hang on build 2250. Rebuilding the Store archives for 1994 and 2250 and resolving the app offsets against each matching source build pointed to the same background path in both samples. The WebKit scheme handler was resolving a local resource inside `fileURL(for:)`. These are reconstructed symbols. The sampled branch of an aggregated tree cannot establish why the main thread waited.

The handler now appends one checked relative file path and reads the body directly. Only a range request needs a separate size lookup. In a local optimized Swift harness, each handler returned the expected bytes and lengths for all 648 files in the reconstructed 2250 manifest. Six warm measurements each averaged four serial passes. Median path resolution for the full set took 8.81 ms before and 1.63 ms after. Serving its 323 HTML, CSS, and JS files took 24.35 ms before and 9.11 ms after. These are Mac file operations. Check future device hang reports independently.

### A tap behind the demo, and frames that stopped after a return (#630)

An iPhone 11 on builds with the frame history waited 9,526 and 6,493 ms for the racer picker to open, both times while the demo was at its shaders. WebKit's graphics process works through what it is sent in order, and the first `getProgramInfoLog` of a new program waits for all of it. `warmScene()` sent the demo's 50 programs within 100 ms, 29 of them in its first group. Behind a menu it now keeps four unfinished, plus those of the mesh sent last. A race still sends everything at once under the wipe.

| Racers opened during the demo's shaders, nothing cached | Before | After |
| --- | ---: | ---: |
| iPhone app, iOS 27.0 Simulator, 700 ms in, three launches each | 10,543–11,660 ms | 100–114 ms |
| Mac WebKit, 60 and 300 ms in, ten loads each | 310–3,481 ms | 22–127 ms |

Left alone, the first demo in Mac WebKit was ready after 3.1 to 5.5 s, 3.1 in three of five loads, against 1.9–2.0 s before. With cached programs both took 0.7–0.9 s. In the simulator the picker's own first frames still left a gap of 1.9–2.5 s with nothing cached. The Mac was shared, so compare the columns and not the exact times. Run `node tools/platform-check.mjs --only title` for the regression test.

An iPhone 17 on build 2431 is a different case and is not explained. It came back after 23 seconds, drew two frames, and then none for at least 5.9 seconds, with its timers on time. The shader step took 1.3 s, so its programs were cached, and it was over 4.7 seconds before the report. The page's loop had not died: a later stretch of 7.7 seconds raised no second alert, and no script error was recorded. On the iOS 27.0 Simulator 38 trips to Settings and back did not stop the frames. They covered cold and cached programs, leaving at launch and just before the shader step, and suspending the page and graphics processes and resuming them together or 1.5 seconds apart. The longest gap was 0.8 s. To settle it, capture a sysdiagnose from the phone within minutes of the frozen picture, or have the app note at the stall whether its own display link still ticks and whether the web view is in the window.
