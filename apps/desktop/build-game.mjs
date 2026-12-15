#!/usr/bin/env node
/* Put the game copy the app ships into apps/desktop/game (served on bkapp://game). Uses the site builder's --stamp
   (a copy of the committed tree with version.txt and bundle.json) when it has that option; until then a plain copy
   of the working tree plus version.txt (the HEAD commit), and never the owner's private photo.
   Usage: node build-game.mjs   (from apps/desktop; also `npm run game`) */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const OUT = join(HERE, 'game');
const builder = join(ROOT, 'tools', 'build-site.mjs');
const stamp = readFileSync(builder, 'utf8').includes('--stamp');

execFileSync(process.execPath, [builder, OUT, ...(stamp ? ['--stamp'] : [])], { stdio: 'inherit', cwd: ROOT });
if (!stamp) {
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  writeFileSync(join(OUT, 'version.txt'), sha + '\n');
}
rmSync(join(OUT, 'assets', 'bliss.jpg'), { force: true });
if (!existsSync(join(OUT, 'index.html')) || !existsSync(join(OUT, 'version.txt'))) { console.error('build-game: incomplete copy'); process.exit(1); }
console.log(`build-game: ${stamp ? 'stamped' : 'plain'} copy at ${OUT}, build ${readFileSync(join(OUT, 'version.txt'), 'utf8').trim()}`);
