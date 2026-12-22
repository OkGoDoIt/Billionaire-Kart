#!/usr/bin/env node
/* Puts the release that is live on TestFlight: the App Store edition for iPhone and iPad, and for the Mac.

     node apps/apple/scripts/testflight.mjs ["What to test"] [--only ios|mac] [--commit <commit>] [--dry]

   It builds the commit that the live site serves, in a scratch copy of its own, signs it with the Apple account in Xcode,
   waits for the live server to keep the archived game, uploads it, waits for Apple, and adds the words for the testers
   (by default, the titles merged since the last build). The internal group gets every build by itself. A commit that is there already is left
   alone, so it can be run after every deploy. It never submits anything for review. Commit the apps/store-versions.json
   entry it prepares before building. If this is a new race, the upload waits for that deploy.

   The App Store Connect API key stays outside the repository: ~/.appstoreconnect/config.json { keyId, issuerId, appId } and
   ~/.appstoreconnect/private_keys/AuthKey_<keyId>.p8. Nothing here prints the key or a token.  --dry stops before the upload. */
import { execFileSync } from 'node:child_process';
import { appId, token } from './connect.mjs';
import { checkArchive, checkUploadedLanguages } from './check-archive.mjs';
import { testNotes, addNotes } from './testflight-notes.mjs';
import { readList } from '../../../tools/keep-versions.mjs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..'), SITE = 'https://billionaire-kart.okgodoit.com';
const APPS = {
  ios: { platform: 'IOS', scheme: 'Billionaire Kart (App Store)', destination: 'generic/platform=iOS' },
  mac: { platform: 'MAC_OS', scheme: 'Billionaire Kart (Mac App Store)', destination: 'generic/platform=macOS' },
};
const args = process.argv.slice(2), opt = name => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
const only = opt('--only'), asked = opt('--commit'), dry = args.includes('--dry'), words = args.find(a => !a.startsWith('--'));
const say = text => console.log(`testflight: ${text}`);
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const run = (cmd, a, cwd, env = process.env) => execFileSync(cmd, a, { cwd, env, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });

async function apple(method, path, data) {
  for (let left = 8; ; left--) {   // a lost connection, or Apple having a moment, is no reason to give up on a build that is on its way
    const r = await fetch(`https://api.appstoreconnect.apple.com/v1${path}`, { method, headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' }, body: data && JSON.stringify({ data }) }).catch(e => ({ status: 0, error: e }));
    if (r.status >= 200 && r.status < 300) return r.json().catch(() => null);
    if (left && (r.status === 0 || r.status === 429 || r.status >= 500)) { await new Promise(go => setTimeout(go, 15000)); continue; }
    throw new Error(`${method} ${path}: ${r.status || r.error?.message} ${((await r.json?.().catch(() => null))?.errors || []).map(e => e.detail).join(' ')}`);
  }
}
const uploaded = async (app, number) => (await apple('GET', `/builds?filter[app]=${appId}&filter[version]=${number}&filter[preReleaseVersion.platform]=${APPS[app].platform}&limit=1`)).data[0];
/** Apple has the file and is working on it; it is not among the builds until that is done. */
const underWay = async (app, number) => (await apple('GET', `/apps/${appId}/buildUploads?limit=20`)).data.some(({ attributes: u }) => u.platform === APPS[app].platform && u.cfBundleVersion === number && ['PROCESSING', 'COMPLETE'].includes(u.state?.state));

git('fetch', '-q', 'origin', 'main');
const commit = git('rev-parse', '--verify', `${asked || (await (await fetch(`${SITE}/version.txt`, { cache: 'no-store' })).text()).trim()}^{commit}`), number = git('rev-list', '--count', commit);
try { git('merge-base', '--is-ancestor', commit, 'origin/main'); } catch { throw new Error(`${commit.slice(0, 8)} is not on main`); }
const project = git('show', `${commit}:apps/apple/project.yml`);
// Retrying a frozen build must use the languages supported by its own source.
const expectedLanguages = project.includes('install-locales.sh')
  ? ['en', ...git('ls-tree', '-d', '--name-only', commit + ':i18n/locales').split('\n')] : undefined;
const marketing = project.match(/^\s*MARKETING_VERSION:\s*["']?(\d+(?:\.\d+){0,2})["']?\s*$/m)?.[1];
if (!marketing) throw new Error('Cannot read the app version from project.yml');
const version = `${marketing}-${number}`;
const localized = !words && testNotes(ROOT, number);
const registry = 'apps/store-versions.json';
const matches = e => e.store === 'testflight' && e.version === version;
const local = () => readList(readFileSync(join(ROOT, registry), 'utf8')).find(matches);
const published = readList(git('show', `origin/main:${registry}`)).find(matches);
let kept = local() || published;
for (const e of [kept, published]) if (e && e.commit !== commit) throw new Error(`TestFlight ${version} already points to ${e.commit}, not ${commit}`);
// Xcode can shorten /private/var or /private/tmp to a symlink. Earlier
// locale compilers silently skipped a CLI invocation under that alias.
const scratch = mkdtempSync(join(homedir(), 'Library/Caches/bk-testflight-')), tree = join(scratch, 'tree');
try {
  const todo = [], there = [];
  for (const app of only ? [only] : Object.keys(APPS)) {
    if (!APPS[app]) throw new Error(`--only ios or mac, not ${app}`);
    if (!project.includes(`${APPS[app].scheme}:`)) say(`${app}: ${commit.slice(0, 8)} has no such app yet`);
    else if (await uploaded(app, number) || await underWay(app, number)) { say(`${app}: build ${number} is there already`); there.push(app); }
    else todo.push(app);
  }
  // Prepare one record for both platforms before Apple can distribute either.
  // Also repair a previous upload that stopped before recording its version.
  if (!dry && !kept && (todo.length || there.length)) {
    run(process.execPath, [join(ROOT, 'tools/with-slot.mjs'), process.execPath, join(ROOT, 'tools/keep-versions.mjs'), '--add', 'testflight', version, commit], ROOT);
    kept = local();
    say(`added TestFlight ${version} (race ${kept.race}). Commit ${registry} and let it deploy.`);
  }
  if (todo.length) {
    say(`building ${number} from ${commit.slice(0, 8)} for ${todo.join(' and ')}`);
    // A private shell umask makes bundled resources root-only after a Mac App Store install. The scratch folder itself is private.
    process.umask(0o022);
    git('worktree', 'add', '-q', '--detach', tree, commit);   // the build reads its commit from git
    run('npm', ['ci', '--ignore-scripts', '--silent'], tree); run(process.execPath, ['node_modules/esbuild/install.js'], tree);
    const dir = join(tree, 'apps/apple');
    run('xcodegen', ['generate', '--spec', 'project.yml'], dir);
    const plist = join(scratch, 'export.plist');
    writeFileSync(plist, readFileSync(join(dir, 'AppStore/upload.plist'), 'utf8').replace('<string>upload</string>', `<string>${dry ? 'export' : 'upload'}</string>`));
    for (const app of todo) {
      const { scheme, destination } = APPS[app], archive = join(scratch, `${app}.xcarchive`);
      run(process.execPath, [join(tree, 'tools/with-slot.mjs'), 'xcodebuild', 'archive', '-project', 'BillionaireKart.xcodeproj', '-scheme', scheme, '-destination', destination,
        '-archivePath', archive, '-derivedDataPath', join(scratch, 'derived'), '-allowProvisioningUpdates', `CURRENT_PROJECT_VERSION=${number}`], dir);
      if (!dry) {
        const race = await checkArchive(app, archive, SITE + '/healthz', {
          entry: kept, expectedLanguages, waitMs: 30 * 60000,
          onWait: race => say(`waiting up to 30 minutes for race ${race}. Commit and deploy ${registry} if pending. Upload will resume automatically.`),
        });
        say(`${app}: production keeps race ${race}`);
      }
      // Apple's own rsync, not Homebrew's, or the export stops with "Copy failed"
      run(process.execPath, [join(tree, 'tools/with-slot.mjs'), 'xcodebuild', '-exportArchive', '-archivePath', archive, '-exportOptionsPlist', plist, '-exportPath', join(scratch, `${app}-out`), '-allowProvisioningUpdates'], dir, { ...process.env, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' });
      say(`${app}: ${dry ? 'signed, and not sent (--dry)' : 'sent to Apple'}`);
    }
  }
  if (!dry) for (const app of [...todo, ...there]) {
    const before = (await apple('GET', `/builds?filter[app]=${appId}&filter[preReleaseVersion.platform]=${APPS[app].platform}&sort=-uploadedDate&limit=5`)).data.map(b => +b.attributes.version).filter(v => v < +number);
    let build; const until = Date.now() + 45 * 60000;
    while (!(build = await uploaded(app, number)) || build.attributes.processingState === 'PROCESSING') { if (Date.now() > until) throw new Error(`${app}: Apple is still working on build ${number}. Run this again later for the words.`); await new Promise(r => setTimeout(r, 30000)); }
    if (build.attributes.processingState !== 'VALID') throw new Error(`${app}: Apple answered ${build.attributes.processingState} for build ${number}`);
    // what was merged since the last build, newest first
    const since = before.length ? git('rev-list', '--first-parent', '-80', commit).split('\n').find(c => +git('rev-list', '--count', c) <= Math.max(...before)) : null;
    const merged = git('log', '--first-parent', '--merges', '--format=%b', since ? `${since}..${commit}` : '-12', ...(since ? [] : [commit])).split('\n').filter(Boolean);
    const whatsNew = (words || merged.map(t => `• ${t}`).join('\n') || 'Small fixes.').slice(0, 3900);
    await addNotes(apple, build.id, localized || { 'en-US': whatsNew }, !!words);
    if (expectedLanguages) {
      const langs = await checkUploadedLanguages(apple, build.id, expectedLanguages);
      say(`${app}: Apple reports ${langs.join(', ')}`);
    }
    say(`${app}: build ${number} is on TestFlight`);
  }
} catch (e) {
  console.error(`testflight: ${e.message}\n${String(e.stdout || '').split('\n').filter(l => /error:|FAILED/.test(l)).slice(0, 12).join('\n')}${String(e.stderr || '').slice(-1500)}`); process.exitCode = 1;
} finally {
  if (existsSync(tree)) git('worktree', 'remove', '--force', tree);
  rmSync(scratch, { recursive: true, force: true });
}
