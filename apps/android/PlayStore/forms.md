# Answers for Play Console's forms

Prepared December 24, 2026 from Google's help pages and this app. The text and pictures are in [listing.md](listing.md).
Nobody has seen the forms themselves yet: where the screen asks something else, the screen wins. The owner checks and submits every answer.

## App content

| Declaration | Answer |
|---|---|
| Privacy policy | https://billionaire-kart.okgodoit.com/privacy/ (also in the app: Options, Privacy policy) |
| Ads | No |
| Sign-in details | Everything is available without signing in |
| Government app | No |
| Financial features | None |
| Health features | None |
| Advertising ID | Not used. The app does not ask for the `AD_ID` permission. |
| News app | No |
| Target audience | 13–15, 16–17, and 18 and over. An age group under 13 brings in the Families policy. |
| Foreground service | Only `shortService` (`RoomService`): a friends' room stays open for a few minutes while its player sends the invitation. It may need no form. If a video is asked for, show: open a friends' room, tap Invite, choose a messaging app, and come back to the room. |

## Data safety

Collected: yes. Encrypted in transit: yes. Players can ask for deletion: yes (Options, My online data, Delete my data, or by email).
Shared with third parties: no. The companies that host the server work for us, which Google does not count as sharing.
There are no accounts to create: the server makes an anonymous player, so no account deletion address is needed.

| Google's type | What it is | Purposes | Optional |
|---|---|---|---|
| Approximate location | The city of the network address, kept with the statistics | Analytics | No |
| Name | A nickname typed in a friends' room. Google counts nicknames as names. | App functionality | Yes |
| Device or other IDs | The random ids of the online player and the statistics | App functionality, Analytics | No |
| App interactions | Play statistics | Analytics | No |
| Other actions | Races, results, and rating | App functionality, Analytics | No |
| Other user-generated content | The picture of a result the player shares | App functionality | Yes |
| Crash logs | Errors and crashes | App functionality, Analytics | No |
| Diagnostics | Speed, device model, Android version, memory, screen, connection, and heat. Google's code scanner also sends Google its own usage and performance figures: compare [its disclosure](https://developers.google.com/ml-kit/android-data-disclosure). | App functionality, Analytics | No |

Not collected: camera pictures and motion readings stay on the device.

## Content rating

Category: Game. Contact address: BillionaireKart@betechie.com.

| Subject | Answer |
|---|---|
| Violence | Mild cartoon violence: karts spin, shrink, and tumble. No blood, and nobody is hurt. |
| Language | Mild |
| Sex, drugs, gambling, fear | None. Item boxes are part of the race and cost nothing. |
| Players interact online | Yes. No chat. Public names come from our list; nicknames show only in friends' rooms. |
| Shares precise location with others | No |
| Purchases | None |

Google's user-generated content policy also covers nicknames others can see. Check what it asks of friends' rooms before submitting.

## Android TV

Upload the TV pictures first. Then Test and release, Advanced settings, Form factors, Add Android TV. TV has a review of its own.

## Signing

Choose before the first open test or production release. It cannot be changed afterwards.

| Choice | Good | Bad |
|---|---|---|
| Google makes the key (default) | Nothing to export; losing our key cannot hurt the Play version | A phone with the website's version has to remove it, and its save, before installing Play's |
| Our website key | The two versions replace each other and keep the save | The key has to be exported and given to Google |

Either way the upload key is a separate one, and it can be reset. The fingerprints are under Protected with Play, Play Store protection,
Manage Play app signing. Google's newer signing can show several: all of them go into the site's link file.
`apps/android/signing.json` takes one per version today, so check `apps/android/scripts/assetlinks.mjs` then.

## Pictures made with AI

Play Console asks for each picture whether AI made it. The owner answers that for the icon, the feature graphic, and the TV banner, which use
the app icon's art. The eight pictures are taken in the game.
