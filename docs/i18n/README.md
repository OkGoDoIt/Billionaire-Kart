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
