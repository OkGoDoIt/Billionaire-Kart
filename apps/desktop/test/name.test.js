'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { attach, firstName, find, fit } = require('../name.js');
const { testKit } = require('./kit.js');

test('the first name of the account, and nothing for an account that is nobody', () => {
  for (const [full, want] of [['Sam Doe,,,', 'Sam'], ['Zoë', 'Zoë'], ['山田太郎,Room 1', '山田太郎'], ['Maximiliana-Alexandra Doe', null],
    ['Steam Deck User', null], ['deck', null], ['Guest', null], ['', null], [',,,', null], ['1234', null], ['Live System User', null]])
    assert.equal(firstName(`x:x:1000:1000:${full}:/home/x:/bin/bash`), want, full);
  assert.equal(fit('a\nb\u202e c\0'), 'a b c'); assert.equal(fit('Sam the Magnificent One'), 'Sam the'); assert.equal(fit('  '), null);
});

test('an account kept elsewhere is asked for, and may not exist', () => {
  const file = 'root:x:0:0:root:/root:/bin/sh\nsam:x:1000:1000:Sam Doe:/home/sam:/bin/bash\n', got = [];
  const tools = { read: () => file, run: (cmd, args, _o, done) => { assert.deepEqual([cmd, args], ['getent', ['passwd', '5001']]); done(null, 'ana:*:5001:5001:Ana Roe:/home/ana:/bin/sh\n'); } };
  find(1000, n => got.push(n), tools); find(5001, n => got.push(n), tools); find(7, n => got.push(n), { read: () => { throw new Error('no'); }, run: (_c, _a, _o, done) => done(new Error('2')) });
  assert.deepEqual(got, ['Sam', 'Ana', null]);
});

test('only on Linux', () => { const kit = testKit({ os: 'windows' }); attach(kit); assert.deepEqual([kit.caps, kit.fields], [[], {}]); });
