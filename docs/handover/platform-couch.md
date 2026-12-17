# Shared-screen races and phone controllers

**Pair a phone as a controller** on the main menu gives one driver the menus and their kart. The phone can also join a shared race from the player count screen. **Play by touch** gives the driver holding the screen a place of their own. **Join with a phone** during a race reserves the newcomer a place in the next one. In a cup they take over a CPU rival and its points.

**Continue cup** keeps the grid and standings for a week. An interrupted race restarts from the grid. A race the players finished counts toward the standings. Missing drivers can reclaim their seats or let the CPU drive. A separate, short-lived room code lets an online player return while the server still holds their place.

The controller works both as a dedicated page under `/pad/` and over the game in an app. The overlay waits for the player to leave an online room. It pauses a local race and restores the previous menu and controls on return. The dedicated page loads its own edition's art and respects the app's saved reporting preference. The controller name is the one the player can edit in friends' rooms.

## Local verification on December 16

- `node tools/platform-check.mjs --only couch` passed. It covered cup recovery, controller overlays, keyboard and controller labels, duplicate gamepads, sharing, and the 9-pixel minimum for capital letters at Steam Deck resolution.
- Two players used mouse, keyboard, and touch in isolated browser profiles. Checked phone, landscape phone, tablet, and desktop layouts, switched orientation, changed a name, removed and restored the touch seat, and continued a cup with one player missing. The console stayed clear.
- [Screenshots](../../screenshots/pr-platform-couch) compare the menus, controller, and join screens before and after. The resume images show returning players. The wide-name phone image uses 16 wide letters.
- `node tools/pad-check.mjs --quick --no-looks` passed against a disposable PostgreSQL database. It exercised four phones, disconnects, a server restart, in-app and standalone pairing, and mid-race arrivals. A separate controller-page check used a local app bridge to verify that the latest name won and an opt-out prevented reports.

No real device, camera, Bluetooth, or hardware rumble was exercised here.
