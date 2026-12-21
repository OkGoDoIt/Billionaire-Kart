'use strict';
/* Native menus and crash dialogs must also work before the page loads, or if it never does.
   Only the shell's small vocabulary is in the package. Electron translates its own menu roles. */
let words = {};
function select(languages, catalogs) {
  words = {};
  for (const tag of languages) {
    let locale;
    try { locale = new Intl.Locale(tag.replaceAll('_', '-').split('.')[0]); } catch { continue; }
    const language = locale.language;
    if (language === 'en') break;
    const pack = catalogs[locale.baseName] || catalogs[language] ||
      (language === 'zh' ? catalogs['zh-' + locale.maximize().script] : language === 'pt' && catalogs['pt-BR']);
    if (pack) { words = pack; break; }
  }
}
function start(languages) {
  try { select(languages, require('./native-words.json')); }
  catch { words = {}; }  // unpackaged or missing resource
}
function t(source, fields) {
  const value = Object.hasOwn(words, source) ? words[source] : source;
  return fields ? value.replace(/\{([a-zA-Z]+)\}/g, (match, key) => fields[key] ?? match) : value;
}
module.exports = { start, select, t };
