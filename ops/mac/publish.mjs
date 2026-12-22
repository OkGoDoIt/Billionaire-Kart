// Publish the signed archives and feed. The guide ships with the website. No repository or Keychain access from the server.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gameId } from './game.mjs';
import { checkFeed } from '../../apps/desktop/scripts/check-mac-release.mjs';

const root = resolve(import.meta.dirname, '../..');
export const site = 'https://billionaire-kart.okgodoit.com';
const host = 'root@178.128.11.103', server = '/srv/billionaire-kart/macos';
const options = ['-oBatchMode=yes', '-oStrictHostKeyChecking=yes', '-oConnectTimeout=20', '-oServerAliveInterval=20'];
const remote = (script, ...args) => execFileSync('ssh', [...options, host, 'bash', '-se', '--', ...args],
  { input: 'set -euo pipefail\n' + script, encoding: 'utf8' }).trim();
const sync = (files, dest) => execFileSync('rsync', ['-rt', '--chmod=D755,F644', '-e', 'ssh ' + options.join(' '), ...files, host + ':' + dest + '/'], { stdio: 'inherit' });
const get = url => execFileSync('curl', ['-fsS', '--retry', '2', '--max-time', '60', '-H', 'Cache-Control: no-cache', url], {encoding: 'utf8'});
export const liveCommit = () => get(site + '/version.txt?mac=' + Date.now()).trim();
export function liveGame() {
  const bundle = JSON.parse(get(site + '/bundle.json?mac=' + Date.now()));
  const tally = get(site + '/src/core/tally.js?mac=' + Date.now());
  return { source: bundle.sha, game: gameId(bundle, tally) };
}

export function archiveGame(zip, source) {
  const read = name => execFileSync('unzip', ['-p', zip, '*/Contents/Resources/game/' + name], { encoding:'utf8' });
  const bundle = JSON.parse(read('bundle.json'));
  if (bundle.sha !== source) throw Error('Archive source differs from the release revision');
  return gameId(bundle, read('src/core/tally.js'));
}

function matchingRevision(game) {
  const live = liveGame();
  if (live.game !== game) throw Error('The deployed game changed during publication');
  return live.source;
}

export function releaseBase(build) { return site + '/download/mac-builds/' + build; }

export async function publish(dir, previous, expected) {
  if (!/^[a-f0-9]{40}$/.test(expected)) throw Error('Invalid deployment revision');
  const { feed, zip, dmg } = await checkFeed(dir);
  const { build } = feed;
  const data = JSON.parse(readFileSync(join(dir, 'mac.json')));
  if (feed.url !== releaseBase(build) + '/' + basename(zip)) throw Error('Wrong Mac archive host or path');
  const checked = execFileSync(process.execPath, [join(root, 'tools/with-slot.mjs'), process.execPath,
    join(root, 'apps/desktop/scripts/check-mac-release.mjs'), dir, ...(previous ? [previous] : [])], { encoding: 'utf8' });
  console.log(checked.trim());
  const game = archiveGame(zip, expected);
  matchingRevision(game);
  const temp = mkdtempSync(join(tmpdir(), 'bk-mac-site-'));
  const stage = server + '/.upload-' + build;
  try {
    mkdirSync(join(temp, 'download'));
    writeFileSync(join(temp,'source'), expected + '\n');
    writeFileSync(join(temp,'download/mac.json'), JSON.stringify({...data, source:expected},null,2)+'\n');
    const sums = [feed, data.dmg].map(f => f.sha256 + '  ' + basename(f.url)).join('\n') + '\n';
    writeFileSync(join(temp,'SHA256SUMS'), sums);
    remote('mkdir -p "$1/archives" "$1/page"', stage);
    sync([zip,dmg,join(temp,'SHA256SUMS')], stage + '/archives');
    sync([join(temp,'download'),join(temp,'source')], stage + '/page');
    remote(`
      cd "$1"
      mkdir -p download/mac-builds pages
      (cd ".upload-$2/archives" && sha256sum --check SHA256SUMS >&2)
      dest="download/mac-builds/$2"
      if test -d "$dest"; then
        (cd "$dest" && sha256sum --check "$1/.upload-$2/archives/SHA256SUMS" >&2)
      else
        mv -T ".upload-$2/archives" "$dest"
      fi
    `, server, String(build));
    // Verify the actual player URLs, including both byte counts and digests, before switching the feed.
    for (const file of [feed, data.dmg]) {
      const out = join(temp, basename(file.url));
      execFileSync('curl', ['-fsS', '--max-time', '600', '--retry','2','-o',out,file.url], {stdio:'inherit'});
    }
    copyFileSync(join(dir,'mac.json'),join(temp,'mac.json'));
    await checkFeed(temp);
    remote(`
      cd "$1"
      exec 9>.publish.lock
      flock 9
      test "$(cat ../current/version.txt)" = "$4"
      current=$(readlink live || true)
      if test -n "$current" && test "$(basename "$current")" -gt "$2"; then echo "Refusing a downgrade" >&2; exit 1; fi
      if ! test -d "pages/$2"; then mv -T ".upload-$2/page" "pages/$2"; fi
      test "$(cat "pages/$2/source")" = "$3"
      ln -sfn "pages/$2" .next
      mv -Tf .next live
      rm -rf -- ".upload-$2"
    `, server, String(build), expected, matchingRevision(game));
    const actual = JSON.parse(get(site + '/download/mac.json?check=' + Date.now()));
    if (actual.build !== build || actual.sha256 !== feed.sha256 || actual.dmg?.sha256 !== data.dmg.sha256 || actual.source !== expected)
      throw Error('Public Mac feed verification failed');
    console.log('Published and verified', build, data.dmg.url);
    // A pair is about half a gigabyte. Keep at least six builds and a full day for in-flight downloads.
    remote(`
      cd "$1"
      exec 9>.publish.lock
      flock 9
      current=$(readlink live)
      test "$current" = "pages/$2"
      find pages -mindepth 1 -maxdepth 1 -type d -printf '%f\\n' | grep -E '^[1-9][0-9]+$' | sort -rn | tail -n +7 |
      while read -r old; do
        test "$old" -lt "$2" || continue
        test -f "pages/$old/source" && test -f "download/mac-builds/$old/SHA256SUMS" || continue
        if test -n "$(find "pages/$old/source" -mmin +1440 -print)"; then
          rm -rf -- "pages/$old" "download/mac-builds/$old"
        fi
      done
    `, server, String(build));
  } finally { rmSync(temp, {recursive:true,force:true}); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, previous, expected] = process.argv.slice(2);
  if (!dir || !previous || !expected) throw Error('Expected release folder, previous folder, and deployed main commit');
  await publish(resolve(dir), resolve(previous), expected);
}
