#!/usr/bin/env node
/* Is an edition of the game (editions/<name>/, docs/native/app-store-edition.md) safe to ship? It builds the normal copy
   and the edition from the files as they are now, and fails when the edition
     - shows a word from edition.json's `banned` list in anything a player or a reviewer can read: the strings in the
       code, the page, style sheets, and JSON files. Comments never reach an edition. An id such as 'elon' or
       'assets/portraits/elon.webp' is not a word (see isId);
     - shows a character that an iPhone draws as one of Apple's emoji (the sun, the arrows of a player): with U+FE0E after it,
       it is drawn as text;
     - carries a picture or a spoken line that nobody has looked at for it: one that is neither the edition's own nor
       listed, with its hash, in seen.json. A check cannot read a picture, so a new or changed one stops here once;
     - carries a file it should have left out, or lacks a racer, a track, a sound, or a file;
     - corrects itself: i18n/live.json is for the copies that are out already, and so is each line in reworded.json;
     - would race differently: its race version and hashes must be the normal copy's, every race file must hold the same
       code with other strings (or be listed under `draws`, a file whose changes only draw), every track must have the same
       numbers, the simulated races must end the same, and the scenery must put the same solid things beside the road.

   Usage: node tools/edition-check.mjs [edition] [--quick] [--built <folder>]      (default edition: store)
            --quick   words, pictures, and files only (seconds): no simulated races and no browser
            --built   check this built copy of the committed HEAD, such as apps/apple/build/Game, instead of building one
          node tools/edition-check.mjs [edition] --seen <picture or folder> …      you looked at these: list them */
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, cpSync, statSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, posix } from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { languages } from '../src/i18n/index.js';
import { read, texts, wordCheck, rewordings, needsLook, hash } from './edition-words.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
let NAME = 'store', QUICK = false, BUILT = null, SEEN = null;
for (let i = 0; i < args.length; i++) {
  if (SEEN) SEEN.push(args[i]);
  else if (args[i] === '--quick') QUICK = true;
  else if (args[i] === '--built') BUILT = resolve(args[++i] || '.');
  else if (args[i] === '--seen') SEEN = [];
  else if (args[i].startsWith('-')) { console.error(`edition-check: unknown option ${args[i]}`); process.exit(2); }
  else NAME = args[i];
}
const HOME = join(ROOT, 'editions', NAME), CONFIG = join(HOME, 'edition.json');
if (!existsSync(CONFIG)) { console.error(`edition-check: there is no editions/${NAME}/edition.json`); process.exit(2); }
const edition = JSON.parse(readFileSync(CONFIG, 'utf8'));
const { banned = [], remove = [], draws = [] } = edition;
const SEEN_FILE = join(HOME, 'seen.json'), seen = existsSync(SEEN_FILE) ? JSON.parse(readFileSync(SEEN_FILE, 'utf8')) : {};   // picture -> hash

const files = root => readdirSync(root, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => posix.join(...[join(e.parentPath, e.name).slice(root.length + 1)].join('/').split('\\'))).sort();
const isOwn = p => existsSync(join(HOME, 'files', p));

if (SEEN) {
  const all = files(join(ROOT, 'assets')).map(p => 'assets/' + p).filter(needsLook);
  const marked = all.filter(p => SEEN.some(s => p === s || p.startsWith(s.replace(/\/*$/, '/'))));
  if (!marked.length) { console.error('edition-check: no picture or voice line there'); process.exit(2); }
  for (const p of marked) seen[p] = hash(readFileSync(join(ROOT, p)));
  const kept = Object.entries(seen).filter(([p]) => all.includes(p) && !isOwn(p)).sort(([a], [b]) => (a < b ? -1 : 1));
  writeFileSync(SEEN_FILE, JSON.stringify(Object.fromEntries(kept), null, 1) + '\n');
  console.log(`edition-check: ${marked.length} listed as seen`);
  process.exit(0);
}

const problems = new Map();   // heading -> lines
const bad = (heading, line) => { if (!problems.has(heading)) problems.set(heading, []); problems.get(heading).push(line); };
const ok = msg => console.log('ok   ' + msg);
const clean = (msg, ...headings) => { if (!headings.some(h => problems.has(h))) ok(msg); };

/* ---------- reading code ---------- */
/** The same code, whatever the short names its local variables were given? They depend on how often each letter occurs
    in the file, strings included, so other words give other names: each must stand for one name of the other file. */
function sameCode(a, b) {
  // { z } in one may be { z: I } in the other, so every such name is written out twice
  const tokens = code => code.replace(/(?<=[{,])([A-Za-z_$][\w$]*)(?=[,}=])/g, '$1:$1').match(/[\w$]+|[^\w$\s]/g) || [], x = tokens(a), y = tokens(b), to = new Map(), from = new Map();
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) {
    if (x[i] === y[i]) continue;
    if (!/^[A-Za-z_$][\w$]{0,2}$/.test(x[i]) || !/^[A-Za-z_$][\w$]{0,2}$/.test(y[i]) || x[i - 1] === '.' && x[i - 2] !== '.') return false;
    if ((to.get(x[i]) ?? y[i]) !== y[i] || (from.get(y[i]) ?? x[i]) !== x[i]) return false;
    to.set(x[i], y[i]); from.set(y[i], x[i]);
  }
  return true;
}
const WORDS = 'Words still to replace';
const EMOJI = 'Characters that an iPhone draws as Apple’s own emoji, which an app may not carry in its art (5.2.5)';
const check = wordCheck(edition);

const scratch = mkdtempSync(join(tmpdir(), 'bk-edition-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));
const normal = join(scratch, 'normal'), copy = join(scratch, 'edition');

/* ---------- build both ---------- */
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const head = git('rev-parse', 'HEAD'), stamp = BUILT ? ['--stamp'] : ['--commit', head, '--time', git('show', '-s', '--format=%ct', 'HEAD')];
const build = (...a) => { const r = spawnSync(process.execPath, [join(ROOT, 'tools/build-site.mjs'), ...a, ...stamp], { stdio: ['ignore', 'ignore', 'inherit'] }); if (r.status) process.exit(1); };
build(normal);
if (BUILT) {
  if (!existsSync(join(BUILT, 'version.txt')) || readFileSync(join(BUILT, 'version.txt'), 'utf8').trim() !== head) { console.error(`edition-check: ${BUILT} was not built from ${head}`); process.exit(1); }
  cpSync(BUILT, copy, { recursive: true, filter: p => !/[/\\](__debug|apps)$/.test(p) });   // what a debug build of an app adds
} else build(copy, '--edition', NAME);
const inNormal = files(normal), inCopy = files(copy), has = new Set(inCopy);
const text = (root, p) => readFileSync(join(root, p), 'utf8');

/* ---------- what is in it ---------- */
const FILES = 'Files';
const SITE_ONLY = ['home.html', 'robots.txt', 'sitemap.xml', 'llms.txt', 'sw.js', 'styles/home.css', 'styles/site.css'], SITE_DIRS = ['t/', 'tracks/', 'quiz/', 'privacy/', 'support/', 'download/', 'src/site/', 'assets/site/', 'assets/tracks/og/', '.well-known/', 'editions/'];   // as build-site.mjs
// Localized installation descriptions are generated after bundle.json for
// browsers only. The original manifest.webmanifest must still ship in apps.
for (const tag of Object.keys(languages)) if (tag !== 'en') SITE_ONLY.push(`manifest.${tag}.webmanifest`);
const notInApp = p => p.startsWith('i18n/packs/voices/') || p.endsWith('.site.json') || p.endsWith('.pad.json') || p.endsWith('.map') || SITE_ONLY.includes(p) || SITE_DIRS.some(d => p.startsWith(d));
const removed = p => remove.some(r => p === r || p.startsWith(r.replace(/\/*$/, '/')));
const bundle = JSON.parse(text(copy, 'bundle.json'));
if (bundle.edition !== NAME || !text(copy, 'src/core/edition.js').includes(JSON.stringify(NAME))) bad(FILES, `the copy does not say that it is the ${NAME} edition`);
for (const p of inCopy) {
  if (notInApp(p) || removed(p)) bad(FILES, `${p} should not be in the edition`);
  else if (!inNormal.includes(p)) bad(FILES, `${p} is not in the game`);
  if (p !== 'bundle.json' && bundle.files[p]?.[0].slice(0, 12) !== hash(readFileSync(join(copy, p))) && !['race.txt', 'bundle.json'].includes(p)) bad(FILES, `${p} is not the file bundle.json lists`);
}
for (const p of inNormal) if (!has.has(p) && !notInApp(p) && !removed(p)) bad(FILES, `${p} is missing`);

const scripts = inCopy.filter(p => p.endsWith('.js')), code = new Map(scripts.map(p => [p, read(text(copy, p))]));
for (const [p, { strings, comments }] of code) {
  if (comments && !p.startsWith('vendor/')) bad(FILES, `${p} has a comment in it`);
  for (const s of strings) {
    const gone = /^\.{0,2}\/?(?:[\w.-]+\/)+[\w.-]*$/.test(s) && remove.find(r => posix.join('/', s).startsWith('/' + r) || posix.join('/', posix.dirname(p), s).startsWith('/' + r));
    if (gone && !p.startsWith('offline-shell') && p !== 'src/core/race-files.js') bad(FILES, `${p} still asks for ${s}, which the edition leaves out`);
  }
}
for (const r of remove) if (text(copy, 'index.html').includes(r)) bad(FILES, `index.html still names ${r}, which the edition leaves out`);

/* ---------- the same racers, tracks, and sounds ---------- */
const MISSING = 'Missing';
const load = (root, p) => import(pathToFileURL(join(root, p)).href);
writeFileSync(join(scratch, 'package.json'), '{"type":"module"}');
symlinkSync(join(ROOT, 'node_modules'), join(scratch, 'node_modules'), 'junction');
const both = p => Promise.all([load(normal, p), load(copy, p)]);
const [[r0, r1], [t0, t1], [c0, c1], [a0, a1]] = await Promise.all(['racers', 'tracks', 'cups', 'audio-manifest'].map(f => both(`src/content/${f}.js`)));
const numbers = r => { const { name, title, quote, bio, barks, special, ...rest } = r, { name: n, text: t, ...special2 } = special || {}; return JSON.stringify({ ...rest, special: special2 }); };
if (r0.RACERS.map(numbers).join() !== r1.RACERS.map(numbers).join()) bad(MISSING, 'the racers are not the same ones with the same numbers');
for (const r of r1.RACERS) {
  const said = [r.name, r.title, r.quote, r.bio, r.special?.name, r.special?.text, r.barks?.win, r.barks?.lose, ...['hit', 'boost', 'taunt', 'pass'].map(k => r.barks?.[k]?.length && r.barks[k].every(Boolean))];
  if (!said.every(Boolean)) bad(MISSING, `racer ${r.id} lacks a name, a title, a quote, a bio, a special, or a shout`);
}
if (t0.TRACKS.map(t => t.id).join() !== t1.TRACKS.map(t => t.id).join() || !t1.TRACKS.every(t => t.name && t.tagline)) bad(MISSING, 'the tracks are not the same ones, each with a name and a tagline');
const cup = c => JSON.stringify(Object.values(c).filter(Array.isArray).map(list => list.map(x => ({ ...x, name: !!x.name, tagline: 0, desc: 0, blurb: 0, line: 0 }))));
if (cup(c0) !== cup(c1)) bad(MISSING, 'the cups are not the same ones');
for (const k of ['SAMPLES', 'VOICE', 'MUSIC']) for (const [name, p] of Object.entries(a0[k])) if (a1[k][name] !== p || !has.has(p)) bad(MISSING, `the sound ${p}`);
clean(`${r1.RACERS.length} racers, ${t1.TRACKS.length} tracks, every sound, and every other file`, FILES, MISSING);

/* ---------- words ---------- */
for (const p of inCopy) for (const t of code.has(p) ? p.startsWith('vendor/') ? [] : new Set(code.get(p).strings) : texts(p, text(copy, p))) {   // three.js shows nobody any text
  const { emoji, word } = check.text(p, t);
  if (emoji) bad(EMOJI, emoji);
  if (word) bad(WORDS, word);
}
clean(`no banned word in anything to read (${banned.length} words and names)`, WORDS);
/* What a live update puts right in a version that is out already (docs/native/live-updates.md). */
const LIVE = 'Live corrections', REWORDED = join(HOME, 'reworded.json'), known = JSON.parse(text(copy, 'i18n/packs/es.json'));
if (!has.has('i18n/live.json') || text(copy, 'i18n/live.json').trim() !== '{}') bad(LIVE, 'i18n/live.json has to be {}: a new copy of the game has nothing to correct');
if (existsSync(REWORDED)) for (const why of rewordings(JSON.parse(readFileSync(REWORDED, 'utf8')), line => Object.hasOwn(known, line)).wrong) bad(LIVE, `reworded.json: ${why}`);
clean('nothing to correct in a new copy, and every line in reworded.json is one the game says now', LIVE);

/* ---------- pictures and spoken lines ---------- */
const LOOK = 'Pictures and spoken lines nobody has looked at for this edition (replace it in files/, or list it: --seen <path>)';
for (const p of inCopy.filter(needsLook)) if (!isOwn(p) && seen[p] !== hash(readFileSync(join(copy, p)))) bad(LOOK, p + (seen[p] ? ' (changed since)' : ''));
clean('every picture and spoken line is the edition’s own or was looked at', LOOK);

/* ---------- nothing that decides a race ---------- */
const RACE = 'Race logic';
const list0 = (await load(normal, 'src/core/race-files.js')).default, list1 = (await load(copy, 'src/core/race-files.js')).default;
if (text(normal, 'race.txt') !== text(copy, 'race.txt') || JSON.stringify(list0) !== JSON.stringify(list1)) bad(RACE, 'the race version is not the normal copy’s');
const body = t => t.replace(/\n;\(globalThis\.BKR\?\?=\{\}\)[^\n]*\n$/, '').replace(/\/\/# sourceMappingURL=.*\n?$/, '').trim();
let reworded = 0;
for (const { file, why } of draws) if (!why || !/^src\/(models|render|tracks)\//.test(file) || !(isOwn(file) || edition.swaps[file])) bad(RACE, `draws: ${file} must be a file the edition changes under src/models, src/render, or src/tracks, with a reason`);
for (const [p, h] of Object.entries(list0)) {
  if (!has.has(p)) continue;   // left out on purpose, or reported above
  // (one that no longer decides a race, but is on the list because nothing about racing changed, records nothing in either)
  const says = `\n;(globalThis.BKR??={})[${JSON.stringify(p)}]="${h}";\n`;
  if (text(copy, p).endsWith(says) !== text(normal, p).endsWith(says)) bad(RACE, `${p} does not record the normal copy’s hash`);
  const a = body(text(normal, p)), b = body(text(copy, p));
  if (a === b || draws.some(d => d.file === p)) continue;
  reworded++;
  if (!sameCode(read(a).rest, read(b).rest)) bad(RACE, `${p} differs in more than its words`);
}
// every track's own numbers: its road, its boxes, its obstacles (functions are covered by the races and the scenery below)
const shape = def => JSON.stringify(def, (_, v) => (typeof v === 'string' ? '' : v));
for (const p of inNormal.filter(p => /^src\/tracks\/[^/]+\.js$/.test(p) && has.has(p))) { const [x, y] = await both(p); if (shape(x.default) !== shape(y.default)) bad(RACE, `${p}: the track itself is not the same`); }
// what the page itself reports once every race file has run
await load(copy, 'src/net/netrace.js');
await load(copy, 'src/race/race.js');
const race = text(normal, 'race.txt').trim(), says = (await load(copy, 'src/core/version.js')).raceVersion();
if (says !== race) bad(RACE, `the edition reports race version ${says}, the normal copy ${race}`);
clean(`race version ${race}, as the website: ${reworded} race files with other words${draws.length ? `, ${draws.length} that only draw` : ''}`, RACE);

if (!QUICK) {
  const { takeSlot } = await import('./slot.mjs');
  await takeSlot('edition check');
  /* The repository's own simulation, the same seeds, once in each copy (this tool holds the slot for both). */
  for (const p of inNormal) if (removed(p) && p.startsWith('src/tracks/')) rmSync(join(normal, p));   // sim.mjs races every track file it finds
  const runs = [normal, copy].map(root => {
    mkdirSync(join(root, 'tools'));
    for (const f of ['sim.mjs', 'slot.mjs']) cpSync(join(ROOT, 'tools', f), join(root, 'tools', f));
    const r = spawnSync(process.execPath, [join(root, 'tools/sim.mjs'), '--quick', '--verbose'], { encoding: 'utf8', env: { ...process.env, CI: '1' }, maxBuffer: 1 << 26 });
    rmSync(join(root, 'tools'), { recursive: true });
    if (r.status) bad(RACE, `the simulation failed: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' ')}`);
    return r.stdout.replace(/^.* — (\d+ races, .*), sim .*$/gm, '$1');   // without the track's name and the speed of this machine
  });
  const lines = runs.map(r => r.split('\n')), at = lines[0].findIndex((l, i) => l !== lines[1][i]);
  if (at >= 0 || lines[0].length !== lines[1].length) bad(RACE, `the simulated races end differently: "${lines[0][at]?.trim()}" became "${lines[1][at]?.trim()}"`);
  else ok(`${(runs[0].match(/ {2}race \d+: /g) || []).length} simulated races end the same`);

  /* Trees, pillars, and boats are solid, and the scenery places them as it is drawn: every track, in a browser. */
  const { launchBrowser } = await import('./browser.mjs');
  const MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', woff2: 'font/woff2', mp3: 'audio/mpeg' };
  const browser = await launchBrowser(), solids = [];
  try {
    for (const root of [normal, copy]) {
      const lost = [], server = http.createServer((req, res) => {
        const p = decodeURIComponent(new URL(req.url, 'http://x').pathname).slice(1) || 'index.html', f = join(root, p);
        if (!f.startsWith(root) || !existsSync(f) || !statSync(f).isFile()) { lost.push(p); res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': MIME[p.split('.').pop()] || 'application/octet-stream' }); res.end(readFileSync(f));
      });
      await new Promise(r => server.listen(0, '127.0.0.1', r));
      const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
      page.on('pageerror', e => bad(RACE, `page error: ${e.message}`));
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'title', null, { timeout: 180000 });
      solids.push(await page.evaluate(async () => {
        const THREE = await import('three'), { TRACKS, TRACK_BY_ID, loadTrack } = await import('/src/content/tracks.js'), { Track } = await import('/src/track/track.js');
        const { Race } = await import('/src/race/race.js'), { RaceView } = await import('/src/render/raceview.js'), { RACERS } = await import('/src/content/racers.js');
        const out = {};
        for (const { id } of TRACKS) {
          await loadTrack(id);
          const track = new Track(TRACK_BY_ID[id]);
          const race = new Race({ track, cc: 150, seed: 1, entries: [{ racer: RACERS[0], player: 0 }, { racer: RACERS[1], player: -1, level: 'normal' }] });
          const view = new RaceView(BK.gfx, race, TRACK_BY_ID[id]);
          out[id] = [...track._cg.values()].flat().map(c => [c.x, c.z, c.r].map(v => v.toFixed(4)).join()).sort();
          view.dispose?.();
          await new Promise(r => setTimeout(r));
        }
        return out;
      }));
      // A controller in the bundled edition is its own page. It must read the app's switch before
      // reporting anything, including when WebKit has forgotten the player and a crash is pending.
      if (root === copy && NAME === 'store') {
        const pad = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
        const sent = [], errors = [];
        pad.on('pageerror', e => errors.push(e.name));
        await pad.route('**/api/**', route => { sent.push(route.request().method()); return route.fulfill({ status: 204 }); });
        await pad.addInitScript(() => {
          window.commands = [];
          window.BKShell = { v: 1, platform: 'ios', form: 'phone', mode: 'bundled', liveOrigin: location.origin,
            caps: ['store', 'problems'], save: { 'billionaire-kart-v2': { at: 1, v: JSON.stringify({ settings: { statistics: false } }) } },
            problems: [{ id: 'example', kind: 'page_ended', at: Date.now() }], listen() {}, post(text) { window.commands.push(JSON.parse(text)); } };
        });
        await pad.goto(`http://127.0.0.1:${server.address().port}/pad/index.html`);
        await pad.waitForFunction(() => commands.some(m => m.cmd === 'problems.sharing'), null, { timeout: 10000 });
        const honored = await pad.evaluate(() => {
          dispatchEvent(new ErrorEvent('error', { message: 'TypeError', filename: location.origin + '/src/pad/page.js' }));
          return commands.some(m => m.cmd === 'app.ready') && commands.filter(m => m.cmd === 'problems.sharing').every(m => m.args.on === false);
        });
        await pad.waitForTimeout(600);
        if (!honored || sent.length || errors.length) bad(FILES, 'the phone controller failed to load or ignored the saved statistics switch');
        await pad.close();
      }
      if (lost.length) bad(FILES, `the page asked for files that are not there: ${[...new Set(lost)].join(', ')}`);
      await page.close(); server.close();
    }
  } finally { await browser.close(); }
  const [s0, s1] = solids;
  for (const id of Object.keys(s0)) if (s0[id].join(' ') !== s1[id]?.join(' ')) bad(RACE, `${id}: the solid things beside the road are not the same (${s0[id].length} and ${s1[id]?.length ?? 0}, ${s0[id].filter(c => !s1[id]?.includes(c)).length} moved or gone)`);
  if (!Object.keys(s0).some(id => s0[id].length)) bad(RACE, 'no track has anything solid beside the road: the check is broken');
  clean(`every track has the same solid scenery (${Object.values(s0).flat().length} things)`, RACE);
}

/* ---------- the report ---------- */
for (const a of check.unused()) console.log(`note the allowance for "${a.text}" in ${a.file} is not needed any more`);
for (const [heading, lines] of problems) {
  console.error(`\n${heading}: ${lines.length}`);
  for (const l of lines) console.error('  ' + l);
}
console.log(problems.size ? `\nedition-check: the ${NAME} edition is not ready` : `edition-check: the ${NAME} edition is ready`);
process.exit(problems.size ? 1 : 0);
