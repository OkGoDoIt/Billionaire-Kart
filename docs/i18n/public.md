# Public and controller copy

Run `node tools/i18n/public.mjs --write` after regenerating any public pages. Check with `node tools/i18n/public.mjs`. The tool parses the same English that ships, records each message's sources in [public-references.json](public-references.json), and extracts the phone controller separately so native apps can omit website copy. `--context` prints a compact path and source listing.

## Where to change copy

| Visitor experience | English owner |
| --- | --- |
| Home, platform offers, leaderboard, statistics, item cards, and share sheet | `tools/gen-home.mjs`, `tools/home-downloads.mjs`, `src/site/{home,stores,mobile-qr}.js` |
| Driver test and licenses | `tools/{gen-quiz,quiz-copy}.mjs`, `quiz/share.js` |
| Guide directory, individual tracks, interactive jokes, map labels, and guide sharing | `tools/gen-guides.mjs`, `tools/course*.mjs`, `tracks/{guides,business,resorts,special}.js` |
| KartBench and its share sheet | `tracks/kartbench/{index.html,bench.js}` |
| Plain-text souvenirs | `tracks/pit-wall.txt` and `tracks/singularity-speedway/model-card.txt` |
| Short race links and previews | `tools/{gen-track-pages,track-copy}.mjs` |
| Help topics, item advice, setup instructions, FAQ metadata, and contact | `support/index.html` |
| Controller including pairing failures, status jokes, prompts, actions, item controls, and accessible names | `pad/index.html`, `src/pad/{main,page,screen}.js`, and shared touch and item strings from the game |
| Download guides | `download/<platform>/` when present, plus the independent Mac publisher below |

Keep public pages on the shared `src/site/public.js` initializer, either through the existing visits module or by importing it directly. Titles, labels, and ordinary text are translated as DOM text. Use an explicit `t('Sentence with {value}', { value })` for changing values and any text sent outside the page, including browser prompts. Add custom sources to the extractor for new script files and any constructed copy, such as CSS labels, that is invisible to an HTML parser. The live statistics labels receive the actual count for plural selection.

Inline links and emphasis stay inside a whole sentence. For example, `Open {a1}Quick Race{end1}.` can place the verb after the link. Use every pair once, in the same nesting level. Preserve standalone `{br2}` line breaks and `{svg1}` icons. The renderer validates pairs and moves existing nodes. It inserts translated text without interpreting HTML. Missing pairs leave the source sentence intact. Match names of controls with their in-game labels.

The controller reads the original action labels from the host and translates them locally. Its responses still carry the same action indices. The user's own name, room codes, input values, and device IDs remain data. The controller's language menu appears at code entry.

FAQ metadata reuses the translated visible answers. The extractor only omits a standalone JSON-LD translation when the whole English answer matches visible text verbatim after whitespace normalization. A mismatch is a separate translation key and a reason to check for stale metadata.

The initial `tools/i18n/site-*.json` batches preserve page order for authoring. Each track groups its landing link, visible guide, poster copy, and the replies to interactive jokes. The five `site-help-*` batches pair questions with their visible answers. The ten remaining controller messages open `site-home`. Preserve existing batch order and add new keys in separate batches after checking all prior catalogs. Use an em dash before the game name on quiz titles since the authoring tool accepts a vertical bar as a field separator.

## Release work still required

- The Mac publisher owns [the live guide](https://billionaire-kart.okgodoit.com/download/mac/) outside this checkout. Its HTML, mac.js, and mac-store.js matched the files at `911b78ca` during the inventory. [public-mac.json](public-mac.json) records its copy. Refresh with `node tools/i18n/public.mjs --write --mac /path/to/download/mac`. Integrate the shared initializer and version/filename templates with that publisher. Check any new guides at integration.
- JavaScript updates browser metadata and JSON-LD. Link crawlers that do not run JavaScript, no-script views, and the immediate short-link redirects still read the English source. Prepare locale-specific static previews when publishing. The raw ASCII/text URLs remain English. An ordinary click in a translated guide renders the localized text, with the original URL as a fallback.
- Translate and regenerate the actual media, then inspect each result. The quiz and 16 license posters use `tools/gen-quiz.mjs --posters`. The directory and 13 guide posters use `tools/course-posters.mjs`. Short links use `assets/tracks/og/*.jpg`. The home image, clips, stills, and in-game signage in the footage use `tools/site-media.mjs` and `assets/site/`. The four Support crops use `tools/support-shots.mjs`. Check the independent Mac screenshots as well. Translated alt text alone leaves the pixels unchanged.
- Exercise the public flows, keyboard navigation, phone controller, and share/copy fallbacks on phones, tablets, and desktop. Include a host and phone in different languages and every interactive guide. Inspect narrow labels and right-to-left layouts.
- Keep the owner-approved privacy page untouched. The machine-readable `llms.txt`, sitemap, robots file, private admin, and analytics are outside the runtime language picker.
