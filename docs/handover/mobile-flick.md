# Mobile item check

December 17, 2026 (UTC), based on `fe9adec7`. The two upward flicks in `tools/bot.mjs --mobile` follow several seconds of driving with no steering. A hit or rescue can be in progress. The game deliberately consumes no item at those times (`src/race/items.js`, `use`).

A temporary local trace caught the first flick reaching `use` with 3 ms left on the hit timer. The two touch moves were 62 ms apart, within the 260 ms window. Repeating both flicks during a rescue reproduced both failures.

The check now waits for the kart to recover, then verifies that each flick increases its item-use count by one. Both use the same held pedal. A newly collected or stolen item can change the slot independently. No driving rules, controls, or CI changes.

The same local trace after the change showed two uses in ordinary driving and two more after the kart completed its 2.1-second rescue. Both diagnostic runs deliberately stopped after the flicks. The full `node tools/bot.mjs --mobile` run belongs on the combined release.
