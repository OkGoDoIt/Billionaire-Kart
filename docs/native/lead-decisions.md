# 22 · Lead decisions (read after RULES.md, before 20-architecture.md)

These decisions are final for this build. Where this file and `20-architecture.md` disagree, THIS FILE WINS.
Everything else in `20-architecture.md` stands as written: use its exact names.

## Confirmed

- Architecture as in section 1 of the architecture: thin shells, live code online on every shell, a stamped bundled
  copy on its own origin, one native-backed save with compare-and-set, one additive bridge contract (section 3).
- iOS start mode: both modes are built (`BKStartMode`), the default is `bundled`, and A1 runs the measurement.
- Names (the owner can still change them before anything is distributed): bundle id, Android package, and Electron
  app id `com.okgodoit.billionairekart`; display name and Electron `productName` `Billionaire Kart`; URL scheme
  `bkart`; Apple team id `R73F7TNT65` (verified from the signing certificate on this Mac).
- App icon: the existing web icon is the design of record (`assets/icons/icon-512.png`, `icon-maskable-512.png`:
  red kart, gold coin, no real logos or faces). Every shell derives its icons from it (upscale with `sips` where a
  larger size is required). Package G1 (new icon candidates) is NOT built. Say in your report where a sharper master
  would help.
- Motion and camera permissions: as section 3.6.9 (never granted silently).
- Apple TV: as D3d. A5 runs the tvOS probe; if it passes, A5 goes on in the same sitting to a runnable sideload-only
  tvOS simulator build (see the A5 brief when it is issued).

## Cut from this build (do not build, do not leave half-built pieces)

1. **Content-Security-Policy: all of it.** No CSP meta tag in `index.html`, no `tools/csp-check.mjs`, no
   `frame-ancestors` header, no moving of the Reload button's `onclick`. Ignore section 5.8 and every other mention
   of CSP. Reason: it changes the live page for every web player and adds a hash that breaks whenever another
   session edits an inline script. It is recorded as a follow-up for the owner.
2. **Update notice for non-Steam desktop builds.** No `app-version.json`, no `apps/desktop/update.js`, no "A new
   version is ready" UI. Reason: no non-Steam desktop distribution exists yet.
3. **Packages P1, P2, P3, P4** (Steam, Play Games Services, iCloud sync, store-side web entry points). They cannot be
   verified without accounts that do not exist. Keep their reserved names in the contract; write no code for them.
   The `services` abstraction is built for Game Center only (A3), shaped so Steam and Play can be added later.
4. **Package G1** (icon candidates): see above.
5. **Package L1** (privacy page and "delete my online data"): not part of the integration branch. It may be issued
   later as its own branch for the owner to review. Nothing else may depend on it. W4b does not add a delete control.

## Changed

- **S1** therefore is: `tools/build-site.mjs --stamp` (from `git archive HEAD`, with `version.txt` and
  `bundle.json`), the hard exclusion of `assets/bliss.jpg` in every mode, `.well-known/apple-app-site-association`
  and `'.well-known'` in the published folders, `/version.txt` in the root `.gitignore`, the AASA `location` block
  in `ops/nginx/billionaire-kart.conf` (repository change only), and the admin analytics labels. **Nobody runs
  `ops/deploy.sh`, `ops/provision.sh`, or anything against the production host.** The lead raises the nginx step
  with the owner.
- **W2** therefore has no CSP meta, no csp-check, and no Reload-button change. Everything else in W2 stands.
- **E2** has no update notice.
- **Landing order:** W1 goes to main first, on its own, through the lead. Everything else lands on the integration
  branch `claude/native-apps` and reaches main only through the lead.
- **Shared local server:** the lead runs ONE local game-and-online server at `http://localhost:5210`, serving the
  integration worktree (`/Users/roger/Repos/Billionaire-Kart/.claude/worktrees/native-apps`). Use it; never stop,
  restart, or rebuild it, and never start another server on 5210. It serves files straight from that worktree, so
  it shows what is merged into `claude/native-apps`, not what is on your branch. To test your own branch's web code
  against a server, start your own instance on **5212** exactly as section 11 describes (database
  `billionaire_kart_native2`, `Kart__StaticRoot` set to your worktree), check `lsof -iTCP:5212 -sTCP:LISTEN` is
  empty first, and stop it when you finish. If 5212 is taken, wait and retry; do not pick another port. Its
  database may hold another agent's leftovers; that is fine.
- **Player-facing wording** is all DRAFT for the owner. List every new string in your report.

## Follow-ups the lead will raise with the owner (not builders' work)

Content-Security-Policy; store content decisions (logos, real people, Apple Park); the nginx AASA step; online
identity transfer from browser to app; Steam, Play, iCloud, and privacy-page work; Developer ID signing.
