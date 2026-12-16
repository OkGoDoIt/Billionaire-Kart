#!/usr/bin/env node
/* The pictures and track names of the Top Shelf, run by Xcode before every build: node make-shelf.mjs <out folder>.
   They are the website's own pictures of each track (assets/site), as JPEG, which the Home Screen reads fastest. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..'), OUT = process.argv[2];
if (!OUT) { console.error('usage: make-shelf.mjs <out folder>'); process.exit(2); }
const { TRACKS } = await import(join(ROOT, 'src/content/tracks.js'));
const tracks = TRACKS.map(({ id, name }) => ({ id, name }));
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
const picture = (name, ...from) => {
  const file = from.map(f => join(ROOT, 'assets', f)).find(existsSync);
  if (!file) { console.error(`error: no picture for the Top Shelf's ${name}`); process.exit(1); }
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', file, '--out', join(OUT, `${name}.jpg`)], { stdio: 'ignore' });
};
for (const { id } of tracks) picture(`track-${id}`, `site/track-${id}.webp`, `tracks/${id}.webp`);
picture('friends', 'site/split.webp');
picture('cup', 'site/hero.webp');
writeFileSync(join(OUT, 'tracks.json'), JSON.stringify(tracks));
console.log(`make-shelf: ${tracks.length} tracks into ${OUT}`);
