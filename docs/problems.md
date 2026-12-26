# Problem reports

**Problems** in the admin says what is going wrong, how often, for whom, and what the game was doing when it happened. The list on the left has a problem for each symptom and location; the right side has its page.

| List | What is in it |
|---|---|
| **Current** | Everything that is open. |
| **New since the release** | What began with the version that is live now. |
| **On a TV** | See [below](#on-a-tv). |
| **Slow devices** | How smoothly the game runs on each. |
| **Releases** | What each version brought, and how many visits to it crashed. |
| **Fixed** | Fixed and put aside. |
| **On our test devices** | What only simulators, emulators, and test browsers had. It is in no figure. |

The page of a problem has when it happened, what the reports have in common beside how common that is among everybody, and each report: who, on what, the steps just before it, the last seconds, and the code's own words, with links to the source where a mapping exists. A report goes with its visit: left out when the person is no player, and deleted with their data. One of your own is a real one: a problem that only you had is on the list, and says **Only you**.

**Mark fixed** means the live release, if nobody has had it there yet, and otherwise the next one; the page lets you choose another. A report from that release or a later one opens the problem again. A repeat from an older version does not. **Put aside** keeps it out of the list for good.

## Checking on a release

Run `node tools/problems.mjs` beside the service, or forward its loopback port over SSH and use `--port` with the local port. The service accepts the summary request on loopback only. The command lists the problems with their addresses in the admin, and no single reports. Choose `--days 1`, `--all`, or `--tests` as needed.

For a scheduled check use `node tools/problems.mjs --check`. It exits 0 for no alert, 1 for an alert, or 2 if the check itself failed. The public health endpoint adds a cached status word only. These checks use the **Problems** limits in admin settings. By default a new or recurring problem affecting one person is flagged for 24 hours. The game counts as crashing when fewer than 99% of visits in the last 24 hours were free of crashes, and at least three visits by at least two people crashed. The same goes for more than 5% disappearing pages. A day with fewer than 20 visits is judged by the last seven days, and with fewer than 20 in those too there is no such alert. One crash is therefore a new problem and never the game crashing. While the game counts as crashing, a new crash is part of that alert and gets none of its own.

## What the game records

A lost connection during a visible race records the numeric WebSocket close code and whether the close was clean when the browser supplies those details. A client timeout is labeled separately. Diagnostic events omit the socket’s free-form reason. A reconnect records the seconds from the loss until the server welcomes the player again, including fractions of a second.

A visit keeps a short trail on the device. It records the last 30 steps and relative timings, the build stage and track, whether the race was online, and available counts of geometry, textures, shaders, and script memory. It leaves out names, room codes, and link details. The report sends up to 24 steps following an unexpected end, or eight with an error. Exceptions identify the class and the location of game code. Web scripts carry the commit that actually ran, even after another release goes live. An app's report has `build`, the commit the app was made from, and `ran`, the version or live update that was running. The server archives compressed line and column mappings by commit for the normal and store editions.

A page ending normally removes its trail. The next launch checks for abandoned trails and uses browser locks to avoid reporting another open tab. A native process failure is **certain** when the app observed it. A rapid return in the same tab, an app ending in use, or losing the page during a race build is **likely**. Other visible pages that disappear are **possible** and counted separately. A hidden page can end normally while its device reclaims memory. A page whose last step was a press on a link to another of our pages was left, even if it never said so: the press can come before the scripts have loaded. A missing trail alone never proves a crash.

If the high-performance GPU is unavailable, the game tries the default GPU on the same canvas. If neither supplies WebGL 2, the browser reports a single failed start on that visit. The player can retry. A missing script still has its own fallback report even if the tracker cannot start. The page first fetches what was missing and loads again by itself, once a minute at most. Only when that fails does it show Reload and report the start, with the file that did not come (`src`). A file that never comes to one browser and does to others is most likely held back by an ad blocker, so `tools/build-site.mjs` refuses names that they go by. All lost files are one problem, and each report names its file. A closed tab of the website is none. A film counts as missing only if the page is still open a second later, since WebKit also fails one that is arriving as the page is left.

A page can become visible before the browser delivers its resume event. The freeze timer and active time exclude that interval, including any overdue timer fired before the event.

The first boot event and reports go out after a quarter second, ahead of the usual ten-second batch. The server uses the old visit and a reserved event number for a recovered trail. The next launch sends its own batch as well. A failed start may also reach the separate problem endpoint directly. No game action waits for a report.

## On a TV

A move to a TV that fails (`tv_fail`) and a TV lost for the third time in one visit (`tv_drops`) are problems of the kind **TV**. Each reason in each app is one problem: the system gave no second screen in time, it refused the window, the game could not be put there, the controller did not work, the TV went away, or there was no TV ready or the game was still loading. An app from before there were reasons gives none, and its problem says so. A controller that fails long after the move is a problem of its own, because the game was on the TV by then. The game goes on in the player’s hands, so a TV problem is no crash: it does not count toward the crash-free rate or the **crashing** state. A new one is flagged like any other new problem.

The page of the problem shows the app’s own steps in words, beside what the player was doing. The report has the TV’s size, how it was connected, whether the player or the app started the move, how long it took, and which try it was.

Any other report from a game that was on a TV at that moment says **On a TV**, with the size and connection. The page says how many of a problem’s reports came from one, which tells a problem of the game from a problem of playing on a TV. **Problems → On a TV** puts all of them beside every try to get onto one.

The server keeps sizes, numbers, and known codes only. The name of a TV is never sent, and would be dropped here if it were.

## From the apps

When an app reloads the game, the visit marks the reload separately from startup and hangs. On Apple devices, `page_age_ms` measures how long the previous page had been open, including time away. The next boot records the new load time. A reload alone does not count as a problem. An Android app also starts itself again when the picture was lost and stayed away for eight seconds, at most once in ten minutes, and the visit says so. The end of the old process is then no crash.

The native shell records unexpected exits, restarts, failed loads, operating system memory and hang signals where available, and a copy of the last trail. Apple diagnostics can arrive later and concern the app process. They cannot identify the cause of every WebKit termination. Android can report historical process exits on systems that provide them. Desktop records renderer and child process failures.

The app keeps a report until the game acknowledges delivery. If the page never comes up, the app can send a report directly with the same random report ID. A fuller report joins that record to the visit when it becomes available. A standalone report has no player identity. Storage and network failure can still prevent delivery.

### Reading an iPhone interruption

With statistics on, a compatible iOS app keeps up to six recent game samples in memory. The game sends one summary per second to the app. Only a foreground WebKit exit or a detected stall attaches these readings to a report. The history resets on a pause, page change, or opt-out. A report from an older version or an early launch may have no readings.

Compare **The last seconds** with the steps beside them. Every reading in full is under **In the code’s own words**. Each ends at the indicated time before the observation. Frame rate covers that sample interval. The other timings are maxima within it, in milliseconds. Drawing is part of frame work and includes any time the CPU waited for WebGL. These times overlap. A frame gap measures time between game callbacks, which includes time when no JavaScript ran.

- A **main timer** delay of at least three seconds means the native main run loop was late. Look for a matching Apple hang report. Use the report window and build to narrow the search. Match the app image UUID to the archive’s dSYM before resolving offsets. The TestFlight job keeps those of each build it sends in `~/Library/Developer/Xcode/Archives/Billionaire Kart symbols`. The app sends the main thread's stack when the report has it (`main_thread: true`), because Apple has marked a worker as the cause. Builds up to 3312 sent the marked thread only: a stack there that begins in `libsystem_pthread` says nothing of what blocked the game. An unattributed stack without the main thread cannot establish it either.
- A **page update** late by five seconds or more with a responsive native timer points to the game page or message delivery. Compare slow drawing, menu creation, and scene construction with the last screen and loading step.
- A **frame gap** of five seconds or more with regular updates means the page could run timers while animation slowed or stopped. Check the scene, including graphics loss or restoration, and the last draw.
- After ten seconds without a page update, the app records **silence** even if the page never returns. A later update can complete the same report. A WebKit termination is a separate observation.

For a WebKit exit, match the device UTC time to an iOS crash or jetsam report if available. Memory left is the app’s own allowance. Graphics counts and heat are clues, and none establishes why the separate web process ended. A very short spike or a whole-app termination can leave no frame history.

The Store edition checks **Share diagnostics** before sending reports. On iPhone and iPad, Options and iOS Settings control the same switch. Switching it off erases pending records and the trail. Reports are kept for up to 365 days by default, with at most 40 per visit. The ordinary [analytics](analytics.md) retain event counts and brief summaries without the full stack or trail. A visit's deletion removes its reports.

## Local verification

- `node tools/tally-check.mjs` covers the clock, retries, opt-out, hidden tabs, and crashes with and without native storage.
- `dotnet test server` covers report intake, release mapping, grouping, deletion, and reopen behavior. The native test suites exercise the app queues.
- `node tools/problem-check.mjs --shots screenshots/pr-problems` builds committed HEAD and starts its own local service, PostgreSQL database, and headless browser. It checks an online race, script failure, WebGL loss, network loss, a renderer crash during loading, the next launch, the command, and Problems in the admin on three screen sizes, with its buttons. All data is synthetic. Keep the pictures local.
