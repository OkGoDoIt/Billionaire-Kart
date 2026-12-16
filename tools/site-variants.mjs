/* Deploys to practice with: the site as it would be published from the committed HEAD, and the same site after a small
   change, each with a commit and a time of its own (docs/native/offline-updates.md). For tools/version-check.mjs and
   for trying updates in the real apps.

   As a tool: node tools/site-variants.mjs <folder> <name>=<kind>[@<minutes>] …
     kind: same (nothing changed), race (the race code changed), words (only the title's words), art (words
     and some music, a few megabytes), broken (the race code changed, and the game no longer starts), fit (the online
     module needs something new from a startup file, so it does not load into a page from before this deploy). @<minutes> moves its time away from HEAD's. Makes <folder>/<name> for each. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync, existsSync, readdirSync, utimesSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const edit = (file, from, to) => ({ file, change: text => { if (!text.includes(from)) throw new Error(`${file} no longer holds "${from}"`); return text.replace(from, to); } });
/* Same length on purpose: a cache that went by name and size alone would show the old file. */
const WORDS = edit('src/ui/menus.js', 'Eight egos. One trophy.', 'Eight egos. TWO trophy.');
const RACE = { file: 'src/race/kart.js', change: text => text + '\nexport const PRACTICE_DEPLOY = true;\n' };
const KINDS = {
  same: [],
  words: [WORDS],
  race: [WORDS, RACE],
  art: [WORDS, ...['silicon-valley', 'davos', 'menu'].map(m => ({ file: `assets/audio/music/${m}.mp3`, change: data => Buffer.concat([data, Buffer.alloc(16)]) }))],
  fit: [{ file: 'src/core/util.js', change: text => text + '\nexport const PRACTICE_FIT = true;\n' }, { file: 'src/ui/online.js', change: text => "import { PRACTICE_FIT } from '../core/util.js'; globalThis.fits = PRACTICE_FIT;\n" + text }],
  broken: [RACE, edit('src/game/app.js', 'export class App {', 'notInThisDeploy();\nexport class App {')],
};

/** Returns deploy(name, kind, minutes): publishes into `out`/`name` and returns { dir, sha, race }. */
export function siteMaker(out) {
  const tree = mkdtempSync(join(tmpdir(), 'bk-variants-'));
  process.on('exit', () => rmSync(tree, { recursive: true, force: true }));
  const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { maxBuffer: 1 << 30 });
  execFileSync('tar', ['-x', '-C', tree], { input: git('archive', 'HEAD', 'index.html', 'home.html', 'robots.txt', 'sitemap.xml', 'sw.js', 'offline-shell.js', 'manifest.webmanifest', 'src', 'styles', 'assets', 't', 'pad', 'privacy', 'support', 'vendor', 'tools', '.well-known', 'editions') });
  if (existsSync(join(ROOT, 'node_modules'))) symlinkSync(join(ROOT, 'node_modules'), join(tree, 'node_modules'));   // for whatever the builder uses
  const at = +git('show', '-s', '--format=%ct', 'HEAD').toString(), head = git('rev-parse', 'HEAD').toString().trim();
  let made = 0;
  return (name, kind, minutes = 0) => {
    if (!KINDS[kind]) throw new Error(`unknown kind "${kind}"`);
    mkdirSync(out, { recursive: true });
    const before = KINDS[kind].map(({ file, change }) => { const p = join(tree, file), text = readFileSync(p, /\.(js|css|html)$/.test(file) ? 'utf8' : undefined); writeFileSync(p, change(text)); return [p, text]; });
    const sha = kind === 'same' && !minutes ? head : createHash('sha1').update(`${head} ${name} ${kind} ${minutes}`).digest('hex'), dir = join(out, name);
    try { execFileSync(process.execPath, [join(tree, 'tools/build-site.mjs'), dir, '--commit', sha, '--time', String(at + minutes * 60)], { stdio: ['ignore', 'ignore', 'inherit'] }); }
    finally { for (const [p, text] of before) writeFileSync(p, text); }
    // file times of its own too, as real deploys have: a web server tells two files apart by time and size
    const when = at + minutes * 60 + made++;
    for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) if (e.isFile()) utimesSync(join(e.parentPath, e.name), when, when);
    return { dir, sha, race: readFileSync(join(dir, 'race.txt'), 'utf8').trim() };
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [out, ...wanted] = process.argv.slice(2);
  if (!out || !wanted.length) { console.error('usage: node tools/site-variants.mjs <folder> <name>=<kind>[@<minutes>] …'); process.exit(2); }
  const deploy = siteMaker(resolve(out));
  for (const w of wanted) { const m = /^([\w-]+)=(\w+)(?:@(-?\d+))?$/.exec(w); if (!m) throw new Error(`cannot read "${w}"`); const s = deploy(m[1], m[2], +(m[3] || 0)); console.log(m[1], m[2], s.sha, 'race', s.race); }
}
