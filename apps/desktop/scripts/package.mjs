#!/usr/bin/env node
/* Package the desktop app as a plain folder for one OS and architecture (architecture 10.3), from any machine:
     node scripts/package.mjs <mac|win|linux> <arch> [--skip-game]
       mac    arm64 | x64 | universal   ->  out/Billionaire Kart-darwin-<arch>/Billionaire Kart.app (unsigned; ad-hoc
                                            signed when built on a Mac, so it runs here)
       win    x64 | arm64               ->  out/Billionaire Kart-win32-<arch>/Billionaire Kart.exe (unsigned; icon and
                                            version resources written in Node, no Wine; built on Windows it also has
                                            the native helper, scripts/native-win.mjs). installer.mjs makes the download
       linux  x64 | arm64               ->  out/Billionaire Kart-linux-<arch>/billionaire-kart
   Every package carries the stamped bundled game (resources/game, built from the committed HEAD by build-game.mjs
   unless --skip-game and a copy is already there), the app icon, the security fuses below, and the bkart:// scheme
   (macOS: CFBundleURLTypes in Info.plist; Windows: registered by the app at first run; Linux: the app writes its
   own desktop entry at first run). Output goes to apps/desktop/out (gitignored). Exits non-zero on any failure.
   CI calls it the same way on each runner. It stops at the folder: making the download archive is CI's step (C1):
   win32-x64 zip, darwin-universal zip (ditto -c -k --keepParent, to keep the signature and links), linux-x64 tar.gz.
   Linux: what starts is a small launcher (linux/launch.sh), the program itself is billionaire-kart.bin beside it.
   chrome-sandbox here is not setuid (it cannot be, from a plain folder), so where unprivileged user namespaces are
   blocked (Ubuntu 24.04 and later, by AppArmor) the launcher says to take the .deb (scripts/deb.mjs), which carries an
   AppArmor profile. BK_STORE=snap makes a separate strict Snapcraft project under out/snap-<arch> instead. */
import { desktopResources, appleResources, readCatalogs } from '../../../tools/i18n/native.mjs';
import { packager } from '@electron/packager';
import { flipFuses, getCurrentFuseWire, FuseVersion, FuseV1Options } from '@electron/fuses';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP = join(HERE, '..');
const GAME = join(DESKTOP, 'game');
const pkg = JSON.parse(readFileSync(join(DESKTOP, 'package.json'), 'utf8'));

const OSES = { mac: 'darwin', macos: 'darwin', darwin: 'darwin', win: 'win32', windows: 'win32', win32: 'win32', linux: 'linux' };
const ARCHES = { darwin: ['arm64', 'x64', 'universal'], win32: ['x64', 'arm64'], linux: ['x64', 'arm64'] };
const NAME = pkg.productName;                       // "Billionaire Kart": also the userData folder; never change it
const LINUX_EXE = 'billionaire-kart';

const [osArg, arch] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const platform = OSES[String(osArg || '').toLowerCase()];
if (!platform || !ARCHES[platform].includes(arch)) {
  console.error('usage: node scripts/package.mjs <mac|win|linux> <arch>\n  mac: arm64, x64, universal   win: x64, arm64   linux: x64, arm64');
  process.exit(2);
}
const snap = process.env.BK_STORE === 'snap';
if (snap && platform !== 'linux') throw new Error('BK_STORE=snap requires Linux');
// A Snap binary must never replace the folder that deb.mjs or the standalone archive will ship.
const OUT = join(DESKTOP, 'out', snap ? `snap-${arch}` : '');
/* The build number: how many commits there are, as in the App Store builds. The app goes by it to know a newer one
   (app-update.js). A checkout without its history has too few, which is right for a test and refused for a release. */
pkg.buildNumber = execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: DESKTOP, encoding: 'utf8' }).trim();
/* BK_MAC_IDENTITY: sign for players, and update itself from then on (scripts/sign-mac.mjs). */
const identity = platform === 'darwin' && process.env.BK_MAC_IDENTITY || null;
/* Does the app look for a newer app (app-update.js)? A copy made to be downloaded (BK_RELEASE=1, the release workflow) does. Not
   one from a store, which does that itself, and not a Mac app that no developer signed. BK_APP_FEED names a file on this
   computer instead, for a test. */
const release = platform === 'darwin' ? /^Developer ID Application/.test(identity || '') : process.env.BK_RELEASE === '1';
const appUpdates = !process.env.BK_STORE && (platform !== 'darwin' || !!identity) && (process.env.BK_APP_FEED || release);
// A direct release may have included extra local fixes ahead of main. Never reuse a published build number.
if (platform === 'darwin' && release && process.env.BK_PREVIOUS_MAC_BUILD) {
  const previous = Number(process.env.BK_PREVIOUS_MAC_BUILD);
  if (!Number.isSafeInteger(previous) || previous < 1 || Number(pkg.buildNumber) <= 1000) throw Error('Invalid previous Mac build or incomplete history');
  pkg.buildNumber = String(Math.max(+pkg.buildNumber, previous + 1));
}
const testCopy = !process.env.BK_STORE && (!release || !!process.env.BK_APP_FEED);
const skipGame = process.argv.includes('--skip-game');
/* Does the game update itself (docs/native/offline-updates.md)? Not in a package from a store, Steam included: the store does the
   updating. BK_GAME_UPDATES=0: a package that only ever runs the game it came with. */
const gameUpdates = !process.env.BK_STORE && !testCopy && process.env.BK_GAME_UPDATES !== '0' && !process.env.BK_EDITION;   // an update would bring the other edition's names
/* BK_STORE=microsoft: for the Microsoft Store (scripts/msix.mjs). BK_STORE=steam BK_STEAM_APP_ID=<id>: for Steam (scripts/steam.mjs). */
const microsoft = process.env.BK_STORE === 'microsoft' ? { store: 'microsoft' } : null;
if (microsoft && (platform !== 'win32' || process.env.BK_EDITION !== 'store')) throw new Error('Microsoft packages require win and BK_EDITION=store');
const steam = process.env.BK_STORE === 'steam' ? (await import('./steam.mjs')).steamPackage({ platform, arch }) : null;

/* The files of the app itself (inside app.asar): package.json and every .js file beside it. Everything else in this folder
   (tests, scripts, the game copy, node_modules: the app has no runtime dependencies) stays out. */
const ignore = p => !(p === '' || p === '/package.json' || /^\/[\w-]+\.js$/.test(p));

/* Security fuses (10.3). Cookie encryption is off on Linux: gaming mode on a Steam Deck has no keyring. */
const fuses = {
  version: FuseVersion.V1,
  resetAdHocDarwinSignature: platform === 'darwin',
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableCookieEncryption]: platform !== 'linux',
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
};

const step = (...a) => console.log('package:', ...a);

// 1. the bundled game: a stamped copy of the committed tree
if (!skipGame || !existsSync(join(GAME, 'version.txt'))) {
  step('building the bundled game copy');
  execFileSync(process.execPath, [join(DESKTOP, 'build-game.mjs')], { stdio: 'inherit' });
}
for (const f of ['index.html', 'version.txt', 'bundle.json']) if (!existsSync(join(GAME, f))) throw new Error(`the game copy has no ${f}`);
if (existsSync(join(GAME, 'assets', 'bliss.jpg'))) throw new Error('the game copy holds the private photo');
const build = readFileSync(join(GAME, 'version.txt'), 'utf8').trim();
if (snap && build !== execFileSync('git', ['rev-parse', 'HEAD'], { cwd: DESKTOP, encoding: 'utf8' }).trim()) {
  throw new Error('Rebuild the Snap game from the current commit');
}
if (microsoft) {
  // --skip-game may point at a previous build or at the direct edition of the same commit.
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: DESKTOP, encoding: 'utf8' }).trim();
  const edition = readFileSync(join(GAME, 'src/core/edition.js'), 'utf8').trim();
  if (build !== head || !/^export default\s*["']store["'];?$/.test(edition)) throw new Error('Rebuild the Store edition from the current commit');
}
const snapPackage = snap ? await import('../linux/snap.mjs') : null;
const snapFields = snap && { store: 'snap', gameCsp: snapPackage.gameCsp(readFileSync(join(GAME, 'index.html'), 'utf8')) };

// the calls that only Windows has (winhelp.js): built where it can be, and the app does without them elsewhere
const helper = join(DESKTOP, 'native', 'win', 'build', 'Release', 'bkwin.node');
if (platform === 'win32' && process.platform === 'win32') execFileSync(process.execPath, [join(HERE, 'native-win.mjs'), arch], { stdio: 'inherit' });
else if (platform === 'win32') step('without the Windows helper: it is built on Windows');

// 2. the app folder
mkdirSync(OUT, { recursive: true });
step(`${platform} ${arch}, app ${pkg.version} (${pkg.buildNumber}), game ${build.slice(0, 12)}`);
const [dir] = await packager({
  electronZipDir: process.env.BK_ELECTRON_ZIP_DIR || undefined,   // a folder of cached archives, for an offline build
  dir: DESKTOP, out: OUT, overwrite: true, platform, arch, name: NAME, quiet: true,
  tmpdir: join(OUT, '.tmp'),
  asar: true, prune: true, junk: true, ignore,
  afterCopy: [({ buildPath }) => {
    desktopResources(buildPath, readCatalogs());
    const file = join(buildPath, 'package.json');
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), gameUpdates, buildNumber: pkg.buildNumber, appUpdates, testCopy, ...microsoft, ...steam?.fields, ...snapFields }, null, 2));
  }],
  appVersion: pkg.version,
  // macOS CFBundleVersion is the build number; Windows wants four numbers (FileVersion 1.0.0.<build>)
  buildVersion: platform === 'win32' ? `${pkg.version}.${pkg.buildNumber}` : String(pkg.buildNumber),
  appCopyright: `© ${new Date().getUTCFullYear()} ${pkg.author}`,   // DRAFT: the owner names the publisher
  icon: join(DESKTOP, 'icons', 'icon'),        // .icns on macOS, .ico on Windows
  extraResource: [GAME, join(DESKTOP, 'icons', 'icon.png'), ...(platform === 'win32' && process.platform === 'win32' ? [helper] : [])],
  executableName: platform === 'linux' ? LINUX_EXE : NAME,
  // macOS. Not the App Store app's id: one Mac may have both, and the system goes by it. The save folder goes by NAME.
  appBundleId: 'com.okgodoit.billionairekart.desktop', appCategoryType: 'public.app-category.racing-games',
  protocols: [{ name: NAME, schemes: ['bkart'] }],
  // Electron's Info.plist asks for more than the game uses, in generic words a player would see if macOS ever asked:
  // each says what is true for this game (DRAFT strings for the owner). The microphone is always refused (main.js).
  extendInfo: {
    LSSupportsGameMode: true, GCSupportsGameMode: true,   // (the oldest macOS is Electron's own to say)
    NSCameraUsageDescription: 'Scan a friend’s room code.',
    NSMicrophoneUsageDescription: 'Billionaire Kart doesn’t use the microphone.',
    NSAudioCaptureUsageDescription: 'Billionaire Kart doesn’t record sound.',
    NSBluetoothAlwaysUsageDescription: 'Use your Bluetooth controller.',
    NSBluetoothPeripheralUsageDescription: 'Use your Bluetooth controller.',
  },
  // Windows version resources
  win32metadata: { CompanyName: pkg.author, ProductName: NAME, FileDescription: NAME, InternalName: NAME, OriginalFilename: `${NAME}.exe` },
});
if (platform === 'darwin') appleResources(join(dir, NAME + '.app', 'Contents/Resources'), 'electron', false, readCatalogs());
step('folder', dir, gameUpdates ? '' : '(never updates its game)');

// Windows: the helper through which it hands over the crashes that no handler of the program's own can catch goes by the
// program's name (electronjs.org/docs/latest/api/crash-reporter)
if (platform === 'win32') renameSync(join(dir, 'electron_wer.dll'), join(dir, `${NAME}_wer.dll`));

// 3. fuses on the Electron binary
const binary = platform === 'darwin' ? join(dir, `${NAME}.app`) : platform === 'win32' ? join(dir, `${NAME}.exe`) : join(dir, LINUX_EXE);
await flipFuses(binary, fuses);
const wire = await getCurrentFuseWire(binary);
if (platform === 'linux' && !snap) (await import('../linux/finish.mjs')).finish(dir);   // the program behind its launcher
steam?.add(dir);
step('fuses', Object.entries(wire).filter(([k]) => isNaN(+k) === false).map(([k, v]) => `${FuseV1Options[k]}=${({ 48: 'off', 49: 'on' })[v] ?? v}`).join(' '));

// 4. macOS built on a Mac: without an identity, sign ad hoc so the fused app runs here; a release needs Developer ID and
//    notarization (10.3, sign-mac.mjs). The hardened runtime that notarization requires is on already, with the release entitlements
//    (entitlements.mac.plist). An ad hoc signature has no team, so macOS would refuse to load Electron's own framework
//    under it: this build alone also turns library validation off. A Developer ID build must not.
if (identity) {
  const { signMac } = await import('./sign-mac.mjs');
  // Keep the product name and save path stable. A Finder drag must never overwrite the native Mac app.
  const app = release ? join(dir, `${NAME} Direct.app`) : binary;
  if (app !== binary) {
    renameSync(binary, app);
    // Finder only uses the localized display name if the raw value matches the filename.
    // Preserve the app's path for upgrades and coexistence with the native Mac app.
    const contents = join(app, 'Contents'), resources = join(contents, 'Resources');
    const set = (key, value) => execFileSync('plutil', ['-replace', key, '-string', value, join(contents, 'Info.plist')]);
    set('CFBundleDisplayName', NAME + ' Direct');
    set('CFBundleDevelopmentRegion', 'en');
    const locales = readdirSync(resources).filter(name => name.endsWith('.lproj'));
    if (!locales.includes('en.lproj')) throw Error('Missing the default Mac localization');
    for (const locale of locales) {
      // Keep the localized camera and other usage strings already written by appleResources.
      writeFileSync(join(resources, locale, 'InfoPlist.strings'), `"CFBundleDisplayName" = "${NAME}";\n`, { flag: 'a' });
    }
  }
  await signMac({ app, out: OUT, entitlements: join(DESKTOP, 'entitlements.mac.plist'), identity, version: pkg.version, build: +pkg.buildNumber, step,
    signOnly: process.argv.includes('--sign-only') });
} else if (platform === 'darwin' && process.platform === 'darwin') {
  const release = readFileSync(join(DESKTOP, 'entitlements.mac.plist'), 'utf8');
  const adhoc = join(OUT, 'entitlements.adhoc.plist');
  writeFileSync(adhoc, release.replace(/<\/dict>\s*<\/plist>\s*$/, '  <key>com.apple.security.cs.disable-library-validation</key>\n    <true/>\n  </dict>\n</plist>\n'));
  execFileSync('codesign', ['--force', '--deep', '--options', 'runtime', '--entitlements', adhoc, '--sign', '-', binary], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', binary], { stdio: 'inherit' });
  step('signed ad hoc (not for distribution)');
}

if (process.platform !== 'win32') {
  try { step('size', execFileSync('du', ['-sh', dir], { encoding: 'utf8' }).trim().split('\t')[0]); } catch {}
}
if (snap) snapPackage.prepare({ dir, out: OUT, arch, pkg });
console.log(snap ? OUT : dir);
