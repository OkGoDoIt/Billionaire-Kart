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
