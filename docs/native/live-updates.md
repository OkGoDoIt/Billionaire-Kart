# Live updates for the App Store's app

An app from a store keeps the copy of the game that the store reviewed. Between two versions of the app, that copy can be
put right: corrected lines, pictures, and sounds, and small fixes to its scripts, for that very version and nothing else. The
app downloads them in the background and uses them at its next start. The apps from our own website take the whole live game
instead ([offline-updates.md](offline-updates.md)).

Everything here is off until a version of the app is built with the setting for it, and it reaches only versions that are on sale.

## What goes live where

| Setting in `apps/apple/project.yml` | What that version takes |
|---|---|
| `BK_GAME_UPDATES: NO` | Nothing. The updater is not in the app. The Mac App Store's app stays on this |
| `CONTENT` | Corrected lines, and pictures and sounds that it has already |
| `FIXES` | The same, and corrected copies of scripts and style sheets that it has already, at most 25 of them |

| A change | How it reaches people with an older version |
|---|---|
| A translation | By itself after the deploy, in every language that version has |
| English | When it is named in `editions/store/reworded.json` (below) |
| A picture or a sound | By itself, at the same name and the same size in pixels, once somebody has looked at it for the store's edition (`node tools/edition-check.mjs store --seen <file>`) |
| A small fix to a script or a style sheet | When it is marked (below) |
| A new track, racer, mode, screen, button, setting, or language | With the next version of the app |
| Driving, items, or anything else that changes a race | With the next version of the app |
| A page (`.html`), `vendor/`, `src/platform/`, `src/content/`, `pad/`, `offline-shell.js`, and in `src/core/` the files `save.js`, `tally.js`, `erase.js`, and `edition.js` | With the next version of the app |

An app's race version never changes this way, so its players stay together with everybody they could race before.

## Marking a fix

Put a line in the message of the commit that says what was broken:

```
Fire an item on the first flick (#439)

Live: a flick was lost when the thumb had rested on the pedal
```

- In the message of a pull request's **merge**, the line stands for all of its commits. Otherwise it stands for its own commit
  alone, so that commit has to be the whole fix.
- It is for repairs only. Whatever adds something, or changes how something works, belongs in a version of the app.
- Mark it only if the web part repairs it alone. Swift code in the same commit waits for the next version.
- If it touches a file that decides a race, such as a track with a wrong sign, answer `node tools/race-same.mjs --same` and
  commit `tools/race-same.json` **in the same commit** (or in the pull request, when the merge is marked). Without that answer it waits.

After the next deploy the publisher puts the marked commits, oldest first, onto the game as that version shipped it, one after
the other. A fix stays behind for the next version of the app when it

- does not fit there, because it repairs something newer or lies on top of a change that is not marked;
- uses a function or a name that came with such a change;
- brings a new file, or a line for players that the version does not know, so that its translation would be missing;
- touches one of the files above, changes the race version, or would be the 26th file;
- shows a word that the store's edition may not carry, does not build, or keeps the game from starting.

The rest goes on. Nobody has to do anything about one that stays behind: the next version of the app has it anyway.
`node tools/live.mjs --look` names each one with its reason.

## Correcting English

The English sentence is the key of its translations, and a new sentence may tell of a new rule. So a new wording goes to older
versions only when somebody has decided that it is just as true there:

```json
{ "Make seven overtakes in one race": "Overtake seven karts in one race" }
```

The left side is what the older version says, and the right side what the game says now. The other languages get today's
translation of it with no further work. After another change of the same sentence, add a second line from the second wording to
the third. The edition check stops on a line that the game does not say any more.

In any language, a corrected line stays behind when it brings a word the store's edition may not carry. That includes names in other
letters, such as Arabic or Chinese, as the website's own translations write them. A short name can also be a piece of an ordinary
word. Such a line waits for the next version of the app.

`i18n/live.json` is where the corrected lines arrive in the app. In the repository it is always `{}`.

## Taking something back

- **One fix, picture, or line:** revert it on main and deploy (`git revert <commit>`, or Revert on the pull request). A fix that
  was reverted is not marked any more. Reverting the revert brings it back.
- **Everything for one version, at once:** `node tools/live.mjs --withdraw <the version's commit>`. No deploy is needed. That
  version gets nothing more until `node tools/live.mjs --again <commit>`, so put it right on main first. The Mac remembers it, in
  `live.json` in `~/Library/Application Support/Billionaire Kart Store Publisher/`, and does not go by what the server shows.
- **A rollback of the website** takes back whatever came with the newer game.

An app looks again when it starts, and every ten minutes while it is open. From its next start on it has the copy it was
installed with. Someone without a connection keeps what they have.

`node tools/live.mjs --status` shows what is live for each version.

## How it is published

The store job (`ops/stores/`) on the owner's Mac calls `tools/live.mjs` after each deploy. For each version on sale it

1. builds that version's game again from its commit, with its own tools, and the live game as the store's edition;
2. collects the corrected lines, the pictures and sounds, and the marked fixes, and checks each against the rules above and the
   words of the store's edition. The repaired copy is built with the commit and the time of the version, so only the repaired
   files differ;
3. starts the finished copy in a browser, as the app will run it: every corrected line, the title, a race to its results, each
   track that a fix touches, and Online (`tools/boot-check.mjs --app`);
4. signs the list of files, uploads the files, reads each back from the public address, and only then uploads the list, and
   reads that back too.

When nothing differs from what is live, nothing is started, signed, or sent.

```
https://billionaire-kart.okgodoit.com/live/store/<commit of the version>.json     the signed list, never cached
https://billionaire-kart.okgodoit.com/live/store/f/<sha256>                       one file, cached for good
```

The first line of a list is a signature (ECDSA P-256 with SHA-256, in base64), and everything after it is the signed text:

```json
{"v":1,"build":"<commit of the version>","edition":"store","race":"<its race version>","sha":"<name of this list>","from":"<commit it was made from>","at":1798000000,"files":{"i18n/live.json":["<sha256>",1587]}}
```

`files` names only what differs from the installed copy, so an empty one takes everything back. `at` is always later than in the
list before, whatever the Mac's clock says, because an app refuses an older list than the newest one it has accepted.

The app checks all of it again and refuses the whole list if one part is wrong. The rules are in the app
(`apps/apple/Shared/LiveLimit.swift`) and in the publisher (`tools/live-limit.mjs`), and `tools/live-limit.cases.json` is one table of
examples that the tests of both read. Change all three together.

## Setting it up

1. **The key.** `node tools/live.mjs --make-key` on the Mac that publishes. The private half stays in its login keychain, and the
   command prints the public half for `apps/apple/Shared/LiveKey.swift`. It never replaces a key: every app out there knows only
   the one it was built with. If the key is lost, the next version of the app needs a new one, and older versions get nothing more.
2. **The web server.** `ops/mac/install-host.sh` once. It makes `/srv/billionaire-kart/live/`, which no deploy or rollback touches, and
   adds the two addresses.

## Tests

| Test | What it covers |
|---|---|
| `node tools/live-check.mjs` | Every rule above on a small made-up game: what goes, what stays behind, two updates in a day, a rollback, an upload that is cut, a lost answer, a clock that goes back, and a withdrawal |
| `node tools/live-check.mjs --game` | The committed game: built, repaired, started in a browser, and published to a folder. Two minutes on a quiet Mac |
| `apps/apple/Tests/` | The app's half: what it refuses, the next start, falling back, and going back |
