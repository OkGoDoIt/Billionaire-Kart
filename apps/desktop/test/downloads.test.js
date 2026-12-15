'use strict';
/* Downloads go to a free name in the Downloads folder: never over an existing file, never outside the folder. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { downloadPath } = require('../downloads.js');

test('a free name: the file itself, then (2), (3), skipping ones another download is writing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-dl-'));
  try {
    assert.equal(downloadPath(dir, 'card.jpg'), path.join(dir, 'card.jpg'));
    fs.writeFileSync(path.join(dir, 'card.jpg'), 'x');
    assert.equal(downloadPath(dir, 'card.jpg'), path.join(dir, 'card (2).jpg'));
    const busy = new Set([path.join(dir, 'card (2).jpg')]);
    assert.equal(downloadPath(dir, 'card.jpg', f => busy.has(f)), path.join(dir, 'card (3).jpg'));
    for (const bad of ['../../evil.jpg', '/etc/passwd', 'a\\b.jpg', '..', '', null]) {
      assert.equal(path.dirname(downloadPath(dir, bad)), dir, String(bad));
    }
    assert.equal(downloadPath(dir, ''), path.join(dir, 'download'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('only the game\'s own picture is saved without asking (amendment 9)', () => {
  const { checkPicture, MAX_BYTES } = require('../downloads.js');
  const origins = new Set(['https://billionaire-kart.okgodoit.com', 'bkapp://game', 'http://localhost:5210']);
  const ok = { url: 'blob:bkapp://game/1b2c-33', mime: 'image/jpeg', total: 105889, name: 'billionaire-kart-silicon-valley.jpg', origins, last: 0, now: 100000 };
  assert.deepEqual(checkPicture(ok), { ok: true, name: 'billionaire-kart-silicon-valley.jpg' });
  assert.equal(checkPicture({ ...ok, url: 'blob:https://billionaire-kart.okgodoit.com/uuid' }).ok, true);
  assert.equal(checkPicture({ ...ok, url: 'blob:http://localhost:5210/uuid' }).ok, true);
  assert.deepEqual(checkPicture({ ...ok, mime: 'image/png', name: 'card.exe' }), { ok: true, name: 'card.png' });   // the type names the extension
  assert.deepEqual(checkPicture({ ...ok, name: 'run.command' }), { ok: true, name: 'run.jpg' });
  for (const [why, o] of [
    ['another site', { url: 'blob:https://evil.example/uuid' }],
    ['a plain https file', { url: 'https://billionaire-kart.okgodoit.com/s/abc.jpg' }],
    ['a data URL', { url: 'data:image/jpeg;base64,AAAA' }],
    ['another local port', { url: 'blob:http://localhost:5212/uuid' }],
    ['a program', { mime: 'application/x-msdownload' }],
    ['a page', { mime: 'text/html' }],
    ['no type', { mime: '' }],
    ['empty or unknown size', { total: 0 }],
    ['too large', { total: MAX_BYTES + 1 }],
    ['too soon', { last: 99000 }],
  ]) assert.equal(checkPicture({ ...ok, ...o }).ok, false, why);
  assert.equal(checkPicture({ ...ok, last: 98000 }).ok, true);   // 2 s later is fine
});
