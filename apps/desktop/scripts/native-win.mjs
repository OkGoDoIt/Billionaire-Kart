#!/usr/bin/env node
/* Build the Windows helper (native/win/) into native/win/build/Release/bkwin.node:  node scripts/native-win.mjs [x64|arm64]
   On Windows only, with Visual Studio's C++ tools, which GitHub's runners have. It uses the node-gyp that comes with npm, so
   there is nothing to install. The headers are Electron's, but Node-API is the same in every version. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') { console.error('native-win: the Windows helper is built on Windows'); process.exit(2); }
const DESKTOP = join(dirname(fileURLToPath(import.meta.url)), '..'), HERE = join(DESKTOP, 'native', 'win');
const arch = process.argv[2] || process.arch;
const npm = process.env.npm_execpath || join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
const gyp = join(dirname(npm), '..', 'node_modules', 'node-gyp', 'bin', 'node-gyp.js');
if (!existsSync(gyp)) { console.error('native-win: no node-gyp beside npm at', gyp); process.exit(1); }
const electron = JSON.parse(readFileSync(join(DESKTOP, 'node_modules', 'electron', 'package.json'), 'utf8')).version;
execFileSync(process.execPath, [gyp, 'rebuild', `--arch=${arch}`, `--target=${electron}`, '--dist-url=https://electronjs.org/headers'], { cwd: HERE, stdio: 'inherit' });
console.log(join(HERE, 'build', 'Release', 'bkwin.node'));
