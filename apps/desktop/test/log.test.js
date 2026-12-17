'use strict';
/* The log on the player's computer: it ends somewhere, survives a locked disk, and holds nobody's codes, names, or folders. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LogFile, clean, MAX } = require('../log.js');
const { detailsText } = require('../details.js');
const { mayName } = require('../sound.js');
const links = require('../links.js');

test('nothing personal is kept', () => {
  const home = 'C:\\Users\\Sam Smith';
  for (const [line, kept] of [
    ['download completed C:\\Users\\Sam Smith\\Downloads\\a.jpg', 'download completed ~\\Downloads\\a.jpg'],
    ['Error: EPERM file:///C:/Users/Sam%20Smith/x.js', 'Error: EPERM file:///~/x.js'],
    ['external https://x.com/intent?text=hello#a', 'external https://x.com/intent'],
    ['at bkapp://game/?room=BCDF&go=online', 'at bkapp://game/?room=…&go=online'],
    ['--room=BCDF bkart://open/?room=BCDF#moved=abc', '--room=… bkart://…'],
    ['404 https://billionaire-kart.okgodoit.com/s/AbCdEfGh12', '404 https://billionaire-kart.okgodoit.com/s/…'],
    ['at https://billionaire-kart.okgodoit.com/r/BCDF', 'at https://billionaire-kart.okgodoit.com/r/…'],
    ['at /save/' + '7656' + '0'.repeat(13) + '/file.json +bkroom BCDF', 'at /save/…/file.json +bkroom …'],
    ['two\n   lines', 'two | lines'],
  ]) assert.equal(clean(line, home), kept);
  assert.ok(clean('x'.repeat(5000)).length < 700);
  const at = 'https://billionaire-kart.okgodoit.com';
  for (const [url, kind] of [['/?room=BCDF', 'room'], ['/play?go=create', 'go=create'], ['/s/AbCdEfGh12', 's'], ['/#moved=secret', 'moved'], ['/', 'home']]) assert.equal(links.kind(at + url), kind);
});

test('two files of half a megabyte at most, and the end of the last run is read again', () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bk-log-')), 'logs');
  let log = new LogFile({ dir });
  for (let i = 0; i < 3000; i++) log.write('line', i, 'x'.repeat(500));
  assert.deepEqual(fs.readdirSync(dir).sort(), ['game.log', 'game.old.log']);
  for (const f of fs.readdirSync(dir)) assert.ok(fs.statSync(path.join(dir, f)).size <= MAX + 1000);
  log = new LogFile({ dir }); log.write('start');
  assert.match(log.tail().at(-2), /line 2999/); assert.match(log.tail().at(-1), /start$/); assert.equal(log.tail().length, 40);
  fs.writeFileSync(path.join(dir, 'file'), '');
  const none = new LogFile({ dir: path.join(dir, 'file', 'no') });
  none.write('still here'); assert.match(none.tail()[0], /still here/);
});

test('the details are what the app and the computer are, and the log', () => {
  const text = detailsText({ version: '1.0.0', build: '42', game: 'abc, shipped', store: 'direct', os: 'windows', osVersion: '10.0.26200', arch: 'x64', electron: '45.7.0', lastExit: { reason: 'crash', at: 0 }, lines: ['one', 'two'] });
  assert.equal(text, 'Billionaire Kart 1.0.0 (42)\nGame: abc, shipped\nSystem: Windows, 10.0.26200, x64\nElectron: 45.7.0\nLast time: crash, 1970-01-01T00:00:00.000Z\n\none\ntwo');
});

test('the names of the speakers, and no more', () => {
  assert.deepEqual([mayName('speaker-selection'), mayName('media', 'audio'), mayName('media', 'video'), mayName('media'), mayName('geolocation')], [true, true, false, false, false]);
});
