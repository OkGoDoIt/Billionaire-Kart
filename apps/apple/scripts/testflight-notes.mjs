import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Apple's names for the languages, where they are not the game's own.
const LOCALES = { es: 'es-ES', fr: 'fr-FR', de: 'de-DE', ar: 'ar-SA' };

/** The words for a build's testers. They belong to that build: a previous build's are never carried forward. One without
    any gets the general line in every language, if that is asked for. */
export async function testNotes(root, number, general = false) {
  const file = join(root, 'apps/apple/AppStore/TestFlight', number + '.json');
  if (!existsSync(file)) {
    if (!general) return;
    const { betaFallback, readCatalogs } = await import('../../../tools/i18n/native.mjs');
    return { 'en-US': betaFallback, ...Object.fromEntries(Object.entries(readCatalogs()).map(([tag, words]) => [LOCALES[tag] || tag, words[betaFallback]])) };
  }
  const notes = JSON.parse(readFileSync(file, 'utf8'));
  if (!notes?.['en-US']) throw Error(`Missing en-US in ${file}`);
  for (const [locale, text] of Object.entries(notes)) {
    if (!/^[a-z]{2}(-[A-Z]{2}|-Hans|-Hant)?$/.test(locale) || typeof text !== 'string' || !text.trim() || text.length > 3900)
      throw Error(`Invalid ${locale} note in ${file}`);
  }
  return notes;
}

export async function addNotes(apple, build, notes, replace = false) {
  const type = 'betaBuildLocalizations';
  const page = await apple('GET', `/builds/${build}/${type}?limit=200`);
  if (page.links?.next) throw Error('Incomplete list of TestFlight notes');
  const failures = [];
  for (const [locale, whatsNew] of Object.entries(notes)) {
    const have = page.data.find(l => l.attributes.locale === locale);
    if (have?.attributes.whatsNew && (!replace || have.attributes.whatsNew === whatsNew)) continue;
    try {
      if (have) await apple('PATCH', `/${type}/${have.id}`, { type, id: have.id, attributes: { whatsNew } });
      else await apple('POST', '/' + type, { type, attributes: { locale, whatsNew },
        relationships: { build: { data: { type: 'builds', id: build } } } });
    } catch (e) { failures.push(locale + ' ' + e.message); }
  }
  if (failures.length) throw Error('TestFlight notes failed for ' + failures.join(', '));
}
