'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { syncBuiltinESMExports } = require('node:module');

test('a Windows CRLF checkout can compile the desktop language catalog', async t => {
  // The packager imports the shared extractor, including multiline store
  // descriptions and the marked section in the Linux installer.
  const original = fs.readFileSync;
  const read = t.mock.method(fs, 'readFileSync', (...args) => {
    const data = original(...args);
    return typeof data === 'string' ? data.replace(/\r?\n/g, '\r\n') : data;
  });
  syncBuiltinESMExports();
  t.after(() => { read.mock.restore(); syncBuiltinESMExports(); });
  const { readCatalogs } = await import('../../../tools/i18n/native.mjs');
  const { linuxInstaller } = await import('../../../tools/i18n/native-installer.mjs');
  const { descriptions } = await import('../scripts/msix.mjs');
  const catalogs = readCatalogs();
  assert.ok(descriptions(catalogs).vi);
  linuxInstaller(catalogs, false);
});
