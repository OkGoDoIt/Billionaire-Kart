#!/usr/bin/env node
/* The builds of the game that are in stores: which app has which commit and which race version. Every tool that must not
   forget one reads it here (docs/native/offline-updates.md, "The list and the deploy").

     node tools/store-list.mjs     the lines a deploy goes by today

   A new line goes to a branch of its own, store-builds, with nothing but store-versions.json in it: a commit to main for each
   build would start another deploy. The file on main, apps/store-versions.json, is what came before, and is read as well.

     { "store", "version", "commit", "race", "at", "sale" }

   `at` is when the line was made and `sale` when Apple put that version on sale, both in seconds. A TestFlight line counts for
   14 days, and the newest one for as long as it is the newest. A store's line counts until a newer version of that store has
   been on sale for half a year. */
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Whether the branch has been made. While it has not, a missing one is an empty list. Set this to true with the first line on
    it: from then on a branch that is gone stops a deploy, which must never forget a build that somebody has. */
export const STORE_BRANCH_EXISTS = false;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), LIST = 'apps/store-versions.json', BRANCH = 'store-builds', FILE = 'store-versions.json';
const DAY = 86400, UNDATED = Date.parse('2026-12-22T00:00:00Z') / 1000;   // the lines on main have no time, and this is the last one's
const git = (cwd, args, input) => execFileSync('git', args, { cwd, input, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
const now = () => Math.floor(Date.now() / 1000);

/** The entries of one list, checked. */
export function readList(text, from = LIST) {
  const list = JSON.parse(text), time = t => t === undefined || Number.isSafeInteger(t) && t > 0;
  if (!Array.isArray(list)) throw new Error(`${from} is not a list`);
  for (const e of list) {
    if (!/^[a-z]+$/.test(e?.store || '') || !/^[\w.-]+$/.test(e.version || '') || !/^[0-9a-f]{40}$/.test(e.commit || '') || !/^[0-9a-f]{14}$/.test(e.race || '') || !time(e.at) || !time(e.sale) || e.store === 'testflight' && !/-\d+$/.test(e.version))
      throw new Error(`${from}: each entry needs "store", "version", "commit" (40 digits), and "race" (14 digits), a TestFlight version ends in its build number, and this one does not fit: ${JSON.stringify(e)}`);
  }
  return list;
}

/** Is version `a` higher than `b`? "1.0" and "1.0.0" are the same. */
export function above(a, b) {
  const [x, y] = [a, b].map(v => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
/** The number of a TestFlight line's build: 3140 of "1.0.0-3140". */
export const buildNumber = e => +e.version.split('-').at(-1);

const same = (a, b) => a.store === b.store && a.version === b.version && a.commit === b.commit;
/** One list out of several, in their order. A later line about the same build adds to the earlier one. */
function merge(...lists) {
  const all = [];
  for (const e of lists.flat()) { const had = all.find(o => same(o, e)); if (had) Object.assign(had, e); else all.push({ ...e }); }
  return all;
}

/** The lines that a deploy goes by. */
export function counting(list, time = now()) {
  const newest = Math.max(...list.filter(e => e.store === 'testflight').map(buildNumber));
  return list.filter(e => e.store === 'testflight' ? buildNumber(e) === newest || time - (e.at ?? UNDATED) < 14 * DAY
    : !list.some(o => o.store === e.store && o.sale && above(o.version, e.version) && time - o.sale > 182 * DAY));
}

const listAt = (cwd, ref) => { try { return readList(git(cwd, ['show', `${ref}:${LIST}`]), `${LIST} at ${ref}`); } catch (e) { if (/does not exist|exists on disk|invalid object|unknown revision|bad revision/.test(String(e.stderr || ''))) return []; throw e; } };

/** The branch as GitHub has it now: its tip and its lines. Throws when nobody can tell. */
function branch({ cwd = ROOT, exists = STORE_BRANCH_EXISTS, wait = 5000 } = {}) {
  for (let left = 2; ; left--) {
    try {
      // no answer is an error, and no such branch is an empty answer
      const tip = git(cwd, ['ls-remote', 'origin', `refs/heads/${BRANCH}`]).split('\t')[0];
      if (!tip) break;
      try { git(cwd, ['cat-file', '-e', `${tip}^{commit}`]); }
      catch { git(cwd, ['fetch', '-q', '--no-tags', ...(git(cwd, ['rev-parse', '--is-shallow-repository']) === 'true' ? ['--depth=1'] : []), 'origin', `refs/heads/${BRANCH}`]); }
      return { tip, list: readList(git(cwd, ['show', `${tip}:${FILE}`]), `${FILE} on ${BRANCH}`) };
    } catch (e) {
      if (!left) throw new Error(`cannot read the branch ${BRANCH}, which has the builds that are in the stores: ${String(e.stderr || e.message).trim()}`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
  if (exists) throw new Error(`the branch ${BRANCH} is gone, and with it the builds that are in the stores. Push it again from the last deploy's checkout, or from any clone that has it.`);
  return { list: [] };
}

/** Every line there is: at these refs, on main, and on the branch. */
export const registered = (refs = ['HEAD'], options = {}) => merge(...[...refs, 'origin/main'].map(ref => listAt(options.cwd ?? ROOT, ref)), branch(options).list);

/** Puts a line on the branch, or adds to the one there. What another machine put there in the meantime stays. */
export function add(entry, options = {}) {
  const { cwd = ROOT } = options;
  for (let left = 3; ; left--) {
    const { tip, list } = branch(options), next = merge(list, [entry]), line = next.find(e => same(e, entry));
    line.at ??= now();
    readList(JSON.stringify([line]));
    if (JSON.stringify(next) === JSON.stringify(list)) return line;
    const blob = git(cwd, ['hash-object', '-w', '--stdin'], `[\n${next.map(e => '  ' + JSON.stringify(e)).join(',\n')}\n]\n`), tree = git(cwd, ['mktree'], `100644 blob ${blob}\t${FILE}\n`);
    const commit = git(cwd, ['commit-tree', tree, ...(tip ? ['-p', tip] : []), '-m', `Keep ${line.store} ${line.version} online (#439)`]);
    // never forced: GitHub refuses it when somebody else was first, and then it is made again on top of theirs
    try {
      git(cwd, ['push', '-q', '--no-verify', 'origin', `${commit}:refs/heads/${BRANCH}`]);
      if (!STORE_BRANCH_EXISTS) console.warn(`store-list: ${BRANCH} is on GitHub now. Set STORE_BRANCH_EXISTS in tools/store-list.mjs to true.`);
      return line;
    } catch (e) { if (!left) throw new Error(`cannot write to the branch ${BRANCH}: ${String(e.stderr || e.message).trim()}`); }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) for (const e of counting(registered())) console.log(JSON.stringify(e));
