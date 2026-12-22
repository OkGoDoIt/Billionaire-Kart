#!/usr/bin/python3
"""Root-owned installer for releases uploaded by CI. Started by billionaire-kart-site.path whenever a request
appears; ops/deploy.sh can use it too. One commit, one go-live path:

  incoming/<sha>/server/   the online server (dotnet publish output), optional
  incoming/<sha>/site/     the game files (tools/build-site.mjs output), optional; in v/, the versions kept for the store
                           builds (tools/keep-versions.mjs), which go live and away with their release
  incoming/<sha>/index.html ...   (older uploads: the game files at the top level)

The server goes first: database dump, migrations as the migrate identity, symlink swap, restart, and a health
check that must report this commit. If any of that fails, the previous server is put back and the game files are
NOT swapped, so players never get a client ahead of its server. Then the game files go live. Each part that is
already live at this commit is skipped, so a repeat request is harmless. Six releases of each are kept. A release that
is here already is used as it is, except for its v/: that follows the list of store builds on main, not the commit, so
it is brought up to date from the upload.
Requests go in arrival order (the receiver's 'arrived' stamp, or the file's mtime): when several are queued, only
the newest goes live and the older ones are reported as superseded.
It takes /run/lock/billionaire-kart.lock, the same lock as ops/deploy.sh.
Installed as /usr/local/libexec/billionaire-kart-site-install."""
import fcntl, filecmp, hashlib, json, os, pathlib, re, shutil, stat, subprocess, time, urllib.request

APP = 'billionaire-kart'
BASE = pathlib.Path(f'/var/lib/{APP}-deploy')
SRV = pathlib.Path(f'/srv/{APP}')
OPT = pathlib.Path(f'/opt/{APP}')
DLL = 'BillionaireKart.Server.dll'
HEALTH = 'http://127.0.0.1:5105/healthz'
MAX_BYTES = 600 * 1024 * 1024
KEEP = 6


def plain_tree(folder):
    """Refuse anything but plain files and folders (a symlink could expose a root-only file), and huge uploads."""
    total, counted = 0, set()
    for root, dirs, files in os.walk(folder, followlinks=False):
        for name in dirs + files:
            info = os.lstat(os.path.join(root, name))
            if not (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode)):
                return f'not a plain file or folder: {os.path.relpath(os.path.join(root, name), folder)}'
            if stat.S_ISREG(info.st_mode) and info.st_ino not in counted:   # a hard link costs nothing
                counted.add(info.st_ino); total += info.st_size
    return f'upload is {total // 1048576} MB, over the limit' if total > MAX_BYTES else None


def copy_release(src, releases, sha):
    """Copy an upload into releases/<sha>, owned by root and world-readable, unless it is already there."""
    releases.mkdir(parents=True, exist_ok=True)
    dest = releases / sha
    if dest.exists():
        return dest
    staging = releases / f'.{sha}.staging'
    copy_tree(src, staging, {})
    staging.rename(dest)
    return dest


def copy_tree(src, staging, copied):
    """Copy a folder, owned by root and world-readable. Files that are one file in the upload (a version kept for the store
    builds shares most of them) stay one. `copied`: where each went, by its inode in the upload; it may start with some that
    are on the host already."""
    shutil.rmtree(staging, ignore_errors=True)
    def copy(a, b):
        info = os.lstat(a); first = copied.setdefault(info.st_ino, b)
        return shutil.copy2(a, b) if first == b else os.link(first, b) or b
    shutil.copytree(src, staging, symlinks=True, copy_function=copy)
    for root, dirs, files in os.walk(staging):
        os.chown(root, 0, 0); os.chmod(root, 0o755)
        for f in files:
            p = os.path.join(root, f); os.chown(p, 0, 0); os.chmod(p, 0o644)


def kept(site):
    """Include compatibility changes even if the archived bundles stayed the same."""
    return {p.relative_to(site): p.read_bytes() for name in ('bundle.json', 'rules.txt')
            for p in (site / 'v').glob('*/' + name)}


def renew_kept(src, dest):
    """Give a release that was here already the v/ of this upload. Nothing else of it is touched: it may be live."""
    if kept(src) == kept(dest): return False
    staging, old = (dest.parent / f'.{dest.name}.{what}' for what in ('kept', 'old'))
    for folder in (staging, old): shutil.rmtree(folder, ignore_errors=True)
    if (src / 'v').is_dir():
        shared = {}
        for root, dirs, files in os.walk(src):
            if root == str(src): dirs.remove('v')
            for f in files:
                a = pathlib.Path(root, f); b = dest / a.relative_to(src)
                if os.lstat(a).st_nlink > 1 and b.is_file() and filecmp.cmp(a, b, shallow=False): shared[os.lstat(a).st_ino] = b
        copy_tree(src / 'v', staging, shared)
    if (dest / 'v').exists(): (dest / 'v').rename(old)
    if staging.exists(): staging.rename(dest / 'v')
    shutil.rmtree(old, ignore_errors=True)
    return True


def retain_voices(previous, dest):
    """An installed app can request its first voice download long after its release.
    Carry forward just the immutable packs, even when rolling back to an older site.
    Both arguments are installed, root-owned releases on the same filesystem."""
    path = pathlib.Path('i18n/packs/voices')
    source, target = previous / path, dest / path
    if not source.is_dir() or source.resolve() == target.resolve():
        return
    for pack in source.glob('*.json'):
        if not re.fullmatch('[a-f0-9]{64}', pack.stem) or not stat.S_ISREG(pack.lstat().st_mode):
            continue
        new = target / pack.name
        if new.exists() or pack.stat().st_size > 2000000 or hashlib.sha256(pack.read_bytes()).hexdigest() != pack.stem:
            continue
        target.mkdir(parents=True, exist_ok=True)
        os.link(pack, new)


def point(link, target):
    tmp = link.with_name(link.name + '.new')
    if tmp.is_symlink() or tmp.exists(): tmp.unlink()
    tmp.symlink_to(target); tmp.replace(link)


def prune(releases, live):
    live = live.resolve() if live.exists() else None
    old = sorted((d for d in releases.iterdir() if d.is_dir() and not d.name.startswith('.')), key=lambda d: d.stat().st_mtime, reverse=True)
    for d in old[KEEP:]:
        if d.resolve() != live: shutil.rmtree(d, ignore_errors=True)


def healthy(sha, seconds=30):
    for _ in range(seconds):
        try:
            with urllib.request.urlopen(HEALTH, timeout=2) as r:
                if sha in r.read().decode(): return True
        except Exception:
            pass
        time.sleep(1)
    return False


def install_server(src, sha, log):
    if (OPT / 'current').resolve().name == sha and healthy(sha, 3):
        log.append('server already live'); return True
    problem = plain_tree(src) or (None if (src / DLL).is_file() else f'server upload has no {DLL}')
    if problem:
        log.append(problem); return False
    dest = copy_release(src, OPT / 'releases', sha)
    (dest / 'release.env').write_text(f'Kart__Sha={sha}\n'); os.chmod(dest / 'release.env', 0o644)
    previous = (OPT / 'current').resolve() if (OPT / 'current').exists() else None
    backups = pathlib.Path(f'/var/backups/{APP}'); backups.mkdir(mode=0o700, exist_ok=True)
    with open(backups / f'billionaire_kart-pre-{sha}.dump', 'wb') as dump:
        subprocess.run(['runuser', '-u', 'postgres', '--', 'pg_dump', '-Fc', 'billionaire_kart'], stdout=dump, check=True)
    migrate = subprocess.run(['runuser', '-u', f'{APP}-migrate', '--', 'env', 'ASPNETCORE_ENVIRONMENT=Production',
                              f'ConnectionStrings__Kart=Host=/var/run/postgresql;Database=billionaire_kart;Username={APP}-migrate',
                              f'Kart__KeyDirectory=/var/lib/{APP}-migrate', 'dotnet', str(dest / DLL), 'migrate'],
                             capture_output=True, text=True, timeout=300)
    if migrate.returncode:
        log.append('migration failed: ' + (migrate.stderr or migrate.stdout)[-400:]); return False
    point(OPT / 'current', dest)
    subprocess.run(['systemctl', 'restart', f'{APP}.service'], check=False)
    if healthy(sha):
        prune(OPT / 'releases', OPT / 'current'); log.append('server live'); return True
    tail = subprocess.run(['journalctl', '-u', f'{APP}.service', '-n', '15', '--no-pager'], capture_output=True, text=True).stdout
    if previous and previous.is_dir():
        point(OPT / 'current', previous); subprocess.run(['systemctl', 'restart', f'{APP}.service'], check=False)
        log.append(f'new server was not healthy; put {previous.name[:7]} back')
    else:
        log.append('new server was not healthy and there was no previous one')
    log.append(tail[-600:])
    return False


def install_site(src, sha, log):
    problem = plain_tree(src)
    if not problem and not (src / 'index.html').is_file(): problem = 'game upload has no index.html'
    if not problem and not ((src / 'version.txt').is_file() and (src / 'version.txt').read_text().strip() == sha):
        problem = 'version.txt does not name this commit'
    if problem:
        log.append(problem); return False
    dest = copy_release(src, SRV / 'releases', sha)
    retain_voices(SRV / 'current', dest)
    renewed = renew_kept(src, dest)
    if (SRV / 'current').resolve() == dest.resolve():
        log.append('versions for the store builds renewed' if renewed else 'game files already live'); return True
    point(SRV / 'current', dest)
    prune(SRV / 'releases', SRV / 'current'); log.append('game files live'); return True


def install(sha):
    upload = BASE / 'incoming' / sha
    if not upload.is_dir() or upload.is_symlink():
        return False, ['no upload for this commit']
    log, ok = [], True
    try:
        server = upload / 'server'
        site = upload / 'site' if (upload / 'site').is_dir() else (upload if (upload / 'index.html').is_file() else None)
        if not server.is_dir() and site is None:
            return False, ['upload has neither server/ nor site/']
        if server.is_dir():
            ok = install_server(server, sha, log)
        if ok and site is not None:
            ok = install_site(site, sha, log)
        elif site is not None:
            log.append('game files NOT swapped, so the live client stays matched to the live server')
        return ok, log
    finally:
        shutil.rmtree(upload, ignore_errors=True)


def arrival(request):
    """When the receiver queued this request: its 'arrived' stamp (ns), or the file's mtime for older requests."""
    try:
        stamp = json.loads(request.read_text()).get('arrived')
        if isinstance(stamp, int): return stamp
    except Exception:
        pass
    return request.stat().st_mtime_ns


def report(sha, ok, log, **extra):
    result = BASE / 'results' / f'{sha}.json'
    tmp = result.with_suffix('.tmp')
    tmp.write_text(json.dumps({'success': ok, 'sha': sha, 'message': '; '.join(log), 'time': int(time.time()), **extra}))
    os.chmod(tmp, 0o644); tmp.replace(result)


def queued():
    """Valid requests, oldest arrival first. A malformed name is dropped."""
    requests = []
    for request in (BASE / 'requests').glob('*.json'):
        if re.fullmatch(r'[a-f0-9]{40}', request.stem):
            try: requests.append((arrival(request), request))
            except FileNotFoundError: pass
        else:
            request.unlink(missing_ok=True)
    return [r for _, r in sorted(requests)]


def main():
    with open(f'/run/lock/{APP}.lock', 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        # Only the newest request goes live; anything queued before it is superseded, so an older commit can never
        # land on top of a newer one. Requests that arrive during an install are newer still: loop until none are left.
        while requests := queued():
            newest = requests[-1]
            for request in requests[:-1]:
                sha = request.stem
                shutil.rmtree(BASE / 'incoming' / sha, ignore_errors=True)
                report(sha, False, [f'superseded by {newest.stem[:7]}, which was requested later'], superseded=newest.stem)
                request.unlink(missing_ok=True)
                print(f'skipped {sha}: superseded by {newest.stem}', flush=True)
            sha = newest.stem
            try:
                ok, log = install(sha)
            except Exception as e:                       # report, never leave the request hanging
                ok, log = False, [f'install failed: {e}']
            report(sha, ok, log)
            newest.unlink(missing_ok=True)
            print(('installed ' if ok else 'refused ') + sha + ': ' + '; '.join(log), flush=True)


if __name__ == '__main__':
    main()
