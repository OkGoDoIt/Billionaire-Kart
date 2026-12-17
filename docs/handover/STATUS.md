# Status, 16 December 2026, 4:27 PM Pacific

Trust GitHub and the live site over this page.

**Live:** `32eb8f78` (everything up to #498). `/healthz` accepts the TestFlight builds 1465, 1550, and 1580.

**Open, reviewed, and waiting only for GitHub's checks. Merge in this order:**

1. **#499** `claude/bug-fixes-1` at `3fc4a5d6`: rooms that stay open, names, Apple Park online, track picks. Only `app-bridge` is left. It contains #495, which closes with it.
2. **#500** `claude/race-memory`: loading a race takes far less memory. It contains #499. Wait for `app-bridge`.

If both are green at the same moment, merging #500 alone lands all three with one deploy. Both restart nothing by themselves except that #499 changes `server/`: look at `rooms` in `/healthz` first.

**Then:** TestFlight builds for iPhone, iPad, and Mac from the live commit (`node apps/apple/scripts/testflight.mjs`), commit the line it adds to `apps/store-versions.json`, and ask Roger to race on Datacenter Dash online with a friend.

**Next to build:** `claude/problem-reports`. **After 1.0.0:** the `claude/pf-*` branches ([native-overview.md](native-overview.md)).

**To clean up after those merges:** the branches and worktrees of #499 and #500, and the branches `claude/version-one`, `version-one-more`, `room-name`, `release-fixes`, `race-start-crash`, `one-person`, and `keep-testflight-1580`, which are all contained in them or in `main`.
