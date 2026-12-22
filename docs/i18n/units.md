# Speed units

Options → Display → Speed unit cycles through Automatic, km/h, and mph. The abbreviations follow the active translation. The game saves one local choice per device in `settings.speedUnit`, alongside graphics and camera shake. Selecting Automatic releases the override. A missing or invalid setting also uses Automatic.

The race always measures speed in metres per second. Conversion happens only when drawing a speedometer, a race statistics table, or a finish highlight. Every local split-screen pane picks up a change on the next HUD update. A remote player can use a different unit in the same race.

## How Automatic decides

1. An explicit Unicode `u-ms-` measurement system on a language link wins. Otherwise the game checks the system preference reported by the native app, then measurement extensions on the device and browser locales. `metric` gives km/h. `ussystem` and `uksystem` give mph.
2. A deliberate regional language request supplies the region before the language is reduced to its translation pack. For example, `?lang=es-US` and `?lang=es-MX` both use the Spanish pack, with miles and kilometres respectively. The Unicode `rg` region override such as `en-US-u-rg-cazzzz` also works.
3. A deliberate language without a region can use a matching device locale. For example, `es` on an `es-US` device uses miles. In the absence of that match the supported non-English languages default to kilometres, so a Vietnamese link on a US English browser uses km/h.
4. With Automatic language or plain English, the existing named time zone rule takes precedence over a possibly generic browser region. A device set to Toronto with browser language `en-US` gets km/h. If no named zone is available the game checks native and browser regions, then defaults to km/h.

These rules follow the [Unicode measurement and region extensions](https://www.unicode.org/reports/tr35/tr35.html#UnicodeMeasurementSystemIdentifier) and the [CLDR default speed table](https://github.com/unicode-org/cldr/blob/main/common/supplemental/units.xml#L548-L551). The game retains its existing mph territories and islands around the US and UK. Its language-only and time zone fallbacks are game policy.

## Native behavior

The optional `BKShell.units` value comes from the shell before page startup. Apple devices use the optional `Locale.Components.measurementSystem` field. Android reads the Unicode `ms` locale keyword. Electron on macOS reads Apple measurement preferences, on Windows ignores a registry preference matching its regional default, and on Linux respects `LC_ALL` or `LC_MEASUREMENT`. A desktop environment can set those Linux categories for the player. The in-game selection wins in every shell.

## Verification

Run `node tools/units-check.mjs` for regional choices, link overrides, numeric conversions, and localized results. Run `node tools/save-check.mjs` to check migration, persistence, and fallback. Gameplay UI tests should switch units during pause, resume, inspect the statistics screen, reload, and return to Automatic. Keep the English keys in `tools/i18n/units.json` and the translated symbols in each language’s `units.json`. “Automatic” is shared with other options.
