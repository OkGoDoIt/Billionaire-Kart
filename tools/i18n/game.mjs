/* Extract English copy from the actual modules, plus a review queue for interpolated
   strings. Never alter translated files during extraction. Run from the repo root. */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { parse } from 'acorn';
import datacenter from '../../src/tracks/datacenter-dash.js';
import { parse as html, parseFragment } from 'parse5';

const read = p => readFileSync(p, 'utf8');
const check = process.argv.includes('--check');
function write(path, value) {
  const data = JSON.stringify(value, null, 2) + '\n';
  if (!check) writeFileSync(path, data);
  else if (read(path) !== data) throw new Error(path + ' needs updating. Run node tools/i18n/game.mjs');
}

// Exclude only reviewed (source file, literal) pairs. The same text in a
// new location still needs review, even when it looks like a platform ID.
const excluded = Object.values(JSON.parse(read('docs/i18n/game-exclusions.json')));
const sources = new Map(), review = new Map(), editions = { regular: new Set(), store: new Set() };
// A web controller may drive either edition. The host sends names, item
// effects, and actions from Join and Results. Include the labels, not the
// whole racing game or its spoken calls, in the controller's own download.
const padHost = new Set();
const padFiles = new Set(['src/ui/touch.js', 'src/ui/join.js', 'src/ui/players.js', 'src/i18n/dom.js',
  'src/i18n/handles.js', 'src/content/handles.js']);
let edition, file;
function record(value, queue = sources) {
  if (!value || value === 'b' || value === 'small') return;
  value = value.includes('{') ? value.trim() : value.trim().replace(/\s+/g, ' ');
  if (!/[a-z]/i.test(value) || /^(?:[A-Z]|[0-9]+cc|.*sans-serif|[A-Z]{1,2}\d)$/.test(value)) return;
  if (/^(?:M[0-9.]+ [0-9.]|[0-9]+(px | [0-9]+px )|[A-Z]{19,}[A-Za-z0-9']*$)/.test(value)) return;
  if (/^(?:POST|GET|DELETE|PUT|PATCH|prompt|inapp|standalone)$/.test(value)) return;
  if (file === 'src/core/units.js' || /^(?:app|audio|display|media|services|input|room|save|cloud|update|device|platform)\.\w+$/.test(value)) return;
  if (/^(?:[a-z]+T|cupWin|cupLoss|cupPodium|trial(?:Slower|Best|First|Matched)|rotateX\()$/.test(value)) return;
  if (excluded.some(group => group[file]?.includes(value))) return;
  if (!queue.has(value)) queue.set(value, new Set());
  queue.get(value).add(file);
  if (queue === sources) editions[edition].add(value);
  if (queue === sources && padFiles.has(file)) padHost.add(value);
}

function markup(tree) {
  if (['style', 'script'].includes(tree.tagName)) return;
  if (tree.nodeName === '#text') record(tree.value);
  for (const { name, value } of tree.attrs || []) {
    if (/^(alt|title|aria-label|aria-description|placeholder)$/.test(name)) record(value);
    if (name === 'content' && tree.attrs.some(a => /^(?:description|og:(title|description|image:alt))$/.test(a.value))) record(value);
  }
  // Read a diagram's accessibility labels, leave the physical button glyphs alone.
  if (tree.tagName !== 'svg') for (const child of tree.childNodes || []) markup(child);
}

const ignore = /^(?:BILLIONAIRE|KART|Billionaire Kart|HTML|SVG|click|Key[A-Z]|Arrow\w+|Digit\d|Numpad\w*|Space|Enter|Escape|Tab|ShiftLeft|ShiftRight|AltLeft|AltRight|MetaLeft|MetaRight|ControlLeft|ControlRight|AbortError|TypeError|[A-Z]|[A-Z]?[a-z]+[A-Z]\w+|[\w-]+\.(?:js|css)|[A-Za-z0-9-]+:[a-z-]+)$/;
function visible(s, explicit) {
  if (file.startsWith('src/i18n/') && !explicit) return;
  if (!s || !/[a-z]/i.test(s) || /^(?:[.#/]|(?:data|https?|blob|mailto):|\w+\/\w+\/|[\w-]+\.(?:webp|mp3|js|css|svg|woff2)$)/.test(s)) return;
  if (/<[a-z][^>]*>/i.test(s)) return markup(parseFragment(s));
  if (!explicit && (ignore.test(s) || /[{};]|\b(?:px|rem|rgba|calc)\(|\[.*\]|=>|\.\w+\(/.test(s) || !/[A-Z]/.test(s))) return;
  record(s);
}
function script(code) {
  const ast = parse(code, { sourceType: 'module', ecmaVersion: 'latest' });
  function visit(node, parent, field = '', padAction = false) {
    if (!node?.type) return;
    if (file === 'src/ui/menus.js' && node.type === 'MethodDefinition')
      padAction = ['s_results', 's_cupResults', 'racePlayersLabel'].includes(node.key.name);
    if (node.type === 'VariableDeclarator') {
      if (file === 'src/ui/name-picker.js' && node.id.name === 'picks') return; // combinations of the two word banks
      if (file === 'src/content/handles.js' && node.id.name?.startsWith('HANDLE_')) {
        const part = { HANDLE_TITLES:'title', HANDLE_FIRST:'first', HANDLE_LAST:'last' }[node.id.name];
        for (const word of node.init.elements) record('@' + part + ' ' + word.value);
        return;
      }
    }
    if (node.type === 'Property') {
      const key = node.key.name || node.key.value;
      if (/^(?:class|src|style|type|id|img|icon|href|command|key|target|role|dir|lang|method|mode|event|kind|code|color|data-.*)$/.test(key)) return;
      visit(node.value, node, key, padAction);
      return;
    }
    const call = parent?.type === 'CallExpression' && (parent.callee.name || parent.callee.property?.name);
    const first = parent?.arguments?.[0] === node;
    const explicit = node.value === 'a full-size kart' || first && ['t', 'translate', 'btn', 'header', 'door', 'cycle', 'stepper', 'banner', 'toast'].includes(call)
      || /^(?:aria-label|alt|title|placeholder|line|text|desc|label|tagline|blurb|hit|use|sub|bio|quote|detail)$/.test(field)
      || typeof node.value === 'string' && (/\{[a-zA-Z_]+\}/.test(node.value) || file === 'src/content/lobby.js' && node.value.includes(' ') || file === 'src/ui/connecting.js' && /^[a-z]+ [a-z]/i.test(node.value))
      || /src\/content\/(snark|racer-words|finish-lines|handles|lobby)\.js/.test(file) && node.value && /[A-Z]/.test(node.value);
    if (node.type === 'Literal' && typeof node.value === 'string') {
      if (parent.type === 'ImportDeclaration' || parent.type === 'ImportExpression' || parent.type === 'SwitchCase' ||
        ['querySelector','querySelectorAll','closest','matches','classList','getElementById','addEventListener','removeEventListener','createElement','getAttribute','toLocaleString','getContext'].includes(call)) return;
      visible(node.value, explicit);
      if (padAction || (field === 'name' && ['src/content/racer-words.js','src/content/tracks.js'].includes(file)) ||
          (file === 'src/race/items.js' && ['name','desc'].includes(field))) padHost.add(node.value);
    }
    if (node.type === 'TemplateLiteral') {
      const raw = node.quasis.map(q => q.value.cooked).join('{…}');
      if (!node.expressions.length) visible(raw, explicit);
      else if (/<[a-z]/i.test(raw)) markup(parseFragment(raw.replaceAll('{…}', '')));
      else if ((explicit || /[A-Z][a-z]|[A-Z]{2}| [a-z]+ /.test(raw)) && !/^(?:[.#/]|https?:|data:|\w+\/)/.test(raw)) record(raw, review);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) for (const item of value) visit(item, node, field, padAction);
      else if (value?.type) visit(value, node, field, padAction);
    }
  }
  visit(ast);
}

const config = JSON.parse(read('editions/store/edition.json'));
const files = ['index.html', 'src/main.js', 'src/pad/screen.js', 'src/i18n/dom.js', 'src/i18n/index.js', 'src/i18n/handles.js', ...['ui', 'game', 'content', 'platform', 'race', 'core', 'net', 'tracks'].flatMap(d =>
  readdirSync('src/' + d).filter(f => f.endsWith('.js') && !/^(?:audio-manifest|faces|bliss-wallpaper|portrait-clips|_)/.test(f)).map(f => 'src/' + d + '/' + f))];
for (edition of ['regular', 'store']) for (file of files.sort()) {
  if (edition === 'store' && config.remove?.includes(file)) continue;
  let code = read(file);
  if (edition === 'store') {
    if (['src/content/racer-words.js', 'src/ui/install.js'].includes(file)) code = read('editions/store/files/' + file);
    for (const [before, after] of config.swaps[file] || []) code = code.replaceAll(before, () => after);
  }
  if (file === 'index.html') {
    markup(html(code));
    for (const m of code.matchAll(/<script>([\s\S]*?)<\/script>/g)) script(m[1]);
  } else if (file.startsWith('src/tracks/')) {
    // The scenery extractor owns prop labels. Include the visible course fields here.
    if (file === 'src/tracks/datacenter-dash.js') {
      for (const note of datacenter.lapNotes) markup(parseFragment(note));
      continue;
    }
    for (const m of code.matchAll(/\b(lapNotes|lapNames|sectionNames|sections)\s*:\s*(\[[^\]]+\])/g)) script(m[2]);
  } else script(code);
}
file = 'manifest.webmanifest';
for (edition of ['regular','store']) record(JSON.parse(read(file)).description);
// The game draws native offers beside the room's Share button. The same
// labels can arrive from an older wrapper before the game has chosen a locale.
for (const [path, pattern] of [
  ['apps/apple/Shared/Services.swift', /inviteLabel = "([^"]+)"/],
  ['apps/desktop/steam.js', /kind: 'steam', label: '([^']+)'/],
]) {
  file = path;
  const label = read(path).match(pattern)?.[1];
  if (!label) throw new Error('Check the native invitation label in ' + path);
  for (edition of ['regular', 'store']) record(label);
}
const refs = map => Object.fromEntries([...map.keys()].sort().map(key => [key, [...map.get(key)]]));
write('i18n/sources/game.json', [...sources.keys()].sort());
write('i18n/sources/pad-host.json', [...padHost].filter(key => sources.has(key)).sort());
write('docs/i18n/game-references.json', refs(sources));
write('docs/i18n/game-dynamic.json', refs(review));
write('i18n/sources/game-editions.json', Object.fromEntries(['regular','store'].map(e => [e + 'Only',
  [...editions[e]].filter(s => !editions[e === 'regular' ? 'store' : 'regular'].has(s)).sort()])));
console.log(sources.size, 'game strings,', review.size, 'interpolated strings to review');
