'use strict';
// The installer may never touch a live repository or use the host's package manager here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');

test('Linux install uses only the reviewed source and native package, preserving existing settings on failure',
  { skip: process.platform === 'win32' }, t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-installer-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const source = path.join(dir, 'game.sources'), log = path.join(dir, 'calls');
    const preferences = path.join(dir, 'game.pref');
    const script = fs.readFileSync(path.join(__dirname, '../linux/install.sh'), 'utf8');
    const published = fs.readFileSync(path.join(__dirname, '../../../download/linux/install.sh'), 'utf8');
    assert.equal(published.replace(/^(source_url|source_sha256)='[^']*'/gm, "$1=''"), script);
    // No key material. The fake package manager stands in for signature verification.
    const fixture = 'URIs: https://apt.example.invalid/game/\nSigned-By:\n -----BEGIN PGP PUBLIC KEY BLOCK-----\n dummy\n';
    const digest = createHash('sha256').update(fixture).digest('hex');
    const prepared = script.replace("source_url=''", "source_url='https://example.invalid/game.sources'")
      .replace("source_sha256=''", "source_sha256='" + digest + "'")
      .replace('/etc/apt/sources.list.d/billionaire-kart.sources', source)
      .replace('/etc/apt/preferences.d/billionaire-kart.pref', preferences);
    const fake = (name, body) => fs.writeFileSync(path.join(dir, name), '#!/bin/sh\nset -eu\n' + body + '\n', { mode: 0o755 });
    fake('id', 'echo 1000');
    fake('dpkg-query', 'echo "$APT_VERSION"');
    fake('dpkg', 'case "$1" in --print-architecture) echo "$ARCH" ;; --compare-versions) [ "$2" = 2.4 ] ;; *) exit 1 ;; esac');
    fake('curl', 'printf %s "$DATA" > game.sources');
    fake('sudo', `
      case "$1" in
        install) shift 7; [ "$2" = "$BIN/$1" ]; cp "$1" "$2" ;;
        rm) case "$4" in "$BIN/game.pref"|"$BIN/game.sources") rm -f "$4" ;; *) exit 1 ;; esac ;;
        apt-get) shift; exec "$BIN/apt-get" "$@" ;;
        *) exit 1 ;;
      esac`);
    fake('dpkg-deb', 'case "$3" in Architecture) echo "$DEB_ARCH";; Package) echo billionaire-kart;; *) exit 1;; esac');
    fake('apt-get', `
      echo "$*" >> "$LOG"
      case "$*" in
        "update --error-on=any") [ "$VERIFY" = yes ] ;;
        *" download billionaire-kart:$ARCH") touch "./billionaire-kart_1.0.0_$ARCH.deb" ;;
        "--no-remove install "*) [ "$ACCEPT" = yes ] ;;
        *) exit 1 ;;
      esac`);
    if (!fs.existsSync('/usr/bin/sha256sum')) fake('sha256sum', 'exec shasum -a 256 "$@"');
    function run(arch, extra = {}, input = prepared) {
      fs.writeFileSync(log, '');
      const r = spawnSync('sh', ['-c', input], { encoding: 'utf8', cwd: dir, env: {
        PATH: dir + ':/usr/bin:/bin', APT_VERSION: '2.4', ARCH: arch, DEB_ARCH: arch, BIN: dir, LOG: log, DATA: fixture, VERIFY: 'yes', ACCEPT: 'yes', ...extra,
      } });
      const calls = fs.readFileSync(log, 'utf8');
      if (r.status !== 0 && extra.ACCEPT !== 'no') assert.doesNotMatch(calls, /--no-remove install/);
      return { status: r.status, message: r.stderr, calls };
    }
    assert.match(run('amd64', { source_url: 'https://example.invalid', source_sha256: digest }, script).message, /not available/);
    assert.match(run('i386').message, /No package/);
    assert.match(run('i386', { LANG: 'es_MX.UTF-8' }).message, /No hay paquete para i386/);
    assert.match(run('i386', { LANG: 'es_MX', LC_MESSAGES: 'zh_HK.UTF-8' }).message, /i386 的套件/);
    assert.match(run('i386', { LANG: 'es_MX', LC_ALL: 'C' }).message, /No package for i386/);
    assert.match(run('amd64', { APT_VERSION: '2.2' }).message, /APT 2.4/);
    assert.match(run('amd64', { DATA: fixture+'changed' }).message, /have changed/);
    fs.writeFileSync(preferences, 'existing');
    assert.match(run('amd64').message, /existing repository/);
    assert.equal(fs.readFileSync(preferences, 'utf8'), 'existing');
    fs.unlinkSync(preferences);
    fs.symlinkSync(preferences, source);
    assert.match(run('arm64').message, /already in use/);
    fs.unlinkSync(source);
    for (const failure of [{ VERIFY: 'no' }, { DEB_ARCH: 'amd64' }, { ACCEPT: 'no' }]) {
      assert.notEqual(run('arm64', failure).status, 0);
      assert.equal(fs.existsSync(source), false);
      assert.equal(fs.existsSync(preferences), false);
    }
    for (const arch of ['amd64', 'arm64']) {
      const r = run(arch);
      assert.equal(r.status, 0, r.message);
      const rules = fs.readFileSync(preferences, 'utf8');
      assert.ok(rules.includes('Package: billionaire-kart\nPin: origin "apt.example.invalid"\nPin-Priority: 500'));
      assert.ok(rules.includes('Package: *\nPin: origin "apt.example.invalid"\nPin-Priority: -1'));
      assert.match(r.calls, /^update --error-on=any\n/);
      assert.ok(r.calls.includes('sourceparts=- download billionaire-kart:' + arch));
      assert.ok(r.calls.includes('--no-remove install ./billionaire-kart_1.0.0_' + arch + '.deb'));
    }
    assert.notEqual(run('arm64', { VERIFY: 'no' }).status, 0);
    assert.equal(fs.readFileSync(source, 'utf8'), fixture);
    fs.writeFileSync(source, 'existing');
    assert.match(run('amd64').message, /existing repository/);
    assert.equal(fs.readFileSync(source, 'utf8'), 'existing');
  });
