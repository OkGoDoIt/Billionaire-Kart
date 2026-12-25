#!/usr/bin/env node
/* The versions of the game that store builds carry, kept beside the site so that everyone can race with them
   (docs/native/offline-updates.md, "The list and the deploy"). A deploy runs this on the site it has just built:

     node tools/keep-versions.mjs <site folder> [<git ref> …] [--live-server]

   It takes the list of store builds (tools/store-list.mjs: the branch store-builds, and apps/store-versions.json at each ref
   named, by default HEAD, and on origin/main), builds every commit that counts with that commit's own lockfile and builder,
   and puts the files that an app of that version runs into <site folder>/v/<race version>/. A file that the site, or another
   kept version, has already is a hard link.
   With --live-server the site will change without the service. Compare clients to the running server instead.

   A build that does not come out with the race version the list names would be of no use to the store build, so it stops the
   deploy, and so does a list that cannot be read. Snaps are not on the list: every deploy releases one, and
   tools/snap-versions.mjs finds the ones that people have. One that cannot be kept is a warning, because its next version
   comes out of this very deploy. Other uses:

     node tools/keep-versions.mjs --add <store> <app version> [<commit>]     puts a store build on the list, on GitHub: do this
                                                                             before it goes to the store. The next deploy keeps it
     node tools/keep-versions.mjs --check                                    builds everything on the list, and keeps nothing

   A build comes out the same every time, and each takes 9 to 17 seconds. With BK_KEPT_CACHE=<folder> the finished ones stay
   there, every file once and by its content, so that a deploy builds only what is new (#711).

   Each app in a store has a name of its own on the list, also when two have the same version: appstore (iPhone and iPad),
   macappstore, googleplay, steam. Store builds cannot move, so compare their race rules when keeping their exact files. */
import { execFileSync } from 'node:child_process';
import { existsSync, linkSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { raceFingerprint } from '../src/core/version.js';
import { snapVersions, warn } from './snap-versions.mjs';
import { registered, counting, add } from './store-list.mjs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex');

// The client fingerprint still identifies the exact files it ran. Only matchmaking
// treats these reviewed revisions as equivalent. Each row is independent, even for
// the same path. A new edit gets its own rules until reviewed. Never trust a client-supplied group.
const equivalent = [
  ['src/game/session.js', '746dc095bedf', 'de7ec45d0199'], // reconnect touch controls
  ['src/game/session.js', 'd3f0f8cef7ac', '1a63f1b2a104'], // use the local touch seat on a TV
  ['src/ui/online.js', '6a8ad13179d7', '60ada40066b5'],    // share a paused local lineup
  ['src/models/build.js', '5d1d89bceb8a', '49e646f80518'], // copy identical mesh buffers
  ['src/tracks/datacenter-dash.js', '227674e21af8', 'd436abb0bfa0'], // move delivery bay scenery behind the barrier
  // #667 adjusts scenery meshes only. Keep the 2504 and 2553 race rules for these exact revisions.
  ['src/models/props-apple-park.js', '5896f83cfb47', '763b526f07c9'],
  ['src/models/props-bliss-hills.js', '9b25ec66883b', '9a30d50c1344'],
  ['src/models/props-burning-circuit.js', '090d86b9b3c2', '25d010e191a1'],
  ['src/models/props-capitol-hill.js', '745ffdc06ebf', '31559276847c'],
  ['src/models/props-crypto-cove.js', '08f1eaa3ff6f', '29823a01e960'],
  ['src/models/props-davos.js', '9405785a74ec', '700319da1feb'],
  ['src/models/props-international-waters.js', 'd25ce972e6e9', '1632b32cbfcb'],
  ['src/models/props-mars-colony.js', 'd8ab2d1ed565', '25e82653a39c'],
  ['src/models/props-singularity-speedway.js', 'e3886909496b', '017c00674184'],
  ['src/models/props-wework-memorial.js', '3e235e9687b1', 'b1f5c765f52f'],
  ['src/models/props.js', 'f49f99072120', 'f0d7d7ad7f43'],
];

export function raceRules(built, race) {
  const path = join(built, 'src/core/race-files.js');
  if (!existsSync(path)) return race;
  const source = readFileSync(path, 'utf8').match(/^export default (\{[\s\S]+\});\s*$/);
  if (!source) return race;   // older builders: exact match only
  const files = JSON.parse(source[1]);
  if (raceFingerprint(files) !== race) throw new Error('Race files disagree with ' + race);
  for (const [name, canonical, revision] of equivalent) {
    if (files[name] === revision) files[name] = canonical;
  }
  return raceFingerprint(files);
}

/** A store build speaks the protocol of its day for as long as it is on the list: throws when the server of this tree would refuse it. */
export function speaks(entry, app, server, conn) {
  const its = +/const ONLINE_PROTO = (\d+)/.exec(app)?.[1];
  const min = server.minProtocol ?? +/const int MinProto = (\d+)/.exec(server)?.[1];
  const max = server.protocol ?? +/const int Proto = (\d+)/.exec(server)?.[1];
  const wire = +/const PROTO = (\d+)/.exec(conn)?.[1];
  if (wire !== its) throw new Error(`${entry.store} ${entry.version} probes protocol ${its} but connects with ${wire}`);
  if (!(its >= min && its <= max)) throw new Error(`${entry.store} ${entry.version} speaks protocol ${its || '(not found)'}, and this server accepts ${min || '?'} to ${max || '?'}: nobody with that app could play online`);
}

/** Puts a built copy of the game into `site` as the version it is: every file its bundle.json names, and nothing that only
    the website has. Returns { race, rules, files, linked, bytes }: how many files, how many of them cost nothing, and what the rest weigh. */
export function keep(site, built) {
  const bundle = JSON.parse(readFileSync(join(built, 'bundle.json'), 'utf8')), race = readFileSync(join(built, 'race.txt'), 'utf8').trim();
  if (!/^[0-9a-f]{14}$/.test(race) || bundle.race !== race) throw new Error(`${built} does not say which race version it is`);
  const to = join(site, 'v', race);
  rmSync(to, { recursive: true, force: true });
  // what is there already, by content: the site's own files, and the versions kept before this one
  const have = new Map(), known = (folder, files) => { for (const [path, [hash]] of Object.entries(files)) if (!have.has(hash)) have.set(hash, join(folder, path)); };
  const others = existsSync(join(site, 'v')) ? readdirSync(join(site, 'v')).map(v => join(site, 'v', v)) : [];
  for (const folder of [site, ...others]) if (existsSync(join(folder, 'bundle.json'))) known(folder, JSON.parse(readFileSync(join(folder, 'bundle.json'), 'utf8')).files);
  let linked = 0, bytes = 0;
  for (const [path, [hash, size]] of Object.entries(bundle.files)) {
    const dest = join(to, path), same = have.get(hash);
    mkdirSync(dirname(dest), { recursive: true });
    if (same && sha256(same) === hash) { try { linkSync(same, dest); linked++; continue; } catch { /* another disk: a copy does as well */ } }
    copyFileSync(join(built, path), dest); bytes += size;
    if (sha256(dest) !== hash) throw new Error(`${path} is not what ${built}/bundle.json says`);
  }
  // Server metadata only. Never edit an archived game, its manifest, or a shared hard link.
  const rules = raceRules(built, race);
  writeFileSync(join(to, 'rules.txt'), rules + '\n');
  // race.txt last: a folder without it counts for nothing
  for (const f of ['bundle.json', 'race.txt']) copyFileSync(join(built, f), join(to, f));
  return { race, rules, files: Object.keys(bundle.files).length, linked, bytes };
}

function ensureCommit(commit) {
  try { git('cat-file', '-e', `${commit}^{commit}`); } catch {
    // CI has the newest commit only. Keep developers' history complete for Apple build numbers.
    const depth = git('rev-parse', '--is-shallow-repository') === 'true' ? ['--depth=1'] : [];
    git('fetch', '-q', ...depth, 'origin', commit);
  }
}
// The health probe lives outside the race hash. Check every app before sharing a copy.
export function checkProtocols(entries, server, website) {
  const clients = [...entries, { store: 'website', version: website.slice(0, 8), commit: website }];
  for (const e of new Map(clients.map(e => [e.commit, e])).values()) {
    ensureCommit(e.commit);
    speaks(e, git('show', `${e.commit}:src/game/app.js`), server, git('show', `${e.commit}:src/net/conn.js`));
  }
}

// Unlike drivers in a room, phones and screens do not change versions to match each other.
export async function checkControllers(entries, ref) {
  // Load the codec with its own steering codes, even when those differ between releases.
  const wire = async commit => {
    const dir = mkdtempSync(join(tmpdir(), 'bk-wire-'));
    try {
      git('archive', '--format=tar', '-o', join(dir, 'wire.tar'), commit, 'package.json', 'src/pad', 'src/core');
      execFileSync('tar', ['-xf', 'wire.tar'], { cwd: dir });
      return await import(pathToFileURL(join(dir, 'src/pad/wire.js')));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const site = await wire(ref);
  let count = 0;
  for (const e of entries) {
    ensureCommit(e.commit);
    const app = await wire(e.commit);
    for (const [send, receive] of [[app, site], [site, app]]) {
      const phone = new send.Sender(2), screen = new receive.Receiver();
      for (const button of app.PRESSES.filter(Boolean)) {
        phone.press(button, 100);
        const frame = phone.frame({ throttle: 1, steer: -1, handling: 'grip', flags: send.FLAG.drift | (send.FLAG.gasLeft || 0) }, 150);
        const got = screen.take(frame.bytes);
        const label = `${e.store} ${e.version} controller ${button}`;
        assert.deepEqual(got?.presses, [button], label);
        assert.ok(got.steer === -1 && got.throttle === 1 && (got.flags & receive.FLAG.drift), label);
        assert.equal(screen.take(frame.bytes), null, label + ' duplicate');
        frame.did(); count++;
      }
    }
  }
  console.log(`keep-versions: checked ${count} controller frames in both directions`);
}

const CACHE = process.env.BK_KEPT_CACHE && resolve(process.env.BK_KEPT_CACHE), used = new Set();
/** A build from the cache as if it had just been made, or false: also when anything in it is missing or not what it should be. */
export function fromCache(commit, out, cache = CACHE) {
  const at = join(cache, 'builds', commit);
  try {
    const { files, sha } = JSON.parse(readFileSync(join(at, 'bundle.json'), 'utf8'));
    if (sha !== commit) return false;
    for (const [path, [hash]] of Object.entries(files)) {
      const from = join(cache, 'files', hash), dest = join(out, path);
      if (!/^[0-9a-f]{64}$/.test(hash) || !dest.startsWith(out + sep) || sha256(from) !== hash) throw new Error(path);
      mkdirSync(dirname(dest), { recursive: true });
      try { linkSync(from, dest); } catch { copyFileSync(from, dest); }
    }
    for (const f of ['bundle.json', 'race.txt']) copyFileSync(join(at, f), join(out, f));
    return true;
  } catch { rmSync(out, { recursive: true, force: true }); return false; }
}
export function toCache(commit, out, cache = CACHE) {
  const at = join(cache, 'builds', commit);
  mkdirSync(at, { recursive: true }); mkdirSync(join(cache, 'files'), { recursive: true });
  for (const [path, [hash]] of Object.entries(JSON.parse(readFileSync(join(out, 'bundle.json'), 'utf8')).files)) copyFileSync(join(out, path), join(cache, 'files', hash));
  for (const f of ['race.txt', 'bundle.json']) copyFileSync(join(out, f), join(at, f));   // the list last: without it there is no build
}
/** Only what this deploy used stays. */
export function tidyCache(commits, cache = CACHE) {
  const keep = new Set();
  for (const c of existsSync(join(cache, 'builds')) ? readdirSync(join(cache, 'builds')) : []) {
    const list = join(cache, 'builds', c, 'bundle.json');
    if (commits.has(c) && existsSync(list)) for (const [hash] of Object.values(JSON.parse(readFileSync(list, 'utf8')).files)) keep.add(hash);
    else rmSync(join(cache, 'builds', c), { recursive: true, force: true });
  }
  for (const f of existsSync(join(cache, 'files')) ? readdirSync(join(cache, 'files')) : []) if (!keep.has(f)) rmSync(join(cache, 'files', f));
}

/** Build the archived commit with its own tools and lockfile. */
export function build(commit, scratch, edition = false) {
  if (CACHE && !edition) {
    used.add(commit);
    const out = join(scratch, commit, 'site');
    if (fromCache(commit, out)) return out;
    toCache(commit, make(commit, scratch));
    return out;
  }
  return make(commit, scratch, edition);
}
function make(commit, scratch, edition = false) {
  ensureCommit(commit);
  const tree = join(scratch, commit, 'tree'), out = join(scratch, commit, 'site');
  mkdirSync(tree, { recursive: true });
  // Recreate the published files even when Git would check out CRLF locally.
  git('-c', 'core.autocrlf=input', 'archive', '--format=tar', '-o', join(scratch, commit, 'tree.tar'), commit);
  execFileSync('tar', ['-xf', '../tree.tar', '--exclude', 'screenshots', '--exclude', 'docs'], { cwd: tree });
  execFileSync('npm', ['ci', '--ignore-scripts', '--silent', '--no-audit', '--no-fund'], { cwd: tree, stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' });
  execFileSync(process.execPath, ['tools/build-site.mjs', out, '--commit', commit, '--time', git('show', '-s', '--format=%ct', commit), ...(edition ? ['--edition', 'store'] : [])], { cwd: tree, stdio: ['ignore', 'ignore', 'inherit'] });
  return out;
}

async function main(args) {
  const scratch = mkdtempSync(join(tmpdir(), 'bk-keep-'));
  try {
    if (args[0] === '--add') {
      const [, store, version, ref = 'HEAD'] = args;
      if (!store || !version) throw new Error('usage: node tools/keep-versions.mjs --add <store> <app version> [<commit>]');
      const commit = git('rev-parse', '--verify', `${ref}^{commit}`);
      // the line is on GitHub at once, and every deploy from then on has to build this commit
      if (!git('branch', '-r', '--contains', commit) && !git('tag', '--contains', commit)) throw new Error(`${commit.slice(0, 7)} is on no remote branch and under no tag yet. Push it first, or no deploy could build it.`);
      const list = counting(registered()), built = build(commit, scratch), race = readFileSync(join(built, 'race.txt'), 'utf8').trim();
      // Include the previous build of this store as well as the other platforms.
      const rules = raceRules(built, race), checked = new Map([[race, rules]]);
      for (const e of new Map(list.map(e => [e.store, e])).values()) {
        if (!checked.has(e.race)) checked.set(e.race, raceRules(build(e.commit, scratch), e.race));
        if (checked.get(e.race) !== rules)
          console.warn(`keep-versions: different race rules from ${e.store} ${e.version}. Review the race-files.js differences before release.`);
      }
      add({ store, version, commit, race });
      console.log(`keep-versions: ${store} ${version} is ${commit.slice(0, 7)}, race version ${race}. It is on the list, and every deploy from now on keeps it.`);
      return;
    }
    const live = args.at(-1) === '--live-server';
    if (live) args.pop();
    const check = args[0] === '--check', site = check ? null : args[0] && resolve(args[0]);
    if (!check && !(site && existsSync(join(site, 'index.html')))) throw new Error('usage: node tools/keep-versions.mjs <site folder> [<git ref> …]');
    // the list is about the apps in people's hands, not about the commit being deployed: an older commit, deployed to take
    // a bad one back, must not forget the apps released since. One build does for every entry with the same race version.
    const refs = check || args.length < 2 ? ['HEAD'] : args.slice(1);
    const entries = counting(registered(refs));
    let server;
    if (live) {
      const res = await fetch('https://billionaire-kart.okgodoit.com/healthz', { cache: 'no-store', signal: AbortSignal.timeout(12000) });
      server = res.ok && await res.json();
      if (!server?.ok) throw new Error('Cannot confirm the running server is healthy');
    } else server = git('show', refs[0] + ':server/src/BillionaireKart.Server/Rooms/Model.cs');
    const head = git('rev-parse', refs[0]);
    checkProtocols(entries, server, head);
    if (entries.length) await checkControllers(entries, refs[0]);
    const named = e => `${e.store} ${e.version} (${e.commit.slice(0, 7)})`, have = new Set();
    const take = e => {
      const t0 = Date.now(), built = build(e.commit, scratch), race = readFileSync(join(built, 'race.txt'), 'utf8').trim(), name = named(e);
      if (e.race && race !== e.race) throw new Error(`${name} now builds as race version ${race}, but the app in the store has ${e.race}: nobody could race with it`);
      const done = site && !have.has(race) && keep(site, built);
      const rules = done?.rules ?? raceRules(built, race);
      have.add(race);
      // Each archive includes every screenshot and language pack. Only the files in site/v are needed now.
      rmSync(join(scratch, e.commit), { recursive: true, force: true });
      console.log(`keep-versions: ${name}, race version ${race}, rules ${rules}${done ? `, at /v/${race}/: ${done.files} files, ${done.linked} of them shared, ${(done.bytes / 1048576).toFixed(1)} MB more` : ''} (${Math.round((Date.now() - t0) / 1000)} s)`);
    };
    for (const e of new Map(entries.map(e => [e.race, e])).values()) take(e);
    // The Snaps last: the list has to hold whatever happens here.
    const own = site && existsSync(join(site, 'race.txt')) ? readFileSync(join(site, 'race.txt'), 'utf8').trim() : undefined;
    if (own) have.add(own);
    for (const e of site ? await snapVersions(entries, own) : []) {
      try {
        checkProtocols([e], server, head);
        await checkControllers([e], refs[0]);
        take(e);
      } catch (why) {
        // Half a copy, which has no race.txt yet, would fail the check of the live site.
        for (const v of existsSync(join(site, 'v')) ? readdirSync(join(site, 'v')) : []) if (!existsSync(join(site, 'v', v, 'race.txt'))) rmSync(join(site, 'v', v), { recursive: true, force: true });
        warn(`${named(e)} is not kept, so its players cannot race online until their next update: ${why.message}`);
      }
    }
    if (CACHE && site) tidyCache(used);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(process.argv.slice(2)); } catch (e) { console.error('keep-versions: ' + (e.stderr ? `${e.message}\n${e.stderr}` : e.message)); process.exit(1); }
}
