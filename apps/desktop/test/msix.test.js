'use strict';
/* The Microsoft Store's package: whole XML whatever the owner's names hold, and a version the Store takes. */
const test = require('node:test');
const assert = require('node:assert/strict');

test('the manifest and the version', async () => {
  const { manifest, storeVersion } = await import('../scripts/msix.mjs');
  const m = manifest({ name: '123.Kart', publisher: 'CN="A & B", O=<x>', by: 'A & B', version: '1.0.5120.0', arch: 'x64' });
  assert.match(m, /Publisher="CN=&#34;A &#38; B&#34;, O=&#60;x&#62;" Version="1\.0\.5120\.0" ProcessorArchitecture="x64"/);
  assert.match(m, /Executable="Billionaire Kart\.exe"/); assert.match(m, /Protocol Name="bkart"/);
  assert.equal(storeVersion('1.0.1', '5120'), '1.0.5120.0');
  assert.throws(() => storeVersion('1.0.0', '70000'));
});
