#!/usr/bin/env node
/* Put the game copy the app ships into apps/desktop/game (served on bkapp://game): the site builder's stamped copy of
   the committed tree (version.txt and bundle.json included; the builder never copies the owner's private photo).
   Usage: node build-game.mjs   (from apps/desktop; also `npm run game`)
   BK_EDITION=store: the store edition (docs/native/app-store-edition.md), for the Microsoft Store. */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const OUT = join(HERE, 'game');

execFileSync(process.execPath, [join(ROOT, 'tools', 'build-site.mjs'), OUT, '--stamp', '--app', ...(process.env.BK_EDITION ? ['--edition', process.env.BK_EDITION] : [])], { stdio: 'inherit', cwd: ROOT });
for (const f of ['index.html', 'version.txt', 'bundle.json']) {
  if (!existsSync(join(OUT, f))) { console.error(`build-game: incomplete copy (no ${f})`); process.exit(1); }
}
if (existsSync(join(OUT, 'assets', 'bliss.jpg'))) { console.error('build-game: the private photo was copied'); process.exit(1); }
console.log(`build-game: stamped copy at ${OUT}, build ${readFileSync(join(OUT, 'version.txt'), 'utf8').trim()}`);
