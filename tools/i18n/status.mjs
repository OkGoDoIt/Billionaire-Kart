/* Exact source keys only. Never count an English fallback, near match, or an
   obsolete message as present. Produce a small next batch for a translator:
   node tools/i18n/status.mjs es game > /tmp/outstanding.json */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { languages, validEntry } from '../../src/i18n/index.js';
import { readCatalogs } from './native.mjs';
import { recordingFile } from './voices.mjs';
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const native = readCatalogs();
const strict = process.argv.includes('--strict');
const [tag, group] = process.argv.slice(2).filter(arg => arg !== '--strict');
function requireEntries(language, name, missing) {
  if (!strict || !missing.length) return;
  const hint = name === 'recordings' ? 'see i18n/recordings/README.md' : 'node tools/i18n/status.mjs ' + language + ' ' + name;
  console.error(language + ' lacks ' + missing.length + ' ' + name + ' entries, including ' +
    JSON.stringify(missing[0]) + '. For the full list, ' + hint);
  process.exitCode = 1;
}
const groups = ['game','public','scenery','voice','native','links'];
const inventory = Object.fromEntries(groups.map(name => [name, json('i18n/sources/' + name + '.json')]));
const all = new Set(Object.values(inventory).flat());
const sizes = groups.map(g => g + ' (' + inventory[g].length + ')');
if (group && !groups.includes(group)) throw Error('Use ' + groups.join(', '));
if (tag && (!Object.hasOwn(languages,tag) || tag === 'en')) throw Error('Choose a target language');
if (!group) console.log(['Language', ...sizes, 'recordings', 'stale keys'].join('\t'));
for (const language of tag ? [tag] : Object.keys(languages).filter(t => t !== 'en')) {
  const root = 'i18n/locales/' + language;
  const catalog = Object.create(null);
  for (const file of existsSync(root) ? readdirSync(root).sort() : []) {
    if (!file.endsWith('.json') || ['native.json','links.json'].includes(file)) continue;
    for (const [source, target] of Object.entries(json(root + '/' + file))) {
      if (!validEntry(source,target)) throw Error(language + ' / ' + file + ': ' + source);
      catalog[source] = target;
    }
  }
  for (const [key, value] of Object.entries(json(root + '/native.json'))) {
    if (inventory.game.includes(key) && typeof value === 'string') catalog[key] ??= value;
  }
  const links = json(root + '/links.json');
  for (const [key, value] of Object.entries(links)) {
    if (!validEntry(key,value)) throw Error('Invalid link preview in ' + language + ': ' + key);
    catalog[key] ??= value;
  }
  const missing = groups.map(name => {
    const pack = name === 'links' ? links : name === 'native' ? native[language] || {} : catalog;
    const todo = inventory[name].filter(key => !Object.hasOwn(pack,key));
    requireEntries(language, name, todo);
    if (group === name) console.log(JSON.stringify(todo, null, 2));
    return inventory[name].length - todo.length;
  });
  const stale = Object.keys(catalog).filter(key => !all.has(key));
  const recorded = inventory.voice.filter(k => catalog[k] && existsSync(recordingFile('.', language, catalog[k])));
  requireEntries(language, 'recordings', inventory.voice.filter(k => !recorded.includes(k)));
  if (!group) console.log([language, ...missing, recorded.length, stale.length].join('\t'));
  if (tag && stale.length) console.error('Review obsolete keys: ' + stale.join(' | '));
}
