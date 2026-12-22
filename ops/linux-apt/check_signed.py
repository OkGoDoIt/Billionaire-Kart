"""Exercise apt-get against a private file archive before the release leaves the signer."""
import os
from pathlib import Path
import subprocess
import tempfile
from hashlib import sha256
from archive import ARCHES, digest, require, verify


def check(data, key, folder):
    packages = verify(data, key)
    with tempfile.TemporaryDirectory(dir=folder.resolve().parent) as tmp:
        work = Path(tmp)
        repo = work / 'repo'
        dist = repo / 'dists/stable'
        pool = repo / 'pool'
        pool.mkdir(parents=True)
        for name, body in packages.items():
            path = dist / name
            hashed = path.parent / 'by-hash/SHA256'
            hashed.mkdir(parents=True)
            path.write_bytes(body)
            (hashed / sha256(body).hexdigest()).hardlink_to(path)
        (dist / 'InRelease').write_text(data['signed'])
        for arch in ARCHES:
            source = folder / f'billionaire-kart-linux-{arch}.deb'
            require(digest(source) == data[arch]['sha256'] and source.stat().st_size == data[arch]['size'],
                    'Package differs from the tested build')
            (pool / (data[arch]['sha256'] + '.deb')).hardlink_to(source)
        (work / 'test.sources').write_text(
            f'Types: deb\nURIs: {repo.as_uri()}/\nSuites: stable\nComponents: main\n'
            f'Architectures: amd64 arm64\nSigned-By: {key.resolve()}\n')
        for name in ('lists/partial', 'cache/archives/partial', 'downloads', 'empty'):
            (work / name).mkdir(parents=True)
        (work / 'apt.conf').write_text(
            f'Dir::Etc::parts "{work}/empty"; Dir::Etc::main "/dev/null"; Dir::Etc::sourceparts "{work}/empty"; '
            f'Dir::Etc::sourcelist "{work}/test.sources"; Dir::State::lists "{work}/lists"; '
            f'Dir::Cache "{work}/cache"; Dir::Log "{work}"; '
            'Acquire::Languages "none"; APT::Architectures { "amd64"; "arm64"; };')
        def apt(*args):
            subprocess.run(['apt-get', '-q', *args], cwd=work / 'downloads',
                           env=dict(os.environ, APT_CONFIG=str(work/'apt.conf')), check=True)
        apt('update', '--error-on=any')
        for arch in ARCHES:
            apt('download', 'billionaire-kart:' + arch + '=' + data[arch]['version'])
            files = list((work/'downloads').glob(f'*_{arch}.deb'))
            require(len(files) == 1 and digest(files[0]) == data[arch]['sha256'],
                    'APT did not offer the expected package')
        print('APT verified and downloaded the signed amd64 and arm64 packages privately.')
