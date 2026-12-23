#!/usr/bin/env node
/* What only a real Windows can show, for the Apps workflow (GitHub's runners have Windows Server 2025 and Windows 11, no
   graphics card, and nobody at the keyboard). Run on Windows, in apps/desktop:
     node scripts/windows-check.mjs helper      the native helper: the keyboard shortcuts, the full name, the Share window
     node scripts/windows-check.mjs installer <arch> [--from-x64|--universal] [--by-hand]   install, play, upgrade, and
                                                uninstall. By hand: the upgrade goes through Setup's window, as a player does it.
                                                With --release, and one processor's own installer, the game also updates itself
     node scripts/windows-check.mjs store       the Microsoft Store's package: install, play, invitation, remove (after msix.mjs --test)
     node scripts/windows-check.mjs app         the unpackaged app over the debugging port: every feature of windows.js,
                                                attention.js, and shortcuts.js, with pictures of the screen
   Pictures and the app's log go to $OUT (default out/check). It changes this user's settings and folders: not for a
   player's own computer, so it asks for CI=true. */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { appendFileSync, cpSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installerFiles, checkPayload, makeInstaller } from './installer.mjs';
import { manifestURL, releaseAssets } from '../../../src/site/windows-downloads.js';

if (process.platform !== 'win32' || !process.env.CI) { console.error('windows-check: for GitHub’s Windows runners (CI=true)'); process.exit(2); }
const DESKTOP = join(dirname(fileURLToPath(import.meta.url)), '..'), OUT = process.env.OUT || join(DESKTOP, 'out', 'check');
const require = createRequire(import.meta.url), NAME = 'Billionaire Kart', what = process.argv[2];
/* As a player's app draws, through Direct3D 11, but with Windows' own software card: SwiftShader draws nothing on the screen here. */
const SOFTWARE = ['--use-angle=d3d11-warp', '--ignore-gpu-blocklist'];
mkdirSync(OUT, { recursive: true });

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) { fails++; console.log(`::error::${msg.replace(/\n/g, ' ').slice(0, 300)}`); } return !!cond; };
const note = (...a) => console.log('     ', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, every = 500) => { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch { /* not yet */ } if (v) return v; if (Date.now() - t > ms) return null; await sleep(every); } };
/* One PowerShell for the whole check: starting one takes a minute on a machine that is busy drawing. */
let shell = null;
const ps = async (script, ms = 120000) => {
  if (!shell) { shell = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', '-'], { stdio: ['pipe', 'pipe', 'pipe'] }); shell.said = ''; for (const o of [shell.stdout, shell.stderr]) o.on('data', d => { shell.said += d; }); }
  const mark = 'done-' + Math.random().toString(36).slice(2), from = shell.said.length;
  shell.stdin.write(`try { ${script} } catch { "error: $_" }; '${mark}'\n\n`);
  const end = await until(() => { const at = shell.said.indexOf(mark, from); return at >= 0 ? at + 1 : 0; }, ms, 50);
  if (!end) { note('PowerShell did not answer:', script.slice(0, 80)); shell.kill(); shell = null; return ''; }
  return shell.said.slice(from, end - 1).trim();
};
const reg = (...a) => { const r = spawnSync('reg', a, { encoding: 'utf8' }); return r.status === 0 ? r.stdout : null; };
/** The whole screen, as a player would see it. */
const picture = async name => note('picture', name, await ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $i.Save('${join(OUT, name + '.png')}'); "$($b.Width)x$($b.Height)"`));
/* The installed app knows only the real server and the real record of the newest Windows app, which are not for tests: on this
   machine their names lead nowhere. */
const HOSTS = join(process.env.SystemRoot, 'System32', 'drivers', 'etc', 'hosts');
async function offline(names = ['billionaire-kart.okgodoit.com', new URL(manifestURL).hostname]) {
  for (const name of names) appendFileSync(HOSTS, `\r\n127.0.0.1 ${name}\r\n::1 ${name}\r\n`);
  spawnSync('ipconfig', ['/flushdns']);
  for (const name of names) {
    const at = (await ps(`[Net.Dns]::GetHostAddresses('${name}') | ForEach-Object { $_.ToString() }`)).split(/\s+/);
    if (!at.length || !at.every(a => ['127.0.0.1', '::1'].includes(a))) throw new Error(`the real ${name} can still be reached: ` + at.join(' '));
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---- the helper ---- */
const helperFile = join(DESKTOP, 'native', 'win', 'build', 'Release', 'bkwin.node');
async function helper() {
  const h = require(helperFile), was = h.getKeys();
  ok(typeof h.energySaver() === 'boolean', 'the game can read Energy Saver without changing it');
  ok(was && [was.sticky, was.toggle, was.filter].every(Number.isInteger), 'the keyboard shortcuts can be read: ' + JSON.stringify(was));
  const off = Object.fromEntries(Object.entries(was).map(([k, v]) => [k, v & ~12]));
  ok(h.setKeys(off) && same(h.getKeys(), off), 'and turned off');
  ok(h.setKeys(was) && same(h.getKeys(), was), 'and put back');
  ok(h.setKeys({}) === true && h.setKeys() === false, 'nothing asked for, nothing changed');
  const name = await new Promise(r => h.fullName(r));
  ok(!process.env.FULL_NAME || name === process.env.FULL_NAME, 'the helper read the test account');
  note('the Share window is here:', h.canShare());
}

/* ---- the installer ---- */
const APP = join(process.env.LOCALAPPDATA, 'Programs', NAME), EXE = join(APP, `${NAME}.exe`), DATA = join(process.env.APPDATA, NAME), LOG = join(DATA, 'logs', 'game.log');
const LINK = join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${NAME}.lnk`);
const UNINSTALL = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{48EA019C-F836-435E-887C-77957E43C146}_is1';
const log = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8') : '');
const running = () => /Billionaire Kart\.exe/i.test(spawnSync('tasklist', ['/fi', `imagename eq ${NAME}.exe`], { encoding: 'utf8' }).stdout || '');
const play = (...args) => {
  const child = spawn(EXE, [...SOFTWARE, ...args], { detached: true, stdio: 'ignore' });
  child.unref();
  return child;
};
const readies = () => (log().match(/load: ready/g) || []).length;
/** The game as a player starts it, once it is ready. */
const starts = async () => { const before = readies(), child = play(); return await until(() => readies() > before, 120000) && child; };
const USER32 = [
  'IntPtr FindWindowW(string c, string t)', 'IntPtr FindWindowExW(IntPtr p, IntPtr a, string c, string t)', 'int GetWindowTextW(IntPtr h, System.Text.StringBuilder t, int n)',
  'bool IsWindowVisible(IntPtr h)', 'bool IsWindowEnabled(IntPtr h)', 'bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l)',
].map(f => `[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern ${f};`).join(' ');
/** Press Next in Setup's window, once it can be pressed. By a message to the window, never by a key: another one can have the keyboard. */
const pressNext = async () => await ps(`if (!('BK.Setup' -as [type])) { Add-Type -Namespace BK -Name Setup -MemberDefinition '${USER32}' }; ` +
  `$w = [BK.Setup]::FindWindowW('TWizardForm', 'Setup - ${NAME}'); $b = [IntPtr]::Zero; ` +
  `while ($w -ne [IntPtr]::Zero -and ($b = [BK.Setup]::FindWindowExW($w, $b, 'TNewButton', [NullString]::Value)) -ne [IntPtr]::Zero) { ` +
  `$t = New-Object Text.StringBuilder 100; [void][BK.Setup]::GetWindowTextW($b, $t, 100); ` +
  `if ($t.ToString() -match '^&?Next' -and [BK.Setup]::IsWindowVisible($b) -and [BK.Setup]::IsWindowEnabled($b)) { if ([BK.Setup]::PostMessageW($w, 0x111, [IntPtr]::Zero, $b)) { 'pressed' }; break } }`) === 'pressed';
const RUN_ONCE = ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce', '/v', NAME];
const OLD = join(APP, 'resources', 'previous-build.txt');   // something of the old game: gone once Setup has really replaced it
/** The installed game finds `setup` by itself and installs it when the player quits: the very program that players have, at the
    addresses it always asks. So GitHub's two names lead to this machine meanwhile, with a certificate that only it trusts. */
async function updatesItself(setup, { version, build, commit }) {
  const bytes = readFileSync(setup), file = { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  const record = { version, build, shell: build, commit, signature: 'unsigned', files: { universal: file, x64: file, arm64: file } };
  const { url } = releaseAssets(record).find(a => a.name === basename(setup)), hosts = readFileSync(HOSTS), github = new URL(url).hostname;
  const key = join(process.env.RUNNER_TEMP || process.env.TEMP, 'github'), asked = [];
  note('certificate', await ps(`$c = New-SelfSignedCertificate -DnsName '${github}','${new URL(manifestURL).hostname}' -CertStoreLocation Cert:\\LocalMachine\\My; ` +
    `[void](Export-PfxCertificate -Cert $c -FilePath '${key}.pfx' -Password (ConvertTo-SecureString 'test' -AsPlainText -Force)); ` +
    `[void](Export-Certificate -Cert $c -FilePath '${key}.cer'); (Import-Certificate -FilePath '${key}.cer' -CertStoreLocation Cert:\\LocalMachine\\Root).Thumbprint`));
  const server = createServer({ pfx: readFileSync(key + '.pfx'), passphrase: 'test' }, (req, res) => {
    const want = 'https://' + req.headers.host + req.url;
    asked.push(want);
    if (want === manifestURL) return res.end(JSON.stringify(record));
    if (want !== url) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Length': file.size });
    createReadStream(setup).pipe(res);
  });
  const setupRuns = () => /Billionaire-Kart-Setup/i.test(spawnSync('tasklist', { encoding: 'utf8' }).stdout || ''), begun = () => (log().match(/start: app/g) || []).length;
  try {
    server.listen(443);
    await once(server, 'listening');
    await offline([github]);
    writeFileSync(OLD, 'old');
    const child = await starts();
    ok(child, 'the installed game starts');
    const found = await until(() => /app update: installs at quit/.test(log().split('start: app').pop()), 420000);
    ok(found, `it finds build ${build}, and checks it`);
    note(asked.join(' '), log().split('\n').filter(l => /app update/.test(l)).slice(-4).join('\n       '));
    ok(existsSync(OLD) && !setupRuns(), 'and nothing is installed while the game is open');
    const before = begun();
    spawnSync('taskkill', ['/pid', String(child?.pid)]);
    if (!ok(await until(setupRuns, 30000, 100), 'the player quits, and Setup runs')) return 1;
    const early = play();   // one more race after all, at once
    ok(await until(() => early.exitCode !== null, 20000, 100) && begun() === before, 'a start while Setup is at work goes away again');
    ok(await until(() => reg('query', ...RUN_ONCE), 60000, 100), 'a PC that is turned off now would finish it at the next sign-in');
    ok(spawnSync(setup, require('../win-update.js').QUIET, { timeout: 60000 }).status > 0, 'a second Setup does not come in between');
    ok(await until(() => !setupRuns(), 240000), 'Setup ends');
    ok(!existsSync(OLD) && !reg('query', ...RUN_ONCE), 'the game is replaced, and nothing is left for the next sign-in');
    ok(await until(() => begun() === before + 1 && running(), 60000), 'and Setup starts the new game instead, once');
    await sleep(3000); await picture('updated-itself');
    await until(() => { spawnSync('taskkill', ['/im', `${NAME}.exe`]); return !running(); }, 30000, 1000);
    return existsSync(EXE) ? 0 : 1;
  } finally {
    server.close(); server.closeAllConnections();
    writeFileSync(HOSTS, hosts);
    spawnSync('ipconfig', ['/flushdns']);
  }
}
async function installer() {
  await offline();
  const arch = process.argv[3], migrate = process.argv.includes('--from-x64');
  if (migrate && arch !== 'arm64') throw new Error('expected an x64 to ARM64 migration');
  const universal = process.argv.includes('--universal');
  const previous = migrate || universal ? 'x64' : arch;
  const setup = process.env.SETUP || join(DESKTOP, 'out', installerFiles(universal ? 'universal' : arch).name);
  const first = join(DESKTOP, 'out', migrate || universal ? '' : 'previous', installerFiles(previous).name);
  const sha = rev => execFileSync('git', ['rev-parse', rev], { cwd: DESKTOP, encoding: 'utf8' }).trim();
  const run = (exe, args, name) => {
    const t = Date.now(), r = spawnSync(exe, [...args, `/LOG=${join(OUT, name + '.log')}`], { timeout: 300000 });
    note(exe, r.status, `${Math.round((Date.now() - t) / 100) / 10} s`);
    if (r.error) throw r.error;
    return r.status;
  };
  // Setup's window: on with the shortcut's page, then on again where Setup asks whether to close the game.
  const byHand = async (exe, name) => {
    const file = join(OUT, name + '.log'), said = () => readFileSync(file, 'utf8');
    const child = spawn(exe, [`/LOG=${file}`], { stdio: 'ignore' });
    ok(await until(pressNext, 60000), 'Setup opens its window');
    ok(await until(() => /RestartManager found an application/.test(said()), 60000) && running() && !/Closing the installed game/.test(said()),
      'Setup asks before it closes the game');
    await sleep(1000); await picture(name + '-asks');
    ok(await until(pressNext, 30000), 'the player lets Setup close it');
    const asked = Date.now();
    if (await until(() => !running(), 60000, 250)) note('the game was gone after', `${Math.round((Date.now() - asked) / 100) / 10} s`);
    await until(() => child.exitCode !== null, 180000);
    if (child.exitCode === null) { await picture(name + '-stuck'); child.kill(); }
    ok(await until(running, 30000), 'Setup starts the new game');
    await until(() => { spawnSync('taskkill', ['/im', `${NAME}.exe`]); return !running(); }, 30000, 1000);
    return child.exitCode;
  };
  const smoke = (name, target, rev) => {
    const file = join(OUT, name + '.json');
    const s = spawnSync(EXE, [`--smoke=${file}`, '--smoke-timeout=300'], { env: { ...process.env, BK_SOFTWARE_GL: '1' }, timeout: 330000 });
    const result = JSON.parse(readFileSync(file, 'utf8')), expected = sha(rev);
    ok(s.status === 0 && result.ok && result.helper && result.arch === target && result.build === expected,
      `${name}: ${result.arch}, helper ${result.helper}, game ${result.build}, expected ${target} ${expected}`);
  };
  // Keep both the main save and a separate time-trial replay through replacement and uninstall.
  const saved = join(DATA, 'save', 'billionaire-kart-v2.json'), replay = join(DATA, 'save', 'billionaire-kart-v2~ghost~davos~150.json');
  // The ARM runner repeats this on the same Windows user. A preserved mirror
  // from the previous run must be older than the newly seeded cup.
  const stamp = Date.now();
  const entry = data => JSON.stringify({ at: stamp, v: JSON.stringify(data) });
  const ghost = entry({ racer: 'elon', time: 70, step: 0.1, d: [0, 0, 0, 1, 2, 3, 4, 5] });
  const cup = join(DATA, 'save', 'billionaire-kart-v2~cup.json');
  const halfway = entry({ at: stamp, cup: 'seed', index: 1, raced: false, cc: 100, level: 'normal',
    racers: ['elon', 'sam'], grid: [], order: ['elon', 'sam'], totals: { elon: 15, sam: 12 },
    places: { elon: [1], sam: [2] }, devices: ['keyboard', 'pad'] });
  const kept = () => JSON.parse(JSON.parse(readFileSync(saved, 'utf8')).v).stats.races === 7 &&
    readFileSync(cup, 'utf8') === halfway && readFileSync(replay, 'utf8') === ghost;
  mkdirSync(dirname(saved), { recursive: true });
  writeFileSync(saved, entry({ stats: { races: 7 } }));
  writeFileSync(cup, halfway);
  writeFileSync(replay, ghost);
  ok(run(first, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], 'setup-before') === 0 && existsSync(EXE), 'it installs for this user alone, with nobody asked: ' + APP);
  ok(existsSync(LINK), 'the Start menu has it');
  note('Start menu:', await ps(`Get-StartApps | Where-Object Name -eq '${NAME}' | ForEach-Object AppID`) || 'not listed yet');
  ok((reg('query', 'HKCU\\Software\\Classes\\bkart\\shell\\open\\command', '/ve') || '').includes(EXE), 'invitations (bkart://) open it');
  ok((reg('query', UNINSTALL) || '').includes('OkGoDoIt'), 'Installed apps lists it, with its publisher');

  smoke('before', previous, migrate || universal ? 'HEAD' : 'HEAD^1');
  // Updates of the app itself: the previous build brings this one, if it is new enough to know how, and this one brings the next.
  const { version, productName } = require('../package.json'), build = Number(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: DESKTOP }));
  const itself = process.argv.includes('--release') && !universal && !migrate;
  let status;
  if (itself && /fromRecord/.test(execFileSync('git', ['show', 'HEAD^1:./win-update.js'], { cwd: DESKTOP, encoding: 'utf8' }))) status = await updatesItself(setup, { version, build, commit: sha('HEAD') });
  else {
    ok(await starts(), 'it starts as a player starts it');
    // Use the same arguments as the on-quit updater, or Setup's window, with the game still running. A leftover from
    // the previous install distinguishes a real replacement from finding the original executable.
    writeFileSync(OLD, 'old');
    ok(running(), 'the game is running before the upgrade');
    status = process.argv.includes('--by-hand') ? await byHand(setup, 'setup') : run(setup, require('../win-update.js').QUIET, 'setup');
    // Closed before Setup looks (RestartManager found no applications), or once the player has let it.
    note(readFileSync(join(OUT, 'setup.log'), 'utf8').split(/\r?\n/).filter(l => /installed game|RestartManager found|hutting down|shut down/.test(l)).join('\n       '));
  }
  ok(status === 0 && existsSync(EXE) && !existsSync(OLD), 'the installer replaced the game and removed old resources');
  ok(await until(() => !running(), 20000), 'the old copy exited');
  ok(kept(), 'the upgrade kept the save, cup and replay');
  if (process.argv.includes('--release')) {
    await checkPayload(APP, { version, productName, arch, build, commit: sha('HEAD') });
    note('verified installed direct app, native helper, release settings and game stamp');
  }
  smoke('installed', arch, 'HEAD');
  const upgraded = await starts();
  ok(upgraded, 'the upgraded app starts');
  spawnSync('cmd', ['/c', 'start', '', 'bkart://open/?room=BCDF']);
  ok(await until(() => /link scheme \(to the page\) room/.test(log()), 30000), 'an invitation goes to the window that is open');
  ok(!/BCDF/.test(log()), 'and its code is not in the log');
  await sleep(3000); await picture('installed-invitation');
  spawnSync('taskkill', ['/pid', String(upgraded?.pid)]);
  ok(await until(() => !running(), 20000), 'it closes when asked');
  if (itself) {
    const out = join(DESKTOP, 'out', 'next');   // the same app again, as the build after this one
    await makeInstaller({ arch, desktop: DESKTOP, out, commit: sha('HEAD'), build: build + 1 });
    ok(await updatesItself(join(out, basename(setup)), { version, build: build + 1, commit: sha('HEAD') }) === 0 && kept(), 'this build updates itself too, and the save, cup and replay are still there');
    rmSync(out, { recursive: true, force: true });
  }
  ok(await starts(), 'it starts again');
  ok(!/on the site/.test(log()), 'nothing came from the real server');
  ok(/save folder.*\([1-9]\d* keys\)/.test(log().split('start: app').pop()) && kept(), 'with the player’s progress');
  note(log().split('\n').filter(l => /save folder|load:|no Windows helper|broken|page error/.test(l)).join('\n       '));
  ok(!/no Windows helper/.test(log()), 'the native helper loads in the installed app');
  // Resolve the real known folder with the installed helper, in a child so
  // that this test process never keeps its DLL locked during uninstall.
  const known = execFileSync(process.execPath, ['-p', 'require(process.argv[1]).savedGames()', join(APP, 'resources', 'bkwin.node')], { encoding: 'utf8' }).trim();
  const mirror = join(known, 'OkGoDoIt', NAME);
  const mirrored = () => [saved, cup, replay].every(file =>
    readFileSync(join(mirror, basename(file)), 'utf8') === readFileSync(file, 'utf8'));
  ok(await until(mirrored, 5000), 'Saved Games matches the installed save, cup and replay');
  if (existsSync(LOG)) cpSync(LOG, join(OUT, 'installed.log'));

  // A second copy with the same image name must survive removal of the direct install.
  const otherCache = join(DATA, 'game-store', 'keep.txt');
  mkdirSync(dirname(otherCache), { recursive: true });
  writeFileSync(otherCache, 'store');
  const otherExe = join(DESKTOP, 'out', NAME + '.exe');
  cpSync(process.execPath, otherExe);
  const other = spawn(otherExe, ['-e', 'setInterval(() => {}, 10000)'], { stdio: 'ignore' });
  try {
    await sleep(500);
    ok(other.exitCode === null, 'the second process is running before uninstall');
    const removed = spawnSync(join(APP, 'unins000.exe'), ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], { timeout: 120000 });
    ok(removed.status === 0 && await until(() => !existsSync(APP), 60000), 'uninstall removes this running copy');
    await sleep(500);
    ok(other.exitCode === null && other.signalCode === null, 'uninstall leaves the other process running');
  } finally {
    other.kill();
    await until(() => other.exitCode !== null || other.signalCode !== null, 5000);
    rmSync(otherExe, { force: true });
  }
  await until(() => !existsSync(join(DATA, 'logs')), 20000);
  ok(!existsSync(LINK) && reg('query', 'HKCU\\Software\\Classes\\bkart') === null && reg('query', UNINSTALL) === null, 'and the shortcut, the links, and the entry in Installed apps');
  ok(existsSync(otherCache) && readFileSync(otherCache, 'utf8') === 'store', 'the Store cache is untouched');
  rmSync(otherCache, { force: true });
  const left = existsSync(DATA) ? readdirSync(DATA).filter(f => f !== 'game-store') : [];
  ok(same(left, ['save']), 'and everything in the player’s folder but the save: ' + left.join(', '));
  ok(kept(), 'the progress, cup and replay are still there');
  ok(mirrored(), 'the shared progress survived uninstall');
}

/* ---- the Microsoft Store's package ---- */
async function store() {
  await offline();
  const name = 'OkGoDoIt.BillionaireKartTest', file = join(DESKTOP, 'out', `Billionaire-Kart-${process.arch}.msix`);
  note('install', await ps(`Add-AppxPackage -Path '${file}'`) || 'ok');
  const family = await ps(`(Get-AppxPackage ${name}).PackageFamilyName`);
  if (!ok(/^OkGoDoIt\.BillionaireKartTest_\w+$/.test(family), 'it installs: ' + family)) return;
  // Windows may redirect the Store profile. Never count a previous direct launch.
  const redirected = join(process.env.LOCALAPPDATA, 'Packages', family, 'LocalCache', 'Roaming', NAME);
  const paths = [redirected, DATA].flatMap(dir => ['game-store', ''].map(profile => join(dir, profile, 'logs', 'game.log')));
  const contents = path => existsSync(path) ? readFileSync(path, 'utf8') : '';
  const before = new Map(paths.map(path => [path, contents(path)]));
  const recent = path => {
    const text = contents(path), old = before.get(path);
    return text.startsWith(old) ? text.slice(old.length) : text;
  };
  const read = () => paths.map(recent).join('\n');
  note('start', await ps(`Invoke-CommandInDesktopPackage -PackageFamilyName '${family}' -AppId BillionaireKart -Command (Join-Path (Get-AppxPackage ${name}).InstallLocation '${NAME}.exe') -Args '${SOFTWARE.join(' ')}'`) || 'ok');
  ok(await until(() => /load: ready/.test(read()), 180000), 'it starts');
  ok(!/no Windows helper/.test(read()), 'with the native helper');
  spawnSync('cmd', ['/c', 'start', '', 'bkart://open/?room=BCDF']);
  ok(await until(() => /link scheme \(to the page\) room/.test(read()), 30000), 'an invitation goes to the window that is open');
  await sleep(2000); await picture('store');
  note('log', paths.find(recent) || 'missing', read().split('\n').slice(-25).join('\n       '));
  spawnSync('taskkill', ['/im', `${NAME}.exe`]); await until(() => !running(), 15000);
  note('remove', await ps(`Get-AppxPackage ${name} | Remove-AppxPackage`) || 'ok');
  ok(!await ps(`(Get-AppxPackage ${name}).PackageFamilyName`), 'and it goes');
}

/* ---- the app ---- */
async function connect(port) {
  let id = 0; const waiting = new Map(), open = async url => {
    const ws = new WebSocket(url); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    ws.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
    return (method, params = {}) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  };
  const get = p => fetch(`http://127.0.0.1:${port}/json/${p}`).then(r => r.json());
  const target = await until(async () => (await get('list')).find(t => t.type === 'page' && t.url.startsWith('bkapp:')), 60000);
  if (!target) throw new Error('no page on the debugging port');
  const page = await open(target.webSocketDebuggerUrl), browser = await open((await get('version')).webSocketDebuggerUrl);
  const run = async expression => { const r = await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
  return { run, browser, page };
}
async function app() {
  const h = existsSync(helperFile) ? require(helperFile) : { getKeys: () => null, setKeys() {}, canShare: () => false }, was = h.getKeys(), electron = join(DESKTOP, 'node_modules', 'electron', 'dist', 'electron.exe');
  const profile = join(process.env.RUNNER_TEMP || process.env.TEMP, 'bk-check'), port = 5360, file = join(profile, 'logs', 'game.log');
  rmSync(profile, { recursive: true, force: true });
  let child = null;
  const read = () => (existsSync(file) ? readFileSync(file, 'utf8') : '');
  const launch = (...args) => spawn(electron, ['scripts/windows-check-app.js', `--user-data-dir=${profile}`, ...SOFTWARE, ...args], { cwd: DESKTOP, env: { ...process.env, BK_GAME_UPDATES: '0', BK_LIVE_URL: 'http://localhost:5363' }, stdio: 'ignore' });
  const menu = async name => {
    const file = join(profile, name);
    if (!await until(() => existsSync(file + '.open'), 10000, 100)) return false;
    await sleep(500);
    await picture(name);
    writeFileSync(file + '.choose', '');
    return until(() => existsSync(file + '.closed'), 5000, 100);
  };
  const begin = async () => { child = launch(`--remote-debugging-port=${port}`); const c = await connect(port); if (!await until(() => c.run(`!!window.BK?.app?.menus?.screen`), 120000)) throw new Error('the game did not start'); return c; };
  const tell = (c, cmd, args) => c.run(`BKShell.post(${JSON.stringify(JSON.stringify({ v: 1, cmd, args }))})`);
  try {
    let c = await begin();
    const caps = await c.run('BKShell.caps');
    note('capabilities', caps.join(' '));
    ok(['rooms', 'shortcuts', 'firstName', 'details', 'graphicsLost'].every(x => caps.includes(x)), 'the app offers what Windows adds');
    ok(caps.includes('share') === h.canShare(), 'and Share where Windows has it');
    ok(!await c.run('BKShell.suggestedName') && !caps.includes('suggestedName'), 'the account name is never filled in');

    await c.run(`window.__render = BK.gfx.render; BK.gfx.render = () => {}`);   // the software card would keep the whole machine busy
    await picture('window');

    // the shortcuts of Sticky Keys
    const focused = await until(() => c.run('document.hasFocus()'), 5000);
    note('the window has the keyboard:', focused);
    if (focused && was) {
      await tell(c, 'app.state', { screen: 'race' });
      ok(await until(() => !(h.getKeys().sticky & 12), 5000), 'in a race the Sticky Keys shortcut is off');
      await tell(c, 'app.state', { screen: 'main' });
      ok(await until(() => same(h.getKeys(), was), 5000), 'in the menus it is back');
      await tell(c, 'app.state', { screen: 'race' }); await until(() => !(h.getKeys().sticky & 12), 5000);
      spawnSync('taskkill', ['/f', '/t', '/pid', String(child.pid)]); await sleep(3000);
      note('after it was killed:', JSON.stringify(h.getKeys()));
      c = await begin(); await c.run(`window.__render = BK.gfx.render; BK.gfx.render = () => {}`);
      ok(same(h.getKeys(), was), 'a run that was killed in a race: the next one puts it back');
    }

    // the taskbar
    const lists = join(process.env.APPDATA, 'Microsoft', 'Windows', 'Recent', 'CustomDestinations');
    await tell(c, 'shortcuts.state', { room: { code: 'BCDF', title: 'Sam’s room' }, cup: null, track: null });
    const jump = () => readdirSync(lists).map(f => readFileSync(join(lists, f)).toString('utf16le') + readFileSync(join(lists, f)).subarray(1).toString('utf16le')).find(t => t.includes('go=friends'));
    ok(await until(() => jump()?.includes('room=BCDF'), 10000), 'the jump list has the ways to play, and the way back to the room');
    launch('bkart://open/?go=howto');
    ok(await until(() => c.run(`BK.app.menus.screen?.spec.name === 'howto'`), 30000), 'one of its links reaches the window that is open');
    note('screen', await c.run('BK.app.menus.screen?.spec.name'));

    // the right mouse button in a text field
    await c.run(`(() => { const i = Object.assign(document.createElement('input'), { id: '__t', value: 'Sam', style: 'position:fixed;left:200px;top:200px;width:300px;height:50px;z-index:999' }); document.body.append(i); i.focus(); i.select(); })()`);
    for (const type of ['mousePressed', 'mouseReleased']) c.page('Input.dispatchMouseEvent', { type, button: 'right', x: 300, y: 225, clickCount: 1 });
    if (!await menu('text-field')) note('no text menu appeared');
    await c.run(`document.getElementById('__t').remove()`);

    // the Share window
    if (caps.includes('share')) {
      await c.page('Page.bringToFront');
      if (!await until(() => c.run('document.hasFocus()'), 5000)) throw new Error('no game focus for Share');
      await c.run(`import('/src/platform/bridge.js').then(b => { window.__shared = null; b.request('share.open', { title: 'Sam’s room', url: 'https://billionaire-kart.okgodoit.com/r/BCDF', thumb: { mime: 'image/png', base64: ${JSON.stringify(readFileSync(join(DESKTOP, 'icons', 'msix', 'Square150x150Logo.png')).toString('base64'))} }, anchor: { x: 400, y: 300, w: 200, h: 50 } }).then(r => { window.__shared = r; }); })`);
      if (!await menu('share-menu')) throw new Error('no enabled Share item in the game menu');
      const opened = await until(() => /share: the Share window/.test(read()), 10000, 100);
      ok(opened, 'the Share item asks Windows to share');
      await sleep(6000); await picture('share-window');
      // Bring the game back without pressing Escape in some other window. A rejected native open returns a bridge error.
      await ps(`(New-Object -ComObject WScript.Shell).AppActivate(${child.pid})`);
      const answer = await until(() => c.run('window.__shared'), 60000);
      ok(answer?.ok && answer.value?.result === 'cancelled', 'Windows accepted Share and the page heard it was cancelled');
    }

    // called back to the room
    const room = { code: 'BCDF', url: 'https://billionaire-kart.okgodoit.com/r/BCDF', public: false, host: true, members: 1, capacity: 8, phase: 'lobby', title: 'Sam’s room', joined: null, holdMs: 120000 };
    await tell(c, 'room.state', { room });
    spawn('charmap', [], { detached: true, stdio: 'ignore' }).unref();
    if (await until(() => c.run('!document.hasFocus()'), 15000)) {
      await tell(c, 'room.state', { room: { ...room, members: 2, joined: 'Kim' } });
      ok(await until(() => /room news: joined 1/.test(read()), 5000), 'a friend who joins is news while another window is in front');
      await sleep(1500); await picture('joined');
      await tell(c, 'room.state', { room: { ...room, members: 2, joined: 'Kim', phase: 'track' } });
      ok(await until(() => /room news: starting/.test(read()), 5000), 'and so is the start');
      await sleep(1500); await picture('starting');
      note('log', read().split('\n').filter(l => /notification|room news/.test(l)).join(' | '));
    } else note('no other window took the keyboard: the news was not tried');
    spawnSync('taskkill', ['/f', '/im', 'charmap.exe']);

    await c.run(`BK.gfx.render = window.__render; true`);

    // the graphics process dies twice
    const drawing = async () => { const f = () => c.run('BK.gfx.renderer.getContext().isContextLost() ? 0 : BK.gfx.renderer.info.render.frame'); const a = await f(); await sleep(4000); const b = await f(); return b && b !== a; };
    for (const n of ['once', 'twice']) { c.browser('Browser.crashGpuProcess'); await sleep(5000); ok(await until(drawing, 40000), `the graphics process dies ${n}, and the game draws again`); }
    ok(/process gone: GPU/.test(read()), 'and the log says so');
    const details = await c.run(`import('/src/platform/bridge.js').then(b => b.request('app.details')).then(r => r.value.text)`);
    ok(/^Billionaire Kart \d/.test(details) && /Windows, 10\.0\.\d+/.test(details.split('\n')[2]), 'Copy details: ' + details.split('\n').slice(0, 4).join(' / '));
    note('sound outputs', await c.run(`navigator.mediaDevices.enumerateDevices().then(l => l.filter(d => d.kind === 'audiooutput').map(d => d.label).join('; ') || 'none')`));
  } finally {
    if (child) spawnSync('taskkill', ['/f', '/t', '/pid', String(child.pid)]);
    h.setKeys(was);
    if (existsSync(file)) cpSync(file, join(OUT, 'app.log'));
  }
}

try { await ({ helper, installer, store, app }[what] || (() => { throw new Error('which: helper, installer, store, or app'); }))(); } catch (e) { ok(false, `${what}: ${e?.stack || e}`); }
shell?.kill();
console.log(fails ? `windows-check ${what}: ${fails} failed` : `windows-check ${what}: all good`);
process.exit(fails ? 1 : 0);
