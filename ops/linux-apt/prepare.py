#!/usr/bin/env python3
"""Produce installer inputs from the reviewed PUBLIC certificate. No network or key generation."""
from hashlib import sha256
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from archive import require

HERE = Path(__file__).resolve().parent
URL = 'https://billionaire-kart-apt.okgodoit.com/'
SOURCE = 'billionaire-kart.sources'


def source_and_script(armor, template):
    lines = armor.strip().splitlines()
    require(lines[0] == '-----BEGIN PGP PUBLIC KEY BLOCK-----' and
            lines[-1] == '-----END PGP PUBLIC KEY BLOCK-----' and
            armor.count('-----BEGIN') == armor.count('-----END') == 1 and
            all(re.fullmatch('[ -~]*', line) for line in lines), 'Expected one public key block')
    source = ('Types: deb\nURIs: ' + URL + '\nSuites: stable\nComponents: main\n'
              'Architectures: amd64 arm64\nSigned-By:\n' +
              ''.join(' ' + (line or '.') + '\n' for line in lines)).encode('ascii')
    script = template
    for field, value in [('source_url', URL + SOURCE), ('source_sha256', sha256(source).hexdigest())]:
        require(script.count(field + "=''") == 1, 'Unexpected installer template')
        script = script.replace(field + "=''", field + "='" + value + "'")
    return source, script


def prepare(target):
    public = (HERE / 'archive-key.gpg').read_bytes()
    template = (HERE.parents[1] / 'apps/desktop/linux/install.sh').read_text()
    with tempfile.TemporaryDirectory() as tmp:
        gpg = ['gpg', '--no-options', '--homedir', tmp, '--batch', '--no-tty', '--no-auto-key-retrieve']
        listing = subprocess.check_output([*gpg, '--with-colons', '--show-keys'], input=public).decode()
        require(sum(line.startswith('pub:') for line in listing.splitlines()) == 1 and
                not any(line.startswith(('sec:', 'ssb:')) for line in listing.splitlines()),
                'Expected a single reviewed public certificate')
        fingerprint = next(line.split(':')[9] for line in listing.splitlines() if line.startswith('fpr:'))
        subprocess.run([*gpg, '--import'], input=public, check=True)
        armor = subprocess.check_output([*gpg, '--armor', '--export', fingerprint]).decode('ascii')
    source, script = source_and_script(armor, template)
    target.mkdir(mode=0o700)
    (target / SOURCE).write_bytes(source)
    (target / 'install.sh').write_text(script)
    print('Public primary fingerprint', fingerprint)
    print('Source SHA-256', sha256(source).hexdigest())


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('Expected an unused local output directory')
    prepare(Path(sys.argv[1]))
