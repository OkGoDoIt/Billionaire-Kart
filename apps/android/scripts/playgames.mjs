#!/usr/bin/env node
/* Writes what Play Console wants to know of the game's achievements and leaderboards, from the game's own lists.

     node apps/android/scripts/playgames.mjs [out]      (default out: apps/android/app/build/playgames)

   achievements.zip   for Grow users > Play Games Services > Setup and management > Achievements > Import achievements.
                      Rows are Name, Description, Incremental, Steps, Initial state, Points, List order, with no header and
                      no commas in the words (Google's rules), so "Exit, repeat" becomes "Exit; repeat" there. The ones the
                      game counts up to are incremental with 100 steps: a step is a percent (achievement.progress).
   leaderboards.txt   one name per line: boards cannot be imported. Each one is a time, Smaller is better, in milliseconds.
   The names are those of the store edition, like the ones in App Store Connect (editions/store/gameCenterResources.json).
   Each achievement also wants a picture of its own, 512 by 512: those are not here. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..'), out = resolve(process.argv[2] || join(root, 'apps/android/app/build/playgames'));
const { ACHIEVEMENTS } = await import(join(root, 'src/content/achievements.js'));
const { resources } = JSON.parse(readFileSync(join(root, 'editions/store/gameCenterResources.json'), 'utf8'));
const stop = why => { console.error('playgames:', why); process.exit(1); };

const plain = text => text.replace(/(\d),(\d)/g, '$1$2').replace(/, /g, '; ').replace(/,/g, '');
const rows = ACHIEVEMENTS.map((a, i) => {
  if (a.points % 5 || a.points < 5 || a.points > 200) stop(`${a.id}: ${a.points} points; Google takes 5 to 200 in steps of 5`);
  if (a.name.length > 100 || a.line.length > 500) stop(`${a.id}: its words are too long`);
  return [plain(a.name), plain(a.line), a.progress ? 'True' : 'False', a.progress ? 100 : '', 'Revealed', a.points, i + 1].join(',');
});
if (new Set(rows.map(r => r.split(',')[0])).size !== rows.length) stop('two achievements have one name');
const points = ACHIEVEMENTS.reduce((n, a) => n + a.points, 0);
if (points > 2000) stop(`${points} points; Google takes 2000 in all`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'AchievementsMetadata.csv'), rows.join('\n') + '\n');
rmSync(join(out, 'achievements.zip'), { force: true });
execFileSync('zip', ['-jq', join(out, 'achievements.zip'), join(out, 'AchievementsMetadata.csv')]);
const boards = resources.leaderboards.map(b => b.referenceName);
writeFileSync(join(out, 'leaderboards.txt'), boards.join('\n') + '\n');
console.log(`playgames: ${rows.length} achievements (${points} points) and ${boards.length} leaderboards in ${out}`);
