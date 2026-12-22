/* Local review copies only. Nothing writes into a source listing, .gamekit, or a store.
   node tools/i18n/native-proposals.mjs [output directory] */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { achievements, boards } from '../../apps/desktop/steam/lists.mjs';
import { kits, listingFields, presence, readCatalogs, snapFields, dragText, betaFallback, storeDraft } from './native.mjs';

const valve = {
  es:'spanish', 'zh-Hans':'schinese', 'zh-Hant':'tchinese', vi:'vietnamese', th:'thai',
  ru:'russian', fr:'french', 'pt-BR':'brazilian', de:'german', ja:'japanese', pl:'polish',
  ko:'koreana', tr:'turkish', uk:'ukrainian', it:'italian', id:'indonesian', ar:'arabic',
  hi:null, // supported in the game, no Steam API language code
};
const apple = { es:'es-ES', fr:'fr-FR', de:'de-DE', ar:'ar-SA' };
const google = {
  es:'es-ES', 'zh-Hans':'zh-CN', 'zh-Hant':'zh-TW', fr:'fr-FR', de:'de-DE', ru:'ru-RU',
  ja:'ja-JP', pl:'pl-PL', ko:'ko-KR', tr:'tr-TR', it:'it-IT', hi:'hi-IN',
};
const json = value => JSON.stringify(value, null, 2) + '\n';
const name = 'Billionaire Kart';
const trial = (t, track) => t('Time Trial: {track}').replace('{track}', () => track);

// A board's API name survives an edition change. Use the store's track label
// for a store build, even if the source tree here has the original names.
function steamBoards(edition, t) {
  return boards.map(({ api }) => {
    const id = 'bk.' + api.toLowerCase();
    const reference = edition.leaderboards.find(r => r.vendorIdentifier === id)?.referenceName;
    assert.ok(reference?.startsWith('Time Trial 150cc: '), 'Check Steam leaderboard ' + id);
    return { api, name:trial(t, t(reference.slice('Time Trial 150cc: '.length))) };
  });
}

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
    save('app-store.json', json({ locale, name, ...fields }));
    save('testflight-fallback.txt', t(betaFallback) + '\n');
    const [direct, store] = kits.map(kit => gameCenter(kit, t));
    save('game-center-direct.json', json({ locale, ...direct }));
    save('game-center-store.json', json({ locale, ...store }));
    const googleLocale = google[tag] || tag;
    const playAchievements = Object.fromEntries(Object.entries(store.achievementLocalizations)
      .map(([key, a]) => [key, { name:a.name, description:a.beforeEarnedDescription }]));
    const playBoards = Object.fromEntries(Object.entries(store.leaderboardLocalizations)
      .map(([key, b]) => [key, { name:trial(t, b.name) }]));
    const awards = Object.values(playAchievements);
    assert.ok(awards.every(a => a.name.length <= 100 && a.description.length <= 500), tag + ' Play Games achievement length');
    assert.equal(new Set(awards.map(a => a.name)).size, awards.length, tag + ' Play Games achievement name collision');
    save('play-games.json', json({ locale:googleLocale, achievements:playAchievements, leaderboards:playBoards }));

    const language = valve[tag];
    assert.notEqual(language, undefined, 'Check the Steamworks language code for ' + tag);
    const steamAchievements = achievements.map(({ api, name, line }) => ({ api, name:t(name), description:t(line) }));
    for (const [index, kit] of kits.entries()) {
      save(index ? 'steam.json' : 'steam-direct.json', json({
        language, achievements:steamAchievements, leaderboards:steamBoards(kit, t),
      }));
    }
    const short = t(storeDraft.short);
    const about = storeDraft.about.map(s => s && (s.startsWith('- ') ? '• ' + t(s.slice(2)) : t(s)));
    save('steam-page.json', json({
      name, language, shortDescription:short, about:about.join('\n'),
      forOwnerReview:{
        aiDisclosure:t(storeDraft.disclosure), content:t(storeDraft.content),
        unverifiedRequirements:storeDraft.requirements.map(({ field, windows, linux }) => ({
          field, windows:t(windows), linux:t(linux),
        })),
      },
    }));
    // Reuse the portable feature list with the App Store opening. Keep the
    // Steam-only refund joke and the survey answers out of other listings.
    const description = [fields.ios.split('\n')[0], ...about.slice(1)].join('\n');
    const brief = t('A parody party kart racer');
    assert.ok(name.length <= 30 && brief.length <= 80 && description.length <= 4000, tag + ' Google Play listing length');
    assert.ok(short.length <= 1000 && description.length <= 10000, tag + ' Windows Store listing length');
    save('google-play.json', json({ locale:googleLocale, name, shortDescription:brief, fullDescription:description }));
    save('windows-store.json', json({ language:tag, name, shortDescription:short, description }));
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
