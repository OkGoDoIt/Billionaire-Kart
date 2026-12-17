# Analytics

Finished on 16 December 2026 with #498, `claude/one-person`. Start with `docs/analytics.md`.

## How it is built

- **Sending:** `src/core/tally.js` and `links.js`, received by `server/src/BillionaireKart.Server/Web/Tally.cs`.
- **Figures:** `Analytics/`. **Pages:** `Pages/Admin/`. **Who was in which room:** `Rooms/RoomLog.cs`.
- **New in #498:** `SamePerson.cs` joins what is certain, `Likeness.cs` only suggests, and `Testing.cs` leaves out our own testing. The admin can overrule all three.
- **Undoing it:** visitor ids never change, so a join can be taken back, and the migration can be rolled back (rehearsed). That loses what the admin combined by hand, and keeps the testing marks.

- **Testing** (`Analytics/Testing.cs`) marks a visit `automated`: driven and headless browsers, simulators, development builds, the browser pane where the game is built, and apps on GitHub's machines. One marked visit marks all of that browser's visits. The admin can mark or unmark anyone, and the foot of People lists what was left out.
- **Also:** link codes in `src/core/links.js`, races in `src/game/race-tally.js`, deletion in `Web/Erase.cs`. Count people by `person_id`.

## #498 is live since 4:17 PM Pacific on 16 December. Check

1. The server restarted and `/healthz` answers.
2. Analytics, People: the list is shorter, and "Left out as testing" holds nobody real.
3. Combining two entries and "Not them" both work.
4. The Network pages with real data. So far it is only known that they answer and ask for sign-in.

## Not done

- The iCloud id from the Apple apps (built on `claude/pf-apple-system`). After "Delete my data", the app must make a new id and not take the old one back from another device. `tally.js` merges device fields, so an id that is gone must be dropped there.
- A label for people who came by a Game Center invitation (`how: 'gamecenter'`, `JoinedHow` in `Pages/Admin/Analytics.Network.cs`). Without it they show as "Not recorded".
- Adding the game to the Home Screen on a real iPhone, and whether it joins the browser it came from.

## Roger's wishes

Easy to scan, and good on a phone. Nobody joined wrongly. No test traffic in the figures. His own names for people. The public privacy page stays as it is.

**Pictures of these pages show invented people only:** names, places, providers, devices, and times. The repository is public, and pictures made from the live list had to be taken down.

## Working on it

1. **Run it.** Make an empty Postgres database and start `server/src/BillionaireKart.Server` with `ConnectionStrings__Kart`, `Kart__AdminToken` (any value of your own), and `ASPNETCORE_ENVIRONMENT=Development`. It migrates itself. `Kart__CityDirectory` set to a folder makes it fetch the city and provider files (about 135 MB); without it visits have no city.
2. **Sample people.** A real list is too short to judge these pages by. The scripts that invent about 700 people, nine groups of friends, their rooms, links, and typed names are in `.claude/handover/analytics-scripts/` on Roger's Mac, with a README. They are not in the repository.
3. **Tests.** `node tools/with-slot.mjs dotnet test server` (61 tests, about a minute) and `node tools/tally-check.mjs` (seconds). `SamePersonTests.cs`, `NetworkTests.cs`, and `AnalyticsTests.cs` hold the behavior. Tests share one database and a limit on admin sign-ins, so share a signed-in client.
4. **Look.** Every page at 390, 820, and 1280 wide, light and dark. Then the real game in two browsers: one shares a room link, the other opens it, and the admin should say who brought whom.

## Numbers that are guesses, to tune against real players

| What | Where | Now |
|---|---|---|
| Closeness of two people, 0 to 100 | `Tie.Parts` and `Tie.Closeness`, `Analytics/Network.cs` | 4 a day together, 0.35 a race, 1.5 an hour, 6 a time on one screen, 5 for bringing them, 2 a link; halves every 90 days |
| Who spreads the game | `Node.Pull`, same file | 5 a person brought, 4 more if they came back, 2 for each one through those, 1 a friend, 0.5 a link opened |
| Word of mouth, a guess | `Network.Guess` | Same city and home provider, at most 4 people there, within 2 days |
| Maybe the same person | `Likeness.Compare` | Shown from 5 points, "Likely" from 6, "Very likely" from 8; a place with over 25 people says nothing |

## Traps

- **`track` is two things.** Many game files have a local `track`, the race track, which hides the function that records. That crashed the results screen once, and only `tools/platform-check.mjs` caught it. Run that check locally after changing a screen.
- **Screens lie.** Safari can report a made-up 414 by 896 screen; `Devices.Screen` reads the page's width instead. A phone on mobile data can be placed in another state, so `Roams` keeps that from counting against a match.
- **A headless Chrome drops its user agent** in the last report as the page closes, and so marks its own visit as a test.
- **Visits that only read the front page** have `opened` false. They count as arriving and not as playing.
- **`analytics_people` is a view.** Name its columns one by one; `SELECT *` in it stops later migrations from dropping a column.
- **Game Center ids must never join people**, hashed or not (App Review Guideline 4.5.3). Use our own id in iCloud.
- **The visitor id is a secret**: whoever has it can delete that visitor's data. Links carry separate codes.

## Decided, and why

- Only certain matches join by themselves. Two devices in one home are never suggested: that is as likely two people as one.
- No network address is stored, or a hash of one. Matching by address was left out for that reason.
- Names typed in friends' rooms are kept for the admin, at Roger's decision. The privacy page says the server forgets them, and he wants the page left as it is.

## Ideas nobody has asked for

A way to reach the people who spread the game most (there is no contact detail for anyone), "Who told you about the game?" in the game, logging previews of room links as is done for shared results (needs a change in nginx), and Google Play's install referrer to join a website visitor to the Android app.
