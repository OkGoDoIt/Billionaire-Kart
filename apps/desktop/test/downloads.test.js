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
