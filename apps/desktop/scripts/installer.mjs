#!/usr/bin/env node
/* The Windows download, from the packaged folder (scripts/package.mjs win x64), on Windows with Inno Setup 6, which GitHub's
   runners have:  node scripts/installer.mjs [--url <where the file will be>]
     -> out/Billionaire-Kart-Setup.exe, and with a url also out/windows.json, which tells the installed apps of it
        (app-update.js; it goes into download/ once the file can be downloaded). */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installerResources, readCatalogs } from '../../../tools/i18n/native.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), DESKTOP = join(HERE, '..'), OUT = join(DESKTOP, 'out');
const { version, productName } = JSON.parse(readFileSync(join(DESKTOP, 'package.json'), 'utf8'));
const source = join(OUT, `${productName}-win32-x64`), NAME = 'Billionaire-Kart-Setup.exe';
if (!existsSync(join(source, `${productName}.exe`))) { console.error('installer: package it first: node scripts/package.mjs win x64'); process.exit(1); }
const iscc = [process.env.ISCC, ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles].map(p => p && join(p, 'Inno Setup 6', 'ISCC.exe'))].find(p => p && existsSync(p));
if (!iscc) { console.error('installer: no Inno Setup 6 here'); process.exit(1); }
const build = execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: DESKTOP, encoding: 'utf8' }).trim();
installerResources(OUT, dirname(iscc), readCatalogs());
execFileSync(iscc, ['/Qp', `/DVersion=${version}`, `/DBuild=${build}`, `/DSource=${source}`, `/DOut=${OUT}`, join(HERE, 'installer.iss')], { stdio: 'inherit' });

const file = join(OUT, NAME), sha256 = createHash('sha256').update(readFileSync(file)).digest('hex'), { size } = statSync(file);
console.log(`installer: ${file}\ninstaller: ${version} (${build}), ${(size / 1048576).toFixed(1)} MB, sha256 ${sha256}`);
const at = process.argv.indexOf('--url');
if (at > 0) {
  const url = process.argv[at + 1];
  if (!/^https?:\/\//.test(url || '')) { console.error('installer: --url needs an address'); process.exit(2); }
  writeFileSync(join(OUT, 'windows.json'), JSON.stringify({ version, build: +build, url, sha256, size, name: `${productName} ${version}`, pub_date: new Date().toISOString() }, null, 2) + '\n');
  console.log('installer: windows.json for', url);
}
