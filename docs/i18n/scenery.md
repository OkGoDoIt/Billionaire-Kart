# Track lettering

Run `node tools/i18n/scenery.mjs --write` when changing a track, its props, or sponsor copy. Commit the updated `i18n/sources/scenery.json`, `i18n/sources/scenery-editions.json`, and `src/render/sponsor-copy.js` alongside the source and translations. Run the same command without `--write` to detect drift. Run `node tools/i18n/scenery-check.mjs` for translated paint calls, measured line widths, counters, and image fallback. The check uses a synthetic canvas. Inspect actual race frames with the project's sign, clipping, and frame timing checks before shipping.

The first inventory covers 13 tracks and 1,463 distinct candidate messages. It scans uppercase sign literals in track and prop tables and the shared texture painter, plus explicit mixed-case exceptions. The scanner applies each Store swap before extracting that edition. Review new mixed-case phrases, concatenations, and embedded art manually. Add exceptions to `mixed` or `skip` in the extractor where necessary. Title-case labels can also be internal Three.js object names. A source match does not guarantee an inscription is visible, translated, or readable.

## Rendering and ownership

- Keep track IDs, seeds, lap rules, obstacle placement, and message keys in the original language. Translate only at paint time. Load the pack before building the scene. Reconstruct the scene on language change so cached meshes, plates, and live panels agree.
- Six sign kits share `src/render/sign-text.js`. Look up each inscription before measuring and wrapping. Use `paintLabel` for counters and standalone canvas labels and named slots for quantities. Keep color and animation conditions on source data. Avoid splitting Arabic shaping, Thai marks, or CJK names into characters.
- `assets/ads/README.md` and its 12 subdirectory tables supply all 120 illustrated sponsor keys in file order. A translated board reuses the track's painted sign style. It skips the English WebP request, so late arrivals cannot replace a translation. This trades illustrated sponsor pictograms for text on translated panels. International Waters has additional freestanding pontoons.
- Eight posters on Burning Circuit and Mars Colony each have a headline and a payoff. Their strings and band heights live in `src/render/textures.js`. Recheck the lettering bands against the original sheets when regenerating `tools/gen-posters.mjs` art. A translated caption is drawn onto a runtime texture with the same atlas coordinates.
- Crypto Cove's two hillside lines form a single taunt. Keep the first line short and translate the pair together. The translated version paints whole rows on the existing scaffold. WeWork Memorial's neon sign can mark a missing round character with two spaces. Without the double space, the broken socket graphic is omitted. Translate the three lines of the Mars parcel tracking updates as a sequence.
- Never translate player names by looking arbitrary names up in the dictionary. Racer plates and driver tags use the roster and identity layer. The HUD owns lap-note markup. Currency tickers, chemical formulas, hardware part codes, face glyphs, and playing card ranks retain their symbols.

## Checks still needed

Check fonts, RTL alignment, line breaks, and visual timing across actual devices. Review hand-painted peripheral art, especially the distant neon skyline of Boring Tunnel GP, for readable markings. Verify locale mixtures in the same room and compare race outcomes across editions. The inventory is a translation worklist, not confirmation that each pack has shipped.
