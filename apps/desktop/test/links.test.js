'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fromScheme, fromArgv } = require('../links.js');

const LIVE = 'https://billionaire-kart.okgodoit.com';

test('bkart://open links become URLs on the live origin', () => {
  assert.equal(fromScheme('bkart://open/?room=BCDF', LIVE), LIVE + '/?room=BCDF');
  assert.equal(fromScheme('bkart://open', LIVE), LIVE + '/');
  assert.equal(fromScheme('bkart://open/s/abc123', LIVE), LIVE + '/s/abc123');
  assert.equal(fromScheme('bkart://open/#moved=xyz', LIVE), LIVE + '/#moved=xyz');
  assert.equal(fromScheme('bkart://open/?room=BCDF', 'http://localhost:5210'), 'http://localhost:5210/?room=BCDF');
});

test('anything else is refused', () => {
  for (const bad of ['bkart://evil/?room=BCDF', 'bkart://open//evil.example/', 'bkart://open/../x', 'https://x.example/', 'bkart:open', 'bkart://open@evil.example/', 'bkart://open/' + 'a'.repeat(60001)])
    assert.equal(fromScheme(bad, LIVE), null, bad.slice(0, 40));
});

test('the command line: one bkart link, or a valid --room', () => {
  assert.equal(fromArgv(['/app/electron', '.', 'bkart://open/?c=abcdefghij'], LIVE), LIVE + '/?c=abcdefghij');
  assert.equal(fromArgv(['/app', '--room=BCDF'], LIVE), LIVE + '/?room=BCDF');
  assert.equal(fromArgv(['/app', '--room=ABCD'], LIVE), null);   // vowels are never in a room code
  assert.equal(fromArgv(['/app', '--room=bcdf'], LIVE), null);
  assert.equal(fromArgv(['/app', 'https://evil.example/', '--other'], LIVE), null);
  assert.equal(fromArgv(null, LIVE), null);
});
