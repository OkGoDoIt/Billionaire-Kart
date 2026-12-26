#!/usr/bin/env node
/* Players race together when their games have the same race version, so it changes only when racing does: a new track, a
   new layout, other items or driving, or another way of running an online race. A repainted sign must not part anybody.
   The builder takes the version from the code (tools/build-site.mjs) and cannot tell those apart, so whoever makes the
   change says which it is:

     node tools/race-same.mjs                     has it been said? (npm test asks before a push)
     node tools/race-same.mjs --same              racing is the same: the changed files count as the ones on main
     node tools/race-same.mjs --changed "<why>"   racing is different, so this is a new race version
     --base <commit>                              compare with this commit instead of origin/main

   The answer goes into tools/race-same.json. Commit it with the change. It holds for exactly these files: the next edit to
   one of them asks again. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './keep-versions.mjs';
import { raceFingerprint } from '../src/core/version.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), FILE = 'tools/race-same.json';
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const stop = why => { console.error('race-same: ' + why); process.exit(1); };

const args = process.argv.slice(2), take = name => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1] || ''; };
const base = git('rev-parse', '--verify', `${take('--base') ?? 'origin/main'}^{commit}`), why = take('--changed'), same = args[0] === '--same' && !!args.shift();
if (args.length || why === '' || (same && why)) stop('usage: node tools/race-same.mjs [--same | --changed "<why>"] [--base <commit>]');
const head = git('rev-parse', 'HEAD');
if (git('status', '--porcelain', '--', 'src', 'vendor', 'index.html')) stop('commit the game first: this builds what is committed');

const scratch = mkdtempSync(join(tmpdir(), 'bk-race-same-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));
/** Each race file of a built copy: what it counts as (`as`) and what it is (`own`), and the copy's race version. */
function read(dir) {
  const as = JSON.parse(readFileSync(join(dir, 'src/core/race-files.js'), 'utf8').match(/\{[\s\S]*\}/)[0]), own = {};
  for (const p of Object.keys(as)) if (existsSync(join(dir, p))) own[p] =   // one that is gone can still be counted, as before it was renamed
    createHash('sha256').update(readFileSync(join(dir, p), 'utf8').replace(/\n;\(globalThis\.BKR\?\?=\{\}\)[^\n]*\n$/, '')).digest('hex').slice(0, 12);
  return { as, own, race: readFileSync(join(dir, 'race.txt'), 'utf8').trim() };
}
const here = join(scratch, 'here');
execFileSync(process.execPath, [join(ROOT, 'tools/build-site.mjs'), here, '--stamp', '--app'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
const now = read(here), old = head === base ? now : read(build(base, scratch)), said = JSON.parse(readFileSync(join(ROOT, FILE), 'utf8'));
const save = () => writeFileSync(join(ROOT, FILE), JSON.stringify(said, null, 1) + '\n');
if (now.race === old.race) { console.log(`race-same: ok, race version ${now.race}, as on main`); process.exit(0); }

const changed = [...new Set([...Object.keys(old.as), ...Object.keys(now.as)])].filter(p => old.as[p] !== now.as[p]).sort();
console.log(`race-same: main has race version ${old.race}, and this has ${now.race}. What changed:\n  ${changed.join('\n  ')}`);
if (same) {
  // A line about a file that has changed again is of no use any more. A new file that does not count is not among the race
  // files, so it has no hash here, and its line is what keeps it out.
  for (const [p, [own]] of Object.entries(said.same)) if (own && now.own[p] && own !== now.own[p]) delete said.same[p];
  const as = { ...now.as };
  for (const p of changed) { said.same[p] = [now.own[p] ?? null, old.as[p] ?? null]; if (old.as[p]) as[p] = old.as[p]; else delete as[p]; }
  if (raceFingerprint(as) !== old.race) stop('the race version would still be different: a bug in this tool');
  said.same = Object.fromEntries(Object.entries(said.same).sort(([a], [b]) => (a < b ? -1 : 1)));
  delete said.changed;
  save();
  console.log(`race-same: they count as the ones on main, so the race version stays ${old.race}. Commit ${FILE}.`);
} else if (why) {
  said.changed = { race: now.race, why };
  save();
  console.log(`race-same: noted as a new race version. Commit ${FILE}.`);
} else if (said.changed?.race === now.race) console.log(`race-same: ok, a new race version: ${said.changed.why}`);
else stop('players on the two versions could not race with their own files. If racing is the same, as it is after a change to how something looks: --same. If it is not: --changed "<why>".');
