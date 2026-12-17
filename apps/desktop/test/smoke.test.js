'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { smokeOptions, hasPicture, Smoke } = require('../smoke.js');

test('the smoke switch and its options', () => {
  assert.equal(smokeOptions(['/app']), null);
  assert.equal(smokeOptions(['/app', '--smokey']), null);
  assert.deepEqual(smokeOptions(['/app', '--smoke']), { out: null, timeoutMs: 120000, softwareGl: false });
  assert.deepEqual(smokeOptions(['/app', '--smoke=/tmp/r.json', '--smoke-timeout=300'], { BK_SOFTWARE_GL: '1' }), { out: '/tmp/r.json', timeoutMs: 300000, softwareGl: true });
  assert.equal(smokeOptions(['/app', '--smoke=C:\\ci\\r.json']).out, 'C:\\ci\\r.json');
  assert.equal(smokeOptions(['/app', '--smoke', '--smoke-race']).race, true);
  for (const bad of ['--smoke=r.json', '--smoke=/tmp/r.txt', '--smoke=../r.json']) assert.equal(smokeOptions(['/app', bad]).out, null, bad);
  for (const bad of ['--smoke-timeout=1', '--smoke-timeout=abc', '--smoke-timeout=99999']) assert.equal(smokeOptions(['/app', '--smoke', bad]).timeoutMs, 120000, bad);
});

test('a blank picture is not a picture', () => {
  const flat = Buffer.alloc(400 * 300 * 4, 0x20);
  assert.equal(hasPicture(flat), false);
  const art = Buffer.from(flat);
  for (let i = 0; i < art.length; i += 4) { art[i] = i % 251; art[i + 1] = (i >> 3) % 241; art[i + 2] = (i >> 5) % 239; }
  assert.equal(hasPicture(art), true);
  assert.equal(hasPicture(null), false);
});

test('one line, exit 1 with the reason: timeout, broken copy, or a console error', async () => {
  const lines = [];
  const mk = (timeoutMs = 50) => new Smoke({ opts: { timeoutMs, softwareGl: false, out: null }, build: 'abc1234', version: '1.0.0', os: 'linux', arch: 'x64', report: (l, c) => lines.push([l, c]) });
  mk(20);
  await new Promise(r => setTimeout(r, 60));
  assert.equal(lines[0][1], 1);
  assert.match(lines[0][0].reason, /^timeout: no app.ready after 0 s$/);
  assert.equal(lines[0][0].build, 'abc1234');
  const s = mk(5000);
  s.onGone('crashed'); s.onGone('again');
  assert.equal(lines.length, 2);                               // reported once
  assert.equal(lines[1][0].reason, 'renderer gone: crashed');
  const c = mk(5000);
  c.onConsole('error', 'Uncaught TypeError: x', 'bkapp://game/src/main.js');
  c.win = { webContents: {
    executeJavaScript: async () => ({ renderer: 'ANGLE (SwiftShader)', drawing: true, frames: 9, webgl2: true }),
    capturePage: async () => ({ getSize: () => ({ width: 2, height: 2 }), toBitmap: () => { const b = Buffer.alloc(4000 * 4); for (let i = 0; i < b.length; i++) b[i] = (i * 37) & 255; return b; } }),
  } };
  await c.onReady();
  assert.equal(lines[2][1], 1);
  assert.match(lines[2][0].reason, /^console: Uncaught TypeError/);
  const ok = mk(5000);
  ok.win = c.win;
  await ok.onReady();
  assert.equal(lines[3][1], 0);
  assert.equal(lines[3][0].ok, true);
  assert.equal(lines[3][0].renderer, 'ANGLE (SwiftShader)');
  assert.equal(typeof lines[3][0].ms, 'number');
});
