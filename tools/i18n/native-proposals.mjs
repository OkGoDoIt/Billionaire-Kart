/* Local review copies only. Nothing writes into a source listing, .gamekit, or a store.
   node tools/i18n/native-proposals.mjs [output directory] */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { achievements, boards } from '../../apps/desktop/steam/lists.mjs';
import { kits, listingFields, presence, readCatalogs, snapFields, dragText } from './native.mjs';

const valve = {
  es:'spanish', 'zh-Hans':'schinese', 'zh-Hant':'tchinese', vi:'vietnamese', th:'thai',
  ru:'russian', fr:'french', 'pt-BR':'brazilian', de:'german', ja:'japanese', pl:'polish',
  ko:'koreana', tr:'turkish', uk:'ukrainian', it:'italian', id:'indonesian', ar:'arabic',
  hi:null, // supported in the game, no Steam API language code
};
const apple = { es:'es-ES', fr:'fr-FR', de:'de-DE', ar:'ar-SA' };
const json = value => JSON.stringify(value, null, 2) + '\n';

function gameCenter(kit, t) {
  const groups = Object.entries(kit).filter(([key]) => key.endsWith('Localizations'));
  return Object.fromEntries(groups.map(([kind, records]) => [kind, Object.fromEntries(
    Object.entries(records).map(([id, rows]) => {
      const en = rows.find(row => row.locale === 'en-US');
      const fields = ['name', 'description', 'beforeEarnedDescription', 'afterEarnedDescription'].filter(field => en[field]);
      return [id, Object.fromEntries(fields.map(field => [field, t(en[field])]))];
    }),
  )]));
}

export function proposals(folder, catalogs) {
  for (const [tag, words] of Object.entries(catalogs)) {
    const t = source => {
      assert.ok(typeof words[source] === 'string', tag + ': missing translation for ' + source);
      return words[source];
    };
    const output = join(folder, tag);
    mkdirSync(output, { recursive:true });
    const save = (path, data) => writeFileSync(join(output, path), data);

    // Preserve paragraphs, bullet markers, and platform-specific differences.
    const locale = apple[tag] || tag;
    const fields = Object.fromEntries(Object.entries(listingFields).map(([key, value]) => [
      key, value.replace(/^(• )?(.+)$/gm, (_, bullet, line) => (bullet || '') + t(line)),
    ]));
    assert.ok(fields.subtitle.length <= 30 && fields.promotionalText.length <= 170, tag + ' listing exceeds its field limits');
    assert.ok(Buffer.byteLength(fields.keywords) <= 100, tag + ' keywords exceed 100 bytes');
    assert.ok(fields.ios.length <= 4000 && fields.mac.length <= 4000, tag + ' description exceeds 4,000 characters');
    save('app-store.json', json({ locale, name:'Billionaire Kart', ...fields }));
    const [direct, store] = kits.map(kit => gameCenter(kit, t));
    save('game-center-direct.json', json({ locale, ...direct }));
    save('game-center-store.json', json({ locale, ...store }));
    save('play-games.json', json({
      achievements:store.achievementLocalizations, leaderboards:store.leaderboardLocalizations,
    }));

    const language = valve[tag];
    assert.notEqual(language, undefined, 'Check the Steamworks language code for ' + tag);
    save('steam.json', json({
      language,
      achievements:achievements.map(({ api, name, line }) => ({ api, name:t(name), description:t(line) })),
      leaderboards:boards.map(({ api, name }) => ({ api, name:t('Time Trial: {track}').replace('{track}', () => t(name)) })),
    }));
    const messages = presence.replace('"english"', () => JSON.stringify(language || tag))
      .replace(/("#\w+"\s+)"([^"]+)"/g, (_, key, value) => key + JSON.stringify(t(value)));
    // Keep Hindi text available for review without suggesting an unsupported upload code.
    save(language ? 'rich-presence.vdf' : 'rich-presence.txt', messages);
    save('debian-description.txt', t('A parody party kart racer') + '\n' + t('Tech moguls, rocket karts, and the weapons of their world.') + '\n');
    save('snap.json', json({ summary: t(snapFields.summary), description: t(snapFields.description) }));
    save('mac-install.txt', t(dragText) + '\n');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = resolve(process.argv[2] || 'apps/desktop/out/i18n-proposals');
  const catalogs = readCatalogs();
  proposals(folder, catalogs);
  console.log('Local proposals for ' + Object.keys(catalogs).length + ' languages in ' + folder);
}
