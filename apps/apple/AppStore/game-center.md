# Game Center: activities and challenges in App Store Connect

Two activities and thirteen challenges, for iOS and macOS 26 and later. Their words, ids, and links are in
[editions/store/gameCenterResources.json](../../../editions/store/gameCenterResources.json), written by `scripts/gamekit.mjs`. **An id can
never change once it is there.** App Store Connect already has the 32 achievements, 13 leaderboards, two activities, and
13 challenges. Reuse their ids.

## Ten achievements are behind the game until 1.0.0 is through App Review

On December 22, 2026, ten achievements got stricter rules, and 14 of the 32 got other points. App Store Connect still has the old
words and points, on purpose. All 32 are part of the iOS submission of 1.0.0, build 2363, which has been waiting for review since
December 19. That build has the old rules, so the old descriptions are right for it, and nothing in that submission may change.

| Achievement | App Store Connect says | The game asks for |
|---|---|---|
| Valued at a Billion | Win the Unicorn Cup | at 100cc or faster |
| Offshore Account | Win the Offshore Cup | at 150cc or faster |
| Flawless Quarter | Win every race of a cup | at 150cc or faster |
| Previous Record Holder: You | Beat your own ghost in Time Trial | on five tracks |
| Liftoff | Nail a perfect rocket start | and win the race |
| Hockey Stick | Hold a drift until the sparks turn purple | three times in one race |
| Too Big to Fail | Flatten a rival with a Government Bailout | three rivals with one |
| Hypergrowth | Make seven overtakes in one race | twenty, and win it |
| Cloud Native | Spend ten seconds in the air in one race | thirty |
| Going Public | Finish an online race | win one |

TestFlight builds from 3140 on have the new rules, and their notes say that Game Center is behind. The full configuration from
before is kept outside the repository. Once the review of 1.0.0 is over:

1. Run `node apps/apple/scripts/achievement-texts.mjs`. It lists every difference and changes nothing.
2. Give each achievement on that list a new version in App Store Connect. An approved one cannot be edited in place.
3. Run it with `--write`. It refuses, before it changes anything, unless every one of them has a version that is still being
   prepared. This step has not been tried against Apple yet: check the result by running it once more without `--write`.
4. Submit the new achievement versions together with the first App Store version that has the new rules (3140 or later), never
   with one that has the old ones.

## Mac App Review flagged com.apple.security.network.server

On December 20, 2026, Apple’s automated review flagged the incoming connections entitlement in macOS 1.0.0 build 2363 (`3fbe6353`) because it couldn’t find matching functionality. Apple offered two options. Remove an unused entitlement, or explain its use **both** in a reply and in App Review Information. The draft below is for the second option. Apple’s acceptance of this explanation hasn’t been confirmed.

**Why keep it for build 2363?** Under “Enable Game Center,” [Apple’s GameKit guide](https://developer.apple.com/documentation/gamekit/initializing-and-configuring-game-center) directs Mac targets to enable both incoming and outgoing connections. [Apple’s sandbox documentation](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.network.server) maps Incoming Connections to this key. The installed, signed Mac build had Game Center and both network permissions enabled. It linked GameKit and contained the authentication, achievement, leaderboard, and invitation handlers in [Services.swift](../Shared/Services.swift) and [GameParty.swift](../Shared/GameParty.swift).

The race and phone controller connections use outgoing WebSockets. Don’t claim the Mac hosts a server or that we tested GameKit with the entitlement removed. The [iOS target](../iOS/BillionaireKart.entitlements) didn’t request this permission. For a different rejection, check the exact key, platform, and reviewer message first.

### If it comes up again

1. Recheck the [Mac entitlements](../Mac/BillionaireKart.entitlements), the signed build, Game Center in App Store Connect, and the [Player menu](../Shared/GameCommand.swift). Confirm the guidance above still applies.
2. Preserve the live Mac notes. Add the two explanatory paragraphs below to **App Review Information → Notes**. Use the full draft in **Reply to App Review** after the notes are saved. Get Roger’s approval before sending or resubmitting.
3. If this is the only issue, [reply before starting another review](https://developer.apple.com/help/app-review/after-submitting-for-review/review-status/). If Apple still objects, ask which sandbox configuration they recommend for these GameKit features before changing the build.

```text
Hello App Review,

Billionaire Kart enables com.apple.security.network.server for Game Center on macOS. Under “Enable Game Center,” Apple’s GameKit guide instructs Mac targets to enable both Incoming Connections and Outgoing Connections in App Sandbox.
https://developer.apple.com/documentation/gamekit/initializing-and-configuring-game-center

The game uses GameKit to authenticate the local player, report achievements, and submit Time Trial scores. On macOS 26 and later, it also handles Game Center invitations and challenges. To verify this on one Mac, sign in to Game Center, launch Billionaire Kart, and choose Player > Achievements or Player > Leaderboards from the Mac menu bar. No race or second device is needed.

I’ve added this explanation to the macOS App Review Information notes. Could you please continue reviewing the current build? If you recommend a different sandbox configuration for these GameKit features, please let me know.

Thank you,
Roger
```

## The pictures

```sh
node tools/with-slot.mjs node apps/apple/scripts/activity-art.mjs --sheet
```

One picture for each id, in `apps/apple/AppStore/game-center/<id>.jpg` (not in git), 3840 by 2160, with no transparency, from the App Store edition.
[game-center-sheet.jpg](game-center-sheet.jpg) shows them all. The white frame is the part that always shows.

## What to send

The [App Store Connect API](https://developer.apple.com/documentation/appstoreconnectapi/) uses the following relationships. Check the app’s existing components before adding anything. Get `detail` from `GET /v1/apps/{app}/gameCenterDetail`. The table uses versioned leaderboards. Only for older resources, use the corresponding v1 leaderboard endpoint and relationships.

| # | Call | For each | Attributes | Relationship |
|---|---|---|---|---|
| 1 | `PATCH /v2/gameCenterLeaderboards/{id}` | 13 leaderboards | `activityProperties`, from `leaderboards` in the file | |
| 2 | `POST /v1/gameCenterActivities` | 2 in `gameActivities` | all of them but `archived` | `gameCenterDetail` |
| 3 | `POST /v1/gameCenterActivityVersions` | 2 | `fallbackUrl`, from `gameActivityFallbackURLs` | `activity` |
| 4 | `POST /v1/gameCenterActivityLocalizations` | 2 | `locale`, `name`, `description`, from `gameActivityLocalizations` | `version` |
| 5 | `POST /v1/gameCenterActivityImages`, then the upload it answers with, then `PATCH` with `uploaded: true` | 2 | `fileName`, `fileSize` | `version` |
| 6 | `POST /v1/gameCenterActivities/{trial}/relationships/leaderboardsV2` (or `/leaderboards` for boards with no version) | the Time Trial activity | the ids of all 13 leaderboards | |
| 7 | `POST /v1/gameCenterChallenges` | 13 in `challenges` | all of them but `archived` | `gameCenterDetail`, and `leaderboardV2` from `challengeLeaderboardRelationships` |
| 8 | `PATCH /v1/gameCenterChallenges/{id}/relationships/leaderboardV2` | Each missing link | `{"data":{"type":"gameCenterLeaderboards","id":"<board id>"}}` | Use the matching board’s App Store Connect id |
| 9 | `POST /v1/gameCenterChallengeVersions` | 13 | none | `challenge` |
| 10 | `POST /v1/gameCenterChallengeLocalizations` | 13 | `locale`, `name`, `description`, from `challengeLocalizations` | `version` |
| 11 | `POST /v1/gameCenterChallengeImages`, the upload, and `PATCH` | 13 | `fileName`, `fileSize` | `version` |

- Read back both `gameCenterChallenges?include=leaderboardV2` and `gameCenterLeaderboardsV2?include=challenge,activity` on the game detail. On December 17, 2026, Apple accepted the create requests but left all 13 challenge links empty. The separate PATCH in step 8 set each link. Check that every challenge and board point to each other and all boards point to Time Trial.
- [Include the first Game Center components with the app version](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-game-center-components/). In the same draft, use `POST /v1/reviewSubmissionItems` for each missing **version** with the `reviewSubmission` relationship and one of `gameCenterAchievementVersion`, `gameCenterLeaderboardVersion`, `gameCenterActivityVersion`, or `gameCenterChallengeVersion`. Apple’s OpenAPI 4.6.1 marks the older Game Center release endpoints deprecated. Preparing a draft and submitting it to App Review are separate steps.
- The [challenge guide](https://developer.apple.com/documentation/appstoreconnectapi/configuring-game-center-challenges) shows `allowedDurations` in an older sample. Omit it for OpenAPI 4.6.1. The supported attributes are `referenceName`, `vendorIdentifier`, `challengeType`, and `repeatable`. For classic boards the [player picks the duration](https://developer.apple.com/documentation/gamekit/choosing-a-leaderboard-for-your-challenges).
- Check that each leaderboard says **Best Score** (`submissionType: BEST_SCORE`). The app sends every valid signed-in 150cc finish, so "Most Recent Score" would put a
  slow run in place of a good one.

**In App Store Connect**, open Game Center for the app. Configure **Race with Friends** for 2 to 8 synchronous players with party codes enabled. **Time Trial** has no party code. Both use the game’s `/play` fallback URL and each has its own text and image. Link only Time Trial to all 13 boards. Set each board’s activity property `board` to its own vendor identifier. Give each board a repeatable challenge with its own text and image.

## Trying it with two real accounts

Check [multiplayer compatibility](https://developer.apple.com/help/app-store-connect/configure-game-center/add-multiplayer-compatibility/) for both platforms. Each 1.0.0 Game Center app version lists both iOS and macOS. A single entry can be the version itself. Check the platform ids and confirm the two installed builds carry the same race hash before testing invitations.

Needed: two iPhones or iPads (or one and a Mac) with system 26 or later, two Apple Accounts that are **friends in Game Center**, and a build from
TestFlight, so that both sign in to the same Game Center. Check the room activity before testing invitations. Check the trial activity, board links, and challenge versions before testing challenges. The steps below call the devices A and B.

**A room**
1. A: choose **Quick Race**, then **Add players**. Check that A’s row uses the in-game handle or a name A chose in the game. The Game Center nickname must never appear automatically.
2. A: **Invite friends**. Apple's sheet comes up over the room, with Race with Friends and its picture. Choose B.
3. B: with the game **closed** (swiped away), tap the notification. The game opens A’s room without asking for a code. Check that B’s kart is on B’s screen.
4. B: leave the room, and stay on the main menu. A: invite again. B: tap. The game goes to the room at once.
5. B: start a Quick Race. A: invite again. B: tap. The race is not thrown away, and the room opens after it.
6. A: lock the phone for a minute, and come back. The room is still there, and Invite friends still works.
7. Race once, so that both see the results.

**From the Games app**
1. A: Games app, Billionaire Kart, Race with Friends, invite B, start. A lands in a new room.
2. B: tap the invitation with the game closed. B must be in the **same** room as A.

**A challenge**
1. A: Time Trial at 150cc on Davos Circuit, to the end. **Leaderboard** opens that track's board among friends, with the new time.
2. A: **Challenge friends**. Apple's screen names Davos Circuit. Choose B and one day.
3. B: with the game closed, tap the notification. The game opens the racer choice for Davos Circuit at 150cc.
4. B: finish slower than A, then faster. Both tries show in the challenge, and the board keeps the faster one.
5. Records, Time Trial: the button of another track opens that track's board.

**The corner**
1. Game Center's button is on the title and the main menu only. It covers no button of the game, upright and sideways.
2. In a race, in a room, and on the results it is gone.

**Signed-out finishes.** Use [the simulated account test](../Tests/ServicesTests.swift) `testOnlyCurrentAttemptsReachGameCenterEvenBeforeChallengesLoad` without changing anyone’s account. A signed-out time stays local. Signing in later must never submit that attempt. The next valid finish counts as soon as GameKit authenticates the player, even while achievements are loading.

If tapping an invitation with the game closed only opens the title, read the log for `services: Game Center opens`
(Console, subsystem `com.okgodoit.billionairekart`). If the line is missing, Apple never handed the invitation over.
