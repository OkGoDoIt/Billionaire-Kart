#!/usr/bin/env node
/* A .deb for Ubuntu 24.04 and later and its relatives, from a folder that scripts/package.mjs made:
     node scripts/deb.mjs <x64|arm64>   ->  out/billionaire-kart-linux-<amd64|arm64>.deb
   On Linux: it needs dpkg-deb, and nothing else. The game goes to /opt/billionaire-kart, with `billionaire-kart` in /usr/bin,
   its entry in the menus (linux-entry.js), its icon, and an AppArmor profile (linux/apparmor) without which Ubuntu would not let
   its sandbox start. The file's name has no version in it, so that the address of a download stays the same. */
import { execFileSync } from 'node:child_process';
import { cpSync, chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import entry from '../linux-entry.js';
import { readCatalogs } from '../../../tools/i18n/native.mjs';

const DESKTOP = join(dirname(fileURLToPath(import.meta.url)), '..');
const ARCH = { x64: 'amd64', arm64: 'arm64' };
const CONTACT = 'BillionaireKart@betechie.com', HOME = 'https://billionaire-kart.okgodoit.com';

/* What Electron needs from the system, by the names of Debian 12 and Ubuntu 22.04. Later ones renamed some ("t64"), and provide
   the old names too, except for sound, where another package does as well. */
const DEPENDS = ['libgtk-3-0', 'libnss3', 'libgbm1', 'libxss1', 'libxtst6', 'libatspi2.0-0', 'libnotify4', 'libuuid1', 'libsecret-1-0', 'libasound2t64 | libasound2', 'xdg-utils'];

export function control({ version, arch, kb }) {
  return [
    'Package: billionaire-kart', `Version: ${version}`, `Architecture: ${ARCH[arch]}`, `Maintainer: OkGoDoIt <${CONTACT}>`,
    `Installed-Size: ${kb}`, `Depends: ${DEPENDS.join(', ')}`, 'Section: games', 'Priority: optional', `Homepage: ${HOME}`,
    'Description: A parody party kart racer', ' Tech moguls, rocket karts, and the weapons of their world.', ''].join('\n');
}

/* The pictures in an .ico, as they are: { size, png }. (icons.mjs puts PNG files in it.) */
export function icoPictures(ico) {
  return Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
    const e = 6 + 16 * i, at = ico.readUInt32LE(e + 12);
    return { size: ico[e] || 256, png: ico.subarray(at, at + ico.readUInt32LE(e + 8)) };
  });
}

const size = dir => readdirSync(dir, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? size(join(dir, f.name)) : f.isFile() ? statSync(join(dir, f.name)).size : 0), 0);

/** Everything the package holds, under `root`. */
export function lay({ root, app, version, arch }) {
  const put = (file, data, mode = 0o644) => { const to = join(root, file); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, data); chmodSync(to, mode); };
  const own = f => readFileSync(join(DESKTOP, 'linux', f));
  rmSync(root, { recursive: true, force: true });
  mkdirSync(join(root, 'opt'), { recursive: true });
  cpSync(app, join(root, 'opt/billionaire-kart'), { recursive: true, verbatimSymlinks: true });
  put('opt/billionaire-kart/resources/apparmor', own('apparmor'));
  mkdirSync(join(root, 'usr/bin'), { recursive: true });
  symlinkSync('/opt/billionaire-kart/billionaire-kart', join(root, 'usr/bin/billionaire-kart'));
  put('usr/share/applications/' + entry.FILE, entry.desktopEntry({ exe: 'billionaire-kart', icon: 'billionaire-kart', catalogs: readCatalogs() }));
  for (const { size: n, png } of [...icoPictures(readFileSync(join(DESKTOP, 'icons/icon.ico'))), { size: 512, png: readFileSync(join(DESKTOP, 'icons/icon.png')) }])
    put(`usr/share/icons/hicolor/${n}x${n}/apps/billionaire-kart.png`, png);
  const kb = Math.ceil(size(root) / 1024);
  put('DEBIAN/control', control({ version, arch, kb }));
  put('DEBIAN/postinst', own('postinst.sh'), 0o755);
  put('DEBIAN/postrm', own('postrm.sh'), 0o755);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arch = process.argv[2], OUT = join(DESKTOP, 'out'), app = join(OUT, `Billionaire Kart-linux-${arch}`);
  if (!ARCH[arch]) { console.error('usage: node scripts/deb.mjs <x64|arm64>'); process.exit(2); }
  if (!existsSync(join(app, 'billionaire-kart.bin'))) { console.error(`no package in ${app}: run scripts/package.mjs linux ${arch} first`); process.exit(1); }
  const { version } = JSON.parse(readFileSync(join(DESKTOP, 'package.json'), 'utf8'));
  const build = execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: DESKTOP, encoding: 'utf8' }).trim();   // as package.mjs counts
  const root = join(OUT, `.deb-${arch}`), file = join(OUT, `billionaire-kart-linux-${ARCH[arch]}.deb`);
  lay({ root, app, version: `${version}-${build}`, arch });
  // xz, which every Debian reads; -z3 is within a few percent of the best and takes a tenth of the time
  execFileSync('dpkg-deb', ['--root-owner-group', '-Zxz', '-z3', '--build', root, file], { stdio: 'inherit' });
  rmSync(root, { recursive: true, force: true });
  console.log(`deb: ${file} (${(statSync(file).size / 1e6).toFixed(1)} MB)`);
}
