'use strict';
/* What the downloaded Mac app decides by itself (mac.js): the suggested name, the Dock's menu, and what is shared. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { firstName, dockItems, shareItem } = require('../mac.js');

test('the suggested name is the first word of a person\'s name, whole, and never an account\'s', () => {
  for (const [full, want] of [['Sam Rivera\n', 'Sam'], ['  Zoë  K', 'Zoë'], ['山田太郎', '山田太郎'], ['Mary-Jane Watson', 'Mary-Jane'],
    ['Administrator', null], ['Guest User', null], ['admin', null], ['', null], [undefined, null], ['1234', null], ['Wolfeschlegelsteinhausen B', null]]) assert.equal(firstName(full), want, String(full));
});

test('the Dock offers the room and the cup to go back to, and the three ways in', () => {
  const O = 'https://x.example', labels = s => dockItems(s, O).map(i => i ? i.label : '-');
  assert.deepEqual(labels(null), ['Race with Friends', 'Quick Race', 'Time Trial']);
  const all = dockItems({ room: { code: 'BCDF', title: 'Sam’s room' }, cup: { title: 'Disruption Cup', race: 2, races: 4 }, track: null }, O);
  assert.deepEqual(all.filter(Boolean).map(i => i.link), [O + '/?room=BCDF', O + '/play?go=cup', O + '/play?go=friends', O + '/play?go=quick', O + '/play?go=trial']);
  assert.equal(all[2], null);
  assert.deepEqual(labels({ room: { code: '../x' } }), labels(null));
});

test('a link is shared as a link, a picture as a file with the link in its words, and nothing else at all', () => {
  const jpg = { mime: 'image/jpeg', base64: Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64'), name: '../a:b.png' };
  const files = [], write = p => { files.push(p.name); return '/tmp/' + p.name; };
  assert.deepEqual(shareItem({ text: 'Join my room', url: 'https://x.example/?room=BCDF' }, write), { url: 'https://x.example/?room=BCDF', sharing: { texts: ['Join my room'], urls: ['https://x.example/?room=BCDF'] } });
  const card = shareItem({ text: 'Fifth', url: 'https://x.example/s/abc', image: jpg }, write);
  assert.deepEqual(card, { url: 'https://x.example/s/abc', sharing: { filePaths: ['/tmp/' + files[0]], texts: ['Fifth https://x.example/s/abc'] } });
  assert.match(files[0], /^[^/:]+\.jpg$/);
  assert.equal(shareItem({ image: jpg }, () => null), null, 'no file, no share');
  assert.equal(shareItem({ image: { ...jpg, base64: 'aGVsbG8=' } }, write), null, 'not a picture');
  for (const bad of [{}, { url: 'file:///etc/passwd' }, { url: 'javascript:alert(1)' }, { url: 'http://x.example/' }, { url: 7 }]) assert.equal(shareItem(bad, write), null, JSON.stringify(bad));
  assert.ok(shareItem({ url: 'http://localhost:5350/?room=BCDF' }, write, 'http://localhost:5350'));
});
