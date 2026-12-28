# Sharing a race

The result has two jobs. **Share** gives a friend a target they can race. **Highlights** lets the driver watch the story and take a video away. A player can send the challenge immediately, even if they never watch the reel.

## The card

Keep the place, portrait, speech bubble, and the game's headline. Use a photograph from this run when one is available. Give the headline and speech bubble a new joke together only when it fits both the driver and what happened. For example, when Zuck gains exactly two places in the final seconds, he gains two followers. “They used to be ahead.”

The first four pairs are Zuck's. They cover a beaten challenge, a win by less than 0.15 seconds, a two-place comeback, and a long trick in a time trial. Other drivers keep their existing lines. The closing card and the shared picture use the same selected words, even when the viewer switches formats.

- [Original picture](../screenshots/share-highlights/before.jpg) and [the same 53 ms win](../screenshots/share-highlights/after.jpg)
- [Dario in last place](../screenshots/share-highlights/ordinary.jpg) and [Zuck gaining two places](../screenshots/share-highlights/comeback.jpg)
- [A time trial](../screenshots/share-highlights/trial.jpg) and [a reply to a friend](../screenshots/share-highlights/reply.jpg)

Opening the link shows the target, track, and class. Keep the first tap while loading, even on a first visit. A strictly faster time in the same class earns **Send it back**. The new challenge uses that faster time.

## The cut

Keep up to three different, separated moments in race order, followed by the finish. Prefer taking the lead, recovering after a hit, landing a hit in view, or holding a pass. A boost or a clean trick can fill out the reel. Skip rescues and avoid replaying a finish alone.

For [a close finish](../screenshots/share-highlights/duel.jpg), frame the closest rival one place away within 0.30 seconds. The changing gap measures how long ago the leading kart passed the trailing kart’s current point on the track. Use the official times for the verdict at the stripe. Estimated times never decide a comparison.

## What stays on the device

Only a local, single-driver race keeps motion samples. The last four minutes of poses and ten seconds of track progress fit in about 2.35 MB for eight karts. The camera borrows the finished scene and releases it when the next scene starts. The replay reconstructs kart motion and effects. It omits pickups, projectiles, the time trial ghost, and animated scenery events from other moments in the race.

Opening Highlights starts playback and, where supported, records the replay canvas and its own engine and effects mix. No screen capture, microphone, music, or video upload. **Share video** passes one file to the system. Browsers without file sharing can offer a download. Playback still works without an encoder. The challenge service continues to receive the existing JPEG and result fields only when the player asks to share.

## Checking a change

Run `node tools/highlights-check.mjs` for the selection, pose, and timing cases. Run `node tools/bot.mjs` and `node tools/bot.mjs --mobile` for the transition from a race to results, replay, and picture sharing. Use `node tools/platform-check.mjs --only title` for invitation handling. Check both orientations, cancel a share, and start another race. The examples here are local simulations with the game's own racers on Mars Colony at 100cc and Silicon Valley Circuit.
