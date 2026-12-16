/* Who sees kilometres and who sees miles (src/core/units.js). */
import assert from 'node:assert/strict';
import { usesMetric } from '../src/core/units.js';

const cases = [
  // a choice in the device's settings comes before the place
  ['America/New_York', 'en-US', true, 'metric'], ['Europe/Berlin', 'de-DE', false, 'ussystem'], ['Europe/Dublin', 'en-IE', false, 'uksystem'],
  ['America/New_York', 'en-US-u-ms-metric', true], ['Europe/Berlin', 'en-US-u-hc-h23-ms-ussystem', false], ['Europe/Berlin', 'de-DE-u-hc-h23', true, null],
  // the place decides, whatever the language
  ['Europe/Berlin', 'en-US', true], ['America/Toronto', 'en-US', true], ['America/Mexico_City', 'es-MX', true], ['America/Argentina/Buenos_Aires', 'es', true],
  ['Australia/Sydney', 'en-AU', true], ['Asia/Calcutta', 'en-GB', true], ['Europe/Dublin', 'en-GB', true], ['Pacific/Auckland', undefined, true],
  ['America/New_York', 'de-DE', false], ['America/Indiana/Knox', 'en-US', false], ['US/Pacific', 'en-US', false], ['Pacific/Honolulu', 'en-US', false], ['Europe/London', 'en-GB', false],
  // no place to go by: the language's region, then the language
  ['UTC', 'en-US', false], ['Etc/UTC', 'fr-FR', true], ['', 'zh-Hans-CN', true], ['UTC', 'de', true], ['UTC', 'en', false], [undefined, undefined, false], ['+02:00', 'en-ZA', true],
];
for (const [zone, lang, metric, chosen] of cases) assert.equal(usesMetric(zone, lang, chosen), metric, `${zone} with ${lang}, ${chosen || 'nothing'} chosen`);
console.log(`units-check: ok (${cases.length} players)`);
