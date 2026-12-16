'use strict';
/* The Windows app's own update: only the file that was promised is ever kept, and only an installed copy installs it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { bring, tidy, installed, nameOf } = require('../win-update.js');

const DATA = Buffer.from('a new installer'), release = { version: '1.0.1', build: 7, url: 'https://x/', size: DATA.length, sha256: createHash('sha256').update(DATA).digest('hex') };
const parts = data => async () => (async function* () { yield data.subarray(0, 4); yield data.subarray(4); })();

test('the file is kept only when it is whole and the one that was promised', async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bk-win-')), 'update'), left = () => fs.readdirSync(dir);
  for (const bad of [Buffer.from('a new installeR'), DATA.subarray(0, 9), Buffer.concat([DATA, DATA])]) { await assert.rejects(bring(release, dir, parts(bad))); assert.ok(!left().some(f => f.endsWith('.exe'))); }
  await assert.rejects(bring(release, dir, async () => { throw new Error('offline'); }));
  const file = await bring(release, dir, parts(DATA));
  assert.deepEqual([path.basename(file), fs.readFileSync(file, 'utf8'), left()], [nameOf(7), 'a new installer', [nameOf(7)]]);
  assert.equal(await bring(release, dir, async () => { throw new Error('not fetched again'); }), file);
  const next = await bring({ ...release, build: 8 }, dir, parts(DATA));
  assert.deepEqual(left(), [path.basename(next)], 'the older one is gone');
  tidy(dir, 7); assert.equal(left().length, 1); tidy(dir, 8); assert.equal(left().length, 0); tidy(dir + 'x', 1);
});

test('an unpacked copy is not the installer’s to replace', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-win-')), exe = path.join(dir, 'Billionaire Kart.exe');
  assert.equal(installed(exe), false);
  fs.writeFileSync(path.join(dir, 'unins000.exe'), ''); assert.equal(installed(exe), true);
});
