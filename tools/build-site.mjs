#!/usr/bin/env node
/* Copy exactly what the live game needs into one folder for GitHub Pages: the page, the service worker and its
   startup list, the manifest, the code, the styles, three.js, the art and audio, and the app association file
   (.well-known). Docs, tools, and the PR screenshots (hundreds of megabytes) stay in the repository and off the site.
   assets/bliss.jpg (a private reference photo, gitignored but present in working trees) is never copied.

   Usage: node tools/build-site.mjs [out] [--stamp]   (default out: _site)

   --stamp builds the copy the native apps carry inside them: it copies from the committed HEAD (git archive), never
   from the working tree, so uncommitted edits and ignored files cannot ship, and it writes version.txt (the HEAD
   commit, as ops/deploy.sh writes on the server) and bundle.json {"sha","builtAt","contract"}. */
import { cp, rm, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, relative, dirname, basename, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const bad = args.find(a => a.startsWith('-') && a !== '--stamp');
if (bad) { console.error(`build-site: unknown option ${bad} (usage: node tools/build-site.mjs [out] [--stamp])`); process.exit(2); }
const STAMP = args.includes('--stamp');
const OUT = resolve(args.find(a => !a.startsWith('--')) || join(ROOT, '_site'));
const FILES = ['index.html', 'sw.js', 'offline-shell.js', 'manifest.webmanifest', 'vendor/three/LICENSE'];   // three.js's MIT notice ships with its files
const DIRS = ['src', 'styles', 'assets', 't', 'vendor/three/build', 'vendor/three/addons', 'vendor/uqr', 'vendor/jsqr', '.well-known'];
/** The bridge contract version (window.BKShell.v) this copy of the game speaks. */
const CONTRACT = 1;
/** Never copied, in any mode. Lower case: compared case-insensitively, as git ignores it on macOS and Windows. */
const NEVER = ['assets/bliss.jpg'];

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

let from = ROOT, scratch = null, sha = null;
if (STAMP) {
  sha = git('rev-parse', 'HEAD');
  scratch = await mkdtemp(join(tmpdir(), 'bk-stamp-'));
  from = join(scratch, 'tree');
  await mkdir(from);
  git('archive', '--format=tar', '-o', join(scratch, 'head.tar'), sha, '--', ...FILES, ...DIRS);
  // Relative names, run from the scratch folder: GNU tar (Git for Windows) reads "C:\..." as host:file.
  execFileSync('tar', ['-xf', 'head.tar', '-C', 'tree'], { cwd: scratch, stdio: 'inherit' });
}

const keep = src => {
  const name = basename(src), rel = relative(from, src).split(sep).join('/');
  return !name.endsWith('.md') && name !== '.DS_Store' && !NEVER.includes(rel.toLowerCase());
};

try {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  for (const f of FILES) await cp(join(from, f), join(OUT, f));
  for (const d of DIRS) await cp(join(from, d), join(OUT, d), { recursive: true, filter: keep });
  if (STAMP) {
    await writeFile(join(OUT, 'version.txt'), sha + '\n');
    await writeFile(join(OUT, 'bundle.json'), JSON.stringify({ sha, builtAt: new Date().toISOString(), contract: CONTRACT }) + '\n');
  }
} finally {
  if (scratch) await rm(scratch, { recursive: true, force: true });
}
console.log('build-site: wrote', OUT + (STAMP ? ` (stamped ${sha})` : ''));
