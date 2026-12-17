'use strict';
/* The jump list, one answer for each use of the Share window, the first name, and what calls a player back. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { jumpItems, shared, shareWindow, firstName, BACK_MS, LONGEST_MS } = require('../windows.js');
const { Attention, GAP_MS } = require('../attention.js');
const { fromScheme } = require('../links.js');
const LIVE = 'https://billionaire-kart.okgodoit.com';

test('the jump list: what can be gone on with first, and every item a link the app takes', () => {
  assert.deepEqual(jumpItems(null).map(i => i[0]), ['Quick Race', 'Grand Prix', 'Time Trial', 'Race with Friends', 'Find a Race']);
  const all = jumpItems({ room: { code: 'BCDF', title: 'Sam’s room' }, cup: { title: 'Seed Cup', race: 2, races: 4 } });
  assert.deepEqual(all.slice(0, 3), [['Back to Room', 'bkart://open/?room=BCDF'], ['Continue Cup', 'bkart://open/?go=cup'], null]);
  for (const i of all) if (i) assert.ok(fromScheme(i[1], LIVE), i[1]);
  assert.equal(jumpItems({ room: { code: '" --x' } }).length, 5);
});

test('the right mouse button: only in a text field', () => {
  const { editItems } = require('../edit-menu.js');
  assert.equal(editItems({ isEditable: false, editFlags: { canCopy: true } }), null);
  assert.deepEqual(editItems({ isEditable: true, editFlags: { canPaste: true, canSelectAll: true } }).filter(i => i.enabled).map(i => i.role), ['paste', 'selectAll']);
});

test('what may be shared', () => {
  const png = Buffer.from('\x89PNG\r\n', 'latin1').toString('base64');
  assert.deepEqual(shared({ title: 'T', text: ' hi ', url: LIVE + '/r/BCDF' }, LIVE), { title: 'T', text: 'hi', url: LIVE + '/r/BCDF', picture: null });
  assert.equal(shared({ image: { mime: 'image/png', base64: png, name: '..\\x.exe' } }, LIVE).picture.name.endsWith('.png'), true);
  assert.equal(shared({ title: 'Sam’s room', url: LIVE + '/r/BCDF', thumb: { mime: 'image/png', base64: png } }, LIVE).thumb.toString('latin1').slice(1, 4), 'PNG');
  assert.equal('thumb' in shared({ url: LIVE + '/r/BCDF', thumb: { mime: 'image/png', base64: 'aGk=' } }, LIVE), false);
  for (const bad of [{}, { url: 'file:///C:/x' }, { url: 'javascript:1' }, { text: 'x', image: { mime: 'image/png', base64: 'aGk=' } }]) assert.equal(shared(bad, LIVE), null);
  assert.ok(shared({ url: 'http://localhost:5210/r/BCDF' }, 'http://localhost:5210'));
});

test('the Share window always comes to one answer', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const use = () => { const u = { off: 0 }; u.answer = shareWindow({ open: tell => { u.tell = tell; return u.opens !== false; }, onFocus: fn => { u.focus = fn; return () => { u.off++; }; } }); return u; };
  let u = use(); u.tell('chosen', 'Mail'); u.tell('cancelled'); assert.deepEqual(await u.answer, { result: 'shared', via: 'Mail' }); assert.equal(u.off, 1);
  u = use(); u.tell('cancelled'); assert.deepEqual(await u.answer, { result: 'cancelled' });
  u = use(); u.focus(); t.mock.timers.tick(BACK_MS); assert.deepEqual(await u.answer, { result: 'cancelled' }, 'the game is in front again and nothing was said');
  u = use(); u.focus(); t.mock.timers.tick(BACK_MS - 1); u.tell('chosen', ''); assert.deepEqual(await u.answer, { result: 'shared' });
  u = use(); t.mock.timers.tick(LONGEST_MS); assert.deepEqual(await u.answer, { result: 'cancelled' });
  u = use(); u.tell('failed'); assert.equal(await u.answer, null);
  assert.equal(await shareWindow({ open: () => false, onFocus: () => () => {} }), null);
});

test('a first name, and nothing that is not one', () => {
  for (const [full, name] of [['Sam Smith', 'Sam'], ['Smith, Sam J.', 'Sam'], ['  Zoë  ', 'Zoë'], ['Jean-Luc Picard', 'Jean-Luc'], ['O’Neil Sam', 'O’Neil'], ['李 小龍', '李'],
    ['', null], ['Admin', null], ['sam42', null], ['sam@example.com', null], ['WORK\\sam', null], ['Bartholomewandhisbrothers X', null], [null, null]]) assert.equal(firstName(full), name, String(full));
});

test('who joined, and that the race starts: one at a time, and gone when the player is back', () => {
  let now = 0; const shown = [], flashes = []; let closed = 0, front = 0;
  const a = new Attention({ now: () => now, flash: on => flashes.push(on), front: () => front++, notify: (text, pressed) => { shown.push(text); a.press = pressed; return () => closed++; } });
  a.host = true;
  a.tell({ kind: 'joined', count: 1, who: 'Sam', title: 'Pat’s room' });
  now += 1000; a.tell({ kind: 'joined', count: 2, who: 'Kim', title: 'Pat’s room' });
  a.tell({ kind: 'joined', count: 1, who: null, title: 'Pat’s room' });
  assert.deepEqual(shown, [{ title: 'Sam joined your room', body: '' }]);
  a.tell({ kind: 'starting', count: 2, who: null, title: 'Pat’s room' });
  assert.deepEqual(shown.at(-1), { title: 'Your race is starting', body: 'Pat’s room' }); assert.equal(closed, 1);
  a.press(); assert.equal(front, 1);
  a.tell({ kind: 'clear', count: 0, who: null, title: '' });
  assert.equal(closed, 2); assert.equal(flashes.at(-1), false);
  a.host = false; now += GAP_MS;
  a.tell({ kind: 'joined', count: 1, who: 'Kim', title: 'Sam’s room' });
  assert.equal(shown.at(-1).title, 'Kim joined Sam’s room');
});

test('the Windows runner chooses only the open Share item after the picture, even when another window has the keyboard', t => {
  const fs = require('node:fs'), { join } = require('node:path');
  const { driveMenus } = require('../scripts/windows-check-app');
  const profile = fs.mkdtempSync(join(require('node:os').tmpdir(), 'bk-menu-'));
  t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['setInterval'] });
  const win = { webContents: {} }, events = [];
  class Menu extends require('node:events').EventEmitter {
    popup(options) { assert.equal(options.window, win); }
    closePopup(window) { assert.equal(window, win); events.push('closed'); this.emit('menu-will-close'); }
  }
  driveMenus(Menu, profile);
  const menu = new Menu();
  const share = { label: 'Share…', enabled: true, visible: true, click: (_, window, contents) => {
    assert.equal(window, win); assert.equal(contents, win.webContents); events.push('share');
  } };
  menu.items = [{ label: 'Copy Link', click: () => assert.fail('wrong item') }, share];
  menu.popup({ window: win });
  const file = join(profile, 'share-menu');
  assert.ok(!fs.existsSync(file + '.open'));
  menu.emit('menu-will-show');
  assert.ok(fs.existsSync(file + '.open'));
  t.mock.timers.tick(5000);
  assert.deepEqual(events, []);
  fs.writeFileSync(file + '.choose', '');
  t.mock.timers.tick(1000);
  assert.deepEqual(events, ['share', 'closed']);
  assert.ok(fs.existsSync(file + '.closed'));
  share.enabled = false;
  menu.popup({ window: win }); menu.emit('menu-will-show'); t.mock.timers.tick(1000);
  assert.deepEqual(events, ['share', 'closed']);
});
