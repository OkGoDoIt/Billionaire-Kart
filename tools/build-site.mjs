#!/usr/bin/env node
/* Copy exactly what the live game needs into one folder to publish: the page, the service worker and its
   startup list, the manifest, the code, the styles, three.js, and the art and audio. Docs, tools, and the PR
   screenshots (hundreds of megabytes) stay in the repository and off the site.
   The code and styles are made compact on the way (comments, spacing, and long local names go), which takes more than
   a third off what a player downloads. File by file: no bundling, the same files under the same names, so the startup
   list, the offline copy, and the import map work as they do in development. Each file keeps a source map beside it,
   which only a browser's developer tools fetch, so an error on the live site still points at the real line.
   Usage: node tools/build-site.mjs [out]   (default: _site) */
import { cp, rm, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const { transform } = await import('esbuild').catch(() => { console.error('build-site: esbuild is not installed. Run npm ci first.'); process.exit(1); });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(process.argv[2] || join(ROOT, '_site'));
const FILES = ['index.html', 'home.html', 'robots.txt', 'sitemap.xml', 'sw.js', 'offline-shell.js', 'manifest.webmanifest'];
const DIRS = ['src', 'styles', 'assets', 't', 'privacy', 'support', 'vendor/three/build', 'vendor/three/addons', 'vendor/uqr', 'vendor/jsqr'];
const skip = src => basename(src).endsWith('.md') || basename(src) === '.DS_Store';

// the privacy and support pages are no use without a way to write to us, and the stores link to them
for (const page of ['privacy', 'support']) if ((await readFile(join(ROOT, page, 'index.html'), 'utf8')).includes('CONTACT ADDRESS GOES HERE')) { console.error(`build-site: /${page}/ still has the placeholder where the contact address goes.`); process.exit(1); }

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const f of FILES) await cp(join(ROOT, f), join(OUT, f));
for (const d of DIRS) await cp(join(ROOT, d), join(OUT, d), { recursive: true, filter: src => !skip(src) });

let before = 0, after = 0;
for (const f of await readdir(OUT, { recursive: true })) {
  if (!/\.(js|css)$/.test(f)) continue;
  const path = join(OUT, f), code = await readFile(path, 'utf8'), css = f.endsWith('.css');
  const out = await transform(code, { loader: css ? 'css' : 'js', target: 'esnext', minify: true, legalComments: 'inline', sourcemap: 'external', sourcefile: basename(f) });
  const link = `sourceMappingURL=${basename(f)}.map`;
  await writeFile(path, out.code + (css ? `/*# ${link} */` : `//# ${link}`) + '\n');
  await writeFile(path + '.map', out.map);
  before += code.length; after += out.code.length;
}
console.log(`build-site: wrote ${OUT} (code ${Math.round(before / 1024)} KB, sent as ${Math.round(after / 1024)} KB before compression)`);
