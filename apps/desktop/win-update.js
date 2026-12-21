'use strict';
/* A new version of the Windows app that was installed (scripts/installer.iss): its installer is fetched into the app's own
   folder while the game goes on, checked against the size and the sha256 that our site names, and run without a window
   once the player has quit. It needs no administrator and asks nothing. A copy that was only unpacked is not the
   installer's to replace: there the player can only be told. app-update.js decides when to look.
   Plain Node but for the download, which is passed in, so the tests run it without Electron. */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');

const QUIET = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS', '/FORCECLOSEAPPLICATIONS'];
const nameOf = build => `Billionaire-Kart-Setup-${build}.exe`;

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

/** The installer of `release` in `dir`, whole and checked; every other one there goes. `get(url)`: its bytes, in parts. */
async function bring(release, dir, get) {
  const file = path.join(dir, nameOf(release.build)), part = file + '.part';
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (f !== path.basename(file)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
  if (await matches(file, release)) return file;             // from an earlier run that Windows shut down
  async function* bounded(source) {
    let n = 0;
    for await (const bytes of source) {
      n += bytes.length;
      if (n > release.size) throw new Error('longer than it should be');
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

async function install(release, kit) {
  const { app } = kit, { net } = require('electron');
  if (!installed(process.execPath)) return 'told';
  const file = await bring(release, path.join(app.getPath('userData'), 'update'), async url => {
    const r = await net.fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(30 * 60000) });
    if (r.status !== 200) throw new Error('status ' + r.status);
    return r.body;
  });
  await require('./windows-trust').verifyUpdate(process.execPath, file, {
    version: release.version + '.' + release.build, name: path.posix.basename(new URL(release.url).pathname),
  });
  let ending = false;
  kit.win?.on('session-end', () => { ending = true; });      // Windows is shutting down: next time
  app.on('will-quit', () => {
    if (ending || kit.restarting) return;                    // or the game starts itself again: at the next quit
    kit.log('app update: installing', release.version, `(${release.build})`);
    spawn(file, QUIET, { detached: true, stdio: 'ignore', windowsHide: true }).on('error', e => kit.log('app update: the installer did not start:', String(e))).unref();
  });
}

module.exports = { install, tidy, installed, matches, bring, nameOf, QUIET };
