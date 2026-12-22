# Speed units

Options → Display → Speed unit cycles through Automatic, km/h, and mph. Automatic shows the resolved unit in parentheses. The abbreviations follow the active translation. The game saves one local choice per device in `settings.speedUnit`, alongside graphics and camera shake. Selecting Automatic releases the override. A missing or invalid setting also uses Automatic.

The race always measures speed in metres per second. Conversion happens only when drawing a speedometer, a race statistics table, or a finish highlight. Every local split-screen pane picks up a change on the next HUD update. A remote player can use a different unit in the same race.

## Language and units are independent

The language link applies to one launch. Otherwise a saved language wins. Automatic language selects the first supported native preference, then tries the browser’s preferences in order. For a missing or empty list the singular browser language is still useful. If there’s no matching language, try the formatting locale, then English. Keep a stated language even when a regional default looks surprising. A time zone can suggest a convention for road speed but cannot tell us which language a player reads.

The web platform gives us [ordered preferences](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/languages) without any record of who picked them. A single value can be a browser default, a privacy restriction, or exactly what the player wants. Follow the [W3C guidance on locale inference](https://www.w3.org/International/questions/qa-accept-lang-locales). Keep both overrides easy to find, and never turn a guess into a saved preference.

## How Automatic chooses speed units

1. The measurement system supplied by the native app wins, followed by a Unicode `ms` preference in the primary native or browser locale. A link containing an explicit `ms` extension can supply one if none of those are available. Metric means km/h. US and UK systems mean mph.
2. Look for a Unicode `rg` regional override, first in the operating system and then on the link. A language tag such as `en-US` on its own has no such override.
3. Preserve the game’s existing named time zone rule. In Los Angeles, Vietnamese and Mexican Spanish both show miles. In Toronto or Ho Chi Minh City, US English and US Spanish both show kilometres. The time zone is a local estimate. The game requests no location permission and does no IP lookup for this decision.
4. UTC, fixed offsets, and missing zones give no place. Use the separately reported OS formatting region, then a specific region on the requested language, then the leading device and browser language regions. Generic `en-US` by itself is weak evidence if the player has selected another language. With nothing more to go on, use km/h.

The [Unicode measurement and region extensions](https://www.unicode.org/reports/tr35/tr35.html#UnicodeMeasurementSystemIdentifier) distinguish region from measurement. The [CLDR default speed table](https://github.com/unicode-org/cldr/blob/main/common/supplemental/units.xml#L548-L551) gives mph for the US and UK. The game retains its existing mph territories and islands. The relative weight of time zone and language signals is game policy.

## Native behavior

The optional `BKShell.units` is reserved for a measurement preference. Apple devices use the optional `Locale.Components.measurementSystem` field. Android reads the Unicode `ms` locale keyword. Electron on macOS reads Apple measurement preferences. On Windows it disregards a registry value matching the regional default. On Linux it checks [LC_MEASUREMENT](https://man7.org/linux/man-pages/man7/locale.7.html) when effective. A blanket LC_ALL setting masks that category. [Electron’s native country code](https://www.electronjs.org/docs/latest/api/app#appgetlocalecountrycode) is a separate regional hint. For settings already filled in by the OS, the shell may have no way to distinguish a deliberate choice that matches the default.

## Verification

Run `node tools/units-check.mjs` for regional choices, link overrides, numeric conversions, and localized results. Run `node tools/save-check.mjs` to check migration, persistence, and fallback. Gameplay UI tests should switch units during pause, resume, inspect the statistics screen, reload, and return to Automatic. Keep the English keys in `tools/i18n/units.json` and the translated symbols in each language’s `units.json`. “Automatic” is shared with other options.
