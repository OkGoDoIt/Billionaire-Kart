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

test('only paths the game reads are taken', () => {
  for (const bad of ['bkart://open/admin', 'bkart://open/admin/users', 'bkart://open/api/rooms', 'bkart://open/s/', 'bkart://open/s/a/b', 'bkart://open/t/x/y/', 'bkart://open/index.html'])
    assert.equal(fromScheme(bad, LIVE), null, bad);
  assert.equal(fromScheme('bkart://open/t/silicon-valley/', LIVE), LIVE + '/t/silicon-valley/');
});

test('a link the page hands back with nav.goLive is checked as a link from outside (amendment 11)', () => {
  const { fromPage } = require('../links.js');
  const DEV = 'http://localhost:5210';
  assert.equal(fromPage(LIVE + '/?room=BCDF', LIVE), LIVE + '/?room=BCDF');
  assert.equal(fromPage(LIVE + '/s/abcdefghij', LIVE), LIVE + '/s/abcdefghij');
  assert.equal(fromPage(LIVE + '/?c=abcdefghij#x', LIVE), LIVE + '/?c=abcdefghij#x');
  assert.equal(fromPage(DEV + '/?room=BCDF', DEV), DEV + '/?room=BCDF');
  assert.equal(fromPage(LIVE + '/?room=BCDF', DEV), DEV + '/?room=BCDF');   // the public site's link, on a debug live origin
  for (const bad of [
    'https://evil.example/?room=BCDF', 'http://billionaire-kart.okgodoit.com/?room=BCDF', LIVE + ':8443/?room=BCDF',
    'https://user:pw@billionaire-kart.okgodoit.com/', LIVE + '/admin', LIVE + '/api/x', 'bkapp://game/?room=BCDF',
    'javascript:alert(1)', 'bkart://open/?room=BCDF', 'not a url', LIVE + '/?' + 'a'.repeat(60001), null, 42, {},
  ]) assert.equal(fromPage(bad, LIVE), null, String(bad).slice(0, 50));
  assert.equal(fromPage('http://localhost:5212/?room=BCDF', DEV), null);   // another local port is not the live origin
});

test('the command line: one bkart link, or a valid --room', () => {
  assert.equal(fromArgv(['/app/electron', '.', 'bkart://open/?c=abcdefghij'], LIVE), LIVE + '/?c=abcdefghij');
  assert.equal(fromArgv(['/app', '--room=BCDF'], LIVE), LIVE + '/?room=BCDF');
  assert.equal(fromArgv(['/app', '--room=ABCD'], LIVE), null);   // vowels are never in a room code
  assert.equal(fromArgv(['/app', '--room=bcdf'], LIVE), null);
  assert.equal(fromArgv(['/app', 'https://evil.example/', '--other'], LIVE), null);
  assert.equal(fromArgv(null, LIVE), null);
});

test('only room and Online links need the live game', () => {
  const { wantsLive } = require('../links.js');
  assert.equal(wantsLive(LIVE + '/?room=BCDF'), true);
  assert.equal(wantsLive(LIVE + '/?go=online'), true);
  assert.equal(wantsLive(LIVE + '/?go=title'), false);
  assert.equal(wantsLive(LIVE + '/s/abc123'), false);
  assert.equal(wantsLive(LIVE + '/#moved=xyz'), false);
  assert.equal(wantsLive('not a url'), false);
  // the page's own rule: the code trimmed and upper-cased, only on the path /
  assert.equal(wantsLive(LIVE + '/?room=bcdf'), true);
  assert.equal(wantsLive(LIVE + '/?room=%20BCDF%20'), true);
  assert.equal(wantsLive(LIVE + '/?room=hello'), false);
  assert.equal(wantsLive(LIVE + '/?room='), false);
  assert.equal(wantsLive(LIVE + '/s/?room=BCDF'), false);
  assert.equal(wantsLive(LIVE + '/t/x/?go=online'), false);
});

test('Linux desktop entry: quoted, hidden from menus, handles bkart, written once', () => {
  const { desktopEntry, installDesktopEntry } = require('../links.js');
  const text = desktopEntry('/home/deck/Games/Billionaire Kart-linux-x64/billionaire-kart', '/x/icon.png');
  assert.match(text, /^Exec="\/home\/deck\/Games\/Billionaire Kart-linux-x64\/billionaire-kart" %u$/m);
  assert.match(text, /^MimeType=x-scheme-handler\/bkart;$/m);
  assert.match(text, /^NoDisplay=true$/m);
  assert.match(desktopEntry('/a/$b"c%d'), /^Exec="\/a\/\\\\\$b\\\\"c%%d" %u$/m);
  const files = new Map(); let writes = 0;
  const fs = { existsSync: f => files.has(f), readFileSync: f => files.get(f), mkdirSync() {}, writeFileSync: (f, t) => { writes++; files.set(f, t); } };
  // the entry is written only on Linux, so the test uses Linux paths on every OS the suite runs on
  const args = { env: { XDG_DATA_HOME: '/data' }, home: '/home/p', exe: '/opt/bk/billionaire-kart', fs, path: require('node:path').posix };
  assert.equal(installDesktopEntry(args), true);
  assert.equal(installDesktopEntry(args), true);
  assert.deepEqual([...files.keys()], ['/data/applications/billionaire-kart.desktop']);
  assert.equal(writes, 1);
  assert.notEqual(installDesktopEntry({ ...args, exe: 'relative/path' }), true);
  assert.equal(installDesktopEntry({ ...args, env: {}, fs }), true);
  assert.ok(files.has('/home/p/.local/share/applications/billionaire-kart.desktop'));
});
