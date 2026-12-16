/* What a package for Steam has that the others have not (docs/native/steam.md). scripts/package.mjs calls it when asked:
     BK_STORE=steam BK_STEAM_APP_ID=<id> node scripts/package.mjs <win x64|linux x64>
   "store": "steam" and the app's number in its package.json, and beside the app, in resources/steam/:
     sdk/redistributable_bin/…   Valve's library. Only the owner can get it: it comes with Valve's SDK agreement. He unpacks the SDK
                                 as apps/desktop/steam_sdk/ (ignored by git), or names its folder in BK_STEAM_SDK.
     node_modules/…              steamworks-ffi-node and koffi (MIT), fetched here from npm at the versions below, and used by no
                                 other package of ours. No script of theirs is run.
   They are files of their own and not in app.asar, because the system's loader has to open them. */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DESKTOP = join(dirname(fileURLToPath(import.meta.url)), '..');
const LIBRARY = 'steamworks-ffi-node@0.12.0';   // steam-client.js was written against this version, and uses one class inside it
const VALVE = { 'win32-x64': 'win64/steam_api64.dll', 'linux-x64': 'linux64/libsteam_api.so', 'linux-arm64': 'linuxarm64/libsteam_api.so' };

export function steamPackage({ platform, arch }, env = process.env) {
  const id = Number(env.BK_STEAM_APP_ID), file = VALVE[`${platform}-${arch}`];
  if (!Number.isInteger(id) || id <= 0) throw new Error('BK_STORE=steam needs BK_STEAM_APP_ID, the number Steam gave the game (480 is Valve’s test app)');
  if (!file) throw new Error(`no package for Steam on ${platform} ${arch}`);   // a Mac one needs the library signed with the app
  const sdk = env.BK_STEAM_SDK || join(DESKTOP, 'steam_sdk'), valve = join(sdk, 'redistributable_bin', file);
  if (!existsSync(valve)) throw new Error(`Valve's library is not at ${valve}. It comes with the Steamworks SDK, which the owner downloads (docs/native/steam.md).`);
  return {
    fields: { store: 'steam', steamAppId: id },
    add(dir) {
      const to = join(dir, 'resources', 'steam'), work = join(DESKTOP, 'out', `.steam-${platform}-${arch}`);
      rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
      writeFileSync(join(work, 'package.json'), '{ "private": true }');
      // for the system the package is for, not the one it is made on
      execFileSync('npm', ['install', LIBRARY, '--no-save', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund', `--os=${platform}`, `--cpu=${arch}`, ...(platform === 'linux' ? ['--libc=glibc'] : [])], { cwd: work, stdio: 'inherit', shell: process.platform === 'win32' });
      mkdirSync(to, { recursive: true });
      cpSync(join(work, 'node_modules'), join(to, 'node_modules'), { recursive: true });
      mkdirSync(dirname(join(to, 'sdk', 'redistributable_bin', file)), { recursive: true });
      cpSync(valve, join(to, 'sdk', 'redistributable_bin', file));
      rmSync(work, { recursive: true, force: true });
    },
  };
}
