# Apple 1.0.0 · #439

## Results and achievements

The apps share one playable link after the result card uploads. With no connection, a failed upload, or a wait of more than three seconds, the share sheet offers the picture on its own. A later tap can send the link. Save picture is still a separate action. The browser keeps its immediate share action. No change to race rules, the server, or the online protocol.

![Previous iPhone share sheet](../../screenshots/share-result/iphone-before.png)
![One link on iPhone](../../screenshots/share-result/iphone-after.png)
![One link on iPad](../../screenshots/share-result/ipad-after.png)

Game Center reports every new achievement. Only the first unlock for a race can show a banner, including unlocks on the results screens. Sync on the menus is silent. The Apple suites passed 99 iOS and 60 Mac tests. A simulated first win with seven unlocks gave one banner request. Check a real account separately. The platform checks cover a share cancellation, a failed upload and retry, an offline poster, a separate save, and a room invitation.

## Before review

1. Confirm the physical iPhone can finish Datacenter Dash online and race again. Check drift smoke, other audio, and a return to the room. A completed offline race does not cover the earlier online failure. Check for one item in the share sheet without sending it to anyone.
2. Run `node apps/apple/scripts/check-release.mjs --latest` from the latest main checkout. Confirm both drafts select their newest valid builds and match the registry. Check for pending uploads in TestFlight. Both 1.0.0 versions release automatically after approval. Preserve the [platform-specific listing and reviewer notes](../../apps/apple/AppStore/listing.md) and the website Marketing URL. Check the live drafts for newer edits before changing any field.
3. The owner submits the two drafts separately. The iOS draft includes 32 achievements, 13 leaderboards, 13 challenges, and two activities. The Mac draft includes its app version. Both are unsent. See [Game Center](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-game-center-components) and [platform submissions](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/overview-of-submitting-for-review/).
4. Keep both selected builds registered in apps/store-versions.json through review and release. Verify the served race files and the versions accepted by the online server.

## Memory between races

The physical check on 1972 passed for two online Datacenter Dash races and a third race. A WebKit warning during the rematch still warrants more headroom. Repeat the measurement with the candidate build. Do not copy phone logs into this repository.

Local reproduction on Datacenter Dash found that the renderer's previous draw list still pointed to the removed track. The last camera's tag plan also held the karts, and through them the entire race. With empty views the renderer now drops its draw lists. The tag plan uses the numeric ID of each sprite instead of a reference to the kart. The transition keeps only a boolean for its wait.

In a local phone-sized Chrome run with forced garbage collection between teardown and the next build, all 520 nodes of the finished race became collectible, along with 78,293,532 bytes of geometry buffers. This measures old geometry in that test. It does not predict the change to peak memory on a phone. The platform suite now checks that a rendered race leaves no draw items before a new race can replace them.

[Before clearing the tag references](../../screenshots/pr-rematch/before.jpg) · [After](../../screenshots/pr-rematch/after.jpg)
