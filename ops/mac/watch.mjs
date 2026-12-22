// A user LaunchAgent runs this pinned copy on the signing Mac. Only the live game files
// are taken from main. Never execute a pull request's tools with the owner's identity.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, writeFileSync, mkdirSync, renameSync, rmSync, readdirSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { gameId, releaseAction } from './game.mjs';
import { liveCommit, liveGame, archiveGame, publish, releaseBase } from './publish.mjs';
import { writeMacFeed } from '../../apps/desktop/scripts/sign-mac.mjs';

process.umask(0o077);
const root = resolve(import.meta.dirname, '../..'), base = resolve(root, '..');
const desktop = join(root, 'apps/desktop'), history = join(base, 'history.git');
const builds = join(base, 'builds'), profile = 'billionaire-kart';
const read = file => readFileSync(file, 'utf8').trim();
const json = file => JSON.parse(read(file));
function save(file, value) {
  writeFileSync(file + '.tmp', JSON.stringify(value, null, 2) + '\n');
  renameSync(file + '.tmp', file);
}
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd:root, stdio:['ignore','pipe','pipe'], encoding:'utf8', timeout: 15*60*1000 }).trim();
const heavy = (cmd, ...args) => execFileSync(process.execPath, [join(root, 'tools/with-slot.mjs'), cmd, ...args],
  { cwd:root, stdio:['ignore','inherit','inherit'] });
const git = (...args) => run('git','--git-dir',history,...args);
const digest = file => run('shasum','-a','256',file).split(' ')[0];
const check = (ok, reason) => { if (!ok) throw Error(reason); };

function identity() {
  const labels = run('security','find-identity','-v','-p','codesigning').split('"')
    .filter(label => /^Developer ID Application: [^"\n]+ \(R73F7TNT65\)$/.test(label));
  check(labels.length === 1, 'Expected one usable Developer ID Application identity for the Mac team');
  return labels[0];
}

// Keep Apple's receipt across sleeps, restarts and slow responses. Never re-submit a pending file.
function accepted(file, receipt) {
  const notary = (...args) => JSON.parse(run('xcrun','notarytool', ...args, '--keychain-profile',profile,'--output-format','json'));
  if (!existsSync(receipt)) {
    const hash = digest(file);
    const {id} = notary('submit', file, '--no-wait');
    check(id, 'No notary submission ID');
    save(receipt, {id,hash});
    console.log('Submitted', basename(file));
    return false;
  }
  const {id,hash,accepted} = json(receipt);
  if (accepted) return true;
  const {status} = notary('info',id);
  if (status === 'In Progress') return false;
  const log = JSON.parse(run('xcrun','notarytool','log',id,'--keychain-profile',profile));
  save(receipt + '.log', log);
  check(status === 'Accepted' && log.status === 'Accepted' && log.sha256 === hash && hash === digest(file),
    'Apple did not accept these exact bytes. Inspect the local notary log.');
  save(receipt, {id,hash,accepted:true});
  console.log('Accepted', basename(file));
  return true;
}

async function tick() {
  check(existsSync(history) && existsSync(join(base,'python/bin/dmgbuild')), 'Run from the installed publisher');
  const state = join(base,'published.json');
  const previous = json(state);
  const revision = liveCommit();
  if (revision === previous.source || revision === previous.checked) return;
  const live = liveGame();
  console.log(new Date().toISOString(), 'Live main', live.source.slice(0,12));
  check(Number.isSafeInteger(previous.build) && previous.build > 1000 && /^[0-9a-f]{40}$/.test(previous.source), 'Invalid local release state');
  const pending = join(base,'pending.json');
  const candidate = existsSync(pending) ? json(pending) : null;
  const app = join(desktop, 'out/Billionaire Kart-darwin-universal/Billionaire Kart Direct.app');
  const game = join(app,'Contents/Resources/game');
  const packagedId = bundle => gameId(bundle, readFileSync(join(game,'src/core/tally.js'), 'utf8'));
  // Recover the game identity for releases created before it was recorded.
  if (!previous.game) {
    const release = join(builds, String(previous.build), 'release');
    const zip = basename(json(join(release,'mac.json')).url);
    previous.game = archiveGame(join(release,zip), previous.source);
  }
  if (candidate && !candidate.game && existsSync(join(game, 'bundle.json'))) {
    const bundle = json(join(game, 'bundle.json'));
    if (bundle.sha === candidate.source) candidate.game = packagedId(bundle);
  }
  const action = releaseAction(live.game, previous, candidate);
  if (action === 'current') {
    save(state, { ...previous, checked: live.source });
    console.log('Website only. Keeping Mac build', previous.build);
    return;
  }
  if (action === 'build') {
    git('fetch','-q','--no-tags','origin','refs/heads/main:refs/remotes/origin/main');
    git('merge-base','--is-ancestor',live.source,'refs/remotes/origin/main');
    git('merge-base','--is-ancestor',previous.source,live.source);
    const count = Number(git('rev-list','--count',live.source));
    check(count > 1000, 'Incomplete Git history');
    const floor = Math.max(candidate?.build ?? 0, previous.build);
    save(pending, {...live, build:Math.max(floor+1,count), floor});
  }
  const {source:target, build, floor} = json(pending);
  check(Number.isSafeInteger(build) && build > previous.build, 'Expected an increasing build');
  const dir = join(builds,String(build)), release = join(dir,'release');
  mkdirSync(release, {recursive:true});
  const version = json(join(desktop,'package.json')).version;
  const file = 'Billionaire-Kart-' + version + '-' + build;
  const submission = join(dir,file+'.zip'), zip = join(release,file+'.zip'), dmg = join(release,file+'.dmg');
  const packaged = join(dir,'package.json'), dmgSigned = join(dir,'signed-disk.json');
  if (!existsSync(packaged)) {
    git('update-ref','--no-deref','HEAD',target);
    const env = process.env;
    env.GIT_DIR = history;
    env.BK_PREVIOUS_MAC_BUILD = String(floor);
    env.BK_MAC_IDENTITY = identity();
    heavy(process.execPath, join(desktop,'scripts/package.mjs'), 'mac','universal','--sign-only');
    delete env.GIT_DIR;
    delete env.BK_MAC_IDENTITY;
    // The site owns the privacy page. The app builder excludes it from the game.
    check(!existsSync(join(game,'privacy/index.html')), 'Unexpected website privacy page in the packaged game');
    const bundle = json(join(game,'bundle.json'));
    check(bundle.sha === target && packagedId(bundle) === live.game && liveGame().game === live.game,
      'Game does not match the live site');
    check(run('plutil','-extract','CFBundleVersion','raw',join(app,'Contents/Info.plist')) === String(build),'Unexpected Mac build number');
    // The filename protects an existing TestFlight install. Check what Finder shows too.
    check(run('plutil','-extract','CFBundleDisplayName','raw',join(app,'Contents/Info.plist')) === 'Billionaire Kart Direct' &&
      run('plutil','-extract','CFBundleDisplayName','raw',join(app,'Contents/Resources/en.lproj/InfoPlist.strings')) === 'Billionaire Kart',
      'Unexpected Finder display name');
    const smoke = join(dir,'smoke.json');
    heavy(join(app,'Contents/MacOS/Billionaire Kart'),'--smoke='+smoke,'--smoke-race','--smoke-timeout=180','-ApplePersistenceIgnoreState','YES');
    check(json(smoke).ok && json(smoke).build === target && json(smoke).race, 'Packaged race failed');
    rmSync(submission,{force:true});
    heavy('ditto','-c','-k','--keepParent',app,submission);
    save(packaged,{build,source:target});
  }
  if (!accepted(submission,join(dir,'app-receipt.json'))) return;
  if (!existsSync(dmgSigned)) {
    check(read(join(game,'version.txt')) === target,'Local package changed');
    run('xcrun','stapler','staple',app);
    run('xcrun','stapler','validate',app);
    run('spctl','--assess','--type','execute',app);
    for (const path of [zip,dmg]) rmSync(path,{force:true});
    heavy('ditto','-c','-k','--keepParent',app,zip);
    heavy(process.execPath, join(desktop,'scripts/mac-dmg.mjs'), app,dir,dmg,join(base,'python/bin/dmgbuild'));
    run('codesign','--sign',identity(),'--timestamp',dmg);
    run('codesign','--verify','--strict',dmg);
    save(dmgSigned,{build,source:target});
  }
  if (!accepted(dmg,join(dir,'dmg-receipt.json'))) return;
  if (!existsSync(join(release,'mac.json'))) {
    run('xcrun','stapler','staple',dmg);
    run('xcrun','stapler','validate',dmg);
    process.env.BK_RELEASE_URL = releaseBase(build);
    await writeMacFeed({dir:release,version,build,zip,dmg});
  }
  await publish(release,join(builds,String(previous.build),'release'),target);
  save(state,{build,source:target,game:live.game});
  rmSync(pending);
  rmSync(submission,{force:true});
  for (const entry of readdirSync(builds)) {
    if (/^\d+$/.test(entry) && +entry < previous.build) rmSync(join(builds,entry),{recursive:true,force:true});
  }
}
try { await tick(); } catch (e) {
  console.error(new Date().toISOString(), String(e.message).replace(/Developer ID Application: .*/g,'Developer ID Application').slice(0,1000));
  process.exitCode = 1;
}
