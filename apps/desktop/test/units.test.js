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
  assert.equal(linuxUnits({ LC_ALL: 'en_US.UTF-8' }), null);
  assert.equal(linuxUnits({ LC_ALL: 'C', LC_MEASUREMENT: 'en_US.UTF-8' }), null);
  assert.equal(linuxUnits({ LANG: 'en_US.UTF-8', LC_MEASUREMENT: 'fr_CA.UTF-8' }), 'metric');
  assert.equal(linuxUnits({ LANG: 'en_US.UTF-8' }), null);
  assert.equal(linuxUnits({ LC_MEASUREMENT: 'C.UTF-8' }), null);
  assert.equal(linuxUnits({ LC_MEASUREMENT: 'de_DE.UTF-8' }), 'metric');
  assert.equal(linuxUnits({ LC_MEASUREMENT: 'en_US.UTF-8' }), 'ussystem');
  assert.equal(linuxUnits({ LC_MEASUREMENT: 'en_GB.UTF-8' }), 'uksystem');
});
test('a setting that cannot be read is no choice', async () => {
  assert.equal(await chosenUnits(() => { throw new Error('no'); }, { platform: 'darwin' }), null);
  const win = run => chosenUnits(null, { platform: 'win32', env: {}, run });
  assert.equal(await win((_f, _a, _o, cb) => cb(new Error('no'))), null);
  assert.equal(await win(() => { throw new Error('no'); }), null);
  const out = '    iMeasure    REG_SZ    0\r\n    LocaleName    REG_SZ    en-US\r\n';
  assert.equal(await win((file, args, _o, cb) => { assert.equal(file, 'C:\\Windows\\System32\\reg.exe'); cb(null, out); }), 'metric');
  const t = Date.now();
  assert.equal(await win(() => {}), null, 'a tool that never answers is done without');
  assert.ok(Date.now() - t < 2000);
});
