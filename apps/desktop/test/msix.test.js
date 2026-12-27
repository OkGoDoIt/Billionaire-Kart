'use strict';
/* The Microsoft Store's package: whole XML whatever the owner's names hold, and a version the Store takes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

test('the manifest and the version', async () => {
  const { manifest, storeVersion } = await import('../scripts/msix.mjs');
  const identity = { name: '123.Kart', publisher: 'CN="A & B", O=<x>', by: 'A & B', version: '1.0.5120.0' };
  const m = manifest({ ...identity, arch: 'x64' });
  const arm = manifest({ ...identity, arch: 'arm64' });
  assert.equal(arm, m.replace('ProcessorArchitecture="x64"', 'ProcessorArchitecture="arm64"'));
  assert.match(m, /Publisher="CN=&#34;A &#38; B&#34;, O=&#60;x&#62;" Version="1\.0\.5120\.0" ProcessorArchitecture="x64"/);
  assert.match(m, /Executable="Billionaire Kart\.exe"/); assert.match(m, /Protocol Name="bkart"/);
  assert.equal(storeVersion('1.0.1', '5120'), '1.0.5120.0');
  assert.throws(() => storeVersion('1.0.0', '70000'));
});

test('the local MSIX includes each Windows shell icon at its declared size', async () => {
  const { manifest } = await import('../scripts/msix.mjs');
  const xml = manifest({ name: '123.Kart', publisher: 'CN=Test', by: 'Test', version: '1.0.1.0', arch: 'arm64' });
  const logos = [...xml.matchAll(/assets\\([^\\<>"]+\.png)/g)];
  assert.equal(logos.length, 3);
  for (const [, file] of logos) {
    const png = readFileSync(join(__dirname, '../icons/msix', file));
    const size = file === 'StoreLogo.png' ? 50 : Number(/^Square(\d+)x/.exec(file)[1]);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size], file);
  }
});
