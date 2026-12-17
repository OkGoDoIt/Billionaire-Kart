# Diagnosing a TestFlight build

Use the same local App Store Connect configuration as the uploader. This command makes read-only requests to Apple. It never contacts the race server.

```sh
node apps/apple/scripts/feedback.mjs
node apps/apple/scripts/feedback.mjs --build 1550
node apps/apple/scripts/feedback.mjs --build 1550 --json
```

The first command lists crash and screenshot submissions, newest first. The build number narrows the list and adds Apple's usage totals, separated by platform. Check the reporting period and session count before interpreting a zero. If Apple cannot supply the build or authentication fails, the command exits with status 2.

Add `--comments` only in a private terminal. Tester comments can contain personal information. Keep them out of source control, issues, and build logs. The command requests no tester identities, screenshot files, or raw crash logs. Use the corresponding entry in TestFlight for a picture or to open the crash in Xcode.

## What the numbers mean

- [TestFlight build metrics](https://developer.apple.com/help/app-store-connect/test-a-beta-version/view-build-status-and-metrics/) count crashes separately from feedback. A [crash submission](https://developer.apple.com/documentation/appstoreconnectapi/beta-feedback-crash-submissions) can have a comment and a crash log. A submission is not required for a game failure.
- Apple's [build metrics](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-builds-_id_-perfpowermetrics) can supply aggregate memory, hangs, and terminations for iOS. [Hang signatures](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-builds-_id_-diagnosticsignatures) group related backtraces. Apple [requires enough usage](https://developer.apple.com/documentation/appstoreconnectapi/retrieve-power-and-performance-metrics-and-log-insights) to publish these reports. Missing results appear as unavailable.
- Use Xcode Organizer for symbolicated crash investigation and source navigation. The API can return diagnostic data, but neither a feedback count nor an aggregate reveals the memory peak at the instant the game page disappeared. WebKit can end its content process while the app survives. Compare the game's own previous-run report and the steps leading up to the loss.
