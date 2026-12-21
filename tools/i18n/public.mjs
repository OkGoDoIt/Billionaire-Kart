// Run after regenerating the public pages. Never import page scripts in Node:
// static reading avoids any browser, tracker, device or network dependency.
import assert from 'node:assert/strict';
import { TIERS } from '../../src/content/valuation.js';
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as javascript } from 'acorn';
import { parse, parseFragment } from 'parse5';
import { inlineSelector, inlineSource, inlineParts, schemaCopy, supportAnswers, textCopy, homeLabel } from '../../src/site/copy.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = name => readFileSync(join(root, name), 'utf8');
const files = glob => globSync(glob, { cwd: root }).map(path => path.replaceAll('\\', '/')).sort();
const write = process.argv.includes('--write');
function emit(path, value) {
  const json = JSON.stringify(value, null, 2) + '\n';
  if (write) writeFileSync(join(root, path), json);
  else assert.ok(read(path) === json, path + ' needs node tools/i18n/public.mjs --write');
}

const sources = new Set(), origins = new Map(), groups = new Map();
function add(path, source) {
  const text = source.trim();
  if (/[A-Za-z]/.test(text) && !/^([\w.+-]+@[\w.-]+|https?:\/\/\S+)$/.test(text)) {
    sources.add(text);
    if (!origins.has(text)) origins.set(text, new Set());
    origins.get(text).add(path);
  }
  return source;
}

const attrs = new Set(['aria-label', 'aria-description', 'aria-valuetext', 'placeholder', 'title', 'alt', 'data-sub']);
const inline = inlineSelector.split(',').map(selector => selector.split('.'));
const pages = ['home.html', ...files('{quiz,support,pad,t,tracks,download}/**/*.html')];
function html(path, node, answers) {
  const tag = node.tagName;
  const attr = Object.fromEntries((node.attrs || []).map(({ name, value }) => [name, value]));
  if (tag === 'script' && attr.type === 'application/ld+json') {
    schemaCopy(JSON.parse(node.childNodes[0].value), value => answers?.has(value) ? value : add(path, value), 'en');
  }
  if (['script', 'style', 'noscript', 'code', 'pre', 'textarea'].includes(tag) || attr.translate === 'no' || /\blogo-(top|main)\b/.test(attr.class)) return;
  if (node.nodeName === '#text') return add(path, node.value.replace(/\s+/g, ' '));
  if (tag === 'meta' && /^(description|(og|twitter):(title|description|image:alt))$/.test(attr.property || attr.name)) add(path, attr.content);
  for (const [name, value] of Object.entries(attr)) if (attrs.has(name)) {
    const key = value.replace(/\s+/g, ' ');
    if (path === 'home.html') homeLabel(key, text => add(path, text));
    else add(path, key);
  }
  if (path === 'home.html' && attr.class?.split(' ').includes('guide-link')) return add(path, 'Track guide');
  if (inline.some(([name, cls]) => tag === name && (!cls || attr.class?.split(' ').includes(cls)))) {
    const message = inlineSource(node);
    if (message) {
      const elements = node.childNodes.filter(n => n.tagName);
      assert.ok(inlineParts(message, elements), path + ': malformed English inline message ' + message);
      groups.set(message, elements);
      return add(path, message);
    }
  }
  for (const child of node.childNodes || []) html(path, child, answers);
}
// The Mac page is deployed by the desktop publisher. Refresh the snapshot
// from a local copy of that publisher's public HTML and JS, without executing it.
if (process.argv.includes('--mac')) {
  const dir = process.argv[process.argv.indexOf('--mac') + 1];
  const snapshot = readFileSync(join(dir, 'index.html'), 'utf8')
    .replace('<b id="filename"></b>', '{filename}')
    .replace(/(<li><div>)([^\n]*?)(?=\n|<\/div>)/g, '$1<p>$2</p>');
  html('download/mac/index.html', parse(snapshot));
  for (const file of ['mac.js', 'mac-store.js']) {
    const source = readFileSync(join(dir, file), 'utf8');
    const ast = javascript(source, { ecmaVersion: 'latest', sourceType: 'module' });
    function mac(node) {
      const text = node.value;
      if (typeof text === 'string' && /^(?:[A-Z]|<details>)/.test(text) &&
          !/^[A-Z_.]+$|^Version $|^Install on $|^Mac beta · $|^NotSupportedError$|^Escape$/.test(text)) {
        html(file, parseFragment(text.includes('<b>') ? '<p>' + text + '</p>' : text));
      }
      for (const child of Object.values(node)) {
        if (Array.isArray(child)) { for (const c of child) if (c?.type) mac(c); }
        else if (child?.type) mac(child);
      }
    }
    mac(ast);
  }
  for (const key of ['Open beta page', 'Version {version} · {size} MB · Universal DMG',
    'Mac beta · macOS {version} or later', 'Install on macOS {version} or later']) add('mac.js', key);
  emit('docs/i18n/public-mac.json', [...sources].sort());
  sources.clear(); origins.clear(); groups.clear();
}
for (const path of pages) {
  const page = parse(read(path));
  html(path, page, path === 'support/index.html' ? supportAnswers(page) : undefined);
}
for (const path of files('tracks/**/*.txt')) textCopy(read(path), value => add(path, value));

// Most labels are ordinary literal text handed to the DOM. Explicit t() calls
// cover dynamic sentences. Ignore selectors, event names, platform identifiers,
// drawing commands, and status codes. Use --context to inspect each call site.
const noncopy = new Set(['2d', 'AbortError', 'NotAllowedError', 'Escape', 'MacIntel', 'BILLIONAIRE', 'KART', 'II',
  'Play on', 'Install on', 'Download for', 'UTF-8', 'DOMContentLoaded']);
const stats = new Set(['finish line crossed', 'finish lines crossed', 'lap driven', 'laps driven', 'rival hit', 'rivals hit']);
function script(path, node, parent, section) {
  if (node.type === 'VariableDeclarator') section = node.id.name;
  if (node.type === 'Literal' && typeof node.value === 'string') {
    const s = node.value;
    if (path === 'tools/home-downloads.mjs') {
      if (['name', 'hint', 'sub'].includes(parent.key?.name) || ['Downloads', 'Platforms'].includes(s)) add(path, s);
    } else if (path === 'tools/course-posters.mjs') {
      if (section === 'art' || s === 'Track Guides') add(path, s);
    } else if (parent.callee?.name === 't' || stats.has(s) ||
        (/^[A-Z“+*$0-9]/.test(s) && !noncopy.has(s) && !/^M\d|^\d+px$/.test(s))) add(path, s);
  }
  if (node.type === 'TemplateLiteral' && path === 'src/site/mobile-qr.js') {
    html(path, parseFragment(node.quasis.map(q => q.value.cooked).join('')));
  }
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) { for (const c of child) if (c?.type) script(path, c, node, section); }
    else if (child?.type) script(path, child, node, section);
  }
}
const scripts = [...files('{tracks,quiz,download}/**/*.js'), 'src/site/home.js', 'src/i18n/bridge.js', 'src/site/mobile-qr.js',
  'src/site/stores.js', 'src/pad/page.js', 'tools/home-downloads.mjs', 'tools/course-posters.mjs'];
for (const path of scripts) script(path, javascript(read(path), { ecmaVersion: 'latest', sourceType: 'module' }));
for (const { name } of TIERS) add('src/content/valuation.js', name);
for (const key of ['Up', 'Down', 'Left', 'Right']) add('src/pad/page.js', key);
if (!existsSync(join(root, 'download/mac/index.html'))) {
  for (const key of JSON.parse(read('docs/i18n/public-mac.json'))) add('download/mac/ (independent)', key);
}

emit('i18n/sources/public.json', [...sources].sort());
emit('i18n/sources/pad.json', [...sources].filter(text =>
  [...origins.get(text)].some(path => /^(src\/)?pad\//.test(path))).sort());
emit('docs/i18n/public-references.json', Object.fromEntries([...sources].sort().map(key => [key, [...origins.get(key)]])));
for (const path of files('i18n/packs/*.json')) {
  const pack = JSON.parse(read(path));
  for (const [english, elements] of groups) if (Object.hasOwn(pack, english)) {
    assert.ok(typeof pack[english] === 'string' && inlineParts(pack[english], elements), path + ': invalid inline placeholders for ' + english);
  }
}
if (process.argv.includes('--context')) {
  for (const [text, paths] of origins) console.log([...paths].join(', ') + '\t' + text);
}
console.log(`public: ${sources.size} messages across ${pages.length} pages, ${scripts.length} scripts, and the text souvenirs (${groups.size} inline sentences)`);
