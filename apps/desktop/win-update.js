'use strict';
/* A new version of the Windows app that was installed (scripts/installer.iss). GitHub Actions tries every installer on two Windows
   machines and then publishes a record of it (tools/windows-publish.mjs): the version, the build, the commit, and each file's size
   and sha256. The record names no address: the file always comes from this repository's own releases. It is fetched into the app's
   own folder while the game goes on, never during a race, checked, and run without a window once the player has quit. It needs no
   administrator and asks nothing. app-update.js decides when to look, and only for a copy that the installer put there.
   Plain Node but for the download, which is passed in, so the tests run it without Electron. */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');

const REPOSITORY = 'OkGoDoIt/Billionaire-Kart';   // these two and the names below as in src/site/windows-downloads.js
const RECORD = `https://raw.githubusercontent.com/${REPOSITORY}/refs/heads/codex/windows-downloads/current.json`;
const QUIET = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS', '/FORCECLOSEAPPLICATIONS'];
const nameOf = build => `Billionaire-Kart-Setup-${build}.exe`;
const SETUP = 'setup.pid', AGAIN = 'again';       // in the update folder: the installer at work, and a player who does not want to wait for it

/** The record's release for this processor, checked, or null. `shell` is the last build that changed the app itself: a copy that has it
    needs no other installer, because the game inside looks after itself. */
function fromRecord(v, arch) {
  const count = n => Number.isSafeInteger(n) && n > 0, file = ['x64', 'arm64'].includes(arch) ? v?.files?.[arch] : null;
  if (!file || !count(v.build) || !count(v.shell) || v.shell > v.build || !count(file.size)) return null;
  if (!/^\d+\.\d+\.\d+$/.test(v.version) || !/^[0-9a-f]{40}$/.test(v.commit) || !/^[0-9a-f]{64}$/.test(file.sha256)) return null;
  const name = `Billionaire-Kart-Setup${arch === 'x64' ? '' : '-' + arch}.exe`;
  return { version: v.version, build: v.build, shell: v.shell, size: file.size, sha256: file.sha256, name,
    url: `https://github.com/${REPOSITORY}/releases/download/windows-v${v.version}-${v.build}-${v.commit.slice(0, 12)}/${name}` };
}

/** Was this copy put here by the installer? Its uninstaller is beside it. */
const installed = (exe, has = fs.existsSync) => has(path.join(path.dirname(exe), 'unins000.exe'));

/** Is it the file that was promised? */
async function matches(file, { size, sha256 }) {
  try {
    if (fs.statSync(file).size !== size) return false;
    const hash = createHash('sha256');
    for await (const part of fs.createReadStream(file)) hash.update(part);
    return hash.digest('hex') === sha256;
  } catch { return false; }
}

/** The installer of `release` in `dir`, whole and checked; every other one there goes. `get(url)`: its bytes, in parts. They wait
    while a race is on. */
async function bring(release, dir, get, racing = () => false) {
  const file = path.join(dir, nameOf(release.build)), part = file + '.part';
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (f !== path.basename(file)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
  if (await matches(file, release)) return file;             // from an earlier run that Windows shut down
  async function* bounded(source) {
    let n = 0;
    for await (const bytes of source) {
      n += bytes.length;
      if (n > release.size) throw new Error('longer than it should be');
      while (racing()) await sleep(1000);
      yield bytes;
    }
  }
  try {
    await fs.promises.writeFile(part, bounded(await get(release.url)), { flush: true });
    if (!await matches(part, release)) throw new Error('not the file that was promised');
    fs.renameSync(part, file);
    return file;
  } catch (e) {
    fs.rmSync(part, { force: true });
    throw e;
  }
}

/** At a start: an installer that has done its work goes (it is as big as the app). */
function tidy(dir, build) {
  try { for (const f of fs.readdirSync(dir)) if (!(+/-(\d+)\.exe$/.exec(f)?.[1] > build)) fs.rmSync(path.join(dir, f), { recursive: true, force: true }); } catch { /* none */ }
}

/** Is the installer still at work? The files are changing under this start, and it would hold them open: main.js ends it at once,
    and the installer starts the game when it is done (scripts/installer.iss). */
function underWay(dir) {
  try {
    const note = path.join(dir, SETUP);
    if (Date.now() - fs.statSync(note).mtimeMs > 10 * 60000) return false;   // by now the number could be another program's
    process.kill(Number(fs.readFileSync(note, 'utf8')), 0);                  // throws when it has ended
    fs.writeFileSync(path.join(dir, AGAIN), '');
    return true;
  } catch { return false; }
}

const room = file => { const { bavail, bsize } = fs.statfsSync(path.dirname(file)); return bavail * bsize; };

async function install(release, kit, _feed, { fetch = (...a) => require('electron').net.fetch(...a), verify = require('./windows-trust').verifyUpdate, run = spawn, free = room } = {}) {
  const { app } = kit, dir = path.join(app.getPath('userData'), 'update');
  const file = await bring(release, dir, async url => {
    const r = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(2 * 3600000) });
    if (r.status !== 200) throw new Error('status ' + r.status);
    return r.body;
  }, () => kit.screen === 'race');
  await verify(process.execPath, file, { version: release.version + '.' + release.build, name: release.name });
  let ending = false;
  kit.win?.on('session-end', () => { ending = true; });      // Windows is shutting down: next time
  app.on('will-quit', () => {
    if (ending || kit.restarting) return;                    // or the game starts itself again: at the next quit
    // the installer takes the old files away first, so a disk that fills up on the way would leave no game at all
    if (free(file) < 4 * release.size) return kit.log('app update: the disk is too full; at a later quit');
    kit.log('app update: installing', release.version, `(${release.build})`);
    const setup = run(file, QUIET, { detached: true, stdio: 'ignore', windowsHide: true });
    setup.on('error', e => kit.log('app update: the installer did not start:', String(e)));
    setup.unref();
    try { fs.writeFileSync(path.join(dir, SETUP), String(setup.pid)); } catch { /* a start during the installation is then on its own */ }
  });
}

module.exports = { install, fromRecord, tidy, underWay, installed, matches, bring, nameOf, QUIET, RECORD };
