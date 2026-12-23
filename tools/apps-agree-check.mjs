/* What the page and the apps have to agree on, and nothing else would notice when they stop.

   1. Screens. The apps go by the name of the page's screen (`app.state`): when the camera may open, when nothing may interrupt, when a
   first name may be offered. Rename or drop such a screen in the page, and an app quietly stops doing its part, also the
   ones that are out already. This reads the names from the apps' own code and looks for each of them in the page.
   2. The oldest systems. The builder writes the code for the oldest web engines that the apps start on
   (tools/build-site.mjs), so a new piece of language cannot stop the game there. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = (dir, type) => readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true }).filter(e => e.isFile() && type.test(e.name)).map(e => join(e.parentPath, e.name));
const text = file => readFileSync(file, 'utf8');

/* What the page can say: a menu screen is a method s_<name> (src/ui/menus.js), and the rest is said in so many words. */
const page = new Set();
for (const f of files('src', /\.js$/)) {
  for (const m of text(f).matchAll(/^\s+s_(\w+)\(|\.s_(\w+) = |\bstate\((?:\{ screen: )?'(\w+)'/gm)) page.add(m[1] || m[2] || m[3]);
}

/* What the apps ask for: a comparison with a variable that holds the screen, or a list of names it is looked up in. */
const ONE = /(?<!typeof [\w.]*)(?:\b\w*[sS]creen|\bpage|\bwas)\)?(?: [!=]==? | isEqual:@)["'](\w+)["']/g;
const LISTS = [/\[([^\]]*)\]\.includes\(\w+\.screen\)/g, /"screen"\) !?in listOf\(([^)]*)\)/g, /\b(?:menuScreens|SCREENS)\b[^=\n]*= (?:setOf\(|\[)([^)\]]*)[)\]]/g];
const asked = new Map();
const note = (name, file) => asked.set(name, (asked.get(name) || new Set()).add(file.slice(ROOT.length + 1)));
for (const f of [...['Shared', 'iOS', 'Mac', 'TV/Sources'].flatMap(d => files('apps/apple/' + d, /\.(swift|m)$/)), ...files('apps/android/app/src', /\.kt$/).filter(f => !/[\\/]test[\\/]/.test(f)),
  ...readdirSync(join(ROOT, 'apps/desktop')).filter(f => f.endsWith('.js')).map(f => join(ROOT, 'apps/desktop', f))]) {
  const code = text(f);
  for (const m of code.matchAll(ONE)) note(m[1], f);
  for (const list of LISTS) for (const m of code.matchAll(list)) for (const n of m[1].matchAll(/["'](\w+)["']/g)) note(n[1], f);
}

for (const [name, where] of asked) assert.ok(page.has(name), `no screen of the page is called "${name}" any more, and ${[...where].join(', ')} goes by it`);
// (this has to notice when the apps' code is written another way, and it reads nothing there)
for (const name of ['title', 'main', 'race', 'results', 'onlineResults', 'cupResults', 'onlineJoin', 'onlineRoom', 'privateName', 'pad']) assert.ok(asked.has(name), `"${name}" was not found in the apps' code: has the way it is written changed? Then this check has to follow`);

const SAFARI = { 14: 17, 15: 18 };   // the Safari that a macOS came with; from 26 on the numbers are the same
const own = f => text(join(ROOT, f)), one = (s, re, what) => { const m = re.exec(s); assert.ok(m, `not found: ${what}`); return m[1]; };
const builder = own('tools/build-site.mjs'), apple = own('apps/apple/project.yml'), mac = one(apple, /\n    macOS: "(\d+)/, 'the oldest macOS');
const target = [...one(builder, /const TARGET = \[([^\]]*)\]/, 'TARGET in tools/build-site.mjs').matchAll(/'(\w+)'/g)].map(m => m[1]);
assert.ok(builder.includes('transform(code, { target: TARGET,'), 'the builder writes for TARGET');
assert.deepEqual(target.sort(), [`chrome${one(own('apps/android/app/src/main/kotlin/com/okgodoit/billionairekart/Config.kt'), /MIN_WEBVIEW_MAJOR = (\d+)/, 'MIN_WEBVIEW_MAJOR')}`,
  `ios${one(apple, /\n  deploymentTarget:\n    iOS: "(\d+)/, 'the oldest iOS')}`, `safari${SAFARI[mac] || mac}`].sort(), 'the builder writes for the oldest systems the apps support (apps/apple/project.yml, Config.kt)');
const small = async (code, loader) => (await transform(code, { target, loader })).code;
assert.ok(!/\busing\b/.test(await small('{ using a = b(); }', 'js')), 'newer language is written the older way');
assert.match(await small('a { backdrop-filter: blur(4px); mask-image: none }', 'css'), /-webkit-backdrop-filter.*-webkit-mask-image/s, 'and so are newer styles');
console.log(`apps-agree-check: ok, ${asked.size} screens that the apps go by (${[...asked.keys()].sort().join(', ')}), and code for ${target.join(', ')}`);
