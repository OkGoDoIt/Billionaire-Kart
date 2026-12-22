import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// A note belongs to one build. Never carry a previous build's translations forward.
export function testNotes(root, number) {
  const file = join(root, 'apps/apple/AppStore/TestFlight', number + '.json');
  if (!existsSync(file)) return;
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
