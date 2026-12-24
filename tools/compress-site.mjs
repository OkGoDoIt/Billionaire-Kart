#!/usr/bin/env node
/* Puts a ready-made .gz beside every text file of a built site, so that nginx sends that (gzip_static in
   ops/nginx/billionaire-kart.conf) and does not compress the whole game again for every new player.

     node tools/compress-site.mjs <site folder>

   The last step before the upload, after tools/keep-versions.mjs: the bundle lists, the hashes, and the race version are
   made without these files, and one made earlier could be older than the file it stands for. A file that is several hard
   links (the kept versions share most of theirs) gets one .gz with as many links. */
import { link, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = process.argv[2];
if (!root) { console.error('compress-site: name the site folder'); process.exit(2); }
/** What nginx compresses by itself (gzip_types and gzip_min_length). */
const TEXT = /\.(html|css|js|json|webmanifest|svg)$/, LEAST = 1024;

const made = new Map();
let files = 0, before = 0, after = 0;
for (const e of await readdir(root, { recursive: true, withFileTypes: true })) {
  if (!e.isFile() || !TEXT.test(e.name)) continue;
  const path = join(e.parentPath, e.name), to = path + '.gz', info = await stat(path);
  await rm(to, { force: true });
  if (info.size < LEAST) continue;
  const inode = `${info.dev}:${info.ino}`;
  if (made.has(inode)) { await link(made.get(inode), to); continue; }
  const small = gzipSync(await readFile(path), { level: 9 });
  await writeFile(to, small);
  await utimes(to, info.atime, info.mtime);   // nginx makes the ETag from it
  made.set(inode, to); files++; before += info.size; after += small.length;
}
console.log(`compress-site: ${files} files, ${Math.round(before / 1024)} KB as ${Math.round(after / 1024)} KB`);
