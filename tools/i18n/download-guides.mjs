// Page entry points depend on the DOM. Read them as syntax only. The three
// pure guide builders also produce exact text for dormant UI and template
// branches, including the Mac App Store route and Android OEM menus.
import assert from 'node:assert/strict';
import { readFileSync, globSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, parseFragment } from 'parse5';
import { parse as javascript } from 'acorn';
import { staticBody } from './static-body.mjs';
import { guideMessages, guideParts, guideText } from '../../src/site/guide-copy.js';
import { tvGuide } from '../../download/tv/guide.js';
import { macStoreGuide } from '../../download/mac/mac-store.js';
import { options, permissionSteps } from '../../download/android/guide.js';
import { examples } from '../../download/android/screens.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = name => readFileSync(join(root, name), 'utf8');
const each = pattern => globSync(pattern, { cwd: root }).map(s => s.replaceAll('\\', '/')).sort();
const scripts = each('download/*/*.js').filter(p => !/android\/(?:models|release|screens)\.js$/.test(p));
const pages = each('download/*/index.html');

function labels(path, emit, html) {
  const source = javascript(read(path), { ecmaVersion: 'latest', sourceType: 'module' });
  function output(node, markup = false) {
    if (!node) return;
    if (node.type === 'ConditionalExpression') {
      output(node.consequent, markup);
      output(node.alternate, markup);
    } else if (node.type === 'MemberExpression' && node.object.type === 'ArrayExpression') {
      node.object.elements.forEach(item => output(item, markup));
    } else if (node.type === 'Literal' && typeof node.value === 'string' && node.value) {
      if (markup) html(node.value); else emit(node.value);
    }
  }
  function walk(node) {
    if (node.type === 'AssignmentExpression') {
      if (node.left.property?.name === 'textContent') output(node.right);
      if (node.left.property?.name === 'innerHTML') output(node.right, true);
    }
    if (node.type === 'CallExpression' || node.type === 'NewExpression') {
      if (node.callee.property?.name === 'setAttribute' && node.arguments[0].value === 'aria-label') output(node.arguments[1]);
      if (node.callee.property?.name === 'append' || node.callee.name === 'Option') output(node.arguments[0]);
      if (node.callee.name === 'toggle') output(node.arguments[2]);
    }
    if (node.type === 'VariableDeclarator' && node.id.name === 'shotNames')
      for (const prop of node.init.properties) output(prop.value);
    if (node.type === 'VariableDeclarator' && node.id.name === 'names' && path === 'download/android/guide.js') {
      for (const prop of node.init.properties) {
        const brand = prop.key.name;
        if (['fire', 'any'].includes(brand)) output(prop.value);
        for (const major of [0, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]) {
          const routes = options(brand, major);
          for (const route of routes.length ? routes : [undefined]) {
            if (route) emit(route[2] || route[0].split(' → ')[0]);
            const { items, link } = permissionSteps(brand, major, route);
            if (link) emit(link[1]);
            for (const [line] of items) html(line);
          }
        }
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) { for (const value of child) if (value?.type) walk(value); }
      else if (child?.type) walk(child);
    }
  }
  walk(source);
}

export function downloadGuides(add) {
  const groups = new Map(), inventory = new Map();
  let path;
  function emit(line) {
    return guideText(line, key => {
      if (!inventory.has(key)) inventory.set(key, new Set());
      inventory.get(key).add(path);
      add?.(path, key);
      return key;
    });
  }
  const collect = node => guideMessages(node, ({ key, tokens }) => {
    if (tokens?.length) {
      assert(guideParts(key, tokens), 'Bad instruction in ' + path + ': ' + key);
      groups.set(key, tokens);
    }
    emit(key);
  });
  const html = line => collect(parseFragment(line));
  for (path of pages) collect(parse(staticBody(read(path))));
  for (path of scripts) labels(path, emit, html);
  path = 'download/android/guide.js';
  for (const sample of ['See My Files on the Galaxy S22 (PDF)', 'Install Billionaire Kart. Open full screenshot',
    'Android 12L example · Your screen may look different.', 'Android 16 example · Tap to enlarge.',
    'Android 16 example · Your app name may differ.']) emit(sample);
  path = 'download/android/screens.js';
  for (const example of examples) if (example.caption) emit(example.caption);

  path = 'download/mac/mac-store.js';
  const appId = '6848325808', platform = 'MAC_OS', minimumOS = '14.0';
  const store = { platform, minimumOS, state: 'READY_FOR_DISTRIBUTION', publicMacListing: true,
    url: 'https://apps.apple.com/app/id' + appId };
  const beta = { platform, minimumOS, processing: 'VALID', external: 'IN_BETA_TESTING', expired: false,
    expires: '2027-01-01T00:00:00Z', groupEnabled: true, groupURL: 'https://testflight.apple.com/join/Y2rcfSfc',
    groupIncludesBuild: true, publicJoinOpenOnMac: true, testFlightAppLive: true };
  for (const record of [{ appId, store }, { appId, beta }]) {
    const [button, title, steps] = macStoreGuide(record, 0);
    emit(button); emit(title); html(steps);
  }
  path = 'download/mac/mac.js';
  emit('100 MB');
  path = 'download/tv/guide.js';
  for (const setup of [{}, Object.fromEntries(pages.map(page => [page.split('/')[1], '/' + page]))]) {
    const { menu, panel } = tvGuide(setup);
    html(menu + panel);
  }
  for (path of each('download/windows/*.svg')) {
    const svg = parseFragment(read(path));
    function copy(node) {
      if (['title', 'text'].includes(node.tagName)) collect(node);
      else for (const child of node.childNodes || []) copy(child);
    }
    copy(svg);
  }
  return { inventory, groups, pages, scripts };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { inventory, groups } = downloadGuides();
  for (const [line, files] of inventory) console.log([...files].join(', ') + '\t' + line);
  console.error(inventory.size + ' download messages, ' + groups.size + ' with inline fields');
}
