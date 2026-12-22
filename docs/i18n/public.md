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
| Download guides | `download/{android,ios,linux,mac,steam,tv,windows}/` and `src/site/guide-*.js` |

Keep public pages on the shared `src/site/public.js` initializer, either through the existing visits module or by importing it directly. Titles, labels, and ordinary text are translated as DOM text. Use an explicit `t('Sentence with {value}', { value })` for changing values and any text sent outside the page, including browser prompts. Add custom sources to the extractor for new script files and any constructed copy, such as CSS labels, that is invisible to an HTML parser. The live statistics labels receive the actual count for plural selection.

Inline links and emphasis stay inside a whole sentence. For example, `Open {a1}Quick Race{end1}.` can place the verb after the link. Use every pair once, in the same nesting level. Preserve standalone `{br2}` line breaks and `{svg1}` icons. The renderer validates pairs and moves existing nodes. It inserts translated text without interpreting HTML. Missing pairs leave the source sentence intact. Match names of controls with their in-game labels.

The controller reads the original action labels from the host and translates them locally. Its responses still carry the same action indices. The user's own name, room codes, input values, and device IDs remain data. The controller's language menu appears at code entry.

FAQ metadata reuses the translated visible answers. The extractor only omits a standalone JSON-LD translation when the whole English answer matches visible text verbatim after whitespace normalization. A mismatch is a separate translation key and a reason to check for stale metadata.

The initial `tools/i18n/site-*.json` batches preserve page order for authoring. Each track groups its landing link, visible guide, poster copy, and the replies to interactive jokes. The five `site-help-*` batches pair questions with their visible answers. The ten remaining controller messages open `site-home`. Preserve existing batch order and add new keys in separate batches after checking all prior catalogs. Use an em dash before the game name on quiz titles since the authoring tool accepts a vertical bar as a field separator.

## Installation instructions

Use the [device control references](controls/README.md) for the actual localized names shown by Windows, Android, Apple, Chrome, and Edge. Keep browser and device variants separate when the same English button has different translations.

Run `node tools/i18n/download-guides.mjs` for a list of instructions and their sources. The public inventory includes these messages. The extractor also runs the Android permission menus for each phone family and Android version, both Mac store paths, the TV setup wizard with and without platform installers, and the authored Windows illustrations. A real installer, device, or live store listing is unnecessary.

Keep each step in one sentence with paired links, emphasis, and buttons. Move a pair together, keeping both markers. Keep the two adjacent browser alternatives `{browser1}{browser2}` together. A standalone slot such as `{code1}`, `{device1}`, or `{filename1}` represents an existing element. Never translate a shell command or a file name. Android screenshot matching and the permission routes rely on the original menu values. Match the local OS labels in translated text. Preserve warnings, alternative actions, and the steps for restoring security settings.

### When the system language differs

Keep each localized instruction and its picture together. On a separate line, show the English names of the external controls a player needs to recognize. Keep the English line selectable, left to right, and marked with `lang="en"` and `translate="no"`. Skip repeated labels and the game's own controls. The browser's preferred languages cannot establish the language of a Windows dialog, a TV remote, or another device.

Mark controls with the existing inline emphasis. Check the English in [Microsoft's installation guide](https://learn.microsoft.com/en-ie/windows/apps/package-and-deploy/publish-first-app), [Apple's web app guide](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27), [Google's Pixel guide](https://support.google.com/pixelphone/answer/7391672?hl=en-gb), or a capture from the device. In [system-labels.js](../../src/site/system-labels.js), preserve tap order even if the translated sentence moves its verbs. Use arrows for successive actions, “or” for alternatives, and a middle dot between a prompt and its action. Keep optional steps conditional. The guide check flags stale paths when source messages change.

For new Android paths, switch device family and permission mode in the same session. Check both the native picker's text and the wrapped selection. Test the enlarged Windows examples with touch and keyboard, including the close and navigation buttons in a short landscape window. Check [reflow](https://www.w3.org/TR/WCAG22/#reflow) at 320 CSS pixels and try Arabic, German, Spanish, and Vietnamese with an English browser. In-game counterparts live in `src/ui/install.js`, `camera-access.js`, and `play-on-tv.js`. Keep status lines clear of the code keypad and keep codes left to right.

### Captures and checks

The `tools/i18n/guide-*.json` files are ordered authoring batches. Add future keys in a fresh batch. For new dynamically constructed labels, include the builder in `tools/i18n/download-guides.mjs` and use `guideText` for changing values. Run `node tools/i18n/download-guide-check.mjs` to verify the inventory and inline fields. After building the language packs, add `--site <site> --lang es,vi` to exercise the guides on three screen sizes with simulated download metadata. The Mac guide needs to be present in the test folder.

The platform cards reuse each complete “Race on …” heading. Keep the platform name recognizable in the local wording, including when it changes case. After changing the guide title, description, or platform label, regenerate the English sharing fields with `node tools/gen-home.mjs` before extracting the public messages. The publisher writes localized crawler pages such as `/download/ios/vi.html` and matching `/assets/site/og-ios.vi.jpg` images. The published guide check compares these metadata fields against the pack and the interactive page and decodes the actual card.

Photograph the in-game instructions after changing control labels, layout, or artwork. Run `node tools/i18n/guide-shots.mjs <site> es,vi` on a fresh web build. Omit the language list for all translated languages. The test fixture opens the real offline menus and simulates an attached display. It does not request a pairing code or open a real installer. Review the five screenshots and keep each language's TV frame measurements beside its pictures in `assets/site/support/`. Rebuild the site, then run the publisher. The TV links show a measured crop of each localized image and open the full screenshot when tapped.

Android 16 examples come from the system's own Files, Settings, and package installer. Run `node tools/i18n/android-shots.mjs es vi` to refresh those two languages, or omit both for the full set. Set `ANDROID_HOME` to an SDK with command-line tools, platform tools, the emulator, and the Android 16 Google APIs ARM64 image. The script creates a disposable offline Pixel 6 emulator, verifies the checked-in APK, installs it through Files, photographs each action, and discards the emulator. It never launches the game. Keep each unmodified screenshot and its measured frame in `download/android/steps/16/<language>/`. Compare the labels with the real actions in `guide-android` and `guide-permissions`. Other Android versions, OEM menus, and third-party store images retain their own originals wherever matching localized captures are unavailable.

After publishing into the local folder, run `BK_I18N_SHOTS=/tmp/kart-install node tools/i18n/download-guide-check.mjs --published --site <site> --lang es,vi`. This checks actual video playback, poster URLs, image decoding, TV highlights and full-picture links, and the translated support controls. It uses the same external films folder as the website previews.

The desktop check compares both phone QR codes with the direct installer guide URLs. A copied link uses the sender’s localized preview, then opens the guide in the recipient’s language. Keep any query and fragment through that redirect. The check also verifies that Google and Apple support links retain their article, device, and section when switching languages. Keep the original address if the provider lacks that article in a language.

## Shipping localized previews and downloads

The person sharing a page chooses the preview language. The person opening it chooses the reading language. Keep the two inputs separate.

- Use `?hl=vi` to share the Vietnamese artwork and text. A recipient with Spanish selected opens the page in Spanish. A fresh share from there uses Spanish. The game, controller, app links, and unit selector must never use `hl` to select a pack. For a link intended to launch in Vietnamese, use `?lang=vi`. That choice lasts for the visit and leaves the saved language alone.
- Public guide and quiz buttons use a translated sibling such as `/quiz/thiel/vi.html`. The crawler reads the translated document. The browser returns to the interactive page with the reader's preferences. Use `/t/<course>/?hl=vi` for a race and the guide address for a guide. Preserve any room ID, result ID, and invitation code. Keep controller pairing codes in the fragment. Never replace a user-entered racer name with a translated one.
- [share-pages.mjs](../../tools/i18n/share-pages.mjs) publishes the first HTTP response, including movie and poster references, without relying on script execution in Messages. Hosted game and controller entries reuse the landing card. The signed and offline shells stay separate. Room and result previews come from the server, including the sender's generated name. Keep the server's embedded resources and CI deploy inputs in sync.
- When adding a language, update the safe list in [nginx](../../ops/nginx/billionaire-kart.conf), test regional aliases and an unknown tag, and check `node tools/i18n/published-check.mjs <site>` and `node tools/i18n/published-check.mjs --live`. Inspect the unmodified HTTP response and then share again from a browser with a different saved language. A messaging app may retain its own cached copy.

Both deployment paths run `node tools/i18n/publish.mjs <site>` on the built website before uploading it. It uses Playwright Chromium and local fonts for each script. Pass `vi,es` as the last argument for a focused development build. Start with a fresh output folder from `node tools/build-site.mjs <site>`. Keep the site artifacts out of native bundles.

- The publisher translates the printable pages, quiz licenses, guide posters, FAQ metadata, and text souvenirs. It also prepares localized `/t/` previews that keep the track route. Share handlers use only the selected language's public URL. A shared quiz or guide link shows the sender's preview to crawlers. A visitor opens the original destination with their own language choice.
- Rebuild the support controls from a committed game with `node tools/support-shots.mjs --languages vi es`. Omit the two tags to capture all 18. Run `BK_SHOT_LANGUAGES=vi,es node tools/track-og-shots.mjs` to photograph real translated scenery. Inspect each image. The publisher uses each set only once every expected image exists for its language.
- Verify the journey with `BK_I18N_SHOTS=/tmp/kart-guides node tools/i18n/guides.mjs --site <site> --published`. The default languages are Vietnamese and Spanish. `--lang all --quick` exercises all languages with a smaller selection of pages. This includes repairing a neon sign, finishing the quiz, comparing the downloaded file byte for byte, opening the no-script preview, and switching to a recipient with another language.

## Release work still required

- The website now publishes [the Mac guide](https://billionaire-kart.okgodoit.com/download/mac/) alongside the other six. Verify the website serves its current platform picker, language menu, and localized film. The [Mac publisher](../../ops/mac/README.md) still provides the separate installer feed. [public-mac.json](public-mac.json) remains as a historical inventory.
- Rebuild and inspect all translated track pictures and controls after the final copy changes. Still check the home image, clips, flybys, and embedded gameplay in `tools/site-media.mjs`, `assets/site/`, and `tracks/`. Check independent platform screenshots as well. Translated alt text alone leaves the pixels unchanged.
- Exercise the public flows, keyboard navigation, phone controller, and share/copy fallbacks on phones, tablets, and desktop. Include a host and phone in different languages and every interactive guide. Inspect narrow labels and right-to-left layouts.
- Keep the owner-approved privacy page untouched. The machine-readable `llms.txt`, sitemap, robots file, private admin, and analytics are outside the runtime language picker.

## Localized gameplay footage

The art publisher renders the bridge signs and the social cover from the shared text. Autoplay, track previews, the phone example, and aerial tours need live gameplay captures. These larger files stay outside Git, site release archives, and native game bundles.

1. Verify scenery coverage with `node tools/i18n/status.mjs vi`, then run `npm run i18n:packs`.
2. Run `BK_MEDIA_LANGUAGE=vi node tools/site-media.mjs flyby` and `BK_MEDIA_LANGUAGE=vi node tools/site-media.mjs`. For individual updates append course IDs to the first command or shot names like `hero items track-burning-circuit` to the second. Use `BK_MEDIA_ROOT` for alternative storage. The default folder is `_localized-media` in the checkout. UTC keeps capture units independent of which computer does the recording.
3. Run `node tools/i18n/films.mjs vi`. It validates all 48 assets, prepares a directory under `_localized-media/ready/`, and writes a manifest under `i18n/films/`. A missing or truncated capture should be regenerated. Inspect the pictures and actual playback before publication.
4. Install the site's nginx configuration with the shared `/films/` route. Copy the prepared directory to `/srv/billionaire-kart/films/` on the web host, preserving its exact name. Verify public file hashes before releasing its manifest. Keep historic directories for active builds and rollbacks. The publisher advertises only complete, versioned manifests. A missing locale falls back to the English media.
5. Rebuild and republish the site. Check the landing page, reduced motion, and guides. A scene change may affect its tour, a featured clip, and the same race in other footage. Use the shot definitions in `tools/site-media.mjs` to select all affected captures. Recheck camera cuts, audio absence, and the translated signs.
