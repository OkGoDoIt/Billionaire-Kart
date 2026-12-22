/* Who sees kilometres and who sees miles (src/core/units.js). */
import assert from 'node:assert/strict';
import { configureUnits, setSpeedUnit, usesMetric, SPEED_UNIT, speedShown } from '../src/core/units.js';
import { loadLanguage } from '../src/i18n/index.js';
import { highlights } from '../src/ui/finish-stories.js';

const cases = [
  // a choice in the device's settings comes before the place
  ['America/New_York', 'en-US', true, 'metric'], ['Europe/Berlin', 'de-DE', false, 'ussystem'], ['Europe/Dublin', 'en-IE', false, 'uksystem'],
  ['America/New_York', 'en-US-u-ms-metric', true], ['Europe/Berlin', 'en-US-u-hc-h23-ms-ussystem', false], ['Europe/Berlin', 'de-DE-u-hc-h23', true, null],
  // the place decides, whatever the language
  ['Europe/Berlin', 'en-US', true], ['America/Toronto', 'en-US', true], ['America/Mexico_City', 'es-MX', true], ['America/Argentina/Buenos_Aires', 'es', true],
  ['Australia/Sydney', 'en-AU', true], ['Asia/Calcutta', 'en-GB', true], ['Europe/Dublin', 'en-GB', true], ['Pacific/Auckland', undefined, true],
  ['America/New_York', 'de-DE', false], ['America/Indiana/Knox', 'en-US', false], ['US/Pacific', 'en-US', false], ['Pacific/Honolulu', 'en-US', false], ['Europe/London', 'en-GB', false],
  // No named location. Use a region where present, then the worldwide speed default.
  ['UTC', 'en-US', false], ['Etc/UTC', 'fr-FR', true], ['', 'zh-Hans-CN', true], ['UTC', 'de', true], ['UTC', 'en', true], [undefined, undefined, true], ['+02:00', 'en-ZA', true],
  ['UTC', 'en-US', true, null, 'auto', 'en-CA'], ['UTC', 'fr', false, null, 'auto', 'es-US'],
  // Intentional regional requests are independent of the language of the available pack.
  ['Europe/Berlin', 'de-DE', false, null, 'es-US'], ['Europe/Berlin', 'de-DE', false, null, 'en-GB'],
  ['America/New_York', 'en-US', true, null, 'en-AU'], ['Europe/London', 'en-GB', true, null, 'en-CA'],
  ['America/New_York', 'en-US', true, null, 'es-MX'], ['America/New_York', 'en-US', true, null, 'es'],
  ['America/New_York', 'en-US', true, null, 'vi'], ['America/New_York', 'en-US', true, null, 'zh-Hant'],
  ['Europe/Berlin', 'es-US', false, null, 'es'], ['America/New_York', 'en-US', false, null, 'auto'],
  ['Europe/Berlin', 'en-US', true, null, 'en'], ['Europe/London', 'en-AU', false, null, 'en'],
  ['UTC', 'en-GB', true, null, 'en_CA'], ['UTC', 'fr', false, null, 'es-PR'], ['UTC', 'en', false, null, 'en-JE'],
  // Explicit system, then region, then locale. Unknown values and private use extensions have no effect.
  ['America/New_York', 'en-US', true, 'metric', 'es-US'], ['Europe/Berlin', 'de-DE', false, 'ussystem', 'vi'],
  ['America/New_York', 'en-US-u-ms-metric', true, null, 'en-GB'], ['Europe/Berlin', 'fr', false, null, 'fr-u-ms-uksystem'],
  ['America/New_York', 'en-US', true, null, 'es-US-u-hc-h12-ms-metric'], ['Europe/Berlin', 'de', false, null, 'es-MX-u-rg-uszzzz'],
  ['America/New_York', 'en-US', true, null, 'es', 'de-DE-u-ms-metric'], ['Europe/Berlin', 'de-DE', true, 'broken', 'bad_tag_!'],
  ['Europe/Berlin', 'en-x-u-ms-ussystem', true], ['America/New_York', 'en-US', false, null, 'en-US-x-u-ms-metric'],
];
for (const [zone, lang, metric, ...settings] of cases)
  assert.equal(usesMetric(zone, lang, ...settings), metric, `${zone} with ${lang} and ${settings.join(', ')}`);

// One raw top speed must keep its value across a live change, both in HUD outputs and in finish stories.
const stats = Object.freeze({ topSpeed: 40 });
const shown = () => `${speedShown(stats.topSpeed)} ${SPEED_UNIT}`;
const finish = () => highlights([{ isPlayer: true, stats }], {})[0][1];
configureUnits('en-US');
assert.equal(shown(), '89 mph');
setSpeedUnit('km/h');
assert.equal(shown(), '144 km/h');
assert.equal(finish(), shown());
await loadLanguage('ru', { request: async () => Response.json({ 'km/h': 'км/ч', 'mph': 'миль/ч' }) });
configureUnits('ru-US-u-ms-ussystem');
assert.equal(shown(), '144 км/ч');
setSpeedUnit('auto');
assert.equal(finish(), '89 миль/ч');
setSpeedUnit('mph');
configureUnits('ru-RU');
assert.equal(finish(), '89 миль/ч');
setSpeedUnit('auto');
assert.equal(finish(), '144 км/ч');
console.log(`units-check: ok (${cases.length} players, live changes, localized finish stats)`);
