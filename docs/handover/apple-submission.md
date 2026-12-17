# Apple 1.0.0 · #439

## Results and achievements

The apps share one playable link after the result card uploads. With no connection, a failed upload, or a wait of more than three seconds, the share sheet offers the picture on its own. A later tap can send the link. Save picture is still a separate action. The browser keeps its immediate share action. No change to race rules, the server, or the online protocol.

![Previous iPhone share sheet](../../screenshots/share-result/iphone-before.png)
![One link on iPhone](../../screenshots/share-result/iphone-after.png)
![One link on iPad](../../screenshots/share-result/ipad-after.png)

Game Center reports every new achievement. Only the first unlock for a race can show a banner, including unlocks on the results screens. Sync on the menus is silent. The Apple suites passed 99 iOS and 60 Mac tests. A simulated first win with seven unlocks gave one banner request. Check a real account separately. The platform checks cover a share cancellation, a failed upload and retry, an offline poster, a separate save, and a room invitation.

## Before review

1. Confirm the physical iPhone can finish Datacenter Dash online and race again. Check drift smoke, other audio, and a return to the room. A completed offline race does not cover the earlier online failure. Check for one item in the share sheet without sending it to anyone.
2. The owner chooses the release candidate and approves the listing text and pictures. The iOS and Mac versions have separate build selectors. Keep manual release. All eight pictures for each device class matched the uploaded originals.
3. The owner handles Add for Review, submission, and release. Include the first 32 achievements and 13 leaderboards in the same submission as an app version. Submit the other platform separately. See [Game Center](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-game-center-components) and [platform submissions](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/overview-of-submitting-for-review/).
4. Register the selected appstore and macappstore builds in apps/store-versions.json before release. Verify the served race files and the versions accepted by the online server.
