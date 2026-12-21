#!/usr/bin/env python3
"""Install the two Linux locations on the existing nginx host under its shared lock."""
import json
import subprocess
from pathlib import Path


def patch(site, root):
    if site == 'archive':
        anchor = '    return 404;\n}\n'
        replacement = '    include /etc/billionaire-kart-apt/archive.conf;\n}\n'
    else:
        anchor = '  root /srv/billionaire-kart/current;\n'
        replacement = anchor + '  include /etc/billionaire-kart-apt/website.conf;\n'
    if replacement in root:
        return root
    if root.count(anchor) != 1:
        raise RuntimeError('Unexpected nginx configuration, preserving existing routes')
    return root.replace(anchor, replacement)


def install(snippets):
    import fcntl
    import os
    import tempfile

    def write(path, text):
        with tempfile.TemporaryDirectory(dir=path.parent) as folder:
            tmp = Path(folder) / path.name
            tmp.write_text(text)
            tmp.chmod(0o644)
            tmp.replace(path)

    with open('/run/lock/side-projects-nginx.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        sites = Path('/etc/nginx/sites-available')
        etc = Path('/etc/billionaire-kart-apt')
        new = {}
        for role, name in [('archive', 'billionaire-kart-apt'), ('website', 'billionaire-kart')]:
            target = sites / name
            enabled = sites.parent / 'sites-enabled' / name
            if target.is_symlink() or not enabled.is_symlink() or enabled.resolve() != target:
                raise RuntimeError('Unexpected nginx site layout')
            current = target.read_text()
            if 'server_name ' + name + '.okgodoit.com;' not in current:
                raise RuntimeError('Unexpected server name')
            new[etc / (role + '.conf')] = snippets[role]
            new[target] = patch(role, current)
        before = {}
        try:
            for path, text in new.items():
                if path.is_symlink() or (os.path.lexists(path) and not path.is_file()):
                    raise RuntimeError('Unexpected target')
                old = path.read_text() if path.exists() else None
                if old != text:
                    before[path] = old
                    write(path, text)
            checked = subprocess.run(['nginx', '-t'], capture_output=True, text=True)
            if checked.returncode or 'conflicting server name "billionaire-kart' in checked.stderr:
                raise RuntimeError('nginx rejected the Linux routes')
            if before:
                subprocess.run(['systemctl','reload','nginx'], check=True)
        except BaseException:
            for path, original in reversed(list(before.items())):
                if original is None:
                    path.unlink(missing_ok=True)
                else:
                    write(path, original)
            raise
        print('nginx validated,',len(before),'files updated')


if __name__ == '__main__':
    here = Path(__file__).resolve().parent
    snippets = {name: (here / (name+'.conf')).read_text() for name in ('archive', 'website')}
    server = Path(__file__).read_text().split("\nif __name__ ==")[0] + '\ninstall(' + json.dumps(snippets) + ')\n'
    subprocess.run(['ssh','-T','-oBatchMode=yes','-oStrictHostKeyChecking=yes','-oForwardAgent=no',
                    '-oClearAllForwardings=yes','-oUpdateHostKeys=no','-oConnectTimeout=12',
                    '-oUserKnownHostsFile=' + str(here.parent / 'site-deploy/known_hosts'),
                    'root@178.128.11.103','python3 -'], input=server.encode(), check=True)
