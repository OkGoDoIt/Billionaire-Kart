'use strict';
/* linux/launch.sh, run by a real shell with a stand-in for the program that says how it was started. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const skip = process.platform === 'win32' ? 'a shell script for Linux' : false;
const OVERLAY = '/home/deck/.local/share/Steam/ubuntu12_32/gameoverlayrenderer.so:/home/deck/.local/share/Steam/ubuntu12_64/gameoverlayrenderer.so';

/* A folder as the package has it, with tools that answer as this case needs (`unshare`: its exit code and words). */
function start(env = {}, { args = [], unshare = [0, ''], suid = false, through } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-launch-')), bin = path.join(dir, 'bin');
  const put = (file, text, mode = 0o755) => { fs.writeFileSync(file, text, { mode }); fs.chmodSync(file, mode); };
  try {
    fs.mkdirSync(bin);
    fs.mkdirSync(path.join(dir, 'resources'));
    put(path.join(dir, 'resources', 'launch-zh-Hant.txt'), '無法啟動\n', 0o644);
    fs.copyFileSync(path.join(__dirname, '..', 'linux', 'launch.sh'), path.join(dir, 'billionaire-kart'));
    fs.chmodSync(path.join(dir, 'billionaire-kart'), 0o755);
    put(path.join(dir, 'billionaire-kart.bin'), '#!/bin/sh\nfor a in "$@"; do echo "arg $a"; done\nfor v in GTK_IM_MODULE BK_PRELOAD; do eval "echo \\"$v=\\${$v-unset}\\""; done\n');
    // (the real LD_PRELOAD cannot be handed to a shell on this system without its libraries, so the script is asked about a copy of it)
    put(path.join(dir, 'billionaire-kart'), fs.readFileSync(path.join(dir, 'billionaire-kart'), 'utf8').replaceAll('LD_PRELOAD', 'BK_PRELOAD'));
    put(path.join(bin, 'unshare'), `#!/bin/sh\necho "${unshare[1]}" >&2\nexit ${unshare[0]}\n`);
    put(path.join(bin, 'zenity'), `#!/bin/sh\necho "$@" > "${dir}/shown"\n`);
    put(path.join(dir, 'chrome-sandbox'), '', suid ? 0o4755 : 0o755);
    if (through) fs.symlinkSync(path.join(dir, 'billionaire-kart'), path.join(bin, through));
    const r = spawnSync(through ? path.join(bin, through) : path.join(dir, 'billionaire-kart'), args, { encoding: 'utf8', env: { PATH: `${bin}:/usr/bin:/bin`, ...env } });
    const out = r.stdout.split('\n');
    return { code: r.status, args: out.filter(l => l.startsWith('arg ')).map(l => l.slice(4)), im: /GTK_IM_MODULE=(.*)/.exec(r.stdout)?.[1], preload: /BK_PRELOAD=(.*)/.exec(r.stdout)?.[1],
      err: r.stderr, shown: fs.existsSync(path.join(dir, 'shown')) ? fs.readFileSync(path.join(dir, 'shown'), 'utf8') : null };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('on a desktop nothing is changed, and the words on the command line arrive as they were', { skip }, () => {
  const link = 'bkart://open/?room=BCDF&i=a b$c';
  const r = start({ DISPLAY: ':0', XDG_CURRENT_DESKTOP: 'ubuntu:GNOME', XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0', GTK_IM_MODULE: 'ibus', BK_PRELOAD: '/usr/lib/libmine.so' }, { args: [link, '--two words'] });
  assert.deepEqual([r.code, r.args, r.im, r.preload, r.shown], [0, [link, '--two words'], 'ibus', '/usr/lib/libmine.so', null]);
  assert.deepEqual(start({ DISPLAY: ':0' }, { args: [link], through: 'kart' }).args, [link]);   // through /usr/bin's link
});

test('started by Steam: X11, and no overlay, but a desktop keeps its input method', { skip }, () => {
  const r = start({ DISPLAY: ':0', XDG_CURRENT_DESKTOP: 'KDE', WAYLAND_DISPLAY: 'wayland-0', SteamAppId: '480', GTK_IM_MODULE: 'fcitx', BK_PRELOAD: `/usr/lib/libmine.so ${OVERLAY}:/usr/lib/libother.so` }, { args: ['+bkroom', 'BCDF'] });
  assert.deepEqual([r.args, r.im, r.preload], [['--ozone-platform=x11', '+bkroom', 'BCDF'], 'fcitx', '/usr/lib/libmine.so:/usr/lib/libother.so']);
  assert.equal(start({ DISPLAY: ':0', SteamGameId: '17293822569102704640', BK_PRELOAD: OVERLAY }).preload, 'unset');   // a game added by hand
});

test('the launcher uses the same gaming mode as the game and keeps the desktop input method at a desk', { skip }, () => {
  const { formOf } = require('../form.js');
  for (const env of [{ SteamGamepadUI: '1' }, { XDG_CURRENT_DESKTOP: 'gamescope' }, { SteamDeck: '1' },
    { SteamDeck: '1', XDG_CURRENT_DESKTOP: 'KDE' }, { XDG_CURRENT_DESKTOP: 'KDE:gamescope' }]) {
    const r = start({ DISPLAY: ':1', BK_PRELOAD: OVERLAY, GTK_IM_MODULE: 'ibus', ...env });
    const expected = formOf(env, 'linux') === 'handheld' ? [['--ozone-platform=x11'], 'None', 'unset'] : [[], 'ibus', OVERLAY];
    assert.deepEqual([r.args, r.im, r.preload], expected, JSON.stringify(env));
  }
});

test('X11 is asked for only where there is one', { skip }, () => {
  assert.deepEqual(start({ SteamAppId: '480', WAYLAND_DISPLAY: 'wayland-0' }).args, []);
  assert.deepEqual(start({ DISPLAY: ':0', XDG_SESSION_TYPE: 'wayland' }).args, ['--ozone-platform=x11']);   // "Wayland", and none there
});

test('no sandbox: one line that says what to do, never a start without it', { skip }, () => {
  const refused = [1, 'unshare: write failed /proc/self/uid_map: Operation not permitted'];
  const r = start({ DISPLAY: ':0' }, { unshare: refused });
  assert.equal(r.code, 1); assert.deepEqual(r.args, []);
  assert.match(r.err, /https:\/\/billionaire-kart\.okgodoit\.com\/play/);
  assert.match(r.shown, /can’t start from this folder/);
  assert.match(start({ LANG: 'en_US', LC_MESSAGES: 'zh_HK.UTF-8' }, { unshare: refused }).shown, /無法啟動/);
  assert.match(start({ LANG: 'zh_TW', LC_ALL: 'C' }, { unshare: refused }).shown, /can’t start from this folder/);
  assert.equal(start({ DISPLAY: ':0', BK_NO_DIALOG: '1' }, { unshare: refused }).shown, null);
  assert.equal(start({}, { unshare: refused, suid: true }).code, 0);   // the setuid helper does it
  assert.equal(start({}, { unshare: [1, "unshare: unrecognized option '--map-root-user'"] }).code, 0);   // the test could not be made
  assert.deepEqual(start({}, { args: ['--no-sandbox', '--room=BCDF'] }).args, ['--room=BCDF']);   // not even when asked
});
