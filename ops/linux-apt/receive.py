#!/usr/bin/python3
"""Forced SSH command for an unprivileged archive-only account. No shell or remote path arguments."""
import fcntl
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from archive import ARCHES, LIMIT, decode, digest, feed, require, verify

ROOT = Path('/srv/billionaire-kart-apt')
LIVE = Path('/srv/billionaire-kart/current/version.txt')
KEY = Path('/etc/billionaire-kart-apt/archive-key.gpg')


def current():
    path = ROOT / 'current/state.json'
    if not path.exists():
        require(not os.path.lexists(ROOT / 'current'), 'Broken current release')
        return None
    data = decode(path.read_bytes())
    verify(data, KEY)
    return data


def stage(commit, arch, expected, stream):
    require(commit == LIVE.read_text().strip(), 'Superseded web build')
    destination = ROOT / ('incoming/' + arch)
    with tempfile.TemporaryDirectory(dir=ROOT) as directory:
        tmp = Path(directory) / 'upload'
        count = 0
        with tmp.open('xb') as out:
            for block in iter(lambda: stream.read(1024 * 1024), b''):
                count += len(block)
                require(count <= LIMIT, 'Package too large')
                out.write(block)
        require(count and digest(tmp) == expected, 'Incomplete or damaged package')
        tmp.chmod(0o600)
        tmp.replace(destination)


def activate(data, now):
    packages = verify(data, KEY)
    item = data['amd64']
    require(abs(now - data['date']) < 900, 'Stale release request')
    old = current()
    refresh = old and item['commit'] == old['amd64']['commit']
    if old:
        prior = old['amd64']
        require(data['date'] > old['date'], 'Stale release timestamp')
        if refresh:
            require(all(data[a] == old[a] for a in ARCHES), 'Cannot replace an existing build')
        else:
            require(item['commit'] == LIVE.read_text().strip(), 'Superseded web build')
            subprocess.run(['dpkg', '--compare-versions', item['version'], 'gt', prior['version']], check=True)
    else:
        require(item['commit'] == LIVE.read_text().strip(), 'Wrong initial revision')

    # Verify both byte streams before making anything addressable. Keep old by-hash paths
    # available to clients that read the previous InRelease just before the atomic switch.
    files = []
    for arch in ARCHES:
        target = ROOT / 'pool' / (data[arch]['sha256'] + '.deb')
        source = target if target.exists() else ROOT / 'incoming' / arch
        require(source.stat().st_size == data[arch]['size'] and digest(source) == data[arch]['sha256'],
                'Package missing or changed')
        files.append((source, target))
    if not refresh:
        require(item['commit'] == LIVE.read_text().strip(), 'Web build changed during verification')
    for source, target in files:
        if source != target:
            source.replace(target)
        target.chmod(0o644)
        target.touch()
    with tempfile.TemporaryDirectory(dir=ROOT) as temp:
        result = Path(temp) / 'release'
        result.mkdir()
        for name, contents in packages.items():
            arch = Path(name).parent.name
            indexed = ROOT / 'indexes' / arch / sha256(contents).hexdigest()
            indexed.parent.mkdir(exist_ok=True)
            if not indexed.exists():
                (Path(temp) / 'index').write_bytes(contents)
                (Path(temp) / 'index').replace(indexed)
            require(indexed.read_bytes() == contents, 'Damaged index')
            indexed.touch()
            (result / arch).mkdir()
            os.link(indexed, result / arch / 'Packages')
        (result / 'InRelease').write_text(data['signed'])
        (result / 'linux.json').write_text(json.dumps(feed(item)) + '\n')
        private = result / 'state.json'
        private.write_text(json.dumps(data))
        private.chmod(0o600)
        if not refresh:
            require(item['commit'] == LIVE.read_text().strip(), 'Superseded web build')
        release = ROOT / 'releases' / str(data['date'])
        result.rename(release)
        link = Path(temp) / 'link'
        link.symlink_to(release)
        if old:
            (ROOT / 'current').resolve().touch()
        link.replace(ROOT / 'current')
    # Retain the previous package pair and indexes for two days after replacement.
    active = (ROOT / 'current').resolve(strict=True)
    protected = set()
    for release in (ROOT / 'releases').iterdir():
        if not release.samefile(active) and release.stat().st_mtime < now - 2 * 86400:
            shutil.rmtree(release)
            continue
        retained = decode((release / 'state.json').read_bytes())
        for arch in ARCHES:
            meta = retained[arch]
            protected.add(ROOT / 'pool' / (meta['sha256'] + '.deb'))
    for path in [*(ROOT / 'pool').glob('*.deb'), *(ROOT / 'indexes').glob('binary-*/*')]:
        if path not in protected and path.stat().st_nlink == 1 and path.stat().st_mtime < now - 2 * 86400:
            path.unlink()


def main():
    require(os.getuid() != 0, 'Use the dedicated unprivileged archive account')
    os.umask(0o022)
    signal.alarm(420)
    command = os.environ.get('SSH_ORIGINAL_COMMAND', '')
    upload = re.fullmatch(r'stage ([a-f0-9]{40}) (amd64|arm64) ([a-f0-9]{64})', command)
    with (ROOT / 'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if upload:
            stage(*upload.groups(), sys.stdin.buffer)
        elif command == 'current':
            print(json.dumps(current()))
        elif command == 'activate':
            activate(decode(sys.stdin.buffer.read(32769)), int(time.time()))
        else:
            sys.exit('Unsupported archive command.')


if __name__ == '__main__':
    main()
