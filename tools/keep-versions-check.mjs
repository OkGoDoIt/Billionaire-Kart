#!/usr/bin/env node
/* Which games a deploy keeps online play for: the Snaps (tools/snap-versions.mjs), with the Store, GitHub, and the live site
   played by this file, and the list of store builds (tools/store-list.mjs), with a GitHub in a folder. Neither can change its
   game, so one that is forgotten here locks its players out of Online. */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapVersions } from './snap-versions.mjs';
import { above, add, counting, registered } from './store-list.mjs';

const commit = n => String(n).padStart(40, '0'), race = n => String(n).padStart(14, '0');
const site = 'https://billionaire-kart.okgodoit.com';
const listed = [{ store: 'testflight', version: '1.0.0-1', commit: commit(1), race: race(1) }];
let said;
console.warn = text => said.push(text);
console.log = () => {};

/* `live` and `kept` are builds by number: number N is commit N with race version N, unless `races` says otherwise.
   `stable` is what the Store serves per architecture. `down` is whatever does not answer. `hours` is how long ago a build
   was made, and `released` how long ago the public Snap came out; without them, long ago. */
async function keeps({ live = 9, kept = [], stable = [live, live], own = race(10), down = [], tags = n => commit(n), races = {}, hours = {}, released = 999 }) {
  said = [];
  const r = n => race(races[n] ?? n), bundle = n => ({ sha: commit(n), at: n in hours ? Date.now() / 1000 - hours[n] * 3600 : 1000 + n, race: r(n) });
  const get = async url => {
    if (down.some(d => url.includes(d))) throw new Error('answered 429');
    if (url === site + '/bundle.json') return bundle(live);
    if (url === site + '/healthz') return { ok: true, kept: [race(1), ...kept.map(r)] };
    const at = kept.find(n => url === `${site}/v/${r(n)}/bundle.json`);
    if (at) return bundle(at);
    assert.ok(url.startsWith('https://api.snapcraft.io/'), url);
    return { 'channel-map': [...stable.map(n => ({ version: `1.0.0-${n}`, channel: { track: 'latest', risk: 'stable', 'released-at': new Date(Date.now() - released * 3600e3).toISOString() } })), { version: '1.0.0-99', channel: { track: 'latest', risk: 'edge' } }] };
  };
  const found = await snapVersions(listed, own, { get, commitOf: async version => tags(+version.split('-')[1]) });
  for (const e of found) assert.ok(e.store === 'snap' && /^[\w.-]+$/.test(e.version) && /^[0-9a-f]{40}$/.test(e.commit));
  assert.equal(new Set(found.map(e => e.commit)).size, found.length, 'one build for each commit');
  return found.map(e => +e.commit).sort((a, b) => a - b);
}

// The usual day: the public Snap is the live site's. It stays, with the newest from before, and the listed one is not repeated.
assert.deepEqual(await keeps({ kept: [3, 4, 5, 6, 7, 8] }), [5, 6, 7, 8, 9]);
assert.deepEqual(said, []);
// A deploy starts before the live site's Snap is out: both that one and the public one can still be played.
assert.deepEqual(await keeps({ live: 9, stable: [3, 3], kept: [3, 4, 5, 6, 7, 8] }), [3, 5, 6, 7, 8, 9]);
// A busy day: 3 was public until the Snap of 9 came out, and the Snaps of 4 to 8 never did. Most computers still have 3.
const busy = { 2: 60, 3: 40, 4: 3, 5: 2.5, 6: 2, 7: 1.5, 8: 1, 9: 0.5 };
assert.deepEqual(await keeps({ kept: [2, 3, 4, 5, 6, 7, 8], hours: busy }), [3, 4, 5, 6, 7, 8, 9]);
// Releases had to wait for days, and 3 was public all that time. It stays for a day after 9 came out.
assert.deepEqual(await keeps({ kept: [3, 4, 5, 6, 7, 8], released: 2 }), [3, 5, 6, 7, 8, 9]);
// However busy it was, a deploy has its own time limit.
const many = Array.from({ length: 20 }, (_, i) => 20 + i);
assert.equal((await keeps({ live: 40, own: race(41), kept: many, hours: Object.fromEntries([...many, 40].map(n => [n, (41 - n) / 2])) })).length, 13);
// Half a release. Each architecture has its own version.
assert.deepEqual(await keeps({ stable: [9, 8] }), [8, 9]);
// Nothing in the race changed, or the App Store list has it: no second copy of the same rules.
assert.deepEqual(await keeps({ own: race(9), kept: [8] }), [8]);
assert.deepEqual(await keeps({ races: { 9: 1 }, kept: [8] }), [8]);
// Without the Store, or without the tag of its version, everything that is kept today stays.
for (const problem of [{ down: ['api.snapcraft.io'] }, { stable: [] }, { stable: [2, 2], tags: () => undefined }, { stable: [2, 2], tags: () => { throw new Error('no network'); } }]) {
  assert.deepEqual(await keeps({ kept: [3, 4, 5, 6, 7, 8], ...problem }), [3, 4, 5, 6, 7, 8, 9]);
  assert.equal(said.length, 1, 'it says so');
}
// One kept game that cannot be read is named, and the others stay.
assert.deepEqual(await keeps({ kept: [7, 8], down: [race(7)] }), [8, 9]);
assert.ok(said.length === 1 && said[0].includes(race(7)));
// Without the live site the public Snap is still found, by its tag. A build tells its race version.
assert.deepEqual(await keeps({ stable: [8, 8], down: [site] }), [8]);
assert.equal(said.length, 1);
// With nothing to go by, the deploy goes on.
assert.deepEqual(await keeps({ down: ['http'] }), []);
assert.equal(said.length, 2);

// ---------- the list of store builds ----------
const dir = mkdtempSync(join(tmpdir(), 'bk-list-')), hub = join(dir, 'hub.git'), cwd = join(dir, 'clone'), other = join(dir, 'other');
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
for (const who of ['AUTHOR', 'COMMITTER']) Object.assign(process.env, { [`GIT_${who}_NAME`]: 't', [`GIT_${who}_EMAIL`]: 't@example.com' });
const git = (where, ...args) => execFileSync('git', args, { cwd: where, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const e = (store, version, n, more) => ({ store, version, commit: commit(n), race: race(n), ...more }), names = list => list.map(e => `${e.store} ${e.version}`);
mkdirSync(join(cwd, 'apps'), { recursive: true }); git(cwd, 'init', '-qb', 'main'); git(cwd, 'config', 'commit.gpgsign', 'false');
writeFileSync(join(cwd, 'apps/store-versions.json'), JSON.stringify([e('testflight', '1.0.0-1', 1), e('appstore', '1.0.0', 1)]));
git(cwd, 'add', '-A'); git(cwd, 'commit', '-qm', 'one'); git(dir, 'init', '-q', '--bare', hub); git(cwd, 'remote', 'add', 'origin', hub); git(cwd, 'push', '-q', 'origin', 'main'); git(cwd, 'fetch', '-q'); git(dir, 'clone', '-q', '-b', 'main', hub, other);

// Before the first line there is no branch. That is nothing only for as long as the code says that it was never made.
const all = (options = {}) => registered(['HEAD'], { cwd, wait: 0, exists: true, ...options }), old = ['testflight 1.0.0-1', 'appstore 1.0.0'];
assert.deepEqual(names(all({ exists: false })), old);
assert.throws(() => all(), /the branch store-builds is gone/);
// Two machines add a line each, and the list on main stays.
add(e('testflight', '1.0.1-2', 2), { cwd, exists: false }); add(e('testflight', '1.0.1-3', 3), { cwd: other });
assert.deepEqual(names(all()), [...old, 'testflight 1.0.1-2', 'testflight 1.0.1-3']);
// A line gains the day of its sale where it is, and the same thing said twice is no new commit.
add(e('appstore', '1.0.0', 1, { sale: 5 }), { cwd }); const tip = git(hub, 'rev-parse', 'store-builds'); add(e('appstore', '1.0.0', 1, { sale: 5 }), { cwd });
assert.equal(git(hub, 'rev-parse', 'store-builds'), tip);
assert.ok(names(all()).join() === [...old, 'testflight 1.0.1-2', 'testflight 1.0.1-3'].join() && all()[1].sale === 5 && all()[2].at > 1.7e9);
assert.equal(git(hub, 'rev-parse', 'main'), git(cwd, 'rev-parse', 'main'), 'main is left alone, so no deploy starts');
assert.throws(() => add(e('appstore', '1.0.1; x', 2), { cwd }), /each entry needs/);
assert.throws(() => add(e('testflight', '1.0.1', 2), { cwd }), /ends in its build number/, 'or nobody could tell which is the newest');
// A commit that only this machine has: no deploy could build it, so it never gets onto the list.
const here = fileURLToPath(new URL('..', import.meta.url)), lone = git(here, 'commit-tree', 'HEAD^{tree}', '-m', 'nowhere');
assert.match(spawnSync(process.execPath, ['tools/keep-versions.mjs', '--add', 'appstore', '9.9.9', lone], { cwd: here, encoding: 'utf8', env: { ...process.env, GIT_ALLOW_PROTOCOL: 'none' } }).stderr, /on no remote branch/);
// A checkout of one commit, as a deploy has it.
git(dir, 'clone', '-q', '--depth=1', '-b', 'main', 'file://' + hub, 'shallow');
assert.equal(registered(['HEAD'], { cwd: join(dir, 'shallow'), exists: true }).length, 4);
assert.equal(git(cwd, 'rev-parse', '--is-shallow-repository'), 'false');
// GitHub does not answer, or the list is damaged: the deploy stops, whatever the code says about the branch.
renameSync(hub, hub + '.off');
for (const exists of [true, false]) assert.throws(() => all({ exists }), /cannot read the branch store-builds/);
renameSync(hub + '.off', hub);
const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd, input: '[{"store":"appstore"}]', encoding: 'utf8' }).trim(), tree = execFileSync('git', ['mktree'], { cwd, input: `100644 blob ${blob}\tstore-versions.json\n`, encoding: 'utf8' }).trim();
git(cwd, 'push', '-qf', 'origin', `${git(cwd, 'commit-tree', tree, '-m', 'x')}:refs/heads/store-builds`);
assert.throws(() => all({ exists: false }), /cannot read the branch.*each entry needs/s);

// How long a line counts. The ones on main have no day: they are from before 23 December 2026.
const day = 86400, today = Date.parse('2027-03-01') / 1000, keepsStore = (list, time = today) => names(counting(list, time));
assert.deepEqual(keepsStore([e('testflight', '1.0.0-1', 1), e('testflight', '1.0.0-2', 2, { at: today - 15 * day }), e('testflight', '1.0.1-3', 3, { at: today - 13 * day }), e('testflight', '1.0.1-4', 4, { at: today })]), ['testflight 1.0.1-3', 'testflight 1.0.1-4']);
assert.deepEqual(keepsStore([e('testflight', '1.0.0-1', 1), e('testflight', '1.0.0-2', 2)], Date.parse('2027-01-02') / 1000), ['testflight 1.0.0-1', 'testflight 1.0.0-2']);
assert.deepEqual(keepsStore([e('testflight', '1.0.0-9', 9), e('testflight', '1.0.0-10', 10)]), ['testflight 1.0.0-10'], 'the newest build stays, however old it is');
const sold = ago => [e('appstore', '1.0.0', 1), e('macappstore', '1.0.0', 1), e('appstore', '1.0.1', 2, { sale: today - ago * day })];
assert.deepEqual(keepsStore(sold(180)), ['appstore 1.0.0', 'macappstore 1.0.0', 'appstore 1.0.1']);
assert.deepEqual(keepsStore(sold(190)), ['macappstore 1.0.0', 'appstore 1.0.1'], 'each store by itself');
assert.deepEqual(keepsStore([e('appstore', '1.0.0', 1), e('appstore', '1.0.1', 2, { at: 5 })]), ['appstore 1.0.0', 'appstore 1.0.1'], 'sent is not on sale');
assert.ok(above('1.0.10', '1.0.9') && above('1.1', '1.0.9') && !above('1.0', '1.0.0'));
process.stdout.write('keep-versions: Snap and store list checks passed\n');

// ---------- finished builds, kept for the next deploy ----------
{
  const { fromCache, toCache, tidyCache } = await import('./keep-versions.mjs'), { createHash } = await import('node:crypto'), { existsSync, readFileSync, readdirSync } = await import('node:fs');
  const cache = join(dir, 'cache'), out = join(dir, 'made'), sha = commit(7), back = n => join(dir, 'back', String(n));
  mkdirSync(join(out, 'src'), { recursive: true });
  const text = { 'src/a.js': 'a', 'src/b.js': 'b', 'index.html': 'a' }, hash = s => createHash('sha256').update(s).digest('hex');
  for (const [p, s] of Object.entries(text)) writeFileSync(join(out, p), s);
  writeFileSync(join(out, 'race.txt'), race(7)); writeFileSync(join(out, 'bundle.json'), JSON.stringify({ sha, race: race(7), files: Object.fromEntries(Object.entries(text).map(([p, s]) => [p, [hash(s), 1]])) }));
  assert.ok(!fromCache(sha, back(1), cache)); toCache(sha, out, cache);
  assert.equal(readdirSync(join(cache, 'files')).length, 2, 'the same file is there once');
  assert.ok(fromCache(sha, back(2), cache)); for (const [p, s] of Object.entries(text)) assert.equal(readFileSync(join(back(2), p), 'utf8'), s);
  tidyCache(new Set([sha]), cache); assert.ok(fromCache(sha, back(3), cache), 'what was used stays');
  // a file that is not what it should be, or is gone, makes it build again
  rmSync(join(cache, 'files', hash('b'))); writeFileSync(join(cache, 'files', hash('b')), 'x'); assert.ok(!fromCache(sha, back(4), cache) && !existsSync(back(4)));
  rmSync(join(cache, 'files', hash('b'))); assert.ok(!fromCache(sha, back(5), cache));
  tidyCache(new Set(), cache); assert.equal(readdirSync(join(cache, 'files')).length + readdirSync(join(cache, 'builds')).length, 0, 'and what was not used goes');
}
