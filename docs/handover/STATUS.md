# Status, 16 December 2026, 4:40 PM Pacific

Trust GitHub and the live site over this page.

**Everything that was reviewed is merged and live.** No pull request is waiting. The live site has, at least, `41e74ee6`: #498 (analytics), #499 with #495 (rooms that stay open, names, Apple Park online, track picks), and #500 (loading a race takes far less memory). TestFlight builds 1465, 1550, and 1580 can still go online.

**GitHub runs only a few minutes of checks now** (Roger's rule): the race simulation, the server tests, and one start of the site. Everything slower runs locally with `npm test`. Do not put it back.

## Do first

1. Done: the full `platform-check` ran on the live version (506 passes). It found one real fault, the title music starting late in the apps, fixed in the pull request "Apps: the music comes with the title again", which is merged. Still worth a run: the rest of `npm test`, above all `version-check`, `home-check`, `sw-check`, and `net-check`.
2. **TestFlight** for iPhone, iPad, and Mac from the live commit: `node apps/apple/scripts/testflight.mjs`. Commit the line it adds to `apps/store-versions.json`.
3. Ask Roger to race on **Datacenter Dash online on his iPhone**. Only that shows whether the crash is gone.

**Next to build:** `claude/problem-reports`. **After 1.0.0:** the `claude/pf-*` branches ([native-overview.md](native-overview.md)).
