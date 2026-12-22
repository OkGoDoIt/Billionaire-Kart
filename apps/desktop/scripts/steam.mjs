#!/usr/bin/env node
/* What a package for Steam has that the others have not (docs/native/steam.md). scripts/package.mjs calls it when asked:
     BK_STORE=steam BK_STEAM_APP_ID=<id> node scripts/package.mjs <win x64|linux x64>
   "store": "steam" and the app's number in its package.json, no updates of its own (Steam does that: Valve's rule), and beside the app, in resources/steam/:
     sdk/redistributable_bin/…   Valve's library. Only the owner can get it: it comes with Valve's SDK agreement. He unpacks the SDK
                                 as apps/desktop/steam_sdk/ (ignored by git), or names its folder in BK_STEAM_SDK.
     node_modules/…              steamworks-ffi-node and koffi (MIT), fetched here from npm at the version below, and used by no
                                 other package of ours. No script of theirs is run.
   They are files of their own and not in app.asar, because the system's loader has to open them.
   By itself, node scripts/steam.mjs puts the same into out/steam/ for this computer, so that an unpackaged run can be tried with
   Valve's test app: BK_STEAM=480 npm start. */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DESKTOP = join(dirname(fileURLToPath(import.meta.url)), '..');
const LIBRARY = 'steamworks-ffi-node@0.12.0';   // steam-client.js was written against this version, and uses one class inside it
const VALVE = { 'win32-x64': 'win64/steam_api64.dll', 'linux-x64': 'linux64/libsteam_api.so', 'linux-arm64': 'linuxarm64/libsteam_api.so', 'darwin-arm64': 'osx/libsteam_api.dylib', 'darwin-x64': 'osx/libsteam_api.dylib' };

/** Where Valve's library for that system is, or an error that says what is missing. */
function valveFile(platform, arch, env) {
  const file = VALVE[`${platform}-${arch}`], from = join(env.BK_STEAM_SDK || join(DESKTOP, 'steam_sdk'), 'redistributable_bin', file || '');
  if (!file) throw new Error(`no Steam on ${platform} ${arch}`);
  if (!existsSync(from)) throw new Error(`Valve's library is not at ${from}. It comes with the Steamworks SDK, which the owner downloads (docs/native/steam.md).`);
  return { file, from };
}

function fill(to, platform, arch, env) {
  const { file, from } = valveFile(platform, arch, env), work = join(DESKTOP, 'out', `.steam-${platform}-${arch}`);
  rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
  writeFileSync(join(work, 'package.json'), '{ "private": true }');
  // for the system the package is for, not the one it is made on
  execFileSync('npm', ['install', LIBRARY, '--no-save', '--ignore-scripts', '--no-audit', '--no-fund', `--os=${platform}`, `--cpu=${arch}`, ...(platform === 'linux' ? ['--libc=glibc'] : [])],
    { cwd: work, stdio: 'inherit', shell: process.platform === 'win32' });
  rmSync(to, { recursive: true, force: true });
  mkdirSync(dirname(join(to, 'sdk/redistributable_bin', file)), { recursive: true });
  cpSync(from, join(to, 'sdk/redistributable_bin', file));
  cpSync(join(work, 'node_modules'), join(to, 'node_modules'), { recursive: true });
  rmSync(work, { recursive: true, force: true });
}

export function steamPackage({ platform, arch }, env = process.env) {
  const id = Number(env.BK_STEAM_APP_ID);
  if (!Number.isInteger(id) || id <= 0) throw new Error('BK_STORE=steam needs BK_STEAM_APP_ID, the number Steam gave the game (480 is Valve’s test app)');
  if (platform === 'darwin') throw new Error('no package for Steam on the Mac yet: Valve’s library would have to be signed with the app');
  valveFile(platform, arch, env);
  return { fields: { store: 'steam', steamAppId: id, gameUpdates: false, appUpdates: false }, add: dir => fill(join(dir, 'resources', 'steam'), platform, arch, env) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { fill(join(DESKTOP, 'out', 'steam'), process.platform, process.arch, process.env); } catch (e) { console.error(e.message); process.exit(1); }
  console.log('ready: BK_STEAM=480 npm start, with Steam running');
}
