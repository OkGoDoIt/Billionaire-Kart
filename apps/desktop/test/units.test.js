'use strict';
/* BKShell.units: a measurement system the player chose counts, and one that only follows their region does not. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { chosenUnits, macUnits, windowsUnits, linuxUnits } = require('../units.js');

test('macOS: only a system the player picked', () => {
  const mac = prefs => macUnits(k => prefs[k] || '');
  assert.equal(mac({ AppleLocale: 'en_US' }), null);
  assert.equal(mac({ AppleLocale: 'en_US', AppleMeasurementUnits: 'Centimeters' }), 'metric');
  assert.equal(mac({ AppleLocale: 'de_DE', AppleMeasurementUnits: 'Inches' }), 'ussystem');
  assert.equal(mac({ AppleLocale: 'en_US@measure=metric' }), 'metric');
});
test('Windows: only a value the region would not give', () => {
  const win = (measure, locale) => windowsUnits(`\r\nHKEY_CURRENT_USER\\Control Panel\\International\r\n    iMeasure    REG_SZ    ${measure}\r\n    LocaleName    REG_SZ    ${locale}\r\n`);
  assert.equal(win(1, 'en-US'), null);
  assert.equal(win(0, 'en-GB'), null);
  assert.equal(win(0, 'en-US'), 'metric');
  assert.equal(win(1, 'de-DE'), 'ussystem');
  assert.equal(windowsUnits(''), null);
});
test('Linux: the place LC_MEASUREMENT names', () => {
  assert.equal(linuxUnits({ LANG: 'en_US.UTF-8' }), null);
  assert.equal(linuxUnits({ LC_MEASUREMENT: 'C.UTF-8' }), null);
  assert.equal(linuxUnits({ LC_MEASUREMENT: 'de_DE.UTF-8' }), 'metric');
  assert.equal(linuxUnits({ LC_MEASUREMENT: 'en_US.UTF-8' }), 'ussystem');
  assert.equal(linuxUnits({ LC_MEASUREMENT: 'en_GB.UTF-8' }), 'uksystem');
});
test('a setting that cannot be read is no choice', () => assert.equal(chosenUnits(() => { throw new Error('no'); }, 'darwin'), null));
