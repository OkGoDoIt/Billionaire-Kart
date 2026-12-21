"""Canonical APT indexes shared by the build runners, isolated signer and restricted receiver."""
from email.utils import formatdate
from hashlib import sha256
import json
import re
import subprocess

ARCHES = ('amd64', 'arm64')
LIMIT = 300 * 1024 * 1024
LIFETIME = 14 * 86400


def feed(item):
    version, build = item['version'].split('-')
    name = 'billionaire-kart-linux-amd64.deb'
    tag = 'linux-v' + item['version']
    base = 'https://github.com/OkGoDoIt/Billionaire-Kart/releases/download/' + tag + '/'
    return dict(version=version, build=int(build), name=name, url=base+name, tag=tag,
                sha256=item['sha256'], size=item['size'], commit=item['commit'])


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(path):
    result = sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            result.update(block)
    return result.hexdigest()


def record(path, arch, version, commit):
    control = subprocess.check_output(['dpkg-deb', '--field', path], text=True).strip()
    item = dict(control=control, size=path.stat().st_size, sha256=digest(path),
                version=version, commit=commit, arch=arch)
    package_index(item, arch)
    return item


def package_index(item, arch):
    require(set(item) == {'arch', 'version', 'commit', 'control', 'sha256', 'size'}, 'Unexpected package metadata')
    require(arch in ARCHES and item['arch'] == arch, 'Wrong architecture')
    require(re.fullmatch('[0-9a-f]{40}', item['commit']), 'Invalid commit')
    require(re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+-[1-9][0-9]*', item['version']), 'Invalid build number')
    require(re.fullmatch('[0-9a-f]{64}', item['sha256']), 'Invalid SHA-256')
    require(type(item['size']) is int and 0 < item['size'] <= LIMIT, 'Invalid size')
    control = item['control']
    require(len(control) <= 4096 and re.fullmatch(r'[ -~]+(\n[ -~]+)*', control), 'Invalid control data')
    fields = {}
    for line in control.splitlines():
        if line.startswith(' '):
            require('Description' in fields, 'Unexpected continuation line')
            continue
        name, sep, value = line.partition(': ')
        require(sep and name not in fields, 'Invalid or repeated package field')
        fields[name] = value
    require(set(fields) == {'Package', 'Version', 'Architecture', 'Maintainer', 'Section',
                            'Priority', 'Installed-Size', 'Depends', 'Description', 'Homepage'},
            'Unexpected package fields')
    require(fields['Package'] == 'billionaire-kart' and fields['Version'] == item['version']
            and fields['Architecture'] == arch, 'Package identity mismatch')
    return (control + '\nFilename: pool/' + item['sha256'] + '.deb\nSize: ' + str(item['size'])
            + '\nSHA256: ' + item['sha256'] + '\n\n').encode()


def indexes(data):
    a, b = (data[key] for key in ARCHES)
    require((a['version'], a['commit']) == (b['version'], b['commit']), 'Different revisions')
    require(a['sha256'] != b['sha256'], 'Duplicate package')
    require(type(data['date']) is int, 'Invalid date')
    packages = {f'main/binary-{arch}/Packages': package_index(data[arch], arch) for arch in ARCHES}
    release = ['Origin: Billionaire Kart', 'Label: Billionaire Kart', 'Suite: stable', 'Codename: stable',
               'Architectures: amd64 arm64', 'Components: main', 'Acquire-By-Hash: yes',
               'Date: ' + formatdate(data['date'], usegmt=True),
               'Valid-Until: ' + formatdate(data['date'] + LIFETIME, usegmt=True),
               'X-BK-Commit: ' + a['commit'], 'SHA256:']
    for path, contents in packages.items():
        release.append(f' {sha256(contents).hexdigest()} {len(contents)} {path}')
    return ('\n'.join(release) + '\n').encode(), packages


def verify(data, public_key):
    release, packages = indexes(data)
    # Exactly one reviewed binary OpenPGP certificate in a separate, absolute keyring.
    verified = subprocess.run(['gpgv', '--keyring', str(public_key.resolve()), '--output', '-', '-'],
                              input=data['signed'].encode(), stdout=subprocess.PIPE, check=True).stdout
    require(verified == release, 'Signed metadata does not match this archive')
    return packages


def decode(payload):
    require(0 < len(payload) <= 32768, 'Unexpected metadata length')
    data = json.loads(payload)
    require(set(data) == {'date', 'signed', *ARCHES}, 'Unexpected envelope')
    return data
