#!/usr/bin/env node
/* Writes what Play Console wants to know of the game's achievements and leaderboards, from the game's own lists.

     node apps/android/scripts/playgames.mjs [out] [--icons folder]     (default out: apps/android/app/build/playgames)

   achievements.zip   for Grow users > Play Games Services > Setup and management > Achievements > Import achievements.
                      Rows are Name, Description, Incremental, Steps, Initial state, Points, List order, with no header and
                      no commas in the words (Google's rules), so "Exit, repeat" becomes "Exit; repeat" there. The ones the
                      game counts up to are incremental with 100 steps: a step is a percent (achievement.progress).
   leaderboards.txt   one name per line: boards cannot be imported. Each one is a time, Smaller is better, in milliseconds.
   The names are those of the store edition, like the ones in App Store Connect (editions/store/gameCenterResources.json).
   --icons takes the original PNGs from apps/apple/scripts/achievement-art.mjs. On macOS, sips makes their 512px copies.
   https://developer.android.com/games/pgs/integrate-achievements */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values: { icons }, positionals } = parseArgs({ options: { icons: { type: 'string' } }, allowPositionals: true });
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..'), out = resolve(positionals[0] || join(root, 'apps/android/app/build/playgames'));
const { ACHIEVEMENTS } = await import(join(root, 'src/content/achievements.js'));
const { resources } = JSON.parse(readFileSync(join(root, 'editions/store/gameCenterResources.json'), 'utf8'));
const stop = why => { throw new Error('playgames: ' + why); };
if (positionals.length > 1 || icons === '') stop('usage: playgames.mjs [out] [--icons folder]');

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
// Keep the previous archive until every icon is ready. Zip only the listed files, with no directories.
const stage = mkdtempSync(join(out, '.playgames-'));
try {
  const csv = 'AchievementsMetadata.csv', zip = 'achievements.zip', files = [csv];
  writeFileSync(join(stage, csv), rows.join('\n') + '\n');
  if (icons) {
    const mapping = 'AchievementsIconsMappings.csv', pairs = [];
    for (const a of ACHIEVEMENTS) {
      const name = `${a.id}.png`, file = join(stage, name);
      execFileSync('sips', ['-z', '512', '512', resolve(icons, `bk.ach.${a.id}.png`), '--out', file]);
      const png = readFileSync(file);
      if (png.length >= 1_000_000 || png.toString('ascii', 1, 4) !== 'PNG' || png.readUInt32BE(16) !== 512 || png.readUInt32BE(20) !== 512)
        stop(`${name} must be a 512 × 512 PNG under 1 MB`);
      pairs.push(`${plain(a.name)},${name}`);
      files.push(name);
    }
    writeFileSync(join(stage, mapping), pairs.join('\n') + '\n');
    files.push(mapping);
  }
  execFileSync('zip', ['-q', zip, ...files], { cwd: stage });
  for (const file of [csv, zip]) renameSync(join(stage, file), join(out, file));
} finally { rmSync(stage, { recursive: true, force: true }); }
const boards = resources.leaderboards.map(b => b.referenceName);
writeFileSync(join(out, 'leaderboards.txt'), boards.join('\n') + '\n');
console.log(`playgames: ${rows.length} achievements (${points} points, ${icons ? 'with icons' : 'metadata only'}) and ${boards.length} leaderboards in ${out}`);
