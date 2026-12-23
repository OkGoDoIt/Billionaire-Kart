#!/usr/bin/env node
/* Windows, after scripts/package.mjs win <arch> on a Windows machine with Inno Setup 6:
     node scripts/installer.mjs [x64|arm64|universal] [--release]
   --release produces a checked direct installer and its build record, which tools/windows-publish.mjs publishes for the
   website and for the apps that update themselves. --previous takes the desktop folder of the earlier checkout in
   windows-previous.sh. Its installer stays out of the release. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { installerResources, readCatalogs } from '../../../tools/i18n/native.mjs';
import { closeSync, createReadStream, openSync, readSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url)), DESKTOP = join(HERE, '..');

export function installerFiles(arch) {
  // Universal is a first-install option. The app it installs updates itself with its own processor's installer.
  if (arch === 'universal') return { name: 'Billionaire-Kart-Setup-universal.exe', allowed: 'x64os or arm64' };
  if (arch !== 'x64' && arch !== 'arm64') throw new Error('installer: expected x64 or arm64 or universal');
  const suffix = arch === 'arm64' ? '-arm64' : '';
  return { name: `Billionaire-Kart-Setup${suffix}.exe`, allowed: arch === 'arm64' ? 'arm64' : 'x64compatible' };
}

function compile(args, out) {
  const iscc = process.env.ISCC || [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].map(p => p && join(p, 'Inno Setup 6', 'ISCC.exe')).find(p => p && existsSync(p));
  if (!iscc) throw new Error('installer: no Inno Setup 6 here');
  installerResources(out, dirname(iscc), readCatalogs());
  execFileSync(iscc, args, { stdio: 'inherit' });
}

// The Inno launcher can be x86. Inspect both files that actually run in the game.
export function peMachine(file) {
  const fd = openSync(file, 'r');
  try {
    const bytes = Buffer.alloc(64);
    if (readSync(fd, bytes, 0, 64, 0) !== 64 || bytes.readUInt16LE(0) !== 0x5a4d ||
        readSync(fd, bytes, 0, 6, bytes.readUInt32LE(60)) !== 6 || bytes.readUInt32LE(0) !== 0x4550)
      throw new Error('installer: invalid PE image ' + file);
    return bytes.readUInt16LE(4);
  } finally { closeSync(fd); }
}

export async function checkPayload(source, { productName, arch, version, build, commit }) {
  const resources = join(source, 'resources');
  const expected = { x64: 0x8664, arm64: 0xaa64 }[arch];
  for (const file of [join(source, productName + '.exe'), join(resources, 'bkwin.node')]) {
    if (peMachine(file) !== expected) throw new Error('installer: wrong architecture for ' + file);
  }
  const { extractFile } = await import('@electron/asar');
  const pkg = JSON.parse(extractFile(join(resources, 'app.asar'), 'package.json').toString());
  if (readFileSync(join(resources, 'game/version.txt'), 'utf8').trim() !== commit ||
      pkg.productName !== productName || pkg.version !== version || Number(pkg.buildNumber) !== build)
    throw new Error('installer: wrong app, version, build or game commit');
  if (pkg.testCopy !== false || pkg.appUpdates !== true || pkg.gameUpdates !== true || pkg.store)
    throw new Error('installer: expected a direct release with updates enabled');
}

export async function makeInstaller({ arch, desktop, out, commit, build, release = false }, { run = compile } = {}) {
  const { name, allowed } = installerFiles(arch);
  const universal = arch === 'universal';
  if (universal && !release) throw new Error('installer: universal requires --release');
  const { version, productName } = JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8'));
  const folder = cpu => join(desktop, 'out', `${productName}-win32-${cpu}`);
  const source = folder(universal ? 'x64' : arch);
  if (release && (!Number.isSafeInteger(build) || build < 1 || build > 65535))
    throw new Error('installer: invalid Windows build number');
  for (const cpu of universal ? ['x64', 'arm64'] : [arch]) {
    for (const file of [`${productName}.exe`, 'resources/bkwin.node']) {
      if (!existsSync(join(folder(cpu), file))) throw new Error(`installer: missing ${file}, run node scripts/package.mjs win ${cpu} on Windows first`);
    }
    if (readFileSync(join(folder(cpu), 'resources/game/version.txt'), 'utf8').trim() !== commit)
      throw new Error('installer: the packaged game is from a different commit');
    if (release) await checkPayload(folder(cpu), { productName, arch: cpu, version, build, commit });
  }
  const file = join(out, name);
  mkdirSync(out, { recursive: true });
  run(['/Qp', `/DVersion=${version}`, `/DBuild=${build}`, `/DSource=${source}`,
    ...(universal ? [`/DArmSource=${folder('arm64')}`] : []),
    `/DOut=${out}`, `/DAllowed=${allowed}`, `/DOutputName=${name.slice(0, -4)}`, join(HERE, 'installer.iss')], out);
  const hash = createHash('sha256'), { size } = statSync(file);
  for await (const part of createReadStream(file)) hash.update(part);
  const sha256 = hash.digest('hex');
  console.log(`installer: ${file}\ninstaller: ${version} (${build}, ${arch}), ${(size / 1048576).toFixed(1)} MB, sha256 ${sha256}`);
  if (release) {
    if (!size) throw new Error('installer: empty installer');
    const record = { mode: 'direct', signature: 'unsigned', commit, version, build, arch, name, sha256, size };
    writeFileSync(join(out, 'windows-build-' + arch + '.json'), JSON.stringify(record, null, 2) + '\n');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { positionals, values: { previous, release } } = parseArgs({
    allowPositionals: true, options: { release: { type: 'boolean' }, previous: { type: 'string' } },
  });
  if (positionals.length > 1 || (release && previous)) throw new Error('installer: use one architecture and either --release or --previous');
  const desktop = previous ? resolve(previous) : DESKTOP, out = join(DESKTOP, previous ? 'out/previous' : 'out');
  const git = (...args) => execFileSync('git', args, { cwd: desktop, encoding: 'utf8' }).trim();
  if (release && git('rev-parse', '--is-shallow-repository') !== 'false') throw new Error('installer: release builds require full history');
  await makeInstaller({ arch: positionals[0] || 'x64', release, desktop, out, commit: git('rev-parse', 'HEAD'), build: Number(git('rev-list', '--count', 'HEAD')) });
}
