# Crash and problem reports from every player (branch `claude/problem-reports`)

## Where it stands (16 December 2026, 3:50 PM Pacific)

Unfinished. The last commit, `abcce199`, is what was on disk when its agent stopped: **it was not built or tested.** The one before, `cb6d23e5`, is the last finished step. Based on an early state of #495.

**Goal, in Roger's words:** "Don't we have crash logs or analytics on the server that might be helpful? What else can we do so that we can better track issues going forward from everyone, not just me? ... Make sure we're doing this as fully thought out as possible put in place anything you need to now before I share this more widely so that we can fix things as they come up."

## Parts

| Part | Where | State |
|---|---|---|
| 1. Flight recorder: a short trail that survives the page's sudden death | `src/core/flight.js`, `tally.js`, `src/game/troubles.js` | Written |
| 2. Trouble that is not a crash: script errors, lost WebGL context, a race that does not start, a lost connection | `src/game/troubles.js`, `src/net/conn.js`, `src/render/raceview.js`, `sw.js` | Written |
| 3. The apps say how the last run ended | Apple: `ProblemLog.swift`, `Diagnostics.swift`. Desktop: `apps/desktop/problems.js`. Android: `ProblemLog.kt`, `Problems.kt` | Apple: both test suites passed. Desktop: written, with tests. Android: just begun; it had a name clash on `wait` |
| 4. Server: problems grouped by signature, readable stacks from source maps | `server/src/BillionaireKart.Server/Problems/`, one migration | Written |
| 5. Admin pages | `Pages/Admin/Problems.cshtml`, `Problem.cshtml` | Just begun, never looked at |
| 6. A command that prints the open problems, and one that fetches TestFlight feedback | | Not started |
| 7. Being told: a limit that can be set in the admin, and an exit code a scheduled check can use. No paid service | `Problems/ReleaseWatch.cs` | Partly |
| 8. Proof on real processes | `tools/tally-check.mjs` | Not finished |

## Next steps

1. Merge `main` in. It conflicts with `claude/one-person` (#498) in `KartDb.cs` and `Web/Tally.cs`. #498 has landed, so delete this branch's migration and make it again.
2. Make everything build: `dotnet test server`, the Apple, Android, and desktop unit tests, and `node tools/tally-check.mjs`.
3. Finish Android, then the admin pages. Follow the existing admin design, on a phone as well. The page answers, in this order: is anything broken now, how bad and for whom, what is it, and what was the player doing.
4. Part 6, then part 8: kill the page's process while a race is being built, throw errors, lose the context, cut the network, and see each arrive on a local server within a minute.
5. Find out why the restarted app sent no visit at all after the crash of 16 December.

## Rules for it

- The game never waits for this and never fails because of it. No writes in a race's frames.
- Nothing is sent when Share play statistics is off. Nothing a player typed, and no room codes, in a report.
- Do not edit the privacy page. State new data as facts in the pull request.
- Race code must not change (`race.txt`), and the App Store edition's check must pass.

## Continuation, December 16

- Synced main through #501 and recreated the EF migration after #498. The report view now counts the shared person ID and uses the visit’s current testing status. The EF build succeeded. Native tests and the local server checks are next.
- Moved disconnect detection outside the race fingerprint, honored a saved opt-out before reporting a bundled app’s prior launch, and delayed acknowledgment to the app until the server accepts the batch. Added tests for release mapping, erasure, and a real local browser losing its renderer during a build. The unit and process checks still need to run.
- Added per-record native recovery, trimmed untrusted error text, and stamped reports with the release that served the script. The first pass of the service suite passed (68), as did the Android and desktop unit suites and tally-check. Repeat the native and service checks after hardening the queues and adding data minimization. No privacy files changed.
- The earlier client waited up to ten seconds to send a new visit, delayed its disk write, and could wait indefinitely on a stuck prior request. A crash followed by another short run could leave no new visit. The preceding phone run had no recorder, so the individual cause cannot be recovered from that absence. The new client queues an explicit restart before the title’s first frame, bounds requests, and retains the native copy until a successful reply. The fake-clock check passed with a failed request and no browser storage.
- The combined Android and desktop suites passed, as did all 13 Mac tests, including the shared Apple problem queue. The store check found the expected race fingerprint `0e6d1272d19cb9`. The full service suite and process proof are running against the latest intake changes.
- Latest verification through `1bed836b`: the 69-test server suite passed before the final admin wording adjustments. The full store audit passed, including 26 simulated races. The desktop suite passed 78 cases and skipped the packaged game check without a local copy. The browser proof also validated the stamped bundle with the desktop manifest reader.
- `node tools/problem-check.mjs` exercised local Datacenter Dash online. The script exception, socket disconnect, and lost WebGL context reached the local server together in 459 ms. After killing the renderer while the pickups and karts were being built, the next launch reported that step in 464 ms, followed by a fresh visit. These are one run’s observations on a computer. They do not prove the original device’s memory issue is gone.
- Reviewed the admin at 390, 820, and 1280 pixels with synthetic people. Found and corrected a Razor rendering bug in the navigation and improved screen and QR labels. Both alert states, scrolling to the last table column on a phone, fixed/reopened status, a changed alert threshold after reload, the loopback command and its status, and a clean console passed on the second run. See [the guide](../problems.md) for details.
- No privacy or store answers changed. Data added includes the last steps and their relative times, load stage, track, whether play was online, available memory and graphics counts, error classes and script locations, and platform failure and exit diagnostics. The existing play statistics switch covers these reports. No reports or admin pictures are included here.
- Follow-up on the server’s input handling. The old property filter left error strings and unrecognized step details intact. The server now rebuilds those facts from known step types, menu names, race IDs, numeric counters, and error classes and game frames. The tests cover stale clients sending arbitrary text, URLs, nested values, and misleading native exception text. The service account’s existing writable directory already includes the map archive.
