'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { attach, firstName, find, fit } = require('../name.js');
const { testKit } = require('./kit.js');

test('the first name of the account, and nothing for an account that is nobody', () => {
  for (const [full, want] of [['Sam Doe,,,', 'Sam'], ['Zoë', 'Zoë'], ['山田太郎,Room 1', '山田太郎'], ['Maximiliana-Alexandra Doe', null],
    ['Steam Deck User', null], ['deck', null], ['Guest', null], ['sam@example.com', null], ['', null], [',,,', null], ['1234', null], ['Live System User', null]])
    assert.equal(firstName(`x:x:1000:1000:${full}:/home/x:/bin/bash`), want, full);
  assert.equal(fit('a\nb\u202e c\0'), 'a b c'); assert.equal(fit('Sam the Magnificent One'), 'Sam the'); assert.equal(fit('  '), null);
});

test('an account kept elsewhere is asked for, and may not exist', () => {
  const file = 'root:x:0:0:root:/root:/bin/sh\nsam:x:1000:1000:Sam Doe:/home/sam:/bin/bash\n', got = [];
  const tools = { read: () => file, run: (cmd, args, _o, done) => { assert.deepEqual([cmd, args], ['getent', ['passwd', '5001']]); done(null, 'ana:*:5001:5001:Ana Roe:/home/ana:/bin/sh\n'); } };
  find(1000, n => got.push(n), tools); find(5001, n => got.push(n), tools); find(7, n => got.push(n), { read: () => { throw new Error('no'); }, run: (_c, _a, _o, done) => done(new Error('2')) });
  assert.deepEqual(got, ['Sam', 'Ana', null]);
});

test('a first name is offered on request only, never as a room identity or through Steam', () => {
  for (const os of ['windows', 'linux', 'macos']) {
    let focused = false, looked = false;
    const full = () => { looked = true; return 'Zoë K'; };
    const kit = testKit({ os, win: { isFocused: () => focused }, helper: { fullName: done => done(full()) } });
    attach(kit, { run: (_f, _a, _o, done) => done(null, full()), lookup: (_uid, done) => done(full().split(' ')[0]) });
    assert.deepEqual([kit.caps, kit.fields, kit.sent], [['firstName'], {}, []]);
    assert.equal(kit.page('identity.firstName').said.fail, 'denied');
    assert.equal(looked, false);
    focused = true;
    assert.equal(kit.page('identity.firstName').said.ok.name, 'Zoë');
    assert.deepEqual([kit.fields, kit.sent], [{}, []]);
  }
  for (const flags of [{ os: 'windows' }, { pkg: { store: 'steam' } }, { env: { BK_STEAM: 'standin' } }]) {
    const kit = testKit(flags); attach(kit);
    assert.deepEqual([kit.caps, kit.fields], [[], {}]);
  }
});
