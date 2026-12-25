#!/usr/bin/env node
/* Puts the release that is live on TestFlight: the App Store edition for iPhone and iPad, and for the Mac.

     node apps/apple/scripts/testflight.mjs ["What to test"] [--only ios|mac] [--commit <commit>] [--general] [--dry]

   It builds the commit that the live site serves, in a scratch copy of its own, signs it with the Apple account in Xcode,
   uploads it, waits for Apple, and adds the words for the testers: those in AppStore/TestFlight/<build>.json, or else the
   titles merged since the last build, or with --general one general line in every language. The version is the next one that
   Apple takes (next-version.mjs). Before the upload the build goes on the list of store builds, so that every later deploy
   keeps its race, and the live server has to have that race now. The internal group gets every build by itself. A commit that
   is there already is left alone, so it can be run after every deploy. It never submits anything for review:
   testflight-public.mjs gives a build to the public group. ops/stores runs both by itself once a version is on sale.

   The App Store Connect API key stays outside the repository: ~/.appstoreconnect/config.json { keyId, issuerId, appId } and
   ~/.appstoreconnect/private_keys/AuthKey_<keyId>.p8. Nothing here prints the key or a token.  --dry stops before the upload. */
import { execFileSync } from 'node:child_process';
import { apple, appId } from './connect.mjs';
import { checkArchive, checkUploadedLanguages } from './check-archive.mjs';
import { testNotes, addNotes } from './testflight-notes.mjs';
import { pages } from './pages.mjs';
import { nextVersion } from './next-version.mjs';
import { registered, counting, buildNumber } from '../../../tools/store-list.mjs';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..'), SITE = 'https://billionaire-kart.okgodoit.com';
const APPS = {
  ios: { platform: 'IOS', scheme: 'Billionaire Kart (App Store)', destination: 'generic/platform=iOS' },
  mac: { platform: 'MAC_OS', scheme: 'Billionaire Kart (Mac App Store)', destination: 'generic/platform=macOS' },
};
const args = process.argv.slice(2), opt = name => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
const only = opt('--only'), asked = opt('--commit'), dry = args.includes('--dry'), general = args.includes('--general'), words = args.find(a => !a.startsWith('--'));
const say = text => console.log(`testflight: ${text}`);
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const run = (cmd, a, cwd, env = process.env) => execFileSync(cmd, a, { cwd, env, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });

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
const inProject = project.match(/^\s*MARKETING_VERSION:\s*["']?(\d+(?:\.\d+){0,2})["']?\s*$/m)?.[1];
if (!inProject) throw new Error('Cannot read the app version from project.yml');
const marketing = nextVersion((await pages(apple, `/apps/${appId}/appStoreVersions?limit=200`)).data.map(v => ({ version: v.attributes.versionString, state: v.attributes.appVersionState })), inProject), version = `${marketing}-${number}`;
const localized = !words && await testNotes(ROOT, number, general);
const listed = () => {
  const lines = registered().filter(e => e.store === 'testflight' && buildNumber(e) === +number);
  for (const e of lines) if (e.commit !== commit) throw new Error(`TestFlight ${e.version} already points to ${e.commit}, not ${commit}`);
  return { line: lines.find(e => e.version === version), lines };
};
let kept = listed().line;
/** Keep a build's symbols, and those of every build that somebody can still have, with the newest five. Nothing here may stop an upload. */
function keepSymbols(from, app) {
  const folder = join(homedir(), 'Library/Developer/Xcode/Archives/Billionaire Kart symbols');
  try {
    cpSync(from, join(folder, `${app} ${number}`), { recursive: true });
    const out = new Set(counting(registered()).map(e => git('rev-list', '--count', e.commit)));
    const mine = readdirSync(folder).filter(f => new RegExp(`^${app} \\d+$`).test(f)).sort((a, b) => b.split(' ')[1] - a.split(' ')[1]);
    for (const f of mine.slice(5)) if (!out.has(f.split(' ')[1])) rmSync(join(folder, f), { recursive: true });
  } catch (e) { say(`${app}: could not look after the symbols of build ${number}: ${e.message}`); }
}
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
  // One line for both platforms, before Apple can give the build to anybody. Also when an earlier upload stopped before that.
  if (!dry && !kept && (todo.length || there.length && !listed().lines.length)) {
    run(process.execPath, [join(ROOT, 'tools/with-slot.mjs'), process.execPath, join(ROOT, 'tools/keep-versions.mjs'), '--add', 'testflight', version, commit], ROOT);
    kept = listed().line;
    say(`${version} is on the list of store builds (race ${kept.race})`);
  }
  if (todo.length) {
    say(`building ${marketing} (${number}) from ${commit.slice(0, 8)} for ${todo.join(' and ')}`);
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
        '-archivePath', archive, '-derivedDataPath', join(scratch, 'derived'), '-allowProvisioningUpdates', `MARKETING_VERSION=${marketing}`, `CURRENT_PROJECT_VERSION=${number}`], dir);
      if (!dry) {
        const race = await checkArchive(app, archive, SITE + '/healthz', {
          entry: kept, expectedLanguages, waitMs: 30 * 60000,
          onWait: race => say(`waiting up to 30 minutes for a deploy that keeps race ${race}. The upload goes on by itself.`),
        });
        say(`${app}: the live server has race ${race}`);
      }
      // A report of an app that stood still or ended names places in this very build: keep what turns them into code. Before
      // the upload, because Apple may have the build even when this stops afterwards, and then nothing makes these again.
      if (!dry) keepSymbols(join(archive, 'dSYMs'), app);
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
