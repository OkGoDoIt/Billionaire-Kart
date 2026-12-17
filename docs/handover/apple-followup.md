# Apple platform follow-up for #439

## Ready for the next TestFlight build

- Automatic graphics now responds to Low Power Mode and serious or critical heat on iPhone, iPad, and Mac. The app answers `device.now` and sends `device.power` locally with only the two values needed. The game restores its normal rendering when both conditions clear. Manual settings still win. This adds no diagnostics or statistics.
- A controller with a known, discharging battery at 15% or below gets `lowBattery: true` in `pads.changed`. The app checks connected controllers every 30 seconds and clears the flag when charging. No battery level leaves the device.
- iPad windows on iPadOS 26 and later keep Back below the window controls using UIKit’s corner inset.
- The Mac and iPad menus offer Continue Cup with a saved cup. Signed-in players on supported versions can add Game Center friends and open Play Together when the invitation is available.
- With touch vibration enabled, an iPhone prepares haptics before the countdown. Join a Room and Find a Race are Apple shortcuts. Control Center can resume a cup.

## Earlier work checked against the plans

The iPhone and iPad code already covers seats held for friends, cup and room recovery, score retries, sharing without a second wait, controller settings, and retrying a failed launch. The [Apple system work](platform-apple.md) covers music, invitations, iCloud, SharePlay, nearby rooms, shortcuts, link previews, and Live Activities. Phone controller links open in the app.

The App Store Mac app already has focus and occlusion handling, keyboard labels, Dock alerts, sharing, pasted codes, iCloud, Game Center, and a controller link through Handoff. It offers a first name when the player edits the field. The download has its own release and update work.

## Evidence

- `node tools/platform-check.mjs --only apple` passed against local iPhone, iPad, and Mac bridges. Each race drew about 60% of normal pixels without bloom under pressure and recovered without restarting. It also covered menu availability, resuming the correct race, and restarting with vibration off. `--only menubar` passed separately.
- All 59 Mac tests passed, including invoking the new shortcuts before and after the window opened. Verify Siri discovery on a signed install.
- Five iOS tests passed. On iPadOS 27.2, a UI test [resized Options](../../screenshots/pr-apple-followup/before-ipad-window.jpg) to 375 × 486, [cleared the controls](../../screenshots/pr-apple-followup/after-ipad-window.jpg), tapped Back, and returned to the main menu.

## Keep the existing features and check on real devices

Test sustained heat, controller batteries, haptics, personal music, iCloud, Handoff, Live Activities, and two-account SharePlay and Game Center. Check audio before changing the way music mixes during calls. Challenges still depend on configured boards.

## Still open

- A friend immediately ahead in Time Trial needs friends with scores to test against. Hinge clearance, continuous engine vibration, and steering an external display from the phone need hardware checks. Menu accessibility remains separate work.
- Rating prompts and the website banner need a store page. Screen Time behavior needs a product decision.
