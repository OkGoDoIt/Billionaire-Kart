# Crash reports in Android and desktop apps

December 17, 2026 (UTC). This branch starts from `97e3e2dd` of the problem reports work. The platform code uses the existing `problems.taken` command and `/api/problem` endpoint.

- The fallback posts one report at a time. Only a successful response removes that ID. The next attempt uses the original ID, race phase, load step, track, online state, memory counts, build, and app version when known. Reports keep waiting through server errors and restarts. Turning off statistics clears them.
- Error details use the exception type and code locations. They omit exception text, local paths, process names, raw exit descriptions, and the visit and links from the trail. Android stores the final crash before the process ends and prevents an earlier queued write from replacing it.
- Local desktop checks passed with `node --test apps/desktop/test/problems.test.js`. The Android tests cover a queued write racing a crash, retry with the original build, sensitive text and path removal, and the opt-out. Run them with the parent branch's Android unit suite.
- No screen changes. Still to check on hardware is a renderer exit while loading a race, followed by a restart with and without a working game page. The same report should arrive once with the original track and load step.
