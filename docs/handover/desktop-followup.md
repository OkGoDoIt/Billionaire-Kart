# Desktop follow-up, December 16, 2026

## Steam Cloud on waking

The game now checks the current Steam player's records and time-trial ghosts when the computer wakes or Steam signals a sync. A write already in flight cannot replace newly downloaded records. The game combines them using the same rules as at launch, including when the local records are better. Replays keep the faster run. Settings, names, and online identities stay on this computer.

All 25 save and Steam unit tests passed with stand-ins, as did the local cloud platform check, including a weaker copy, a faster run, and 200 three-device trials. Real Steam sync needs the owner's account and SDK. Use the two Auto-Cloud patterns in [Steam](../native/steam.md), then [Valve's Dynamic Cloud Sync test](https://partner.steamgames.com/doc/features/cloud#dynamic_cloud_sync) with two machines. Beat different records on both and a ghost on one. After the Deck wakes, check both sets of records and the faster replay.
