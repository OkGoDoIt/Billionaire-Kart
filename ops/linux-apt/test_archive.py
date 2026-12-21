"""Exercise archive transactions in a temporary directory. No keys, ssh or live package manager."""
from copy import deepcopy
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import archive
import client
import receive
import prepare
import release


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for name in ('incoming', 'releases', 'indexes', 'pool'):
            (self.root / name).mkdir()
        self.live = self.root / 'version.txt'
        self.key = self.root / 'absent.gpg'
        self.now = int(time.time())
        self.accepted = {}
        for mock in [patch.multiple(receive, ROOT=self.root, LIVE=self.live, KEY=self.key),
                     patch.object(subprocess, 'run', side_effect=self.command)]:
            mock.start()
            self.addCleanup(mock.stop)

    def command(self, args, **kwargs):
        if args[0] == 'gpgv':
            self.assertEqual(args[1:], ['--keyring', str(self.key.resolve()), '--output', '-', '-'])
            if kwargs['input'] in self.accepted:
                return SimpleNamespace(stdout=self.accepted[kwargs['input']])
        elif args[0] == 'dpkg':
            self.assertEqual(args[1:2] + args[3:4], ['--compare-versions', 'gt'])
            if int(args[2].split('-')[1]) > int(args[4].split('-')[1]):
                return SimpleNamespace(returncode=0)
        else:
            self.fail('Unexpected external program')
        raise subprocess.CalledProcessError(1, args)

    def accept(self, data):
        data['signed'] = 'fixture-' + str(len(self.accepted))
        self.accepted[data['signed'].encode()] = archive.indexes(data)[0]
        return data

    def pair(self, build=123, letter='a'):
        commit = letter * 40
        self.live.write_text(commit + '\n')
        data = {'date': self.now}
        for arch in archive.ARCHES:
            version = '1.0.0-' + str(build)
            control = (f'Package: billionaire-kart\nVersion: {version}\nArchitecture: {arch}\n'
                       'Maintainer: Example\nSection: games\nPriority: optional\nInstalled-Size: 1\n'
                       'Depends: xdg-utils\nHomepage: https://example.org/\nDescription: Game\n Details')
            payload = f'{arch} {commit} {build}'.encode()
            checksum = sha256(payload).hexdigest()
            data[arch] = dict(arch=arch, control=control, version=version, commit=commit,
                              size=len(payload), sha256=checksum)
            receive.stage(commit, arch, checksum, BytesIO(payload))
        return self.accept(data)

    def test_switch_refresh_and_keep_previous_by_hash(self):
        data = self.pair()
        self.assertIsNone(receive.current())
        receive.activate(data, self.now)
        self.assertEqual(receive.current(), data)
        release, indexes = archive.indexes(data)
        self.assertIn(b'Valid-Until: ', release)
        for name, contents in indexes.items():
            folder = Path(name).parent.name
            self.assertEqual((self.root / 'current' / folder / 'Packages').read_bytes(), contents)
        self.now += 10
        new = self.pair(124, 'b')
        receive.activate(new, self.now)
        self.assertEqual(receive.current(), new)
        for name, contents in indexes.items():
            old = self.root / 'indexes' / Path(name).parent.name / sha256(contents).hexdigest()
            self.assertEqual(old.read_bytes(), contents)
        self.now += 7 * 86400
        self.live.write_text('c' * 40)
        refreshed = self.accept(dict(new, date=self.now))
        receive.activate(refreshed, self.now)
        self.assertEqual(receive.current(), refreshed)
        self.assertEqual(len(list((self.root / 'pool').iterdir())), 2)
        with self.assertRaisesRegex(ValueError, 'Stale'):
            receive.activate(refreshed, self.now)

    def test_reject_incomplete_corrupt_or_unauthenticated_pair(self):
        data = self.pair()
        with self.assertRaises(subprocess.CalledProcessError):
            receive.activate(dict(data, signed='unknown'), self.now)
        with self.assertRaisesRegex(ValueError, 'Signed metadata'):
            receive.activate(dict(data, date=self.now+1), self.now)
        with self.assertRaisesRegex(ValueError, 'Stale'):
            receive.activate(data, self.now+archive.LIFETIME)
        arm = self.root / 'incoming/arm64'
        with self.assertRaisesRegex(ValueError, 'damaged'):
            receive.stage('a'*40, 'arm64', data['arm64']['sha256'], BytesIO(b'short'))
        self.assertEqual(archive.digest(arm), data['arm64']['sha256'])
        arm.write_bytes(b'x' * data['arm64']['size'])
        with self.assertRaisesRegex(ValueError, 'changed'):
            receive.activate(data, self.now)
        arm.unlink()
        with self.assertRaises(FileNotFoundError):
            receive.activate(data, self.now)
        self.assertIsNone(receive.current())
        self.assertFalse(list((self.root / 'pool').iterdir()))

    def test_reject_old_build_wrong_website_and_replacement(self):
        current = self.pair()
        receive.activate(current, self.now)
        self.now += 1
        with self.assertRaisesRegex(ValueError, 'replace'):
            receive.activate(self.pair(124), self.now)
        with self.assertRaises(subprocess.CalledProcessError):
            receive.activate(self.pair(122, 'b'), self.now)
        pair = self.pair(124, 'c')
        self.live.write_text('d'*40)
        with self.assertRaisesRegex(ValueError, 'Superseded'):
            receive.activate(pair, self.now)
        with self.assertRaisesRegex(ValueError, 'Superseded'):
            receive.stage('c'*40, 'amd64', pair['amd64']['sha256'], BytesIO(b''))
        self.assertEqual(receive.current(), current)

    def test_reject_mixed_cpu_pair_and_injected_indexes(self):
        data = self.pair()
        for field, value in [('commit', 'd'*40), ('arch', 'amd64'), ('version', '1.0.0-121'),
                             ('sha256', '../escape'), ('size', archive.LIMIT+1),
                             ('control', data['arm64']['control']+'\nFilename: other.deb'),
                             ('control', data['arm64']['control']+'\n\nPackage: other')]:
            item = deepcopy(data)
            item['arm64'][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                archive.indexes(item)
        with self.assertRaises(ValueError):
            archive.decode(b' ' * 32769)
        with self.assertRaises(ValueError):
            archive.decode(json.dumps(dict(data, other=True)))

    def test_installer_pins_the_entire_source(self):
        armor = '-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nfixture\n-----END PGP PUBLIC KEY BLOCK-----'
        template = (prepare.HERE.parents[1] / 'apps/desktop/linux/install.sh').read_text()
        source, script = prepare.source_and_script(armor, template)
        self.assertIn(b'\n .\n fixture\n', source)
        self.assertIn("source_sha256='" + sha256(source).hexdigest() + "'", script)
        self.assertIn("source_url='" + prepare.URL + prepare.SOURCE + "'", script)
        self.assertEqual(source.count(b'URIs:'), 1)
        for bad in (armor + '\nTrusted: yes', armor + '\n' + armor, armor.replace('PUBLIC', 'PRIVATE')):
            with self.assertRaises(ValueError):
                prepare.source_and_script(bad, template)

    def test_signer_missing_key_repeated_run_and_weekly_renewal(self):
        data = self.pair()
        with patch.object(client, 'KEY', self.key), patch.object(client, 'remote') as remote:
            with self.assertRaisesRegex(ValueError, 'public key'):
                client.publish('a'*40, '')
            remote.assert_not_called()
            self.key.touch()  # stand-in only
            remote.return_value = json.dumps(data).encode()
            env = {a.upper(): json.dumps(data[a]) for a in archive.ARCHES}
            with patch.dict(os.environ, env), patch.object(client, 'sign', return_value=b'fixture') as sign:
                client.publish('a'*40, '')
                sign.assert_not_called()
                with self.assertRaisesRegex(ValueError, 'Build mismatch'):
                    client.publish('b'*40, '')
                client.publish('', '')
                sign.assert_called_once()
                for arch in archive.ARCHES:
                    self.assertEqual(sign.call_args.args[0][arch], data[arch])
                remote.assert_called_with('activate', payload=b'fixture')

    def test_stale_build_never_reaches_the_signer(self):
        prior = self.pair()
        stale = self.pair(122, 'b')
        self.key.touch()
        env = {a.upper(): json.dumps(stale[a]) for a in archive.ARCHES}
        with patch.dict(os.environ, env), patch.object(client, 'KEY', self.key), \
                patch.object(client, 'remote', return_value=json.dumps(prior).encode()), \
                patch.object(client, 'sign') as sign, self.assertRaises(subprocess.CalledProcessError):
            client.publish('b'*40, '')
        sign.assert_not_called()

    def test_publish_only_an_exact_verified_draft(self):
        item = self.pair()['amd64']
        folder = self.root / 'assets'
        folder.mkdir()
        for filename in release.BASENAMES:
            (folder / filename).write_text(filename)
        checksums = release.manifest(folder)
        tag = archive.feed(item)['tag']
        state = None
        calls = []
        def github(args, **kwargs):
            nonlocal state
            self.assertEqual(args[0], 'gh')
            if args[1] == 'api':
                return json.dumps(state)
            command = args[2]
            calls.append(command)
            self.assertEqual(args[3], tag)
            if command == 'view':
                if state is None:
                    raise subprocess.CalledProcessError(1, args)
                return json.dumps(dict(databaseId=1))
            if command == 'create':
                self.assertIn('--draft', args)
                state = dict(draft=True, assets=[], tag_name=tag, target_commitish=args[args.index('--target')+1])
            elif command == 'upload':
                self.assertTrue(state['draft'])
                state['assets'] = [dict(name=p.name, digest='sha256:' + archive.digest(p)) for p in folder.iterdir()]
                if damaged:
                    state['assets'][0]['digest'] = 'sha256:' + '0'*64
            elif command == 'edit':
                self.assertIn('--draft=false', args)
                self.assertIn('--latest=false', args)
                state['draft'] = False
            else:
                self.fail('Unexpected release operation')
            return ''
        with patch.object(release, 'FILES', folder), patch.object(subprocess, 'check_output', side_effect=github):
            damaged = True
            with self.assertRaisesRegex(ValueError, 'digest'):
                release.publish(item, checksums, b'fixture')
            self.assertNotIn('edit', calls)
            damaged = False
            release.publish(item, checksums, b'fixture')
            self.assertFalse(state['draft'])
            self.assertEqual(len(state['assets']), 8)
            calls.clear()
            state['assets'][0]['name'] = 'unexpected'
            with self.assertRaisesRegex(ValueError, 'different public'):
                release.publish(item, checksums, b'fixture')
            self.assertEqual(calls, ['view'])


if __name__ == '__main__':
    unittest.main()
