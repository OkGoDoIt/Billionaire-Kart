/* Author a small batch in source order. Only keyed JSON is saved, so subsequent
   edits to the English inventory can never shift the translations. */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { languages, validEntry } from '../../src/i18n/index.js';
const [lang, batch, input] = process.argv.slice(2);
if (!Object.hasOwn(languages,lang) || lang === 'en' || !/^[\w-]+$/.test(batch)) throw Error('Use node tools/i18n/translate.mjs <language> <batch> [file]');
const source = existsSync('tools/i18n/' + batch + '.json') ? 'tools/i18n/' : 'i18n/sources/';
const keys = JSON.parse(readFileSync(source + batch + '.json'));
const values = readFileSync(input || 0, 'utf8').trim().split(/\r?\n|\|/).map(s => s.trim());
if (values.length !== keys.length) throw Error('Expected ' + keys.length + ' lines, got ' + values.length);
const entries = keys.map((key, i) => {
  if (!validEntry(key, values[i])) throw Error('Invalid line ' + (i+1) + ' for ' + key + ' = ' + values[i]);
  return [key, values[i]];
// Historical batches have a fixed order. Skip two HTML element names captured
// by the early extractor without shifting existing authoring files.
}).filter(([key]) => batch !== 'online' || !['b','small'].includes(key));
const path = 'i18n/locales/' + lang;
mkdirSync(path, { recursive: true });
writeFileSync(path + '/' + batch + '.json', JSON.stringify(Object.fromEntries(entries), null, 2) + '\n');
