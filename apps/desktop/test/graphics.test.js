'use strict';
/* A graphics card that lets the game down: what the next start does, and when the page or the app starts again. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Graphics, WEEK_MS, RESTART_GAP_MS, AGAIN_MS } = require('../graphics.js');

const GPU = { type: 'GPU', reason: 'crashed', exitCode: 11 };
function rig(platform = 'win32') {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bk-graphics-')), 'graphics.json');
  const r = { now: 1e12, webgl: 'enabled', file };
  r.start = (electron = '45') => new Graphics({ file, electron, platform, status: () => r.webgl, now: () => r.now });
  return r;
}

test('two deaths in one run: the next start draws another way, until Electron changes or a week has passed', () => {
  for (const [platform, use] of [['win32', 'gl'], ['linux', 'vulkan'], ['darwin', null]]) {
    const r = rig(platform), want = use ? [['use-angle', use]] : [];
    let g = r.start();
    assert.deepEqual(g.switches(), []);
    g.gone(GPU); g.gone({ type: 'Utility', reason: 'crashed' }); g.gone({ type: 'GPU', reason: 'clean-exit' });
    assert.deepEqual(r.start().switches(), [], 'once is nothing, and neither is a driver that was replaced');
    g.gone(GPU);
    g = r.start(); assert.deepEqual(g.switches(), want); g.ready();
    g = r.start(); assert.deepEqual(g.switches(), want, 'and the one after it'); g.ready();
    assert.deepEqual(r.start('46').switches(), []);
    r.now += WEEK_MS + 1;
    assert.deepEqual(r.start().switches(), []);
  }
});

test('another way that does not work either is not tried again', () => {
  const r = rig();
  let g = r.start(); g.gone(GPU); g.gone(GPU);
  r.start().switches();                                   // it never got to the title
  g = r.start(); assert.deepEqual(g.switches(), []);
  g.gone(GPU); g.gone(GPU);
  assert.deepEqual(r.start().switches(), []);

  const q = rig();
  g = q.start(); g.gone(GPU); g.gone(GPU);
  g = q.start(); g.switches(); g.ready(); g.gone(GPU); g.gone(GPU);   // it got there, and then died the same way
  g = q.start(); assert.deepEqual(g.switches(), []); g.gone(GPU); g.gone(GPU);
  assert.deepEqual(q.start().switches(), []);
});

test('a lost picture: the page first, then the app, and never the app twice in a row', () => {
  const r = rig();
  let g = r.start();
  assert.equal(g.lost(), 'reload');
  r.now += AGAIN_MS + 1; assert.equal(g.lost(), 'reload');
  r.now += 1000; assert.equal(g.lost(), 'restart');
  g = r.start(); r.webgl = 'unavailable_off';
  assert.equal(g.lost(), 'ask');
  r.now += RESTART_GAP_MS; assert.equal(g.lost(), 'restart');
});

test('a damaged note, or a folder that takes none, changes nothing', () => {
  const r = rig();
  fs.writeFileSync(r.file, '{"electron":"45","use":"--no-sandbox","trying":1}');
  assert.deepEqual(r.start().switches(), []);
  const g = new Graphics({ file: path.join(r.file, 'no', 'such'), electron: '45', platform: 'win32', now: () => r.now });
  g.gone(GPU); g.gone(GPU); assert.equal(g.lost(), 'reload');
});
