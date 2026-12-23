# The store job

A LaunchAgent on the Mac that signs the apps, `com.okgodoit.billionairekart.store-publisher`. It wakes every 15 minutes, looks at the live site and at App Store Connect, and does what is due. For each platform (iPhone and iPad, Mac) it starts when Apple puts the first version of that platform on sale. Until then it only reads.

| In this order | When | What |
|---|---|---|
| Live files | A version is on sale | Hands the versions on sale to [tools/live.mjs](../../tools/live.mjs) |
| TestFlight | The game or the app changed, it has been live for an hour, and the last build is a day old | Builds the live commit with `testflight.mjs`. Once Apple has worked through it, `testflight-public.mjs` gives it to the public group. Without a file of its own in `AppStore/TestFlight`, a build gets the general line, "Small fixes.", in every language |
| App Store | The switch is on, the first update was sent by the command, no version is on its way, and the last one was sent three days ago | Sends the newest build from TestFlight to App Review, to be released by Apple after approval. When only words, pictures, and sounds changed, it waits seven days, or sends nothing if those [go live](../../docs/native/live-updates.md) by themselves |

## Turning it on

```sh
ops/stores/enable.sh        # installs it, or refreshes it after run.sh changed
```

The App Store part has a switch of its own, off at first: `{ "appStore": true }` in `settings.json`. With it on, the first update after 1.0.0 still waits for one command. Look before you send:

```sh
cd ~/Library/Application\ Support/Billionaire\ Kart\ Store\ Publisher
./run.sh --look     # what it would do now, and why, with the words for players and for App Review. Changes nothing
./run.sh --first    # sends the first update of each platform that is on sale, or tries again at once after Apple refused it
```

`node ops/stores/tick.mjs` in a checkout takes the same two options, and runs that checkout's code.

To stop it: `launchctl bootout "gui/$(id -u)/com.okgodoit.billionairekart.store-publisher"`, and move the plist out of `~/Library/LaunchAgents` if it should stay off after the next login. Turning the switch off stops only the App Store part.

## The words for Apple

[apps/apple/AppStore/next.json](../../apps/apple/AppStore/next.json) has an entry for each new thing:

```json
[
  { "whatsNew": "The sentence for a version that only brings fixes." },
  { "since": "<commit>", "whatsNew": "What players read.", "review": "What it is and how App Review finds it." }
]
```

- `since` is the commit that brought it, or any commit of its pull request. The entry goes with the first version that has that commit, and never again.
- `whatsNew` can be left out when players need not hear of it. `review` cannot.
- `"review": false`, and no `whatsNew`, says that somebody looked and nothing of it shows in this app, such as a text for Android.
- `"only": "ios"` or `"only": "mac"` keeps an entry to one platform, for something the other does not have.
- A pull request that brings a sentence the game did not have needs an entry. Without one, no version is sent, and the owner is told which pull request it was.
- The words count as the live site has them, so an entry has to be deployed first.
- The review notes in App Store Connect are the owner's. The job adds the `review` lines below them, under "New in this version", and takes its own old ones away. Both together may be 4,000 bytes.
- An app that takes [live updates](../../docs/native/live-updates.md) is not sent before the owner's notes say so: "corrected" words and pictures for `CONTENT`, repairs of its JavaScript for `FIXES`, and then no longer "It does not download code". The notes of the version on sale can be edited in App Store Connect and go along to the next one. The public TestFlight group waits for the same in TestFlight, under Test Information.

An achievement whose rule changed goes along with the first version that has the new rule. Its points stay: Apple lets nobody change them once players have the achievement.

## When it cannot wait

A line `Store: now` in a commit message on `main` skips the waits. It may also take back a version that is still waiting for its review and send the new one in its place, which starts at the end of the queue. A version that is being reviewed is never touched. Use it for a game that does not start, lost progress, broken online play, or a wrong name.

The line stands by itself, without a quote mark or other words, and counts once it is on `main`, whoever wrote it. Look for it before you merge somebody else's pull request.

The opposite happens by itself. When the site went back to an older game, or a commit after the newest build says "This reverts commit …" or `Store: now`, that build is not sent, and the next one goes instead.

## When it needs the owner

It stops for that platform, and goes on with the other, at a rejection, a question, a state it does not know, a missing agreement, a draft it did not make, or a step that Apple refuses. It never answers App Review. While App Review has refused something or waits for an answer, no live files go to that platform either. What is the matter is in `needs-owner.json`, and once on the Mac's screen:

```json
[{ "at": "<time>", "platform": "iPhone and iPad", "what": "App Review has a question.", "nextStep": "Settle it in App Store Connect. …" }]
```

No file, or an empty list, means that nothing waits for the owner. An entry goes away with the first wake that no longer finds it. Something that only failed, such as a connection, is tried again at the next wake and gets an entry after a day.

A job that does not run cannot say so. Every wake writes `state.json`, so when that file is older than a day although the Mac was on, the end of `publish.log` has the reason.

After a lost answer, or a wake that was killed halfway, the next one reads what Apple has and goes on from there. It never sends a version twice.

## Its files

All in `~/Library/Application Support/Billionaire Kart Store Publisher/`:

| File | What |
|---|---|
| `run.sh`, `node.sh` | The only installed code. It checks out the commit that the site serves in `clone/` and runs `tick.mjs` from there, so a deploy also brings the job its next version |
| `settings.json` | The switch |
| `state.json` | What it is in the middle of, and which platforms had their first update. Without it, the first update needs the command again |
| `live.json` | What is live for each version, and which updates were withdrawn by hand. Without it, a withdrawal is forgotten |
| `needs-owner.json` | See above |
| `publish.log` | Every wake, with the reason for each answer, and what Apple said when it refused something |

The builds go on [the list of store builds](../../tools/store-list.mjs), a branch named `store-builds`. After its first line, set `STORE_BRANCH_EXISTS` there to `true`: from then on a deploy stops when the branch is gone.

`node --test ops/stores/stores.test.mjs` plays App Store Connect, with every state, a lost answer at every step, and the clock.
