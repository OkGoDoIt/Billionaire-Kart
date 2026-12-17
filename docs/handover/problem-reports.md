# Crash and problem reports

The original handover on the handover branch describes the incomplete state at abcce199. The implementation now follows #498 and includes a new migration. The reports change by itself kept the previous race version. The shared screens and driver labels in the same release change it.

## Operating the feature

- See [the guide](../problems.md) for the admin pages, the loopback summary command, alert thresholds, erasure, retention, and synthetic local verification. The public health response contains only a summary status.
- The native queues hold reports until acknowledged and honor the statistics switch. The controller in a bundled app reads the same saved choice as the game.
- See [TestFlight feedback](../native/testflight-feedback.md) for the Apple read-only command. Keep tester details private. A missing report is inconclusive.
- Keep the local crash proof separate from physical iPhone verification. Only the latter settles whether the original out-of-memory failure is gone.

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
