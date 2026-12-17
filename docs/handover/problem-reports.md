# Crash and problem reports from every player (branch `claude/problem-reports`)

## Live in #505

The site and server reported 338bdd7e after deployment. The branch was merged and removed. See [the current implementation](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/problems.md) and [the new troubleshooting log](https://github.com/OkGoDoIt/Billionaire-Kart/blob/main/docs/handover/problem-reports.md). The migration follows #498. The local renderer crash, opt-out, erasure, alerting, source maps, admin, native queues, and restart checks passed. A report recovered the prior visit after a forced renderer loss. The December 16 phone crash predates the recorder and needs a fresh device test.

## Historical state before the takeover (16 December 2026, 3:50 PM Pacific)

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

## Original work list, since completed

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
