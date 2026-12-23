#!/usr/bin/env node
/* Live updates for the App Store's app: corrected lines, pictures, and sounds, and small fixes to its scripts, for the very
   copy of the game that a version on sale came with (docs/native/live-updates.md). It runs on the Mac that has the key. The
   store job calls publishLive() after each deploy. By hand:

     node tools/live.mjs --look [<version's commit> …]   what would go live now, and why. Changes nothing
     node tools/live.mjs --status                        what is live for each version of the app
     node tools/live.mjs --withdraw <version's commit>   everybody with that version goes back to the copy they installed
     node tools/live.mjs --again <version's commit>      ends a withdrawal, and publishes what fits that version today
     node tools/live.mjs --make-key                      once: a new key in this Mac's keychain. Prints the public half

   The address is /live/store/<version's commit>.json. Its first line is the signature of everything after it:
     {"v":1,"build","edition":"store","race","sha","from":"<commit it was made from>","at":<seconds>,"files":{"<path>":["<sha256>",<bytes>]}}
   `files` names what differs from the installed copy, each at /live/store/f/<sha256>. None: everybody goes back to that copy. */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { chmodSync, constants, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hash, namesIn, needsLook, rewordings, texts, wordCheck } from './edition-words.mjs';
import { MAX_LIST_BYTES, MAX_SCRIPTS, allowed, isMedia, isScript, refuses } from './live-limit.mjs';
import { validEntry } from '../src/i18n/index.js';
import { buildSync } from 'esbuild';
import { parse } from 'acorn';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const digest = (data, kind = 'sha256') => createHash(kind).update(data).digest('hex');
const run = (cmd, args, options) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'], ...options });
/** Why something failed, in one line: what a command said last, or the error that ended it. */
const said = e => { const lines = String(e.stderr || e.stdout || e.message).trim().split('\n'); return (lines.findLast(l => /^\w*Error\b.*: /.test(l)) ?? lines.at(-1)).slice(0, 300); };

/* ---------- the signed list ---------- */
export const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
/** `list` without its name, as the text that goes up. */
export function signed(list, key) {
  const { files, ...rest } = list, all = { ...rest, files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) };
  const { v, build, edition, race, ...more } = all, text = JSON.stringify({ v, build, edition, race, sha: digest(JSON.stringify(all), 'sha1'), ...more });
  return sign('sha256', Buffer.from(text), key).toString('base64') + '\n' + text;
}
/** The list in such a text, or null when it is not one of ours. */
export function opened(text, key) {
  const end = text?.indexOf('\n');
  if (!(end > 0) || !verify('sha256', Buffer.from(text.slice(end + 1)), key, Buffer.from(text.slice(0, end), 'base64'))) return null;
  return JSON.parse(text.slice(end + 1));
}

const KEY = 'Billionaire Kart live updates';
const keychain = () => { try { return createPrivateKey({ key: Buffer.from(run('security', ['find-generic-password', '-s', KEY, '-w']).trim(), 'base64'), format: 'der', type: 'pkcs8' }); } catch { throw new Error('there is no key in this Mac’s keychain (tools/live.mjs --make-key)'); } };
function makeKey() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  if (spawnSync('security', ['find-generic-password', '-s', KEY], { stdio: 'ignore' }).status === 0) throw new Error('this Mac has a key already, and the apps out there know only that one');
  // from its standard input: an argument would show in the list of processes
  run('security', ['-i'], { input: `add-generic-password -s "${KEY}" -a live -w "${privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64')}"\n`, stdio: ['pipe', 'pipe', 'pipe'] });
  if (!createPublicKey(keychain()).equals(publicKey)) throw new Error('the keychain did not keep the key');
  console.log(publicKey.export({ format: 'pem', type: 'spki' }).trim());
}

/* ---------- the server ---------- */
const SITE = 'https://billionaire-kart.okgodoit.com', HOST = 'root@178.128.11.103', FOLDER = '/srv/billionaire-kart/live';
const SSH = ['-oBatchMode=yes', '-oStrictHostKeyChecking=yes', '-oConnectTimeout=20', '-oServerAliveInterval=20'];
/** The same way in as the Mac download has (ops/mac/publish.mjs). The tests put a folder in its place. */
export const host = {
  /** A file as a player gets it, or null when there is none. */
  async get(path) {
    const res = await fetch(`${SITE}/${path}?live=${Date.now()}`, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(60000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`/${path} answered ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  },
  /** The files of a folder, each named by its hash. rsync gives a file its name only when it is whole. */
  send(folder) { run('rsync', ['-rt', '-e', 'ssh ' + SSH.join(' '), folder + '/', `${HOST}:${FOLDER}/store/f/`]); },
  /** Put `text` in place of `before` (null: nothing), in one step, unless another list went up meanwhile. */
  swap(build, text, before) {
    run('ssh', [...SSH, HOST, 'bash', '-se', '--', FOLDER, build, before === null ? 'none' : digest(before)], { stdio: ['pipe', 'pipe', 'pipe'], input: `set -euo pipefail
cd "$1"
exec 9>.lock
flock 9
now=none
if test -e "store/$2.json"; then now=$(sha256sum < "store/$2.json" | cut -c1-64); fi
test "$now" = "$3" || { echo "another list went up meanwhile" >&2; exit 1; }
base64 -d > ".$2.next" <<'LIST'
${Buffer.from(text).toString('base64')}
LIST
chmod 644 ".$2.next"
mv -fT ".$2.next" "store/$2.json"
` });
  },
};
const listOf = build => `live/store/${build}.json`;
const read = async (server, build) => (await server.get(listOf(build)))?.toString('utf8') ?? null;

/* ---------- words, pictures, and sounds ---------- */
/** What today's game says differently from an installed one: { lines: { <language>: { <line that copy knows>: <line> } }, left }.
    `then` and `now` are { <language>: pack }, and `list` is reworded.json. The English line is the key of every translation, so
    today's translation of a line that the old copy has is always right there. A new wording in English may tell of new rules,
    so it goes only where somebody named it. `names` is namesIn(): one that the line did not have before stops it. */
export function corrections(then, now, list, check, names = {}) {
  const has = packs => { const all = new Set(Object.values(packs).flatMap(Object.keys)); return line => all.has(line); };
  const { lines: reworded, wrong } = rewordings(list, has(now)), knows = has(then), lines = {}, left = wrong.map(why => ({ what: 'reworded.json', why }));
  const take = (tag, line, to) => {
    const forms = typeof to === 'string' ? [to] : Object.values(to ?? {});
    if (!validEntry(line, to) || forms.some(s => /<[a-z/!]/i.test(s))) return left.push({ what: `${tag}: ${line}`, why: 'not a line that the app would show' });
    for (const s of forms) { const { word, emoji } = check.text(`i18n/packs/${tag}.json`, s); if (word || emoji) return left.push({ what: `${tag}: ${line}`, why: word || emoji }); }
    const has = (l, name) => JSON.stringify(l).toLowerCase().includes(name.toLowerCase()), name = names[tag]?.find(n => has(to, n) && !has(then[tag][line], n));
    if (name) return left.push({ what: `${tag}: ${line}`, why: `it may name somebody or something that this edition must not: ${name}` });
    (lines[tag] ??= {})[line] = to;
  };
  for (const line of Object.keys(reworded).filter(knows)) take('en', line, reworded[line]);
  for (const tag of Object.keys(then)) for (const line of Object.keys(then[tag])) {
    const to = now[tag]?.[reworded[line] ?? line];
    if (to !== undefined && JSON.stringify(to) !== JSON.stringify(then[tag][line])) take(tag, line, to);
  }
  return { lines, left };
}

/** The kind and the size of a picture, such as "webp 512x256", from its first bytes; null for anything else. */
export function picture(b) {
  if (b.toString('latin1', 1, 4) === 'PNG') return `png ${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const form = b.toString('latin1', 12, 16);
    if (form === 'VP8X') return `webp ${b.readUIntLE(24, 3) + 1}x${b.readUIntLE(27, 3) + 1}`;
    if (form === 'VP8 ') return `webp ${b.readUInt16LE(26) & 0x3fff}x${b.readUInt16LE(28) & 0x3fff}`;
    if (form === 'VP8L') return `webp ${(b.readUInt32LE(21) & 0x3fff) + 1}x${(b.readUInt32LE(21) >>> 14 & 0x3fff) + 1}`;
  }
  if (b.readUInt16BE(0) === 0xffd8) for (let i = 2; i + 9 < b.length; i += 2 + b.readUInt16BE(i + 2)) {
    if (b[i] !== 0xff) break;
    if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1])) return `jpeg ${b.readUInt16BE(i + 7)}x${b.readUInt16BE(i + 5)}`;
  }
  return null;
}

/** What an installed copy shows of a built one, language by language. */
const packs = (dir, files) => Object.fromEntries(Object.keys(files).flatMap(p => { const m = /^i18n\/packs\/([\w-]+)\.json$/.exec(p); return m ? [[m[1], json(join(dir, p))]] : []; }));

/* ---------- small fixes ---------- */
/** What the app's copy of the game is made of, as far as a fix may change it. Its translations come with the corrected lines. */
const GAME = ['src', 'styles', 'assets', 'pad', 'vendor', 'index.html', 'offline-shell.js', 'manifest.webmanifest', 'editions/store/edition.json', 'editions/store/files'];
const FIX = /^Live: *(\S.*)$/m;
const some = files => files.slice(0, 3).join(', ') + (files.length > 3 ? `, and ${files.length - 3} more` : '');

/** The commits after `build`, up to `live`, that say "Live: <what was broken>", oldest first: [{ commit, what }]. On the merge
    of a pull request it stands for the whole of it. One that was taken back since, or has a part that was, is not among them. */
export function marked(git, build, live) {
  const log = git('log', '--topo-order', '--format=%H%x00%P%x00%B%x1e', `${build}..${live}`).split('\x1e').map(c => c.trim().split('\0')).filter(c => c[0])
    .map(([commit, parents, text]) => ({ commit, first: parents.split(' ')[0], merge: parents.includes(' '), text }));
  const inside = c => (c.merge ? git('rev-list', `${c.first}..${c.commit}`).trim().split('\n') : [c.commit]);
  const back = new Set();
  for (const c of log) if (!back.has(c.commit))   // the newest first: a revert that was itself reverted takes nothing back
    for (const [, id] of c.text.matchAll(/^This reverts commit ([0-9a-f]{7,40})/gm)) for (const r of log) if (r.commit.startsWith(id)) for (const i of inside(r)) back.add(i);
  const fixes = log.filter(c => FIX.test(c.text)).map(c => ({ ...c, all: inside(c) })), within = new Set(fixes.flatMap(c => c.all.filter(i => i !== c.commit)));
  return fixes.filter(c => !within.has(c.commit) && !c.all.some(i => back.has(i))).reverse().map(c => ({ commit: c.commit, what: FIX.exec(c.text)[1].trim() }));
}

/** What this version of an app takes, by the setting it was built with (apps/apple/project.yml): "content", "fixes", or null.
    An app has a setting of its own, or the one of everything that goes to the store. */
export function updatesOf(project, platform) {
  const [all, targets = ''] = project.split(/^targets:$/m), own = targets.split(/^(?= {2}\S)/m).find(t => t.startsWith(`  BillionaireKart-${/mac/i.test(platform) ? 'macOS' : 'iOS'}:`)) ?? '';
  const set = text => [...text.matchAll(/^[^#\n]*\bBK_GAME_UPDATES: *"?([A-Z]+)/gm)].at(-1)?.[1];
  return { CONTENT: 'content', FIXES: 'fixes' }[set(own) ?? set(all)] ?? null;
}

/** The names in a script: `free` are used and declared nowhere in it, so they are the browser's own; `reads` are the properties it
    asks something for, and `makes` the ones it gives. */
function names(code) {
  const free = new Set(), reads = new Set(), makes = new Set(), own = new Set(['undefined', 'arguments']);
  const declare = n => { if (n?.type === 'Identifier') own.add(n.name); else if (n) for (const x of n.properties ?? n.elements ?? [n.left ?? n.argument]) declare(x?.type === 'Property' ? x.value : x); };
  const visit = (n, from, as) => {
    if (Array.isArray(n)) return n.forEach(x => visit(x, from, as));
    if (typeof n?.type !== 'string') return;
    if (/^Import.*Specifier$/.test(n.type)) return own.add(n.local.name);
    if (n.type === 'ExportNamedDeclaration' && n.source) return;
    if (n.type === 'VariableDeclarator') declare(n.id);
    if (/Function|^Class/.test(n.type)) { declare(n.id); n.params?.forEach(declare); }
    if (n.type === 'CatchClause') declare(n.param);
    if (n.type === 'AssignmentExpression' && n.left.property && !n.left.computed) makes.add(n.left.property.name);
    if (n.type === 'Identifier' && !['label', 'exported', 'meta'].includes(as)) {
      if (as === 'property' && !from.computed) reads.add(n.name); else if (as === 'key' && !from.computed) makes.add(n.name); else free.add(n.name);
    }
    for (const k in n) visit(n[k], n, k);
  };
  visit(parse(code, { ecmaVersion: 'latest', sourceType: 'module' }));
  return { free: [...free].filter(x => !own.has(x)), reads, makes };
}

/** One version of the app on sale, with its game built again as it was shipped, in `scratch`. */
class Version {
  constructor(git, commit, updates, scratch) {
    Object.assign(this, { git, commit, updates, scratch, tree: join(scratch, commit, 'tree'), dir: join(scratch, commit, 'shipped') });
    this.at = Number(git('show', '-s', '--format=%ct', commit));
    this.unpack(commit);
    this.build(this.dir);
    this.app = json(join(this.dir, 'bundle.json'));
    this.answers = existsSync(join(this.tree, 'tools/race-same.json')) ? json(join(this.tree, 'tools/race-same.json')).same : {};
  }

  /** The files of `commit`, with the packages of its own lockfile. */
  unpack(commit) {
    mkdirSync(this.tree, { recursive: true });
    this.extract(commit, '.', ':(exclude)screenshots');
    run('npm', ['ci', '--ignore-scripts', '--silent', '--no-audit', '--no-fund'], { cwd: this.tree });
  }
  extract(tree, ...paths) {
    const tar = join(this.scratch, 'tree.tar');
    this.git('-c', 'core.autocrlf=input', 'archive', '--format=tar', '-o', tar, tree, '--', ...paths);
    run('tar', ['-xf', tar, '-C', this.tree]);
    rmSync(tar);
  }
  /** Build what is in the tree now as this version: its own builder, its commit, and its time, so that only a changed file differs. */
  build(out) {
    run(process.execPath, [join(ROOT, 'tools/with-slot.mjs'), process.execPath, 'tools/build-site.mjs', out, '--commit', this.commit, '--time', String(this.at), '--edition', 'store', ...(this.updates ? ['--updates', this.updates] : [])], { cwd: this.tree });
    return json(join(out, 'bundle.json'));
  }
  race(dir) { return JSON.parse(readFileSync(join(dir, 'src/core/race-files.js'), 'utf8').match(/\{[\s\S]*\}/)[0]); }

  /** Every line of the tree that a player can read, as its own tools find them; what they write into the tree goes again. */
  sentences() {
    const sources = join(this.tree, 'i18n/sources'), saved = join(this.scratch, 'sources');
    cpSync(sources, saved, { recursive: true });
    try {
      run(process.execPath, ['tools/i18n/game.mjs'], { cwd: this.tree });
      run(process.execPath, ['tools/i18n/scenery.mjs', '--write'], { cwd: this.tree });
      return [...json(join(sources, 'game.json')), ...json(join(sources, 'scenery.json'))];
    } finally { rmSync(sources, { recursive: true, force: true }); renameSync(saved, sources); }
  }
  get known() { return this.lines ??= new Set(['game', 'scenery', 'voice', 'pad'].flatMap(n => { const p = join(this.tree, 'i18n/sources', n + '.json'); return existsSync(p) ? json(p) : []; })); }

  /** What these repaired scripts need and this version does not have, or nothing. A fix can fit word for word and still lean on
      another change: a name that nobody imports there, or a function that came later. The browser check sees only what it comes by. */
  lacks(dir, scripts) {
    const code = (from, p) => readFileSync(join(from, p), 'utf8'), ours = p => p.startsWith('src/') && p.endsWith('.js'), all = Object.keys(this.app.files);
    this.globals ??= new Set([...Object.getOwnPropertyNames(globalThis), ...all.filter(ours).flatMap(p => names(code(this.dir, p)).free)]);
    this.words ??= new Set(all.filter(p => p.endsWith('.js')).flatMap(p => code(this.dir, p).match(/[\w$]+/g) ?? []));
    const read = scripts.filter(ours).map(p => names(code(dir, p))), makes = new Set(read.flatMap(n => [...n.makes]));
    for (const n of read) { const name = n.free.find(x => !this.globals.has(x)) ?? [...n.reads].find(x => !this.words.has(x) && !makes.has(x)); if (name) return name; }
    try { buildSync({ entryPoints: all.filter(ours).map(p => join(dir, p)), bundle: true, packages: 'external', write: false, outdir: dir, format: 'esm', logLevel: 'silent' }); } catch (e) { return e.errors[0].text.replace(/"[^"]*\/(src\/[^"]+)"/g, '$1'); }
  }

  /** The race files that a fix says race as before: the commit changed their answer in tools/race-same.json. */
  answered(commit) {
    const at = ref => { try { return JSON.parse(this.git('show', `${ref}:tools/race-same.json`)).same; } catch { return {}; } }, before = at(commit + '^1'), after = at(commit);
    return new Set(Object.keys(after).filter(p => JSON.stringify(after[p]) !== JSON.stringify(before[p])));
  }

  /** Put these fixes on this version, one after the other. One that does not fit, or breaks a rule, stays out, and the rest
      goes on. `starts` tries each of them in a browser too. Returns { took, left, dir, files }: `files` are the changed scripts. */
  async repair(fixes, media, check, starts) {
    let done = { tree: this.git('rev-parse', this.commit + '^{tree}').trim(), answers: this.answers, dir: this.dir, files: {} };
    const took = [], left = [], dir = join(this.scratch, this.commit, 'repaired');
    for (const fix of fixes) {
      const next = this.fits(fix, done, media, check), why = next.why ?? (starts && !await starts(next) && 'the game does not start with it');
      if (why) left.push({ ...fix, why });
      else if (same(next.files, done.files)) left.push({ ...fix, why: 'it changes nothing in this app' });
      else {
        took.push(fix);
        rmSync(dir, { recursive: true, force: true }); renameSync(next.dir, dir);
        done = { ...next, dir };
      }
    }
    return { ...done, took, left };
  }

  fits(fix, done, media, check) {
    const merge = spawnSync('git', ['-C', this.git.dir, 'merge-tree', '--write-tree', '--name-only', '--no-messages', `--merge-base=${fix.commit}^1`, done.tree, fix.commit], { encoding: 'utf8', maxBuffer: 1 << 26 });
    if (merge.status !== 0 && merge.status !== 1) throw new Error('git merge-tree: ' + merge.stderr);
    // Only what the app has matters: a test, a document, or a page of the website may not fit, and nobody sees it.
    const [tree, ...torn] = merge.stdout.trim().split('\n'), mine = torn.filter(p => Object.hasOwn(this.app.files, p) || p.startsWith('editions/store/') && !p.endsWith('/seen.json') && !p.endsWith('/reworded.json'));
    if (mine.length) return { why: `it does not fit this version (${some(mine)})` };

    for (const p of GAME) rmSync(join(this.tree, p), { recursive: true, force: true });
    this.extract(tree, ...this.git('ls-tree', '--name-only', tree, '--', ...GAME).trim().split('\n'));
    const answers = { ...done.answers }, answer = () => writeFileSync(join(this.tree, 'tools/race-same.json'), JSON.stringify({ same: answers }));
    answer();
    try { const line = this.sentences().find(l => !this.known.has(l)); if (line) return { why: `a new line for players: ${JSON.stringify(line)}` }; } catch (e) { return { why: 'its lines cannot be read: ' + said(e) }; }

    const dir = join(this.scratch, this.commit, 'next'), race = readFileSync(join(this.dir, 'race.txt'), 'utf8');
    try { this.build(dir); } catch (e) { return { why: 'it does not build: ' + said(e) }; }
    if (readFileSync(join(dir, 'race.txt'), 'utf8') !== race) {
      // the commit's own answer, that it races the same, given again for the file as it is on this version
      const was = this.race(this.dir), is = this.race(dir), ours = this.answered(fix.commit), changed = [...new Set([...Object.keys(was), ...Object.keys(is)])].filter(p => was[p] !== is[p]), open = changed.filter(p => !ours.has(p));
      if (open.length) return { why: `it changes the race version (${some(open)}), and the commit does not say that racing is the same` };
      for (const p of changed) answers[p] = [is[p] ?? null, was[p] ?? null];
      answer();
      this.build(dir);
      if (readFileSync(join(dir, 'race.txt'), 'utf8') !== race) return { why: 'it changes the race version' };
    }
    const { files } = json(join(dir, 'bundle.json')), changes = {};
    for (const p of Object.keys(files)) {
      const [sha256] = files[p];
      if (!Object.hasOwn(this.app.files, p)) return { why: `a new file, ${p}` };
      if (sha256 === this.app.files[p][0] || p.startsWith('i18n/packs/')) continue;
      if (isMedia(p) ? media[p]?.[0] !== sha256 : !isScript(p) || !allowed(p, 'fixes')) return { why: `${p} may not change in a live update` };
      if (!isScript(p)) continue;
      for (const t of texts(p, readFileSync(join(dir, p), 'utf8'))) { const { word, emoji } = check.text(p, t); if (word || emoji) return { why: word || emoji }; }
      changes[p] = files[p];
    }
    if (Object.keys(changes).length > MAX_SCRIPTS) return { why: `more than ${MAX_SCRIPTS} files with it` };
    const lack = this.lacks(dir, Object.keys(changes));
    if (lack) return { why: `it needs something that this version does not have: ${lack}` };
    return { tree, answers, dir, files: changes };
  }
}

/* ---------- publishing ---------- */
/** Does this copy start, and race on these tracks, in the browser check that came with its own version? Twice, because a busy Mac
    can be slow once. */
const boots = tree => (dir, tracks) => {
  for (let left = 2; left; left--) {
    const r = spawnSync(process.execPath, ['tools/boot-check.mjs', '--root', dir, '--app', ...(tracks.length ? [tracks.join()] : [])], { cwd: tree, encoding: 'utf8' });
    if (r.status === 0) return true;
    console.error(r.stderr.trim());
  }
  return false;
};
/** A list for a version, signed and up. `app` is its bundle.json, or as much of one as there is, `before` the text that is there
    now, and `copy` a game that has these files. */
async function send({ app, from, at, files, copy, before, key, server }) {
  const text = signed({ v: 1, build: app.sha, edition: app.edition, race: app.race, from, at, files }, key), list = opened(text, createPublicKey(key));
  const why = refuses(list, app) ?? (Buffer.byteLength(text) > MAX_LIST_BYTES ? 'the list is too long' : null);
  if (why) throw new Error(`the app would refuse this: ${why}`);
  // The files first, each read back from the public address, and only then the list that names them.
  const folder = mkdtempSync(join(tmpdir(), 'bk-live-files-'));
  try {
    for (const [path, [sha256]] of Object.entries(files)) { cpSync(join(copy, path), join(folder, sha256)); chmodSync(join(folder, sha256), 0o644); }   // the web server has to read it
    if (Object.keys(files).length) server.send(folder);
  } finally { rmSync(folder, { recursive: true, force: true }); }
  for (const [path, [sha256, size]] of Object.entries(files)) {
    const got = await server.get(`live/store/f/${sha256}`);
    if (got?.length !== size || digest(got) !== sha256) throw new Error(`${path} did not arrive whole`);
  }
  server.swap(app.sha, text, before);
  if (await read(server, app.sha) !== text) throw new Error('the public address does not give the new list');
  return list;
}
const clock = () => Math.floor(Date.now() / 1000);

/** What the folder `state` remembers of each version: `at` is the time of its newest list, `withdrawn` says that it stays withdrawn,
    and the rest is what publishLive() found out. The server is not asked: it could show a list from before. */
function memory(state) {
  const file = join(state, 'live.json'), of = existsSync(file) ? json(file) : {};
  return { of, keep(commit, x) { of[commit] = { ...of[commit], ...x }; mkdirSync(state, { recursive: true }); writeFileSync(file + '.tmp', JSON.stringify(of, null, 1) + '\n'); renameSync(file + '.tmp', file); } };
}

/** Everybody with this version goes back to the copy they installed, until --again. */
export async function withdraw(commit, { state, key = keychain(), server = host }) {
  const before = await read(server, commit), had = opened(before, createPublicKey(key)), { of, keep } = memory(state);
  if (!had) throw new Error('nothing is live for this version');
  const at = Math.max(clock(), had.at + 1, (of[commit]?.at ?? 0) + 1);
  keep(commit, { at, withdrawn: true });
  await send({ app: { ...had, sha: commit, updates: 'content' }, from: commit, at, files: {}, before, key, server });
}

/** Bring each version on sale up to what the live game puts right in it. `onSale` is [{ platform, version, commit }], `clone` a
    clone of the repository, and `state` a folder to remember in. With `look` nothing is signed, sent, or started.
    Returns [{ commit, did, why, fixes, left }]. `did` is "published", "current" (it is live already), "nothing" (there is nothing
    to put right), "withdrawn" (by hand), "skipped" (the version takes no updates), "failed", or, for a look, "would publish".
    `fixes` went with it, and `left` waits for the next version of the app: [{ commit?, what, why }]. */
export async function publishLive({ onSale, clone, state, look = false }, { key, server = host, starts, again = false } = {}) {
  const git = (...a) => run('git', ['-C', clone, ...a]), within = (a, b) => spawnSync('git', ['-C', clone, 'merge-base', '--is-ancestor', a, b], { stdio: 'ignore' }).status === 0;
  git.dir = clone;
  const { of, keep } = memory(state), scratch = mkdtempSync(join(tmpdir(), 'bk-live-'));
  let live, current;

  /** The commit that the website serves. Only one on main: its tools run here, beside the key. */
  const site = async () => {
    const sha = (await server.get('version.txt'))?.toString('utf8').trim() ?? '', ours = () => /^[0-9a-f]{40}$/.test(sha) && within(sha, 'refs/remotes/origin/main');
    if (!ours()) git('fetch', '-q', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main');
    if (!ours()) throw new Error('the website is not on a commit of main');
    return sha;
  };
  /** That game as the store's edition, and what its edition says of words and pictures. */
  const game = () => {
    if (current) return current;
    const v = new Version(git, live, null, scratch), edition = p => join(v.tree, 'editions/store', p), seen = json(edition('seen.json')), words = json(edition('edition.json'));
    return current = { dir: v.dir, files: v.app.files, reworded: existsSync(edition('reworded.json')) ? json(edition('reworded.json')) : {}, check: wordCheck(words), names: namesIn(join(v.tree, 'i18n/locales'), words),
      looked: (p, data) => !needsLook(p) || existsSync(edition('files/' + p)) || seen[p] === hash(data) };
  };

  async function one(commit) {
    git('rev-parse', '--verify', `${commit}^{commit}`);
    const show = path => { try { return git('show', `${commit}:${path}`); } catch { return ''; } }, project = show('apps/apple/project.yml');
    const takes = onSale.filter(v => v.commit === commit).map(v => updatesOf(project, v.platform)).filter(Boolean);
    if (!takes.length) return { did: 'skipped', why: 'this version takes no live updates' };
    const updates = takes.includes('content') ? 'content' : 'fixes';   // the iPhone's and the Mac's app read one list
    const pem = show('apps/apple/Shared/LiveKey.swift').match(/-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----/)?.[0].replace(/^ +/gm, '');
    if (!pem) throw new Error('this version has no key to check a list with');
    const known = createPublicKey(pem);
    const before = await read(server, commit), had = opened(before, known), last = of[commit];
    if (last?.withdrawn && !again) return { did: 'withdrawn', why: `by hand on ${new Date(last.at * 1000).toISOString().slice(0, 10)}` };
    live ??= await site();
    const settled = last?.live === live && last.updates === updates && last.sha === (had?.sha ?? null) && !again && !look;
    if (settled) return last.result.did === 'published' ? { ...last.result, did: 'current' } : last.result;
    if (!look && !createPublicKey(key ??= keychain()).equals(known)) throw new Error('this version knows another key than this Mac has');

    /** What was found out holds until the website changes, or the list. */
    const settle = (result, sha = had?.sha ?? null) => { if (!look) keep(commit, { live, updates, sha, result, withdrawn: false }); return result; };
    const publish = async (app, files, copy, result) => {
      if (same(had?.files ?? {}, files)) return settle({ ...result, did: had ? 'current' : 'nothing' });
      if (look) return { ...result, did: 'would publish' };
      // Never older than a list that somebody may have, nor than the app itself, whatever this Mac's clock says.
      const at = Math.max(clock(), ...[had?.at, last?.at, app.at].map(t => (t ?? 0) + 1));
      keep(commit, { at, withdrawn: false });   // first: after an answer that was lost, the next list must still be a later one
      return settle({ ...result, did: 'published' }, (await send({ app, from: live, at, files, copy, before, key, server })).sha);
    };
    // The website went back to a game from before this version: nothing in it is newer than what people installed.
    if (commit === live || !within(commit, live)) return publish({ ...had, sha: commit, updates }, {}, null, { why: 'the website has nothing newer than this version', fixes: [], left: [] });

    const version = new Version(git, commit, updates, scratch), { app } = version, today = game(), start = starts ?? boots(version.tree), copy = join(scratch, 'copy');
    const { lines, left } = corrections(packs(version.dir, app.files), packs(today.dir, today.files), today.reworded, today.check, today.names), files = {};
    if (Object.keys(lines).length) files['i18n/live.json'] = [digest(JSON.stringify(lines)), Buffer.byteLength(JSON.stringify(lines))];
    for (const p of Object.keys(app.files)) {
      if (!isMedia(p) || !allowed(p, updates) || !today.files[p] || today.files[p][0] === app.files[p][0]) continue;
      const data = readFileSync(join(today.dir, p));
      const why = picture(data) !== picture(readFileSync(join(version.dir, p))) ? 'another size' : !today.looked(p, data) && 'nobody has looked at it for this edition';
      if (why) left.push({ what: p, why }); else files[p] = today.files[p];
    }
    /** Does the installed copy start with the corrections and these scripts on top, as the app will run it? */
    const starting = async fixed => {
      rmSync(copy, { recursive: true, force: true });
      cpSync(version.dir, copy, { recursive: true, mode: constants.COPYFILE_FICLONE });
      for (const p of Object.keys(files)) if (isMedia(p)) cpSync(join(today.dir, p), join(copy, p)); else writeFileSync(join(copy, p), JSON.stringify(lines));
      for (const p of Object.keys(fixed.files)) cpSync(join(fixed.dir, p), join(copy, p));
      const tracks = Object.keys(app.files).flatMap(p => /^src\/tracks\/([a-z0-9][a-z0-9-]*)\.js$/.exec(p)?.[1] ?? []);
      return look || start(copy, tracks.filter(id => Object.keys(fixed.files).some(p => p === `src/tracks/${id}.js` || p.startsWith(`src/models/props-${id}`))));
    };
    const fixes = marked(git, commit, live);
    let done = updates === 'fixes' ? await version.repair(fixes, files, today.check) : { took: [], files: {}, left: fixes.map(f => ({ ...f, why: 'this version takes no scripts' })) };
    const changed = () => ({ ...files, ...done.files });
    if (Object.keys(changed()).length && !(had && same(had.files, changed())) && !await starting(done)) {
      if (!await start(version.dir, [])) throw new Error('not even the installed copy starts in the browser of this Mac');
      if (!await starting({ files: {} })) return settle({ did: 'failed', why: 'the game does not start with the corrected lines, pictures, and sounds' });
      // One of the fixes, then. From the start again, trying the game with each one as it is added.
      done = await version.repair(fixes, files, today.check, starting);
      await starting(done);
    }
    const n = (list, one, many) => `${list.length} ${list.length === 1 ? one : many}`;
    const why = [n(done.took, 'fix', 'fixes'), n(Object.values(lines).flatMap(Object.keys), 'line', 'lines'), n(Object.keys(files).filter(isMedia), 'picture or sound', 'pictures and sounds')].join(', ');
    return publish(app, changed(), copy, { why, fixes: done.took, left: [...done.left, ...left] });
  }

  const results = [];
  try {
    for (const commit of new Set(onSale.map(v => v.commit))) {
      try { results.push({ commit, ...await one(commit) }); } catch (e) { results.push({ commit, did: 'failed', why: said(e) }); }   // tried again next time
      for (const d of ['copy', commit]) if (d !== live) rmSync(join(scratch, d), { recursive: true, force: true });
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
  return results;
}

/* ---------- by hand ---------- */
async function main([what, ...names]) {
  const { registered, counting } = await import('./store-list.mjs');
  const git = (...a) => run('git', ['-C', ROOT, ...a]).trim(), state = join(homedir(), 'Library/Application Support/Billionaire Kart Store Publisher');
  const versions = counting(registered()).filter(e => /^(mac)?appstore$/.test(e.store)), commits = names.map(n => git('rev-parse', '--verify', `${n}^{commit}`));
  const named = commit => { const v = versions.find(e => e.commit === commit); return `${v ? v.version + ' ' : ''}(${commit.slice(0, 8)})`; };
  const tell = r => {
    console.log(`${named(r.commit)}: ${r.did}, ${r.why}`);
    for (const f of r.fixes ?? []) console.log(`  goes along   ${f.commit.slice(0, 8)} ${f.what}`);
    for (const l of r.left ?? []) console.log(`  stays behind ${l.commit ? l.commit.slice(0, 8) + ' ' : ''}${l.what}: ${l.why}`);
    if (r.did === 'failed') process.exitCode = 1;
  };
  const onSale = versions.filter(e => e.sale).map(e => ({ platform: e.store === 'macappstore' ? 'MAC_OS' : 'IOS', version: e.version, commit: e.commit })), sale = commits.length ? commits.map(commit => ({ platform: 'IOS', commit })) : onSale;

  if (what === '--make-key' && !names.length) makeKey();
  else if (what === '--look') {
    if (!sale.length) console.log('No version is on sale. Name the commit of one to look at it.');
    (await publishLive({ onSale: sale, clone: ROOT, state, look: true })).forEach(tell);
  } else if (what === '--status' && !names.length) {
    const { of } = memory(state);
    for (const commit of new Set(versions.map(e => e.commit))) {
      const text = await read(host, commit), list = text && JSON.parse(text.slice(text.indexOf('\n') + 1));
      if (!list) { console.log(`${named(commit)}: nothing is live`); continue; }
      const on = new Date(list.at * 1000).toLocaleString('en-US'), files = Object.keys(list.files), { fixes = [], left = [] } = of[commit]?.sha === list.sha ? of[commit].result : {};
      tell({ commit, did: of[commit]?.withdrawn ? 'withdrawn' : `${files.length} files live`, why: `since ${on}`, fixes, left });
    }
  } else if (what === '--withdraw' && commits.length === 1) { await withdraw(commits[0], { state }); console.log(`${named(commits[0])}: withdrawn. An app that hears of it starts from its own copy again.`); }
  else if (what === '--again' && commits.length === 1) {
    const those = onSale.filter(v => v.commit === commits[0]);
    if (!those.length) throw new Error('this version is not on sale');
    (await publishLive({ onSale: those, clone: ROOT, state }, { again: true })).forEach(tell);
  }
  else { console.error('usage: node tools/live.mjs --look [<commit> …] | --status | --withdraw <commit> | --again <commit> | --make-key'); process.exitCode = 2; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(process.argv.slice(2)); } catch (e) { console.error('live: ' + said(e)); process.exitCode = 1; }
}
