#!/usr/bin/env node
/* Copy exactly what the live game needs into one folder: the page, the service worker and its startup list, the
   manifest, the code, the styles, three.js, the art and audio, and the app association file (.well-known). Docs, tools,
   and the PR screenshots (hundreds of megabytes) stay in the repository and off the site.
   assets/bliss.jpg (a private reference photo, gitignored but present in working trees) is never copied.

   Usage: node tools/build-site.mjs [out] [--stamp [--app] | --commit <sha> --time <unix seconds>] [--edition <name> [--updates content|fixes]]
   (default out: _site)

   A copy that names its commit also gets what the apps and the online server go by (docs/native/offline-updates.md):
     version.txt   the commit
     race.txt      the race version: a fingerprint of the code that decides a race (src/core/version.js)
     bundle.json   {"v":1,"sha","at","contract","race","files":{"<path>":["<sha256>",<bytes>]}}: every file an app runs
   Each file that decides a race also gets one last line that records its own hash when it runs, and the list of them all
   goes into src/core/race-files.js.

   The code and styles are made compact on the way (comments, spacing, and long local names go), file by file: no
   bundling, the same files under the same names. Each keeps a source map beside it, which only a browser's developer
   tools fetch. The race version is taken from the compact files, so a comment does not change it. A race file that
   races as the one before it did, such as a track with a sign repainted, counts as that one: tools/race-same.json,
   written by tools/race-same.mjs.

   --stamp copies from the committed HEAD (git archive), never from the working tree, so uncommitted edits and ignored
   files cannot ship. The apps and CI use it. --app leaves out what only the website has (its pages and films, source
   maps), for the copy inside an app. --commit and --time name the commit of a tree that is already an exact export of it
   (ops/deploy.sh).

   --edition <name> builds one of the editions in editions/ (docs/native/app-store-edition.md): the same game with other
   words and pictures, for an app that may not carry the originals. The race version and its hashes are the normal
   copy's, so the two race together. An edition holds only what an app runs, with no comments and no source maps.
   --updates says in bundle.json what the app around it takes from a signed list (docs/native/live-updates.md). Without it
   the app takes nothing.

   The site (a copy that names its commit and is not for an app) also gets maps/store/: the source maps of the store's
   edition of the same commit, without the sources. The server keeps them with the others, to read a stack from any version
   of the game (docs/problems.md). --maps <folder>, with --edition, is how they are made: it puts them there. */
import { cp, rm, mkdir, mkdtemp, writeFile, readFile, readdir, appendFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, relative, dirname, basename, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { availableGuides, withDownloads, withGuidePicker, withGuideSitemap, withMobileQr } from './home-downloads.mjs';
import { compile as languagePacks, launchCopy } from './i18n/packs.mjs';
import { raceFingerprint } from '../src/core/version.js';

const { transform } = await import('esbuild').catch(() => { console.error('build-site: esbuild is not installed. Run npm ci first.'); process.exit(1); });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const usage = why => { console.error(`build-site: ${why} (usage: node tools/build-site.mjs [out] [--stamp [--app] | --commit <sha> --time <unix seconds>] [--edition <name> [--updates content|fixes]])`); process.exit(2); };
let STAMP = false, APP = false, EDITION = null, UPDATES = null, MAPS = null, sha = null, at = 0, out = null;
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--stamp') STAMP = true;
  else if (a === '--app') APP = true;
  else if (a === '--commit') sha = process.argv[++i];
  else if (a === '--time') at = Number(process.argv[++i]);
  else if (a === '--edition') EDITION = process.argv[++i];
  else if (a === '--updates') UPDATES = process.argv[++i];
  else if (a === '--maps') MAPS = resolve(process.argv[++i] || '');
  else if (a.startsWith('-')) usage(`unknown option ${a}`);
  else out = a;
}
if (APP && !STAMP) usage('--app goes with --stamp');
if (STAMP && sha) usage('--stamp names the commit itself');
if (sha && (!/^[0-9a-f]{40}$/.test(sha) || !(at > 1e9))) usage('--commit needs a full commit and --time its time');
if (MAPS && !EDITION) usage('--maps goes with --edition');
if (EDITION !== null && !/^[a-z]+$/.test(EDITION || '')) usage('--edition needs a name');
if (UPDATES !== null && !(EDITION && ['content', 'fixes'].includes(UPDATES))) usage('--updates goes with --edition, and is content or fixes');
const OUT = resolve(out || join(ROOT, '_site'));
const FILES = ['index.html', 'home.html', 'robots.txt', 'sitemap.xml', 'llms.txt', 'sw.js', 'offline-shell.js', 'manifest.webmanifest', 'i18n/live.json', 'vendor/three/LICENSE'];   // three.js's MIT notice ships with its files
const DIRS = ['src', 'styles', 'assets', 't', 'tracks', 'quiz', 'pad', 'privacy', 'support', 'download', 'vendor/three/build', 'vendor/three/addons', 'vendor/uqr', 'vendor/jsqr', '.well-known',
  'editions/store/files/assets/portraits'];   // for a phone that steers a game from the App Store (src/pad/page.js)
/** The oldest engines the apps support: iOS 17 and macOS 14, and Android's MIN_WEBVIEW_MAJOR (Config.kt). A newer piece of
    language or style is written the way these understand, or stops the build. What a script calls is not looked at. */
const TARGET = ['ios17', 'safari17', 'chrome111'];
/** The bridge contract version (window.BKShell.v) this copy of the game speaks. */
const CONTRACT = 1;
/** Never copied, in any mode. Lower case: compared case-insensitively, as git ignores it on macOS and Windows. */
const NEVER = ['assets/bliss.jpg'];

/* The code that decides a race: every script in these folders, these lists of content, and everything any of them
   import. The tracks bring their scenery modules along, which is more than needed; a file too many costs an update, a
   file too few an unfair race. */
const RACE_DIRS = ['src/race', 'src/track', 'src/tracks', 'src/net'];
const RACE_CONTENT = ['src/content/tracks.js', 'src/content/racers.js', 'src/content/cups.js'];
/* Words only, kept out of racers.js for this: changing them is not a new race version. */
const RACE_WORDS = ['src/content/racer-words.js'];
/* They set a race up, but most of what they import only draws it: counted without their imports. */
const RACE_ALONE = ['src/game/session.js', 'src/ui/online.js'];
/* { path: [the file's own hash, the hash it counts as] }. A null is a file that is not there: one that is new, or gone. */
const SAME = 'tools/race-same.json';
/* The names and sizes the apps accept in bundle.json (readManifest in apps/desktop/versions.js and its two twins): one file
   outside them, and no app would ever update again. */
const APP_PATH = /^[A-Za-z0-9_][A-Za-z0-9._-]*(\/[A-Za-z0-9_][A-Za-z0-9._-]*)*$/, APP_FILE_BYTES = 20 << 20, APP_FILES = 5000, APP_BYTES = 300 << 20;
/* On the site, but nothing an app runs: the website's own pages and films (docs/website.md), link pages, the service
   worker, the association file, alternate portraits, and source maps. Both halves of phone pairing ship in the app. */
const SITE_ONLY = ['home.html', 'robots.txt', 'sitemap.xml', 'llms.txt', 'sw.js', 'styles/home.css', 'styles/site.css'], SITE_DIRS = ['t/', 'tracks/', 'quiz/', 'privacy/', 'support/', 'download/', 'src/site/', 'assets/site/', 'assets/tracks/og/', '.well-known/', 'editions/'];
/* Names that ad blockers hold back, whatever is in the file (#713): a script that ends in "ads.js" kept the whole game from starting. */
const BLOCKED = /(^|\/)(ads?|adverts?|advertising|banners?|sponsors?|analytics|tracking|tracker|popups?)\/|(ads|advert|advertising|banner|analytics|tracking|tracker|popup)\.js$/i;
const NOT_IN_APP = p => p.startsWith('i18n/packs/voices/') || p.endsWith('.site.json') || p.endsWith('.pad.json') || p.endsWith('.map') || SITE_ONLY.includes(p) || SITE_DIRS.some(d => p.startsWith(d));

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const sha256 = data => createHash('sha256').update(data).digest('hex');

/** Every file under a folder of the built copy, as paths from its root with forward slashes, sorted. */
async function list(dir = '') {
  const found = [];
  for (const e of await readdir(join(OUT, dir), { withFileTypes: true })) {
    const p = posix.join(dir, e.name);
    if (e.isDirectory()) found.push(...await list(p)); else found.push(p);
  }
  return found.sort();
}

/** The files that decide a race, from their real imports in the built copy. */
async function raceFiles() {
  const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(readFileSync(join(OUT, 'index.html'), 'utf8'))[1]).imports;
  const target = (from, spec) => {
    if (spec.startsWith('.')) return posix.normalize(posix.join(posix.dirname(from), spec));
    const key = Object.keys(map).filter(k => (k.endsWith('/') ? spec.startsWith(k) : spec === k)).sort((a, b) => b.length - a.length)[0];
    if (!key) throw new Error(`${from} imports "${spec}", which the import map does not know`);
    return posix.normalize(map[key] + spec.slice(key.length));
  };
  const IMPORT = /(?:^|[;\n])\s*(?:import|export)\b[^'"();]*?\bfrom\s*['"]([^'"]+)['"]|(?:^|[;\n])\s*import\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  const seen = new Set(RACE_ALONE), todo = [...RACE_CONTENT, ...(await Promise.all(RACE_DIRS.map(d => list(d)))).flat().filter(p => p.endsWith('.js'))];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f) || RACE_WORDS.includes(f)) continue;
    seen.add(f);
    for (const m of readFileSync(join(OUT, f), 'utf8').matchAll(IMPORT)) todo.push(target(f, m[1] || m[2] || m[3]));
  }
  return [...seen].sort();
}

/** Read for an edition and never copied to the site. */
const SOURCES = [...FILES, ...DIRS, 'i18n/sources', 'i18n/locales', 'i18n/recordings', SAME, ...(EDITION || STAMP && !APP ? ['editions'] : [])];
let from = ROOT, scratch = null;
if (STAMP || EDITION) {
  scratch = await mkdtemp(join(tmpdir(), 'bk-stamp-'));
  from = join(scratch, 'tree');
  await mkdir(from);
}
if (STAMP) {
  sha = git('rev-parse', 'HEAD');
  at = Number(git('show', '-s', '--format=%ct', 'HEAD'));
  // Git for Windows can convert text inside archives to CRLF. Use the same
  // bytes as the release server for multiline edition swaps and file hashes.
  git('-c', 'core.autocrlf=input', 'archive', '--format=tar', '-o', join(scratch, 'head.tar'), sha, '--', ...SOURCES);
  // Relative names, run from the scratch folder: GNU tar (Git for Windows) reads "C:\..." as host:file.
  execFileSync('tar', ['-xf', 'head.tar', '-C', 'tree'], { cwd: scratch, stdio: 'inherit' });
} else if (EDITION) for (const p of SOURCES) await cp(join(ROOT, p), join(from, p), { recursive: true });   // a copy to change

// the privacy and support pages are no use without a way to write to us, and the stores link to them
for (const page of ['privacy', 'support']) if (readFileSync(join(from, page, 'index.html'), 'utf8').includes('CONTACT ADDRESS GOES HERE')) { console.error(`build-site: /${page}/ still has the placeholder where the contact address goes.`); process.exit(1); }

const rel = src => relative(from, src).split(sep).join('/');
const keep = src => {
  const name = basename(src);
  return !name.endsWith('.md') && (!name.startsWith('.') || name === '.well-known') && !NEVER.includes(rel(src).toLowerCase());
};
const compact = (code, options) => transform(code, { target: TARGET, minify: true, legalComments: 'inline', ...options });

/** Copy the site's files out of `from` into OUT and make the code and styles compact. An edition gets no source maps. */
let manifests;
async function assemble(edition) {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  languagePacks(from, OUT, edition ? EDITION : '');
  const wanted = p => !edition || !NOT_IN_APP(p);
  for (const f of FILES.filter(wanted)) await cp(join(from, f), join(OUT, f));
  manifests = launchCopy(OUT);
  for (const d of DIRS.filter(d => wanted(d + '/'))) await cp(join(from, d), join(OUT, d), { recursive: true, filter: src => keep(src) && wanted(rel(src)) && wanted(rel(src) + '/') });
  if (!edition && !APP && !EDITION) {
    const home = join(OUT, 'home.html');
    await writeFile(home, withDownloads(await readFile(home, 'utf8'), OUT));
    const live = availableGuides(OUT);
    const sitemap = join(OUT, 'sitemap.xml');
    await writeFile(sitemap, withGuideSitemap(await readFile(sitemap, 'utf8'), live));
    for (const { id } of live) {
      const page = join(OUT, 'download', id, 'index.html');
      if (!existsSync(page)) continue;
      const html = withGuidePicker(await readFile(page, 'utf8'), live, id);
      await writeFile(page, id === 'ios' || id === 'android' ? withMobileQr(html) : html);
    }
  }
  const all = await list(), held = all.filter(p => BLOCKED.test(p));
  if (held.length) throw new Error(`ad blockers would hold back ${held.join(', ')}: give it another name (#713)`);
  let before = 0, after = 0;
  for (const f of all) {
    if (!/\.(js|css)$/.test(f)) continue;
    const path = join(OUT, f), code = await readFile(path, 'utf8'), css = f.endsWith('.css');
    const define = sha && (f === 'src/core/tally.js' || f === 'sw.js') ? { __BK_BUILD__: JSON.stringify(sha) } : {};
    const out = await compact(code, { define, loader: css ? 'css' : 'js', ...((!edition || MAPS) && { sourcemap: 'external', sourcefile: basename(f) }) });
    const link = `sourceMappingURL=${basename(f)}.map`;
    await writeFile(path, edition ? out.code : out.code + (css ? `/*# ${link} */` : `//# ${link}`) + '\n');
    if (!edition) await writeFile(path + '.map', out.map);
    else if (MAPS && !css) {
      const to = join(MAPS, f + '.map'), { sourcesContent, ...map } = JSON.parse(out.map);
      await mkdir(dirname(to), { recursive: true }); await writeFile(to, JSON.stringify(map));
    }
    before += code.length; after += out.code.length;
  }
  if (edition) for (const file of ['index.html', 'pad/index.html']) {   // each page's own scripts and styles have comments too
    const path = join(OUT, file);
    let page = (await readFile(path, 'utf8')).replace(/<!--[\s\S]*?-->\n?/g, '');
    for (const [whole, open, code, close] of page.matchAll(/(<(?:script|style)>)([\s\S]*?)(<\/(?:script|style)>)/g)) {
      const { code: small } = await compact(code, { loader: open === '<style>' ? 'css' : 'js' });
      page = page.replace(whole, () => open + small.trim() + close);
    }
    await writeFile(path, page);
  }
  console.log(`build-site: code ${Math.round(before / 1024)} KB, sent as ${Math.round(after / 1024)} KB before compression`);
}

/** Change the files in `from` into the edition's: its swaps, its own files, and what it leaves out. Anything in
    edition.json that no longer fits the game stops the build, so an edit to a line cannot quietly bring the original back. */
async function applyEdition() {
  const dir = join(from, 'editions', EDITION), wrong = [];
  if (!existsSync(join(dir, 'edition.json'))) throw new Error(`there is no editions/${EDITION}/edition.json`);
  const { swaps = {}, remove = [] } = JSON.parse(await readFile(join(dir, 'edition.json'), 'utf8'));
  const own = existsSync(join(dir, 'files')) ? (await readdir(join(dir, 'files'), { recursive: true, withFileTypes: true })).filter(e => e.isFile() && !e.name.startsWith('.')).map(e => relative(join(dir, 'files'), join(e.parentPath, e.name)).split(sep).join('/')) : [];
  for (const p of own) {
    if (!existsSync(join(from, p))) wrong.push(`files/${p} replaces nothing: the game has no ${p}`);
    else if (swaps[p]) wrong.push(`${p} has swaps and a file of its own: use one`);
    else await cp(join(dir, 'files', p), join(from, p));
  }
  for (const [p, pairs] of Object.entries(swaps)) {
    if (!existsSync(join(from, p))) { wrong.push(`swaps: the game has no ${p}`); continue; }
    // An unstamped local edition can come directly from a Windows checkout.
    let text = (await readFile(join(from, p), 'utf8')).replaceAll('\r\n', '\n');
    for (const [original, replacement] of pairs) {
      if (!original || !text.includes(original)) wrong.push(`swaps: ${p} no longer holds ${JSON.stringify(original)}`);
      else text = text.replaceAll(original, () => replacement);
    }
    await writeFile(join(from, p), text);
  }
  for (const p of remove) {
    if (!existsSync(join(from, p))) wrong.push(`remove: the game has no ${p}`);
    await rm(join(from, p), { recursive: true, force: true });
  }
  if (wrong.length) throw new Error(`editions/${EDITION}:\n  ${wrong.join('\n  ')}`);
  await writeFile(join(from, 'src/core/edition.js'), `export default ${JSON.stringify(EDITION)};\n`);
}

let race = '';
try {
  await assemble(false);
  const deciding = await raceFiles();   // in every build, so an import it cannot follow stops the first one that has it
  const hashes = {};
  for (const p of deciding) hashes[p] = sha256(await readFile(join(OUT, p))).slice(0, 12);
  for (const [p, [own, as]] of Object.entries(JSON.parse(await readFile(join(from, SAME), 'utf8')).same)) {
    if ((hashes[p] ?? null) !== own) continue;   // changed again since: it counts as itself
    if (as) hashes[p] = as; else delete hashes[p];
  }
  if (EDITION) {
    await applyEdition();
    await assemble(true);
    await raceFiles();
  }
  if (sha) {
    for (const p of deciding) if (hashes[p] && existsSync(join(OUT, p))) await appendFile(join(OUT, p), `\n;(globalThis.BKR??={})[${JSON.stringify(p)}]="${hashes[p]}";\n`);
    race = raceFingerprint(hashes);
    await writeFile(join(OUT, 'src/core/race-files.js'), `export default ${JSON.stringify(hashes, null, 1)};\n`);
    await writeFile(join(OUT, 'version.txt'), sha + '\n');
    const files = {};
    for (const p of await list()) if (!NOT_IN_APP(p)) { const data = await readFile(join(OUT, p)); files[p] = [sha256(data), data.length]; }
    const refused = Object.entries(files).filter(([p, [, size]]) => p.length > 200 || !APP_PATH.test(p) || size > APP_FILE_BYTES).map(([p]) => p);
    if (refused.length) throw new Error(`the apps would refuse ${refused.join(', ')}: rename or shrink it`);
    if (Object.keys(files).length > APP_FILES || Object.values(files).reduce((n, [, size]) => n + size, 0) > APP_BYTES) throw new Error('more than the apps accept (MAX in apps/desktop/versions.js and its twins)');
    await writeFile(join(OUT, 'race.txt'), race + '\n');
    // Older kept pages know only driver links. Advertise spectator links on web builds independently of the race fingerprint.
    await writeFile(join(OUT, 'bundle.json'), JSON.stringify({ v: 1, sha, at, contract: CONTRACT, race, ...(!APP && !EDITION && { watchLinks: true }), ...(EDITION && { edition: EDITION }), ...(UPDATES && { updates: UPDATES }), files }) + '\n');
  }
  if (sha && !APP && !EDITION && existsSync(join(from, 'editions/store/edition.json'))) {
    const spare = await mkdtemp(join(tmpdir(), 'bk-store-'));
    try { execFileSync(process.execPath, [fileURLToPath(import.meta.url), join(spare, 'site'), '--edition', 'store', '--maps', join(OUT, 'maps/store'), ...(STAMP ? ['--stamp'] : ['--commit', sha, '--time', String(at)])], { stdio: ['ignore', 'ignore', 'inherit'] }); }
    finally { await rm(spare, { recursive: true, force: true }); }
  }
  if (APP) for (const p of await list()) if (NOT_IN_APP(p)) await rm(join(OUT, p));
  // A translated installation description is only for a web browser. Keep
  // these siblings out of bundle.json and leave the start URL and ID alone.
  if (!APP && !EDITION) for (const [file,data] of Object.entries(manifests))
    await writeFile(join(OUT,file), JSON.stringify(data));
  if (existsSync(join(OUT, 'assets', 'bliss.jpg'))) throw new Error('the private photo was copied');
} catch (e) {
  console.error('build-site:', e.message);
  process.exitCode = 1;
  await rm(OUT, { recursive: true, force: true });   // never a half-made copy that something could ship
} finally {
  if (scratch) await rm(scratch, { recursive: true, force: true });
}
if (!process.exitCode) console.log('build-site: wrote', OUT + (sha ? ` (${sha}, race version ${race}${EDITION ? `, ${EDITION} edition` : ''})` : ''));
