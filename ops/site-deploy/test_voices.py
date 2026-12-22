"""Run python3 ops/site-deploy/test_voices.py on a Mac or Linux host."""
from hashlib import sha256
from pathlib import Path
from shutil import rmtree
from tempfile import TemporaryDirectory
from install import retain_voices

with TemporaryDirectory() as tmp:
    first, second, rollback = (Path(tmp) / name for name in ('a', 'b', 'old'))
    folder = Path('i18n/packs/voices')

    def add(site, data):
        path = site / folder / (sha256(data).hexdigest() + '.json')
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return path

    vi = add(first, b'{"title":"first"}')
    es = add(second, b'{"title":"second"}')
    add(first, b'corrupt').write_bytes(b'changed')
    (first / folder / 'mutable.json').write_bytes(b'not a pack')
    (first / folder / ('a' * 64 + '.json')).symlink_to(es)
    for _ in range(2):
        retain_voices(first, second)
    assert (second / folder / vi.name).samefile(vi)
    rmtree(first)
    rollback.mkdir()
    retain_voices(second, rollback)
    retain_voices(rollback, rollback)
    rmtree(second)
    assert {file.name for file in (rollback / folder).iterdir()} == {vi.name, es.name}
    assert (rollback / folder / vi.name).read_bytes() == b'{"title":"first"}'
    assert (rollback / folder / es.name).read_bytes() == b'{"title":"second"}'
    print('Retained both voice packs across activation, rollback, and pruning')
