'use strict';
/* Message sizes (contract 3.2, amendment 5): per-command limits; an oversized request is answered, never dropped. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readMessage } = require('../message.js');

const msg = (o, pad = 0) => JSON.stringify(pad ? { ...o, args: { ...(o.args || {}), pad: 'x'.repeat(pad) } } : o);

test('a normal request and notice pass', () => {
  const r = readMessage(msg({ v: 1, id: 3, cmd: 'window.get', args: {} }));
  assert.equal(r.id, 3); assert.equal(r.m.cmd, 'window.get'); assert.deepEqual(r.args, {});
  const n = readMessage(msg({ v: 1, cmd: 'app.quit' }));
  assert.equal(n.id, null); assert.deepEqual(n.args, {});
});

test('limits are per command, and an oversized request is answered invalid', () => {
  assert.equal(readMessage(msg({ v: 1, id: 4, cmd: 'window.get', args: {} }, 70000)).error, 'invalid');
  assert.equal(readMessage(msg({ v: 1, id: 5, cmd: 'store.set', args: {} }, 2 * 1024 * 1024)).m.cmd, 'store.set');
  assert.equal(readMessage(msg({ v: 1, cmd: 'store.set', args: {} }, 3 * 1024 * 1024)).drop.startsWith('too large'), true);
  assert.equal(readMessage(msg({ v: 1, id: 6, cmd: 'share.open', args: {} }, 3 * 1024 * 1024)).m.cmd, 'share.open');
  assert.deepEqual(readMessage(msg({ v: 1, id: 7, cmd: 'share.open', args: {} }, 5 * 1024 * 1024)), { id: 7, error: 'invalid', message: 'oversize' });
  assert.equal(readMessage(msg({ v: 1, cmd: 'haptic.play', args: {} }, 70000)).drop.startsWith('too large'), true);
});

test('past 16 MB a request is still answered, read from its head; anything else there, and junk, is dropped', () => {
  const big = 'x'.repeat(17 * 1024 * 1024);
  assert.deepEqual(readMessage('{"v":1,"id":9,"cmd":"media.saveImage","args":{"b":"' + big + '"}}'), { id: 9, error: 'invalid', message: 'oversize' });
  assert.ok(readMessage('{"v":1,"cmd":"media.saveImage","args":{"b":"' + big + '"}}').drop);   // a notice
  assert.ok(readMessage('{"v":1,"id":0,"cmd":"x","args":{"b":"' + big + '"}}').drop);          // not an id
  assert.ok(readMessage('{"cmd":"x","v":1,"id":9,"args":{"b":"' + big + '"}}').drop);          // not the bridge's order
  for (const bad of [null, 42, 'not json', '{"v":2,"cmd":"x"}', '{"v":1}', '[]']) assert.ok(readMessage(bad).drop, String(bad));
  assert.deepEqual(readMessage('{"v":1,"id":1,"cmd":"x","args":[1]}').args, {});
});
