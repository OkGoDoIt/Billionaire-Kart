# Billionaire Kart localization

Working branch `codex/internationalization` starts at `f989ad90` in worktree 9797. Keep separate until integration. Roger owns official store submission and the approved privacy policy. No policy edits or translated publication of legal text without his specific review. Admin and analytics stay English.

## Resume here

- [x] Inspect web, native, content, editions, and multiplayer architecture. Review locale and tooling evidence below.
- [ ] Extract the English inventory with references, including substitutions and source variants. Check rendered output against it.
- [ ] Hook up selection, restart, offline behavior, network failure, HUD, controls, results, and shares. Never reload a live race on a language change.
- [ ] Finish the public pages, controller, metadata, server link previews, installation guides, and generated text.
- [ ] Verify all track signs, painted surfaces, and art per edition. Check generated assets, captions, screenshots, videos, and social cards individually.
- [ ] Finish shell strings, permissions, system UI, listings, and localized spoken calls, including offline fallback.
- [ ] Author and independently review every catalog. Check the punchline, speaker, button labels, variable grammar, plurals, and length in context. Never count English fallback as translated.
- [ ] Test multiple languages together online, store versus web, old builds, pad, offline relaunch, failed/corrupt downloads, language reset, and real devices. Confirm one race hash and identical simulation outcomes. Do not expand compatibility exceptions to hide a mismatch.
- [ ] Sync the integration branch, re-extract, and reconcile intervening changes with other owners only at integration. Run the full suite before push. Share before/after phone, tablet, and desktop pictures for review, then open the PR with screenshots. Verify live game and marketing site after deploy. Verify each native channel, hand off official submissions to Roger, and record build IDs and observed results.

## Which languages

The initial 30-day production check grouped distinct visitors per primary device language, excluding automated visits. English had 63, Chinese four, and French one. Just 55 of these had a visit of 30 seconds or longer. These counts are small and biased by an English-only product. Recheck the existing Language report after release.

Start with Spanish, Simplified and Traditional Chinese, Vietnamese, Thai, Russian, French, and Brazilian Portuguese. Use general Spanish vocabulary and avoid region-specific idioms that obscure the joke. Check regional variants separately when usage grows. German, Japanese, Polish, Korean, Turkish, Ukrainian, and Italian add reach among desktop players, in that order in [Valve’s voluntary survey](https://store.steampowered.com/hwsurvey/). Indonesian and Hindi complement that group on phones, given download activity in [Southeast Asia](https://sensortower.com/blog/southeast-asia-mobile-gaming-2025) and [India](https://downloads.ctfassets.net/vfkpgemp7ek3/6L4t1RhORMA6mXQChunPBZ/3f550d38052fab3df4b0c209d5668587/2025_India_Mobile_Gaming_Insights_Report.pdf). Market volume doesn't tell us what language an individual speaks. Arabic adds right-to-left coverage and exercises layout early. English remains available everywhere.

## Decisions and sources

- Use the platform's ordered language preferences and an obvious persistent choice in each language's own spelling. A link can preview a language for one launch. Treat region as a variant hint. Keep measurement preferences separate. See [W3C negotiation guidance](https://www.w3.org/International/questions/qa-when-lang-neg.en), [Electron language API](https://www.electronjs.org/docs/latest/api/app#appgetpreferredsystemlanguages), and [Apple bundle matching](https://developer.apple.com/documentation/bundleresources/information-property-list/cfbundlelocalizations).
- A single web game runs inside the native shells. Keep canonical IDs, race inputs, RNG calls, driver names used for identity, and protocol messages unchanged. Translate at the display boundary, before measuring. Render local textures from the same geometry. Keep locale data outside the race import graph. Preserve normal hash checks on all the code that currently decides a race.
- Use plain UTF-8 JSON in Git. Stable English messages are the default keys. Edit a message and it becomes new work while the old translation remains available for comparison. Use whole messages with [named variables](https://projectfluent.org/fluent/guide/variables.html) and [Intl plural rules](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/PluralRules). Keep translators' context in the source inventory. Store-specific replacements and their translations belong to their edition.
- Download one selected language on web. Keep offline game text available to native shells that ship a complete, integrity-checked game, including those that forbid updates. Measure before deciding how to distribute larger assets. Localized audio should never hold up the countdown.

### Checkpoint on 21 December

The working copy is local. No release has gone out. Run `npm ci`, then `npm run i18n:check`. The report shows **source matches**, including intentionally unchanged names. It does not measure translation quality, visual fit, or whether a view is wired up. See [public](public.md), [native](native.md), and [scenery](scenery.md) for platform details.

- Catalogs cover game, public pages, scenery, voice, native, and server links. The English glossary and the bilingual files are in `i18n/sources` and `i18n/locales`. Game references and the remaining interpolations are in [game-references.json](game-references.json) and [game-dynamic.json](game-dynamic.json). The older start entries “GAS”, “Choose a racer”, and “Start race” and four superseded hint fragments have no current source. They remain as translation memory and are omitted at build time.
- The game and site share device matching and a local choice. Try `?lang=zh-Hant` for a single launch. The menu hides the language switch during a live session. The announcer tries an installed voice, then the English recording. Still need guaranteed localized sound on systems without a voice.
- Verified two Chromium clients on a local stamped build of 4851d021 with race revision `0e1735da29913f`. A Spanish host and Traditional Chinese guest had distinct translations of the same Silicon Valley sign, matched room, course, and grid after 18 seconds, and reported the same race revision. Run `node tools/net-pages.mjs --only languages --site /path/to/stamped/site`. This exercises web clients. Physical devices, mixed editions, and retained versions still need checks.
- Local Apple builds, Android JVM tests, desktop checks, and the link-language server test passed for the early implementation. Rebuild with finished translations. Two English signs in the bridge panorama are now overlaid at runtime in the game and on the home page. Inspect invite cards, support imagery, app listings, and other media separately.
- All 18 locales have initial menu, road, item, landing, voice, native shell, link, and driving files. Roster, headlines, barks, and first-launch controls have initial translations. Finish lines, lobby, menu help, installation instructions, loading jokes, and sponsors are in progress. The rest includes secondary menus, help, public guides, sign artwork, and dynamic messages. Use the report for current counts. Early batches still need independent editorial and in-game review.

- Local automated Chromium walkthroughs passed at 1280 × 720, 390 × 844 (iPhone user agent), and 1024 × 768 (iPad user agent). Compared against the base checkout, checked the Spanish bridge art, installation steps, controller labels, and language picker. Exercised tap or click, switching to English in game, checking the preference on the site, and returning to automatic detection. Re-capture with complete catalogs before release.
- Additional visual checks needed for scripts with different shaping, long keys, all orientations, desktop apps, and TVs. A Chrome user agent override is not a device or Safari test.

### Editing copy

1. Edit the source in English. Put whole messages, including punctuation, inside `t('…', { namedField })`. Keep IDs, player-entered names, codes, and inputs outside translation. Use a count argument for pluralized messages. Preserve edition replacements.
2. Run `npm run i18n:extract` and review the source diff, reference paths, and interpolation queue. Canvas, CSS, new pages, procedural signs, and speech need explicit extraction and a visual or audio check.
3. Use `node tools/i18n/status.mjs es game` (or another tag and domain) for missing messages. Author keyed translations in the locale folder. For shared work, order a set of English strings in `tools/i18n/<batch>.json` and pass the translations in that order to `node tools/i18n/translate.mjs es <batch> <file>`. Never overwrite an earlier bilingual file from a changed positional list. Compare the new entry with any obsolete version, then retain that version for reference.
4. Run `npm run i18n:check`. Check both editions and affected platforms. Use `BK_I18N_SHOTS=/tmp/kart-shots node tools/i18n/browser.mjs .` for desktop, phone, and tablet. Read the actual result with a long translation, a non-Latin one, and Arabic. The full repository test rules still apply.
