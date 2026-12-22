'use strict';
/* The game in a Linux desktop's menus, and what the .deb holds. */
const test = require('node:test');
const assert = require('node:assert/strict');
const realFs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ACTIONS, desktopEntry, installDesktopEntry } = require('../linux-entry.js');
const { fromScheme } = require('../links.js');

const value = (text, key) => new RegExp(`^${key}=(.*)$`, 'm').exec(text)?.[1];
/* A pretend disk: the entry is written only on Linux, and the suite runs on every system. */
function disk(files = {}) {
  const all = new Map(Object.entries(files)), d = { all, writes: 0 };
  d.fs = { existsSync: f => all.has(f), readFileSync: f => all.get(f), mkdirSync() {}, writeFileSync: (f, t) => { d.writes++; all.set(f, t); }, rmSync: f => all.delete(f) };
  return d;
}
const MINE = '/home/p/.local/share/applications/billionaire-kart.desktop', SYSTEM = '/usr/share/applications/billionaire-kart.desktop';
const OLD = '[Desktop Entry]\nType=Application\nName=Billionaire Kart\nExec="/home/p/Billionaire Kart-linux-x64/billionaire-kart" %u\nTerminal=false\nNoDisplay=true\nCategories=Game;\nMimeType=x-scheme-handler/bkart;\n';
const at = (d, more = {}) => installDesktopEntry({ env: {}, home: '/home/p', exe: '/home/p/Games/Billionaire Kart-linux-x64/billionaire-kart.bin', icon: '/x/icon.png', fs: d.fs, ...more });

test('the entry: quoted, with the ways to play, each a link the app takes', () => {
  const text = desktopEntry({ exe: '/home/deck/Billionaire Kart-linux-x64/billionaire-kart', icon: '/x/icon.png' });
  assert.equal(value(text, 'Exec'), '"/home/deck/Billionaire Kart-linux-x64/billionaire-kart" %u');
  assert.equal(value(text, 'MimeType'), 'x-scheme-handler/bkart;'); assert.equal(value(text, 'NoDisplay'), undefined);
  assert.equal(value(text, 'Actions'), 'quick;gp;trial;friends;find;');
  const links = [...text.matchAll(/^\[Desktop Action (\w+)\]\nName=(.+)\nExec=.*? "(bkart:\S+)"$/gm)];
  assert.deepEqual(links.map(m => [m[1], m[2]]), ACTIONS);
  for (const [, id, , link] of links) assert.equal(fromScheme(link, 'https://x.example'), 'https://x.example/?go=' + id);
  assert.match(desktopEntry({ exe: '/a/$b"c%d' }), /^Exec="\/a\/\\\\\$b\\\\"c%%d" %u$/m);
  assert.equal(value(desktopEntry({ exe: 'billionaire-kart', icon: 'billionaire-kart' }), 'Exec'), 'billionaire-kart %u');
  const hidden = desktopEntry({ exe: '/x/billionaire-kart', hidden: true }); assert.equal(value(hidden, 'NoDisplay'), 'true'); assert.doesNotMatch(hidden, /Action/);
});

test('a folder writes its own once, pointing at the launcher, and again when it has moved', () => {
  const d = disk({ [MINE]: OLD });
  assert.deepEqual([at(d), at(d), d.writes], [true, true, 1]);
  assert.equal(value(d.all.get(MINE), 'Exec'), '"/home/p/Games/Billionaire Kart-linux-x64/billionaire-kart" %u');
  assert.equal(at(d, { exe: '/mnt/sd/billionaire-kart.bin' }), true); assert.match(d.all.get(MINE), /"\/mnt\/sd\/billionaire-kart"/);
  assert.equal(at(d, { env: { XDG_DATA_HOME: '/data' } }), true); assert.ok(d.all.has('/data/applications/billionaire-kart.desktop'));
  assert.notEqual(at(d, { exe: 'relative/path' }), true);
  const own = disk({ [MINE]: '[Desktop Entry]\nName=Kart, my way\nExec=mangohud billionaire-kart\n' }); assert.notEqual(at(own), true); assert.equal(own.writes, 0);   // a person wrote this one
});

test('an installed game is never hidden by a leftover of a folder', () => {
  for (const left of [OLD, desktopEntry({ exe: '/old/billionaire-kart', own: true })]) {
    const d = disk({ [SYSTEM]: 'x', [MINE]: left }); assert.equal(at(d, { exe: '/opt/billionaire-kart/billionaire-kart.bin' }), true);
    assert.deepEqual([d.all.has(MINE), d.writes], [false, 0]);
  }
  const d = disk({ [SYSTEM]: 'x', [MINE]: '[Desktop Entry]\nName=Mine\n' }); at(d); assert.ok(d.all.has(MINE));
});

test('what the .deb holds', { skip: process.platform === 'win32' }, async () => {
  const { lay } = await import('../scripts/deb.mjs');
  const dir = realFs.mkdtempSync(path.join(os.tmpdir(), 'bk-deb-')), app = path.join(dir, 'app'), root = path.join(dir, 'root');
  try {
    realFs.mkdirSync(path.join(app, 'resources'), { recursive: true }); realFs.writeFileSync(path.join(app, 'billionaire-kart.bin'), 'x'.repeat(5000), { mode: 0o755 });
    lay({ root, app, version: '1.0.1-7', arch: 'arm64' });
    const read = f => realFs.readFileSync(path.join(root, f), 'utf8');
    const control = read('DEBIAN/control');
    for (const line of [/^Package: billionaire-kart$/m, /^Version: 1\.0\.1-7$/m, /^Architecture: arm64$/m, /^Installed-Size: [1-9]\d*$/m, /\n$/]) assert.match(control, line);
    assert.equal(realFs.readlinkSync(path.join(root, 'usr/bin/billionaire-kart')), '/opt/billionaire-kart/billionaire-kart');
    for (const n of [16, 32, 48, 128, 256, 512]) {
      const png = realFs.readFileSync(path.join(root, `usr/share/icons/hicolor/${n}x${n}/apps/billionaire-kart.png`));
      assert.deepEqual([png.toString('latin1', 1, 4), png.readUInt32BE(16)], ['PNG', n]);
    }
    for (const f of ['postinst', 'postrm']) assert.ok(realFs.statSync(path.join(root, 'DEBIAN', f)).mode & 0o100);
    assert.match(read('opt/billionaire-kart/resources/apparmor'), /^profile billionaire-kart \/opt\/billionaire-kart\/billionaire-kart\.bin flags=\(unconfined\)/m);   // the path the launcher runs
    assert.match(read('usr/share/applications/billionaire-kart.desktop'), /^Icon=billionaire-kart$/m);
    const shortcut = read('usr/share/applications/billionaire-kart.desktop');
    assert.match(shortcut, /^Comment\[zh_TW\]=.+/m);
    assert.equal(shortcut.match(/^Name\[ar\]=.+/gm).length, ACTIONS.length);
  } finally { realFs.rmSync(dir, { recursive: true, force: true }); }
});
