# Apple platform follow-up for #439

## Ready for the next TestFlight build

- Automatic graphics now responds to Low Power Mode and serious or critical heat on iPhone, iPad, and Mac. The app answers `device.now` and sends `device.power` locally with only the two values needed. The game restores its normal rendering when both conditions clear. Manual settings still win. This adds no diagnostics or statistics.
- A controller with a known, discharging battery at 15% or below gets `lowBattery: true` in `pads.changed`. The app checks connected controllers every 30 seconds and clears the flag when charging. No battery level leaves the device.
- iPad windows on iPadOS 26 and later keep Back below the window controls using UIKit’s corner inset.
- The Mac and iPad menus offer Continue Cup with a saved cup. Signed-in players on supported versions can add Game Center friends and open Play Together when the invitation is available.
- With touch vibration enabled, an iPhone prepares haptics before the countdown. Join a Room and Find a Race are Apple shortcuts. Control Center can resume a cup.

## Earlier work checked against the plans

The iPhone and iPad code already covers seats held for friends, cup and room recovery, sharing without a second wait, controller settings, and retrying a failed launch. [Game Center](platform-gamecenter.md) handles offline delivery of signed-in Time Trial scores. Signed-out finishes stay in local records. The [Apple system work](platform-apple.md) covers music, invitations, iCloud, SharePlay, nearby rooms, shortcuts, link previews, and Live Activities. Phone controller links open in the app.

The App Store Mac app already has focus and occlusion handling, keyboard labels, Dock alerts, sharing, pasted codes, iCloud, Game Center, and a controller link through Handoff. It offers a first name when the player edits the field. The download has its own release and update work.

## Evidence

- `node tools/platform-check.mjs --only apple` passed against local iPhone, iPad, and Mac bridges. Each race drew about 60% of normal pixels without bloom under pressure and recovered without restarting. It also covered menu availability, resuming the correct race, and restarting with vibration off. `--only menubar` passed separately.
- All 59 Mac tests passed, including invoking the new shortcuts before and after the window opened. Verify Siri discovery on a signed install.
- Five iOS tests passed. On iPadOS 27.2, a UI test [resized Options](../../screenshots/pr-apple-followup/before-ipad-window.jpg) to 375 × 486, [cleared the controls](../../screenshots/pr-apple-followup/after-ipad-window.jpg), tapped Back, and returned to the main menu.

## Apple checks on December 21, 2026

- **Hardware.** On an iPhone 17 with iOS 27.0.1 and TestFlight 2431 (`f507a4a6`), the sign-in banner cleared the portrait launch logo by about 18 points. Game Center opened with its achievements and all 13 boards, and the game was on the same screen after returning. The phone locked before we could verify a tap immediately after dismissal.
- **Simulator.** At `9cfed091`, 98 iOS tests and seven platform groups passed. A scripted first win saved seven unlocks. The Game Center stand-in received one banner request and six silent reports. All seven reloaded silently. A simulated 150cc Davos time of 1:49.23 reached the correct board as 10,923 hundredths. These checks did not measure Apple’s achievement banners, credits, or rankings.
- **Local services.** A simulated invitation and a room link both routed to BCDF without joining. The debug cloud store carried seven unlocks to an iPad simulator and a new record back to the iPhone simulator. Pause, Resume, and Play Here worked on a simulated external display. [Later TV work](../research/play-on-tv.md#verification) added handset driving in build 2450.

## Remaining device checks

- Use a fresh test player for a first win with multiple unlocks. Count the visible achievement banners and compare every earned ID with Game Center. Expect one banner. Dismiss the dashboard and immediately tap a menu item.
- With two authorized Game Center friends, finish 150cc trials on the same track, check the score and friend immediately ahead, and verify room entry from an invitation and return through SharePlay. See the [two-account checks](../../apps/apple/AppStore/game-center.md#trying-it-with-two-real-accounts).
- Use two test devices already on the same iCloud account to verify that different offline records reach both after reconnecting. On build 2450 or later, verify [handset and gamepad controls](../research/play-on-tv.md#what-still-needs-hardware) on a physical display, including disconnect recovery.

Test sustained heat, controller batteries, haptics, personal music, Handoff, and Live Activities. Check audio before changing the way music mixes during calls. Challenges still depend on configured boards.

## Still open

- Hinge clearance and continuous engine vibration need hardware checks. Menu accessibility remains separate work.
- Rating prompts and the website banner need a store page. Screen Time behavior needs a product decision.
