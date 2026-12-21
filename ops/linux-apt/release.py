"""Publish only the files from this run. The GitHub tag names one immutable Debian version."""
import json
from pathlib import Path
import shutil
import subprocess
from archive import ARCHES, LIMIT, digest, feed, require

ROOT = Path(__file__).resolve().parents[2]
FILES = ROOT / 'linux-files'
REPO = 'OkGoDoIt/Billionaire-Kart'
BASENAMES = [f'billionaire-kart-linux-{a}.deb' for a in ARCHES] + [
    f'billionaire-kart-linux-{a}.tar.gz' for a in ('x64', 'arm64')]


def manifest(folder=FILES):
    require({p.name for p in folder.iterdir()} == set(BASENAMES), 'Wrong Linux file set')
    for name in BASENAMES:
        path = folder/name
        require(path.is_file() and not path.is_symlink() and 0 < path.stat().st_size <= LIMIT,
                'Unexpected artifact')
    shutil.copyfile(ROOT/'download/linux/install.sh', folder/'install.sh')
    shutil.copyfile(ROOT/'ops/linux-apt/archive-key.gpg', folder/'archive-key.gpg')
    return ''.join(f'{digest(path)}  {path.name}\n' for path in sorted(folder.iterdir())).encode()


def publish(item, checksums, signature):
    info = feed(item)
    tag = info['tag']
    (FILES/'SHA256SUMS').write_bytes(checksums)
    (FILES/'SHA256SUMS.asc').write_bytes(signature)
    paths = sorted(FILES.iterdir())
    expected = {p.name: 'sha256:' + digest(p) for p in paths}
    require(checksums == ''.join(f'{digest(p)}  {p.name}\n' for p in paths
                                 if not p.name.startswith('SHA256SUMS')).encode(), 'Files changed')
    title = 'Billionaire Kart for Linux ' + item['version']
    notes = """[Install on Linux](https://billionaire-kart.okgodoit.com/download/linux/) · [Play in browser](https://billionaire-kart.okgodoit.com/play)

- Ubuntu and Debian users can download the .deb, or use install.sh to get future updates through APT.
- For a folder installation, extract the entire .tar.gz archive and start ./billionaire-kart.
- Choose amd64 or x64 for Intel or AMD, and arm64 for ARM64.

[Verify the signed checksums](https://github.com/OkGoDoIt/Billionaire-Kart/blob/""" + item['commit'] + '/docs/native/linux-channels.md).'
    def gh(*args):
        return subprocess.check_output(['gh', 'release', *args, '--repo', REPO], text=True)
    def status():
        rid = json.loads(gh('view', tag, '--json', 'databaseId'))['databaseId']
        info = json.loads(subprocess.check_output(['gh','api',f'repos/{REPO}/releases/{rid}']))
        require(info['tag_name'] == tag, 'Wrong GitHub release')
        return dict(assets=info['assets'], isDraft=info['draft'], targetCommitish=info['target_commitish'])
    def matches(release):
        require(release['targetCommitish'] == item['commit'], 'Existing release targets a different commit')
        assets = {asset['name']:asset['digest'] for asset in release['assets']}
        require(assets == expected, 'GitHub returned a different asset set or digest')

    try:
        previous = status()
    except subprocess.CalledProcessError as error:
        if error.returncode != 1:
            raise
        gh('create', tag, '--target', item['commit'], '--draft', '--title', title, '--notes', notes)
    else:
        require(previous['targetCommitish'] == item['commit'], 'Tag conflict')
        if not previous['isDraft']:
            # Never replace a public release on retries. A different signature time is expected.
            existing = {a['name']:a['digest'] for a in previous['assets']}
            require(existing.keys() == expected.keys() and
                    all(existing[name] == value for name, value in expected.items() if name != 'SHA256SUMS.asc'),
                    'This version already has different public files')
            gh('download', tag, '--pattern', 'SHA256SUMS.asc', '--dir', str(FILES), '--clobber')
            require('sha256:' + digest(FILES/'SHA256SUMS.asc') == existing['SHA256SUMS.asc'],
                    'Unexpected public signature')
            subprocess.run(['gpgv', '--keyring', str(ROOT/'ops/linux-apt/archive-key.gpg'),
                            str(FILES/'SHA256SUMS.asc'), str(FILES/'SHA256SUMS')], check=True)
            return
    gh('upload', tag, *map(str, paths), '--clobber')
    matches(status())
    gh('edit', tag, '--draft=false', '--latest=false')
    live = status()
    require(not live['isDraft'], 'Release is still a draft')
    matches(live)
    print('Published https://github.com/' + REPO + '/releases/tag/' + tag)
