#!/usr/bin/env python3
"""Only invoked by the separately installed Linux workflow. Never log credentials or run uploaded code."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from archive import ARCHES, decode, indexes, record, require, verify
import check_signed
import release as github

HERE = Path(__file__).resolve().parent
KEY = HERE / 'archive-key.gpg'
DEST = 'billionaire-kart-apt@178.128.11.103'


def remote(command, *, stdin=None, payload=None):
    with tempfile.TemporaryDirectory() as tmp:
        identity = Path(tmp) / 'identity'
        identity.write_text(os.environ['APT_DEPLOY_KEY'].strip() + '\n')
        identity.chmod(0o600)
        return subprocess.run([
            'ssh', '-T', '-oBatchMode=yes', '-oIdentitiesOnly=yes', '-oConnectTimeout=15',
            '-oStrictHostKeyChecking=yes', '-oUpdateHostKeys=no', '-oForwardAgent=no',
            '-oUserKnownHostsFile=' + str(HERE.parent / 'site-deploy/known_hosts'),
            '-i', identity, DEST, command,
        ], stdin=stdin, input=payload, stdout=subprocess.PIPE, check=True).stdout


def describe(arch, version, commit):
    require(arch in ARCHES, 'Unexpected Debian architecture')
    path = Path('apps/desktop/out/release') / f'billionaire-kart-linux-{arch}.deb'
    item = record(path, arch, version, commit)
    with open(os.environ['GITHUB_OUTPUT'], 'a') as out:
        print('package=' + json.dumps(item, separators=(',', ':')), file=out)


def sign(data, secret, checksums=None):
    release, _ = indexes(data)
    with tempfile.TemporaryDirectory() as home:
        gpg = ['gpg', '--no-options', '--homedir', home, '--batch', '--no-tty', '--pinentry-mode', 'error']
        try:
            subprocess.run([*gpg, '--quiet', '--import'], input=secret.encode(), check=True)
            keys = subprocess.check_output([*gpg, '--with-colons', '--list-secret-keys'], text=True)
            require([(row.split(':')[0], row.split(':')[14]) for row in keys.splitlines()
                     if row.startswith(('sec:', 'ssb:'))] == [('sec', '#'), ('ssb', '+')],
                    'Expected only the dedicated signing subkey')
            if checksums:
                signature = subprocess.check_output([*gpg, '--digest-algo', 'SHA256', '--armor',
                                                     '--output', '-', '--detach-sign'], input=checksums)
                sig = Path(home) / 'SHA256SUMS.asc'
                sig.write_bytes(signature)
                subprocess.run(['gpgv', '--keyring', str(KEY), str(sig), '-'], input=checksums, check=True)
            signed = subprocess.check_output([*gpg, '--digest-algo', 'SHA256', '--output', '-', '--clearsign'],
                                             input=release)
        finally:
            subprocess.run(['gpgconf', '--homedir', home, '--kill', 'gpg-agent'], check=False)
    data['signed'] = signed.decode()
    verify(data, KEY)
    payload = json.dumps(data).encode()
    return (payload, signature) if checksums else payload


def publish(commit, secret):
    require(KEY.is_file(), 'No reviewed APT public key')
    prior = remote('current', stdin=subprocess.DEVNULL)
    old = None
    if prior.strip() != b'null':
        old = decode(prior)
        verify(old, KEY)
    if commit:
        data = {arch: json.loads(os.environ[arch.upper()]) for arch in ARCHES}
        require(all(item['commit'] == commit for item in data.values()), 'Build mismatch')
        indexes(dict(data, date=int(time.time())))
        if old and old['amd64']['commit'] == commit:
            print('Already published this web commit.')
            return
        if old:
            subprocess.run(['dpkg', '--compare-versions', data['amd64']['version'], 'gt',
                            old['amd64']['version']], check=True)
    else:
        require(old, 'There is no signed archive to renew')
        data = {arch: old[arch] for arch in ARCHES}
    data['date'] = int(time.time())
    if commit:
        checksums = github.manifest()
        payload, signature = sign(data, secret, checksums)
        check_signed.check(data, KEY, github.FILES)
        for arch in ARCHES:
            with (github.FILES / f'billionaire-kart-linux-{arch}.deb').open('rb') as stream:
                remote(f"stage {commit} {arch} {data[arch]['sha256']}", stdin=stream)
        github.publish(data['amd64'], checksums, signature)
    else:
        payload = sign(data, secret)
    remote('activate', payload=payload)
    print('Activated', data['amd64']['version'], data['amd64']['commit'])


if __name__ == '__main__':
    if sys.argv[1] == 'describe':
        describe(*sys.argv[2:])
    elif sys.argv[1] == 'sign':
        publish(sys.argv[2], os.environ.pop('APT_SIGNING_SUBKEY'))
    else:
        sys.exit('Unexpected archive operation')
